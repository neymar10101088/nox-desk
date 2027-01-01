param([Parameter(Mandatory)][ValidateSet('payload', 'source')][string]$Kind)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$root = (Get-Item -LiteralPath (Join-Path $PSScriptRoot '..')).FullName

if ($Kind -eq 'payload') {
    $base = Join-Path $root 'desktop\publish'
    $folder = Join-Path $root 'setup\obj'
    $name = 'payload.zip'
    $prefix = ''
    $manifest = 'dist/installed.sha256'
    $files = @($manifest)
    foreach ($line in [IO.File]::ReadAllLines((Join-Path $base $manifest))) {
        if ($line -cnotmatch '^([a-f0-9]{64})  (.+)$') { throw 'Invalid manifest' }
        $hash, $path = $Matches[1], $Matches[2]
        if ($path -cnotmatch '^(?:dist/(?:(?:shared|server)/[\w-]+\.js|package\.json|web/(?:assets/[\w-]+\.(?:js|css|woff2)|index\.html|licenses\.md|(?:nox|noxtiny|portrait)\.png))|licenses/[\w-]+\.txt|NoxDesk\.exe(?:\.config)?|Microsoft\.Web\.WebView2\.(?:Core|WinForms)\.dll|WebView2Loader\.dll|README\.md|Create shortcuts\.cmd)$') { throw "Unexpected application file $path" }
        if ((Get-FileHash -LiteralPath (Join-Path $base $path)).Hash -ne $hash) { throw "File changed: $path" }
        $files += $path
    }
} else {
    $base = $root
    $folder = Join-Path $root 'release'
    $name = 'NoxDesk-source.zip'
    $prefix = 'NoxDesk-source/'
    $files = @(
        '.gitignore', '.prettierrc', 'package.json', 'package-lock.json', 'index.html', 'vite.config.ts',
        'playwright.config.ts', 'tsconfig.json', 'tsconfig.base.json', 'tsconfig.server.json', 'start.cmd', 'README.md',
        'desktop/app.manifest', 'desktop/DeskWindow.cs', 'desktop/LocalService.cs', 'desktop/Program.cs',
        'desktop/UpdateFeed.cs', 'desktop/UpdateController.cs',
        'desktop/NoxDesk.csproj', 'desktop/NoxDesk.ico', 'desktop/packages.lock.json', 'desktop/Windows.md',
        'setup/NoxDesk.Setup.csproj', 'setup/Install.cs', 'setup/Program.cs', 'setup/packages.lock.json',
        'setup/legacy-assets.sha256'
    )
    foreach ($dir in 'client','server','shared','scripts','tests','docs','public','branding') {
        $tree = Join-Path $base $dir
        if ((Get-Item -LiteralPath $tree).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Linked folder $dir" }
        foreach ($file in Get-ChildItem -LiteralPath $tree -File -Recurse -Force) {
            $files += $file.FullName.Substring($base.Length + 1).Replace('\','/')
        }
    }
}
[void][IO.Directory]::CreateDirectory($folder)
if ((Get-Item -LiteralPath $folder).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Linked output folder' }
$output = Join-Path $folder $name
if ((Test-Path -LiteralPath $output) -and ((Get-Item -LiteralPath $output -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Linked output file' }
$stage = Join-Path $folder ('nox-' + [guid]::NewGuid().ToString('N') + '.tmp')
try {
    $zip = [IO.Compression.ZipFile]::Open($stage, [IO.Compression.ZipArchiveMode]::Create)
    try {
        foreach ($path in ($files | Sort-Object)) {
            if ($path -match '(?:^|/)(?:\.{2}|\.qa|\.env|node_modules|test-results|\.litesquad|\.noxdesk-|local\.key|\.git/|\.cache/|obj/|bin/|WebView2/)|\.sqlite|\.log$|\.bak$|\.key$|\.pem$') { throw "Unexpected file $path" }
            $file = Get-Item -LiteralPath (Join-Path $base $path) -Force
            if ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Linked file $path" }
            [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $file.FullName, ($prefix + $path), [IO.Compression.CompressionLevel]::Optimal)
        }
    } finally { $zip.Dispose() }
    $check = [IO.Compression.ZipFile]::OpenRead($stage)
    try {
        if ($check.Entries.Count -ne $files.Count) { throw 'Invalid file count' }
        foreach ($path in $files) {
            $stream = $check.GetEntry($prefix + $path).Open()
            try {
                if ((Get-FileHash -InputStream $stream).Hash -ne (Get-FileHash -LiteralPath (Join-Path $base $path)).Hash) { throw "Verification failed: $path" }
            } finally { $stream.Dispose() }
        }
    } finally { $check.Dispose() }
    [IO.File]::Copy($stage, $output, $true)
    Write-Output ("{0} verified, {1} files" -f $name, $files.Count)
} finally {
    if (Test-Path -LiteralPath $stage -PathType Leaf) { Remove-Item -LiteralPath $stage }
}
