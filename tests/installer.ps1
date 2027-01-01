# Exercise the actual embedded payload in a disposable folder. No profile, shortcut or process changes.
param([string]$Installer = 'release\NoxDesk-Setup.exe')
$ErrorActionPreference = 'Stop'
$project = (Get-Item -LiteralPath (Join-Path $PSScriptRoot '..')).FullName
$assembly = [Reflection.Assembly]::Load([IO.File]::ReadAllBytes((Join-Path $project $Installer)))
$version = $assembly.GetName().Version
$base = Join-Path $project 'setup\obj'
$test = Join-Path $base ('check-' + [guid]::NewGuid().ToString('N'))
$target = Join-Path $test 'NoxDesk'
if ((Get-Item -LiteralPath $base).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Linked output folder' }
if (Test-Path -LiteralPath $test) { throw 'Unexpected existing folder' }
[void][IO.Directory]::CreateDirectory($test)

function Invoke-NoxInstallTest([version]$Proposed = $version) {
    $stream = $assembly.GetManifestResourceStream('NoxDesk.payload.zip')
    try { return [NoxDesk.Setup.Install]::Apply($target, $Proposed, $stream) }
    finally { $stream.Dispose() }
}
function Get-NoxTestSnapshot {
    $rows = foreach ($item in Get-ChildItem -LiteralPath $test -Recurse -Force -File | Sort-Object FullName) {
        $item.FullName.Substring($test.Length) + '=' + (Get-FileHash -LiteralPath $item.FullName).Hash
    }
    return $rows -join '|'
}
try {
    if ((Invoke-NoxInstallTest) -lt 10) { throw 'Fresh install failed' }
    $exe = Join-Path $target 'NoxDesk.exe'
    if ([version][Diagnostics.FileVersionInfo]::GetVersionInfo($exe).FileVersion -ne $version) { throw 'Version mismatch' }
    $data = Join-Path $target '.litesquad'
    [void][IO.Directory]::CreateDirectory($data)
    foreach ($name in 'litesquad.sqlite','local.key','window.json') {
        [IO.File]::WriteAllText((Join-Path $data $name), 'preserve-' + $name)
    }
    $custom = Join-Path $target 'dist\web\assets\custom.js'
    [IO.File]::WriteAllText($custom, 'unmanaged')
    $before = Get-NoxTestSnapshot
    if ((Invoke-NoxInstallTest) -ne 0 -or (Get-NoxTestSnapshot) -ne $before) { throw 'Reinstall wrote files' }

    $blocked = $false
    try { [void](Invoke-NoxInstallTest ([version]'0.0.0.0')) }
    catch { $blocked = $_.Exception.GetBaseException() -is [InvalidOperationException] }
    if (-not $blocked -or (Get-NoxTestSnapshot) -ne $before) { throw 'Downgrade protection failed' }

    $manifest = Join-Path $target 'dist\installed.sha256'
    $clean = [IO.File]::ReadAllText($manifest)
    [IO.File]::AppendAllText($manifest, ('0' * 64) + '  ../keep.txt' + [Environment]::NewLine)
    $blocked = $false
    try { [void](Invoke-NoxInstallTest) }
    catch { $blocked = $_.Exception.GetBaseException() -is [IO.InvalidDataException] }
    if (-not $blocked) { throw 'Invalid manifest accepted' }
    [IO.File]::WriteAllText($manifest, $clean)

    $modified = Join-Path $target 'dist\web\assets\old-edited.js'
    $old = Join-Path $target 'dist\web\assets\old.js'
    foreach ($file in $modified, $old) {
        [IO.File]::WriteAllText($file, 'old')
        $relative = $file.Substring($target.Length + 1).Replace('\','/')
        $hash = (Get-FileHash -LiteralPath $file).Hash.ToLowerInvariant()
        [IO.File]::AppendAllText($manifest, $hash + '  ' + $relative + [Environment]::NewLine)
    }
    [IO.File]::WriteAllText($modified, 'user edit')
    [IO.File]::WriteAllText((Join-Path $target 'Create shortcuts.cmd'), 'old launcher')
    [IO.File]::WriteAllText((Join-Path $target 'dist\web\index.html'), 'old index')
    $oldState = Get-NoxTestSnapshot
    $lock = [IO.File]::Open((Join-Path $target 'dist\web\index.html'), 'Open', 'ReadWrite', 'None')
    $blocked = $false
    try { [void](Invoke-NoxInstallTest) }
    catch { $blocked = $_.Exception.GetBaseException() -is [IO.IOException] }
    finally { $lock.Dispose() }
    if (-not $blocked -or (Get-NoxTestSnapshot) -ne $oldState) { throw 'Rollback failed' }

    if ((Invoke-NoxInstallTest) -ne 4) { throw 'Unexpected changed file count' }
    if ((Test-Path -LiteralPath $old) -or [IO.File]::ReadAllText($modified) -ne 'user edit') { throw 'Stale file handling failed' }
    if ([IO.File]::ReadAllText($custom) -ne 'unmanaged') { throw 'Unmanaged file changed' }
    foreach ($name in 'litesquad.sqlite','local.key','window.json') {
        if ([IO.File]::ReadAllText((Join-Path $data $name)) -ne ('preserve-' + $name)) { throw 'Profile changed' }
    }
    if ((Invoke-NoxInstallTest) -ne 0) { throw 'Second update rewrote files' }
    Write-Output 'Setup OK: fresh, repeat, downgrade, path validation, rollback, upgrade, stale assets, profile.'
} finally {
    $resolved = (Resolve-Path -LiteralPath $test).ProviderPath
    if ($resolved -ne $test -or [IO.Path]::GetDirectoryName($resolved) -ne $base -or
        [IO.Path]::GetFileName($resolved) -notmatch '^check-[a-f0-9]{32}$' -or
        ((Get-Item -LiteralPath $resolved).Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        @(Get-ChildItem -LiteralPath $resolved -Recurse -Force -Attributes ReparsePoint).Count) { throw 'Unsafe test path' }
    Remove-Item -LiteralPath $resolved -Force -Recurse
}
