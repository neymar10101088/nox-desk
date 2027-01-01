# Windows CNG keeps the private release key in the publisher's Windows account.
# Only the public verification key is embedded in the client.
param([Parameter(Mandatory)][ValidateSet('prepare','sign','register')][string]$Step)
$ErrorActionPreference = 'Stop'
$root = (Get-Item -LiteralPath (Join-Path $PSScriptRoot '..')).FullName
$release = Join-Path $root 'release'
$public = Join-Path $root 'desktop\obj\update-public.bin'
$manifest = Join-Path $release 'NoxDesk-update.json'
$keyName = 'NOX.NoxDesk.Release.v1'

function Write-NoxReleaseFile([string]$File, [byte[]]$Contents) {
    $folder = [IO.Path]::GetDirectoryName($File)
    [void][IO.Directory]::CreateDirectory($folder)
    if ((Get-Item -LiteralPath $folder).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Linked folder' }
    if (Test-Path -LiteralPath $File) {
        if ((Get-Item -LiteralPath $File -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Linked file' }
        if ([Convert]::ToBase64String([IO.File]::ReadAllBytes($File)) -eq [Convert]::ToBase64String($Contents)) { return }
    }
    $temp = Join-Path $folder ([guid]::NewGuid().ToString('N') + '.tmp')
    try {
        [IO.File]::WriteAllBytes($temp, $Contents)
        if ([IO.File]::Exists($File)) { [IO.File]::Replace($temp, $File, [System.Management.Automation.Language.NullString]::Value) }
        else { [IO.File]::Move($temp, $File) }
    } finally {
        if ([IO.File]::Exists($temp)) { Remove-Item -LiteralPath $temp }
    }
}
if ($Step -eq 'register') {
    $local = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'NOX\NoxDesk\local-release.txt'
    Write-NoxReleaseFile $local ([Text.Encoding]::UTF8.GetBytes($release))
    return
}
if ([Security.Cryptography.CngKey]::Exists($keyName)) {
    $key = [Security.Cryptography.CngKey]::Open($keyName)
} else {
    if ($Step -ne 'prepare' -or [IO.File]::Exists($public)) { throw 'Original Windows publisher key required.' }
    $options = [Security.Cryptography.CngKeyCreationParameters]::new()
    $options.ExportPolicy = [Security.Cryptography.CngExportPolicies]::None
    $options.KeyUsage = [Security.Cryptography.CngKeyUsages]::Signing
    $key = [Security.Cryptography.CngKey]::Create([Security.Cryptography.CngAlgorithm]::ECDsaP256, $keyName, $options)
}
try {
    $blob = $key.Export([Security.Cryptography.CngKeyBlobFormat]::EccPublicBlob)
    if ([IO.File]::Exists($public) -and [Convert]::ToBase64String($blob) -ne [Convert]::ToBase64String([IO.File]::ReadAllBytes($public))) {
        throw 'The release signing key has changed. This client must keep its original publisher.'
    }
    if ($Step -eq 'prepare') {
        Write-NoxReleaseFile $public $blob
        return
    }
    $setup = Join-Path $release 'NoxDesk-Setup.exe'
    $package = [IO.File]::ReadAllText((Join-Path $root 'package.json')) | ConvertFrom-Json
    $info = [Diagnostics.FileVersionInfo]::GetVersionInfo($setup)
    if ($info.ProductName -ne 'Nox Desk' -or $info.ProductVersion -ne $package.version -or $info.OriginalFilename -ne 'NoxDesk-Setup.exe') {
        throw 'Incorrect installer product or version.'
    }
    $payload = [ordered]@{
        product = 'NOX.NoxDesk.windows-x64.v1'
        version = $package.version
        bytes = (Get-Item -LiteralPath $setup).Length
        sha256 = (Get-FileHash -LiteralPath $setup -Algorithm SHA256).Hash.ToLowerInvariant()
        zh = $package.releaseNotes.zh
        en = $package.releaseNotes.en
    }
    $message = [Text.Encoding]::UTF8.GetBytes(($payload | ConvertTo-Json -Compress))
    $signer = [Security.Cryptography.ECDsaCng]::new($key)
    try {
        $signer.HashAlgorithm = [Security.Cryptography.CngAlgorithm]::Sha256
        $signature = $signer.SignData($message)
    } finally { $signer.Dispose() }
    $envelope = [ordered]@{
        payload = [Convert]::ToBase64String($message)
        signature = [Convert]::ToBase64String($signature)
    }
    Write-NoxReleaseFile $manifest ([Text.Encoding]::UTF8.GetBytes(($envelope | ConvertTo-Json -Compress)))
    Write-Output ('Signed Windows update ' + $package.version)
} finally { $key.Dispose() }
