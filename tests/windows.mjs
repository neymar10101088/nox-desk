// Run the production WinExe in an isolated profile. The temporary CDP endpoint is enabled only here.
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { setTimeout as wait } from 'node:timers/promises'
import { mkdtempSync, mkdirSync, existsSync, readFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join, resolve, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { chromium, expect } from '@playwright/test'
if (process.platform !== 'win32') throw new Error('Windows x64 required')
const exe = resolve(process.argv[2] || 'desktop/publish/NoxDesk.exe')
assert.ok(existsSync(exe), 'Run npm run build:win first.')
async function freePort() {
  const socket = createServer()
  socket.listen(0, '127.0.0.1')
  await once(socket, 'listening')
  const port = socket.address().port
  socket.close()
  await once(socket, 'close')
  return port
}
const appPort = await freePort()
const path = mkdtempSync(join(resolve(tmpdir()), 'nox-desk-check-'))
const capture = process.env.NOX_CAPTURE_DIR
if (capture) mkdirSync(capture, { recursive: true })
const env = { ...process.env, LITESQUAD_PORT: String(appPort), LITESQUAD_DATA_DIR: path }
for (const key of [
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'DEEPSEEK_API_KEY',
  'GEMINI_API_KEY',
  'WEBVIEW2_USER_DATA_FOLDER',
])
  delete env[key]
let base = 'http://127.0.0.1:' + appPort
async function until(call, ms = 16000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const value = await call()
    if (value) return value
    await wait(100)
  }
  throw Error('Timed out: ' + String(call))
}
const launch = () => spawn(exe, [], { windowsHide: false, env, stdio: 'ignore', cwd: dirname(exe) })
const button = (p, name) => p.getByRole('button', { name, exact: true })
const health = () =>
  fetch(base + '/api/health', { signal: AbortSignal.timeout(900) })
    .then(r => r.json())
    .catch(() => null)
