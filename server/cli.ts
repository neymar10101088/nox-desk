import { spawn, type ChildProcess } from 'node:child_process'
import { accessSync, constants, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, isAbsolute, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { cliNames, type Cli } from '../shared/model.ts'
import type { Report, Request } from './api-models.ts'
import { check, ClientError, safeDetail } from './errors.ts'

const win = process.platform === 'win32'
const npmPackages = {
  codex: '@openai/codex',
  claude: '@anthropic-ai/claude-code',
  gemini: '@google/gemini-cli',
}
type Program = { file: string; args: string[] }

export function findCli(cli: Cli): Program {
  // Resolve in the server's PATH, never relative to the shared project. Bypass Windows .cmd parsing.
  for (const dir of (process.env.PATH || '').split(delimiter)) {
    if (!isAbsolute(dir)) continue
    const file = join(dir, cli + (win ? '.exe' : ''))
    try {
      accessSync(file, constants.X_OK)
      return { file, args: [] }
    } catch {
      /* Look for npm's JavaScript or native entry point. */
    }
    if (win) {
      try {
        const root = join(dir, 'node_modules', npmPackages[cli])
        const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
        const target = resolve(root, typeof pkg.bin === 'string' ? pkg.bin : pkg.bin[cli])
        accessSync(target, constants.F_OK)
        if (target.endsWith('.exe')) return { file: target, args: [] }
        if (/\.[cm]?js$/.test(target)) return { file: process.execPath, args: [target] }
      } catch {
        /* Try next PATH directory. */
      }
    }
  }
  throw new ClientError(`找不到 ${cli}，请安装 ${cliNames[cli]} 并确认它在 PATH 中。`)
}

export function cliArgs(cli: Cli, model: string, access: 'none' | 'read' | 'write', tmp: string) {
  const write = access === 'write'
  const read = access !== 'none'
  const setModel = model ? ['--model', model] : []
  check(!model || /^[a-zA-Z0-9][\w./:-]{0,119}$/.test(model), 'CLI 模型名格式不正确。')
  switch (cli) {
    case 'codex':
      return [
        'exec',
        '--json',
        '--ephemeral',
        '--skip-git-repo-check',
        '--sandbox',
        write ? 'workspace-write' : 'read-only',
        ...(!read ? ['--ignore-user-config', '--disable', 'shell_tool', '--disable', 'unified_exec'] : []),
        ...setModel,
        '-',
      ]
    case 'claude':
      return [
        '-p',
        '--verbose',
        '--output-format',
        'stream-json',
        '--include-partial-messages',
        '--no-session-persistence',
        '--strict-mcp-config',
        '--restricted',
        '--disable-slash-commands',
        '--permission-mode',
        write ? 'acceptEdits' : 'dontAsk',
        '--tools',
        write ? 'Read,Glob,Grep,Edit,Write' : read ? 'Read,Glob,Grep' : '',
        ...setModel,
      ]
    case 'gemini': {
      const policy = join(tmp, 'tools.toml')
      writeFileSync(
        policy,
        [
          '[[rule]]',
          'toolName = "*"',
          'decision = "deny"',
          'priority = 900',
          ...(read
            ? [
                '[[rule]]',
                'toolName = ["list_directory","read_file","read_many_files","glob","search_file_content","grep_search"' +
                  (write ? ',"replace","write_file"' : '') +
                  ']',
                'decision = "allow"',
                'priority = 950',
              ]
            : []),
        ].join('\n'),
      )
      return [
        '--output-format',
        'stream-json',
        '--approval-mode',
        write ? 'auto_edit' : 'plan',
        '--admin-policy',
        policy,
        // Only the private, empty directory we just created is pretrusted.
        // A user-supplied project must pass Gemini's own trust decision.
        ...(!read ? ['--skip-trust'] : []),
        ...setModel,
        '-p',
        '请根据标准输入中的任务直接回答。',
      ]
    }
  }
}

function stopTree(child: ChildProcess) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return
  if (win) {
    const taskkill = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe')
    const killer = spawn(taskkill, ['/pid', String(child.pid), '/t', '/f'], {
      windowsHide: true,
      stdio: 'ignore',
    })
    killer.once('error', () => child.kill())
    killer.once('exit', code => {
      if (code) child.kill()
    })
  } else {
    try {
      process.kill(-child.pid, 'SIGKILL')
    } catch {
      child.kill('SIGKILL')
    }
  }
}

