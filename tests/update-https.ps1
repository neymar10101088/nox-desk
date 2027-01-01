#Requires -Version 5.1
#Requires -PSEdition Desktop
# Run in a separate Windows PowerShell 5.1 process. No trust store edits or public listeners.
$ErrorActionPreference='Stop'
if ([Net.ServicePointManager]::ServerCertificateValidationCallback) { throw 'Use a clean process' }
$root=(Get-Item -LiteralPath (Join-Path $PSScriptRoot '..')).FullName
$desktop=Join-Path $root 'desktop\publish\NoxDesk.exe'
$actual=[Reflection.Assembly]::Load([IO.File]::ReadAllBytes($desktop))
$payload=[IO.File]::ReadAllBytes((Join-Path $root 'release\NoxDesk-Setup.exe'))
$manifest=[IO.File]::ReadAllBytes((Join-Path $root 'release\NoxDesk-update.json'))
$folder=(Resolve-Path -LiteralPath (Join-Path $root 'setup\obj')).ProviderPath
if($folder -ne (Join-Path $root 'setup\obj') -or ((Get-Item -LiteralPath $folder).Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Unsafe test folder'}
Add-Type -TypeDefinition @"
using System;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Security;
using System.Net.Sockets;
using System.Security.Authentication;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using System.Threading.Tasks;

public sealed class PrivateUpdateTest : IDisposable
{
    private readonly TcpListener listener = new TcpListener(IPAddress.Loopback, 0);
    private readonly X509Certificate2 cert;
    private readonly RSACng rsa = new RSACng(2048);
    private readonly byte[] manifest, payload;
    private readonly Task worker;
    private readonly RemoteCertificateValidationCallback original;
    public readonly string Origin;
    public int Requests = 0;
    private volatile bool stop;

    public PrivateUpdateTest(byte[] json, byte[] setup)
    {
        manifest=json; payload=setup;
        var request=new CertificateRequest("CN=127.0.0.1",rsa,HashAlgorithmName.SHA256,RSASignaturePadding.Pkcs1);
        var names=new SubjectAlternativeNameBuilder();
        names.AddIpAddress(IPAddress.Loopback);
        request.CertificateExtensions.Add(names.Build());
        using(var self=request.CreateSelfSigned(DateTimeOffset.UtcNow.AddMinutes(-1),DateTimeOffset.UtcNow.AddMinutes(15))) {
           var pass=Guid.NewGuid().ToString("N");
           cert=new X509Certificate2(self.Export(X509ContentType.Pfx,pass),pass,X509KeyStorageFlags.UserKeySet);
        }
        listener.Start();
        Origin="https://127.0.0.1:"+((IPEndPoint)listener.LocalEndpoint).Port;
        original=ServicePointManager.ServerCertificateValidationCallback;
        // Only this isolated test process trusts this exact ephemeral loopback certificate and port.
        ServicePointManager.ServerCertificateValidationCallback=(sender,presented,chain,errors)=>{
            var http=sender as HttpWebRequest;
            return http!=null && http.RequestUri.GetLeftPart(UriPartial.Authority)==Origin &&
                presented!=null && cert.RawData.SequenceEqual(presented.GetRawCertData()) &&
                (errors==SslPolicyErrors.RemoteCertificateChainErrors || errors==SslPolicyErrors.None);
        };
        worker=Task.Run((Action)Serve);
    }
    private void Serve()
    {
        while(!stop)
        {
            try
            {
                using (var socket=listener.AcceptTcpClient())
                using (var tls=new SslStream(socket.GetStream(),false))
                {
                    socket.ReceiveTimeout=7000;
                    socket.SendTimeout=7000;
                    tls.AuthenticateAsServer(cert,false,SslProtocols.Tls12,false);
                    var reader=new StreamReader(tls,Encoding.ASCII);
                    var line=reader.ReadLine();
                    if(line==null || !line.StartsWith("GET ")) continue;
                    var path=line.Split(' ')[1];
                    if(path.Contains("?")) throw new Exception("Unexpected private query data");
                    string header;
                    while(!String.IsNullOrEmpty(header=reader.ReadLine()))
                        if(header.StartsWith("Cookie:") || header.StartsWith("Authorization:")) throw new Exception("Credential sent");
                    ++Requests;
                    string result="200 OK",extra="";
                    byte[] bytes=new byte[0];
                    if(path=="/desk/NoxDesk-update.json") {result="302 Found"; extra="Location: /files/manifest.json\r\n";}
                    else if(path=="/desk/NoxDesk-Setup.exe"){result="307 Temporary Redirect";extra="Location: /files/installer.exe\r\n";}
                    else if(path=="/files/manifest.json" || path=="/changed/NoxDesk-update.json") bytes=manifest;
                    else if(path=="/files/installer.exe") bytes=payload;
                    else if(path=="/changed/NoxDesk-Setup.exe"){bytes=(byte[])payload.Clone();bytes[bytes.Length-1]^=1;}
                    else if(path=="/downgrade/NoxDesk-update.json"){result="302 Found";extra="Location: http://127.0.0.1:1/blocked\r\n";}
                    else if(path=="/large/NoxDesk-update.json"){bytes=new byte[65537];}
                    else result="404 Not Found";
                    var response=Encoding.ASCII.GetBytes("HTTP/1.1 "+result+"\r\n"+extra+"Content-Length: "+bytes.Length+"\r\nConnection: close\r\n\r\n");
                    tls.Write(response,0,response.Length);
                    for(int n=0;n<bytes.Length;n+=8192) tls.Write(bytes,n,Math.Min(bytes.Length-n,8192));
                    tls.Flush();
                }
            }
            catch(IOException) { /* An early, deliberate rejection closes the oversized test response. */ }
            catch(SocketException) { if(!stop)throw; }
            catch(Exception) { if(!stop) { listener.Stop(); throw; } return; }
        }
    }
    public void Dispose()
    {
        stop=true;
        listener.Stop();
        ServicePointManager.ServerCertificateValidationCallback=original;
        try { worker.Wait(3000); } finally { cert.Dispose();rsa.Dispose(); }
    }
}
"@
$local=[PrivateUpdateTest]::new($manifest,$payload)
$timeout=[Threading.CancellationTokenSource]::new([timespan]::FromSeconds(30))
$copy=Join-Path $folder ('https-'+[guid]::NewGuid().ToString('N')+'.tmp')
$invalid=Join-Path $folder ('corrupt-'+[guid]::NewGuid().ToString('N')+'.tmp')
if((Test-Path -LiteralPath $copy) -or (Test-Path -LiteralPath $invalid)){throw 'Existing test files'}
try {
 $feed=[NoxDesk.UpdateFeed]::Online($local.Origin+'/desk/')
 $update=$feed.CheckAsync($timeout.Token).GetAwaiter().GetResult()
 [void]$feed.DownloadAsync($update,$copy,$null,$timeout.Token).GetAwaiter().GetResult()
 if($update.version -ne $actual.GetName().Version.ToString(3) -or (Get-FileHash -LiteralPath $copy).Hash -ne $update.sha256){throw 'Download mismatch'}
 Write-Output ('Loopback HTTPS OK: release '+$update.version+', verified '+$update.bytes+' bytes through HTTPS redirects.')
 foreach($kind in 'downgrade','large','changed','missing') {
  $blocked=$false
  try{
   $badFeed=[NoxDesk.UpdateFeed]::Online($local.Origin+'/'+$kind+'/')
   $bad=$badFeed.CheckAsync($timeout.Token).GetAwaiter().GetResult()
   [void]$badFeed.DownloadAsync($bad,$invalid,$null,$timeout.Token).GetAwaiter().GetResult()
  }catch{
   $cause=$_.Exception.GetBaseException()
   $blocked=$cause -is [IO.InvalidDataException] -or $cause.GetType().Name -eq 'HttpRequestException'
   if(!$blocked){throw}
  }
  if(!$blocked){throw ('Expected rejection: '+$kind)}
  if($kind -ne 'missing' -and $cause -isnot [IO.InvalidDataException]){throw ('Wrong rejection type for '+$kind+': '+$cause.GetType().Name)}
  Write-Output ('Rejected '+$kind)
 }
 if ($local.Requests -ne 9) { throw 'Unexpected HTTP request count' }
 Write-Output 'All nine requests stayed on the private listener.'
}finally{
 $local.Dispose()
 $timeout.Dispose()
 foreach($f in @($copy,$invalid)){if(Test-Path -LiteralPath $f -PathType Leaf){Remove-Item -LiteralPath $f}}
}