const shell = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
function answerDialog(proc, choice) {
  assert.equal(proc.exitCode, null)
  const note = execFileSync(
    shell,
    [
      '-NoLogo',
      '-NoProfile',
      '-NonInteractive',
      '-File',
      resolve('tests/windows-dialog.ps1'),
      '-AppProcess',
      String(proc.pid),
      '-Choice',
      choice,
    ],
    { windowsHide: true, env: { ...process.env, NOX_TARGET: exe }, timeout: 9500, encoding: 'utf8' },
  )
  assert.ok(note.includes('Native dialog checked'))
  console.log(note.trim())
}
function closeWindow(proc) {
  if (proc.exitCode !== null) return
  execFileSync(
    shell,
    [
      '-NoLogo',
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      '$p=Get-Process -Id ' +
        proc.pid +
        ' -ErrorAction Stop; if($p.Path -ne $env:NOX_TARGET){throw "unexpected process"};if(-not $p.CloseMainWindow()){throw ("No active window, handle = "+$p.MainWindowHandle)}',
    ],
    { windowsHide: true, env: { ...process.env, NOX_TARGET: exe }, timeout: 7000 },
  )
}
async function run(reopen) {
  const debug = await freePort()
  env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS =
    '--remote-debugging-address=127.0.0.1 --remote-debugging-port=' + debug
  const proc = launch()
  const issues = []
  let browser
  try {
    console.log('Opening isolated Nox Desk', proc.pid)
    await until(async () => {
      if (proc.exitCode !== null) throw Error('Exited ' + proc.exitCode)
      return (await health())?.app === 'NoxDesk'
    })
    const host = 'http://127.0.0.1:' + debug
    await until(() =>
      fetch(host + '/json/version')
        .then(r => r.ok)
        .catch(() => false),
    )
    browser = await chromium.connectOverCDP(host, { timeout: 8000 })
    const page = await until(async () =>
      browser
        .contexts()
        .flatMap(c => c.pages())
        .find(p => p.url() === base + '/'),
    )
    page.setDefaultTimeout(5500)
    page.on('pageerror', e => issues.push(e.message))
    page.on('console', m => {
      if (m.type() === 'error' || m.type() === 'warning') issues.push(m.text())
    })
    await page.getByRole('article').last().waitFor({ timeout: 7000 })
    console.log('Native view', await page.title(), page.url(), await page.getByRole('article').count())
    if (!reopen) {
      await expect(page).toHaveTitle('黑喵工作台 · Nox Desk')
      await expect(page.getByRole('article')).toHaveCount(5)
      await page.evaluate(() => document.fonts.ready)
      await expect(page.getByRole('article').first()).toBeInViewport({ ratio: 0.9 })
      if (capture) await page.screenshot({ path: join(capture, 'windows-light.png') })
      const other = launch()
      await until(() => other.exitCode !== null)
      assert.equal(other.exitCode, 0)
      assert.equal(proc.exitCode, null)
      await button(page, 'Switch to English').click()
      await expect(page).toHaveTitle('Nox Desk')
      await button(page, 'Switch to dark mode').click()
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
      await button(page, 'Code review').click()
      await button(page, 'Shared board').click()
      await page.locator('button.workspace-button').click()
      await expect(button(page, 'Choose folder')).toBeVisible()
      await button(page, 'Choose folder').click()
      answerDialog(proc, 'Cancel')
      await expect(page.locator('#project-path')).toHaveValue('')
      await expect(page.getByRole('switch')).toHaveAttribute('aria-checked', 'false')
      await button(page, 'Cancel').click()
      await button(page, 'Close board').click()
      await button(page, 'Product brainstorm').click()
      await page.locator('article').last().waitFor()
      await page.mouse.move(1, 1)
      await expect(page.getByRole('article')).toHaveCount(5)
      if (capture) await page.screenshot({ path: join(capture, 'windows-en.png'), animations: 'disabled' })
      const field = page.getByRole('textbox', { name: 'Message the room' })
      await field.fill('@Milo Nox Desk local window check')
      await field.press('Enter')
      await expect(page.locator('article[data-status=done]')).toHaveCount(7, { timeout: 9000 })
      await expect(page.locator('article').last()).toContainText('test this with three people')
      await until(async () => !(await health())?.busy)
    } else {
      await expect(page).toHaveTitle('Nox Desk')
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
      await expect(page.getByRole('article')).toHaveCount(7)
      const prefs = JSON.parse(readFileSync(join(path, 'window.json'), 'utf8').replace(/^\uFEFF/, ''))
      assert.equal(prefs.English, true)
      assert.equal(prefs.Dark, true)
      await button(page, '切换到中文').click()
      await expect(page).toHaveTitle('黑喵工作台 · Nox Desk')
      // A long local roundtable leaves enough time for both branches of the close prompt.
      await button(page, '切换协作模式').click()
      await page.locator('.mode-option').filter({ hasText: '圆桌讨论' }).click()
      await button(page, '讨论轮数').click()
      await page.locator('.rounds-menu button').last().click()
      await expect(button(page, '讨论轮数')).toContainText('3 轮')
      const field = page.getByRole('textbox', { name: '输入群聊消息' })
      await field.fill('检查任务进行时的关窗提示')
      await field.press('Enter')
      await until(async () => (await health())?.busy)
      closeWindow(proc)
      answerDialog(proc, 'No')
      await expect(button(page, '停止生成')).toBeVisible()
      assert.equal((await health())?.busy, true)
    }
    assert.deepEqual(issues, [])
    await browser.close()
    browser = undefined
    closeWindow(proc)
    if (reopen) answerDialog(proc, 'Yes')
    await until(() => proc.exitCode !== null)
    assert.equal(proc.exitCode, 0)
    await until(async () => !(await health()))
    console.log('Window and private Node service exited cleanly.')
  } finally {
    await browser?.close().catch(() => {})
    if (proc.exitCode === null) {
      try {
        closeWindow(proc)
        await until(() => proc.exitCode !== null, 3500)
      } catch {
        if (proc.exitCode === null) proc.kill()
      }
    }
  }
}
try {
  await run(false)
  // A different port must not reset the language, theme or local history.
  env.LITESQUAD_PORT = String(await freePort())
  base = 'http://127.0.0.1:' + env.LITESQUAD_PORT
  await run(true)
  console.log(
    'Windows app passed: single instance, language, theme, native picker, live SSE, SQLite, close confirmation and restart.',
  )
} finally {
  if (
    dirname(resolve(path)) === resolve(tmpdir()) &&
    path.startsWith(join(resolve(tmpdir()), 'nox-desk-check-'))
  ) {
    // Chromium can release its profile files after the window has closed.
    await wait(600)
    await rm(path, { recursive: true, force: true, maxRetries: 4, retryDelay: 350 }).catch(err =>
      console.warn('Temporary profile cleanup:', err.code),
    )
  }
}
