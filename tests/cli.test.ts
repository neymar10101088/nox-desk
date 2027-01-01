import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { callCli, cliArgs, cliReader } from '../server/cli.ts'
import { cliNames, type Cli } from '../shared/model.ts'
import { fixture, scratch, waitFor } from './support.ts'
import { createServer } from 'node:http'
import type { Connection } from '../shared/model.ts'

test('三种 CLI 只展示助理文本，过滤工具参数、推理、用户输入并去重', () => {
  for (const cli of Object.keys(cliNames) as Cli[]) {
    const out: string[] = []
    const reader = cliReader(cli, s => out.push(s))
    const send = (event: unknown) => reader.line(JSON.stringify(event))
    reader.line('non JSON log')
    if (cli === 'codex') {
      send({ type: 'item.completed', item: { type: 'command_execution', text: 'hide' } })
      send({ type: 'item.completed', item: { type: 'agent_message', text: '文本' } })
      send({ type: 'turn.completed', usage: { input_tokens: 9, output_tokens: 2 } })
    } else if (cli === 'claude') {
      send({ type: 'stream_event', event: { delta: { type: 'thinking_delta', text: 'hide' } } })
      send({ type: 'stream_event', event: { delta: { type: 'text_delta', text: '文本' } } })
      send({ type: 'assistant', message: { content: [{ type: 'text', text: '文本' }] } })
      send({ type: 'result', result: '文本', usage: { input_tokens: 9, output_tokens: 2 } })
    } else {
      send({ type: 'message', role: 'user', content: 'hide' })
      send({ type: 'message', role: 'assistant', content: '文本' })
      send({ type: 'result', stats: { input_tokens: 9, output_tokens: 2 } })
    }
    assert.deepEqual(out, ['文本'])
    assert.deepEqual(reader.usage, { input: 9, output: 2 })
  }
})
test('是否授权决定 CLI 参数，不允许把模型名当成程序参数', t => {
  const temp = scratch()
  t.after(temp.clean)
  assert.ok(cliArgs('codex', '', 'none', temp.path).includes('read-only'))
  assert.ok(cliArgs('codex', '', 'read', temp.path).includes('read-only'))
  assert.ok(cliArgs('codex', '', 'write', temp.path).includes('workspace-write'))
  assert.ok(cliArgs('claude', '', 'none', temp.path).includes('dontAsk'))
  assert.ok(cliArgs('claude', '', 'read', temp.path).includes('Read,Glob,Grep'))
  assert.ok(cliArgs('claude', '', 'write', temp.path).includes('acceptEdits'))
  assert.ok(cliArgs('gemini', '', 'none', temp.path).includes('plan'))
  assert.match(readFileSync(join(temp.path, 'tools.toml'), 'utf8'), /deny/)
  assert.ok(cliArgs('gemini', '', 'read', temp.path).includes('plan'))
  assert.doesNotMatch(readFileSync(join(temp.path, 'tools.toml'), 'utf8'), /write_file/)
  assert.ok(cliArgs('gemini', '', 'write', temp.path).includes('auto_edit'))
  assert.match(readFileSync(join(temp.path, 'tools.toml'), 'utf8'), /write_file/)
  assert.throws(() => cliArgs('codex', '--bad', 'write', temp.path))
})

