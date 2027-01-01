# Load the publisher's actual embedded public key and exercise release verification offline.
$ErrorActionPreference = 'Stop'
$root = (Get-Item -LiteralPath (Join-Path $PSScriptRoot '..')).FullName
$release = Join-Path $root 'release'
$desktop = Join-Path $root 'desktop\publish\NoxDesk.exe'
$installer = Join-Path $release 'NoxDesk-Setup.exe'
$manifest = Join-Path $release 'NoxDesk-update.json'
$assembly = [Reflection.Assembly]::Load([IO.File]::ReadAllBytes($desktop))
$expected = $assembly.GetName().Version
$bytes = [IO.File]::ReadAllBytes($manifest)
$feed = [NoxDesk.UpdateFeed]::Local($release)
$token = [Threading.CancellationToken]::None
$update = $feed.CheckAsync($token).GetAwaiter().GetResult()
if ($update.version -ne $expected.ToString(3) -or $update.IsNewerThan($expected)) { throw 'Equal release was offered' }
if (!$update.IsNewerThan([version]'0.0.0.0') -or $update.IsNewerThan([version]'65000.0.0.0')) { throw 'Invalid version ordering' }
if (!$update.zh -or !$update.en) { throw 'Missing bilingual notes' }
[NoxDesk.UpdateFeed]::VerifyInstaller($installer, $update)
$folder = [NoxDesk.UpdateFeed]::Online('https://updates.example.org/desk')
if ($folder.Address -ne 'https://updates.example.org/desk/NoxDesk-update.json') { throw 'Incorrect base URL handling' }
if ([NoxDesk.UpdateFeed]::Online('https://updates.example.org/release.json').Address -ne 'https://updates.example.org/release.json') { throw 'Incorrect manifest URL' }

function Assert-NoxRejected([scriptblock]$Action, [string]$TestName) {
    $rejected = $false
    try { $null = & $Action }
    catch {
        $cause = $_.Exception.GetBaseException()
        $rejected = ($cause -is [ArgumentException] -or $cause -is [IO.InvalidDataException] -or
            $cause -is [Security.Cryptography.CryptographicException] -or $cause -is [OperationCanceledException])
        if (!$rejected) { throw }
    }
    if (!$rejected) { throw ('Not rejected: ' + $TestName) }
}
foreach ($invalid in 'http://example.org/desk','file:///C:/desk','https://user@example.org','https://example.org/?key=x','https://example.org/#x','C:\desk') {
    Assert-NoxRejected { [NoxDesk.UpdateFeed]::Online($invalid) } 'invalid address'
}
$envelope = [Text.Encoding]::UTF8.GetString($bytes) | ConvertFrom-Json
$data = [Convert]::FromBase64String($envelope.payload)
$data[4] = $data[4] -bxor 1
$envelope.payload = [Convert]::ToBase64String($data)
$changed = [Text.Encoding]::UTF8.GetBytes(($envelope | ConvertTo-Json -Compress))
Assert-NoxRejected { [NoxDesk.UpdateFeed]::VerifyManifest($changed) } 'changed release'
Assert-NoxRejected { [NoxDesk.UpdateFeed]::VerifyManifest([byte[]]::new(33000)) } 'oversize release'
Assert-NoxRejected { [NoxDesk.UpdateFeed]::VerifyInstaller($desktop, $update) } 'different product'

$folder = Join-Path $root 'setup\obj'
if ((Get-Item -LiteralPath $folder -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Linked test path' }
$copy = Join-Path $folder ('feed-' + [guid]::NewGuid().ToString('N') + '.tmp')
if (Test-Path -LiteralPath $copy) { throw 'Existing test file' }
try {
    [void]$feed.DownloadAsync($update, $copy, $null, $token).GetAwaiter().GetResult()
    if ((Get-FileHash -LiteralPath $copy).Hash -ne (Get-FileHash -LiteralPath $installer).Hash) { throw 'Wrong bytes' }
    $bad = [IO.File]::ReadAllBytes($copy)
    $bad[$bad.Length - 1] = $bad[$bad.Length - 1] -bxor 1
    [IO.File]::WriteAllBytes($copy, $bad)
    Assert-NoxRejected { [NoxDesk.UpdateFeed]::VerifyInstaller($copy, $update) } 'installer modified'
    $cancel = [Threading.CancellationToken]::new($true)
    Assert-NoxRejected { $feed.CheckAsync($cancel).GetAwaiter().GetResult() } 'cancelled check'
} finally {
    if (Test-Path -LiteralPath $copy -PathType Leaf) { Remove-Item -LiteralPath $copy }
}
Write-Output 'Updater OK: signed manifest, version order, URL policy, altered files, download and cancellation.'