type CliEvent = {
  type?: string
  item?: { type?: string; text?: string }
  event?: { type?: string; delta?: { type?: string; text?: string } }
  message?: { content?: { type: string; text?: string }[] } | string
  result?: string
  role?: string
  content?: string
  response?: string
  error?: { message?: string } | string
  is_error?: boolean
  status?: string
  usage?: Record<string, number>
  stats?: Record<string, number>
}
export function cliReader(cli: Cli, emit: Request['emit']) {
  const usage: Report = {}
  let sent = false
  let partial = false
  let failure = ''
  const output = (text?: string) => {
    if (typeof text === 'string' && text) {
      emit(text)
      sent = true
    }
  }
  function line(raw: string) {
    let frame: CliEvent
    try {
      frame = JSON.parse(raw) as CliEvent
    } catch {
      return
    }
    if (
      frame.type === 'error' ||
      frame.type === 'turn.failed' ||
      frame.is_error ||
      frame.status === 'error'
    ) {
      const error = typeof frame.error === 'string' ? frame.error : frame.error?.message
      failure = safeDetail(error || frame.result || frame.message) || '命令执行失败'
      return
    }
    if (cli === 'codex' && frame.type === 'item.completed' && frame.item?.type === 'agent_message') {
      if (sent) output('\n\n')
      output(frame.item.text)
    }
    if (cli === 'claude') {
      if (frame.type === 'stream_event' && frame.event?.delta?.type === 'text_delta') {
        partial = true
        output(frame.event.delta.text)
      }
      if (frame.type === 'assistant' && typeof frame.message === 'object') {
        if (!partial)
          frame.message.content?.forEach(block => {
            if (block.type === 'text') output(block.text)
          })
        partial = false
      }
      if (frame.type === 'result' && !sent) output(frame.result)
    }
    if (cli === 'gemini' && frame.type === 'message' && frame.role === 'assistant') output(frame.content)
    if (cli === 'gemini' && !sent && frame.response) output(frame.response)
    const counts = frame.usage || frame.stats
    if (counts) {
      usage.input = counts.input_tokens ?? counts.input
      usage.output = counts.output_tokens ?? counts.output
    }
    if (frame.type === 'turn.completed' || (frame.type === 'result' && sent)) failure = ''
  }
  return {
    line,
    usage,
    get sent() {
      return sent
    },
    get failure() {
      return failure
    },
  }
}

export async function callCli(
  cli: Cli,
  req: Request,
  cwd?: string,
  probe = false,
  readOnly = false,
): Promise<Report> {
  req.signal.throwIfAborted()
  const cmd = findCli(cli)
  const temp = mkdtempSync(join(tmpdir(), 'litesquad-'))
  try {
    const args = probe
      ? ['--version']
      : cliArgs(cli, req.model, !cwd ? 'none' : readOnly ? 'read' : 'write', temp)
    const env = { ...process.env, NO_COLOR: '1' } as NodeJS.ProcessEnv
    delete env.FORCE_COLOR
    delete env.LITESQUAD_DATA_DIR
    for (const [name, owner] of Object.entries({
      OPENAI_API_KEY: 'codex',
      CODEX_API_KEY: 'codex',
      ANTHROPIC_API_KEY: 'claude',
      GEMINI_API_KEY: 'gemini',
      GOOGLE_API_KEY: 'gemini',
      DEEPSEEK_API_KEY: '',
    })) {
      if (owner !== cli) delete env[name]
    }
    const child = spawn(cmd.file, [...cmd.args, ...args], {
      cwd: cwd || temp,
      stdio: 'pipe',
      shell: false,
      windowsHide: true,
      detached: !win,
      env,
    })
    const stop = () => stopTree(child)
    req.signal.addEventListener('abort', stop, { once: true })
    let stderr = ''
    let failure: unknown
    let version = ''
    const reader = cliReader(cli, req.emit)
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })
    lines.on('line', raw => {
      if (failure || req.signal.aborted) return
      try {
        if (probe) version ||= raw.slice(0, 120)
        else reader.line(raw)
      } catch (err) {
        failure = err
        stop()
      }
    })
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', chunk => {
      stderr = (stderr + chunk).slice(-1000)
    })
    child.stdin.on('error', () => {
      /* Process close reports failure if input is rejected. */
    })
    child.stdin.end(probe ? '' : req.system + '\n\n' + req.prompt)
    const code = await new Promise<number | null>((done, reject) => {
      child.once('error', () => reject(new ClientError(`${cli} 启动失败，请检查安装与权限。`)))
      child.once('close', done)
    }).finally(() => req.signal.removeEventListener('abort', stop))
    req.signal.throwIfAborted()
    if (failure) throw failure
    if (code !== 0 || reader.failure) {
      if (cli === 'gemini' && /not (?:running in a )?trusted|not a trusted/i.test(stderr)) {
        throw new ClientError('Gemini 暂未信任该项目。请先在目标目录运行 gemini，确认目录可信后再重试。')
      }
      throw new ClientError(
        `${cli} 调用失败：${reader.failure || safeDetail(stderr) || '请在终端检查登录状态。'}`,
      )
    }
    if (probe) {
      check(version, '没有读取到 CLI 版本。')
      req.emit(version)
    } else check(reader.sent, `${cli} 未返回文本，请检查 CLI 版本和登录状态。`)
    return reader.usage
  } finally {
    rmSync(temp, { recursive: true, force: true, maxRetries: 3 })
  }
}