function fakeCli(path: string, key: Cli) {
  const pkg = { codex: '@openai/codex', gemini: '@google/gemini-cli', claude: '@anthropic-ai/claude-code' }
  const script = `#!${process.execPath.replaceAll('\\', '/')}
const fs = require('node:fs')
const cli = '${key}'
if(process.argv.includes('--version')) {console.log(cli+'-test'); process.exit(0)}
const input=fs.readFileSync(0,'utf8')
if(input.includes('pause')) {
  fs.writeFileSync('process.pid',String(process.pid))
  setInterval(()=>{},1000)
} else {
  const write = process.argv.some(x=>['workspace-write','acceptEdits','auto_edit'].includes(x))
  if (write) fs.writeFileSync('agent-'+cli+'.md',input)
  const reply=JSON.stringify({input,args:process.argv.slice(2),cwd:process.cwd(),write})
  const frames={
    codex:{type:'item.completed',item:{type:'agent_message',text:reply}},
    claude:{type:'result',result:reply},
    gemini:{type:'message',role:'assistant',content:reply}
  }
  console.log(JSON.stringify(frames[cli]))
}
`
  if (process.platform === 'win32') {
    const root = join(path, 'node_modules', pkg[key])
    mkdirSync(root, { recursive: true })
    writeFileSync(join(root, 'package.json'), JSON.stringify({ bin: { [key]: 'cli.cjs' } }))
    writeFileSync(join(root, 'cli.cjs'), script)
  } else writeFileSync(join(path, key), script, { mode: 0o755 })
}
test('通过真实子进程和标准输入接入三种本地替身，验证 cwd 隔离、写文件及打断', async t => {
  const dir = scratch()
  const oldPath = process.env.PATH
  const work = join(dir.path, '项目 目录')
  mkdirSync(work)
  process.env.PATH = dir.path
  t.after(() => {
    process.env.PATH = oldPath
    dir.clean()
  })
  for (const cli of Object.keys(cliNames) as Cli[]) {
    fakeCli(dir.path, cli)
    let output = ''
    const req = {
      model: 'test-1',
      system: '系统提示',
      prompt: '原样传递中文 " & %PATH% | $HOME',
      signal: AbortSignal.timeout(15_000),
      emit: (s: string) => {
        output += s
      },
    }
    await callCli(cli, req, undefined, true)
    assert.equal(output, cli + '-test')
    output = ''
    await callCli(cli, req)
    const isolated = JSON.parse(output)
    assert.ok(isolated.cwd !== work && !existsSync(isolated.cwd))
    assert.ok(!isolated.write)
    assert.equal(isolated.input, req.system + '\n\n' + req.prompt)
    assert.ok(!JSON.stringify(isolated.args).includes(req.prompt))
    output = ''
    await callCli(cli, req, work)
    assert.equal(JSON.parse(output).cwd, work)
    assert.equal(readFileSync(join(work, 'agent-' + cli + '.md'), 'utf8'), req.system + '\n\n' + req.prompt)
  }
  const controller = new AbortController()
  const pidPath = join(work, 'process.pid')
  const task = callCli(
    'codex',
    { model: '', system: '', prompt: 'pause', signal: controller.signal, emit: () => {} },
    work,
  )
  await waitFor(() => existsSync(pidPath), Boolean)
  const pid = Number(readFileSync(pidPath, 'utf8'))
  controller.abort()
  await assert.rejects(task, { name: 'AbortError' })
  assert.throws(() => process.kill(pid, 0))
})
test('同一房间 API 规划 → CLI 写入已授权目录 → API 只读复核，工作台核对版本', async t => {
  const f = await fixture()
  const oldPath = process.env.PATH
  const project = join(f.temp.path, '项目')
  mkdirSync(project)
  const file = join(project, 'agent-codex.md')
  writeFileSync(file, '旧文件')
  fakeCli(f.temp.path, 'codex')
  process.env.PATH = f.temp.path
  t.after(async () => {
    process.env.PATH = oldPath
    await f.dispose()
  })
  const payloads: string[] = []
  const upstream = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk.toString()
    payloads.push(body)
    const content =
      payloads.length === 1
        ? '任务说明：以最小改动修复输入问题。'
        : '已检查本次增量。\n<review>APPROVE</review>\n<board>本地文件已更新</board>'
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content } }] }))
  })
  await new Promise<void>(ok => upstream.listen(0, '127.0.0.1', ok))
  t.after(() => upstream.close())
  const address = upstream.address()
  assert.ok(address && typeof address === 'object')
  const c = await f.request<Connection>('connections', 'POST', {
    name: '规划与复核',
    model: 'local-api',
    baseUrl: 'http://127.0.0.1:' + address.port + '/v1',
  })
  const state = await f.state()
  await f.request('cli', 'PUT', { enabled: true })
  for (const id of ['milo', 'byte'])
    await f.request('bots/' + id, 'PUT', {
      ...state.bots.find(b => b.id === id),
      connectionId: id === 'milo' ? c.id : 'codex',
    })
  await f.request('rooms/review', 'PATCH', { mode: 'relay', members: ['milo', 'byte'] })
  await f.request('rooms/review/workspace', 'PUT', {
    enabled: true,
    path: project,
    files: ['agent-codex.md'],
  })
  await f.request('rooms/review/send', 'POST', { text: '请接力修复输入' })
  await waitFor(f.state, s => s.runs.length === 0)
  const rows = await f.messages('review')
  assert.equal(rows.length, 4)
  assert.equal(payloads.length, 2)
  assert.equal(rows[2]?.speaker?.engine, 'codex')
  assert.match(readFileSync(file, 'utf8'), /以最小改动修复输入问题/)
  assert.match(payloads[1]!, /差异节选/)
  assert.deepEqual(rows[2]?.relay?.changes, [{ path: 'agent-codex.md', action: '修改' }])
  assert.equal(rows[3]?.relay?.decision, 'pass')
  const verify = () => f.request('rooms/review/verify', 'POST')
  assert.deepEqual(await verify(), { checked: true, valid: true })
  writeFileSync(file, '人工编辑')
  assert.deepEqual(await verify(), { checked: true, valid: false })
  assert.equal((await f.messages('review'))[3]?.relay?.decision, 'stale')
})
