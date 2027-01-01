import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  lstatSync,
  unlinkSync,
} from 'node:fs'
import { join, resolve, basename, dirname, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

if (process.platform !== 'win32' || process.arch !== 'x64')
  throw new Error('Build on Windows x64 with Node 24+.')
process.chdir(fileURLToPath(new URL('../', import.meta.url)))
const project = 'desktop/NoxDesk.csproj'
const out = resolve('desktop/publish')
const bin = resolve('desktop/bin/Release/net48')
const setup = 'setup/NoxDesk.Setup.csproj'
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const managed = new Set()
function run(program, ...args) {
  const result = spawnSync(program, args, {
    stdio: 'inherit',
    windowsHide: true,
    env: {
      ...process.env,
      // Let Windows PowerShell load its own modules when npm was started from PowerShell 7.
      PSModulePath: undefined,
      DOTNET_CLI_TELEMETRY_OPTOUT: '1',
      DOTNET_NOLOGO: '1',
      DOTNET_GENERATE_ASPNET_CERTIFICATE: 'false',
    },
  })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}
function build(path) {
  run('dotnet', 'restore', path, '--locked-mode', '--verbosity', 'quiet')
  run('dotnet', 'build', path, '--no-restore', '-c', 'Release', '-v:minimal', '-p:Version=' + version)
}
const ps = (file, ...args) => run('powershell.exe', '-NoProfile', '-NonInteractive', '-File', file, ...args)
const update = step => ps('scripts/update-release.ps1', step)
update('prepare')
build(project)
mkdirSync(out, { recursive: true })
if (lstatSync(out).isSymbolicLink()) throw new Error('The build folder cannot be a link.')
function copy(file, dest = basename(file)) {
  const target = join(out, dest)
  const source = lstatSync(file)
  if (source.isSymbolicLink() || (existsSync(target) && lstatSync(target).isSymbolicLink()))
    throw new Error('Unexpected link: ' + file)
  if (source.isDirectory()) {
    for (const item of readdirSync(file)) copy(join(file, item), join(dest, item))
  } else {
    mkdirSync(dirname(target), { recursive: true })
    copyFileSync(file, target)
    managed.add(relative(out, target).replaceAll('\\', '/'))
  }
}
for (const name of [
  'NoxDesk.exe',
  'NoxDesk.exe.config',
  'Microsoft.Web.WebView2.Core.dll',
  'Microsoft.Web.WebView2.WinForms.dll',
  'WebView2Loader.dll',
]) {
  copy(join(bin, name))
}
const assets = JSON.parse(readFileSync('desktop/obj/project.assets.json', 'utf8'))
const key = Object.keys(assets.libraries).find(k => k.startsWith('Microsoft.Web.WebView2/'))
const sdk = Object.keys(assets.packageFolders)
  .map(p => join(p, assets.libraries[key].path))
  .find(p => existsSync(join(p, 'LICENSE.txt')))
for (const name of ['LICENSE', 'NOTICE']) copy(join(sdk, name + '.txt'), 'licenses/WebView2-' + name + '.txt')
copy('docs/licenses', 'licenses')
for (const folder of ['server', 'shared']) {
  for (const name of readdirSync(folder).filter(name => name.endsWith('.ts') && !name.endsWith('.d.ts'))) {
    const compiled = join('dist', folder, name.slice(0, -3) + '.js')
    copy(compiled, compiled)
  }
}
copy('dist/web', 'dist/web')
// Clear obsolete generated web bundles in this build output only.
const assetFolder = join(out, 'dist/web/assets')
const active = new Set(readdirSync('dist/web/assets'))
if (!lstatSync(assetFolder).isSymbolicLink())
  for (const name of readdirSync(assetFolder)) {
    if (!active.has(name) && /^[\w-]+\.(js|css|woff2)$/.test(name)) unlinkSync(join(assetFolder, name))
  }
function generate(name, value) {
  const target = join(out, name)
  if (existsSync(target) && lstatSync(target).isSymbolicLink()) throw new Error('Unexpected link: ' + name)
  writeFileSync(target, value)
  managed.add(name)
}
generate('dist/package.json', JSON.stringify({ type: 'module', private: true, version }))
copy('desktop/Windows.md', 'README.md')
generate('Create shortcuts.cmd', '@echo off\r\nstart "" "%~dp0NoxDesk.exe" --shortcuts\r\n')
generate(
  'dist/installed.sha256',
  [...managed]
    .sort()
    .map(
      name =>
        createHash('sha256')
          .update(readFileSync(join(out, name)))
          .digest('hex') +
        '  ' +
        name +
        '\n',
    )
    .join(''),
)
console.log('Windows x64  ' + join(out, 'NoxDesk.exe'))
const pack = kind => ps('scripts/package.ps1', kind)
pack('payload')
build(setup)
const built = 'setup/bin/Release/net48/NoxDesk-Setup.exe'
ps('tests/installer.ps1', built)
pack('source')
const installer = resolve('release/NoxDesk-Setup.exe')
if (existsSync(installer) && lstatSync(installer).isSymbolicLink())
  throw new Error('Unexpected installer link.')
copyFileSync(built, installer)
update('sign')
ps('tests/updates.ps1')
console.log('Setup v' + version + '  ' + installer)
if (process.argv.includes('--install')) {
  console.log('请先关闭黑喵工作台。若窗口仍然打开，更新会安全退出，关闭后可重试。')
  run(installer, '--quiet')
  update('register')
  console.log('已安装到当前用户的 Programs\\NoxDesk。')
}
