export const nativeApis = {
  openai: {
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-5.4-mini',
    env: 'OPENAI_API_KEY',
  },
  anthropic: {
    name: 'Anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    model: 'claude-sonnet-5-6',
    env: 'ANTHROPIC_API_KEY',
  },
  deepseek: {
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-flash',
    env: 'DEEPSEEK_API_KEY',
  },
  google: {
    name: 'Google',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    model: 'gemini-3.8-flash',
    env: 'GEMINI_API_KEY',
  },
} as const
export const cliNames = { codex: 'Codex', claude: 'Claude Code', gemini: 'Gemini CLI' } as const
export const modes = { free: '自由点名', round: '圆桌讨论', relay: '接力审核' } as const
export const stages = { plan: '规划', work: '执行', review: '复审', solo: '自检' } as const
export const decisions = { pass: '通过', changes: '需修改', unknown: '待核实', stale: '版本已变更' } as const
export type Stage = keyof typeof stages
export type Decision = keyof typeof decisions
export type RelayRecord = {
  taskId: number
  revision: number
  english?: boolean
  stage: Stage
  previousId?: number
  decision?: Decision
  version?: string
  scope?: 'shared' | 'project'
  limited?: boolean
  changes?: { path: string; action: '新增' | '修改' | '删除' }[]
  count?: number
}
export const faces = ['cat', 'robot', 'frog', 'bunny', 'bear', 'alien'] as const
export const palette = [
  '#FFAF68',
  '#A89AFF',
  '#5ACFAD',
  '#F593B2',
  '#78B7FD',
  '#E9C65A',
  '#A6C879',
  '#B0BACD',
]
export type Mode = keyof typeof modes
export type Face = (typeof faces)[number]
export type Cli = keyof typeof cliNames
export type Provider = keyof typeof nativeApis | 'compatible'
export type Engine = Provider | Cli
export type Connection = {
  id: string
  provider: Provider
  name: string
  baseUrl: string
  model: string
  configured: boolean
  keySource: 'local' | 'env' | 'none'
}
export type Bot = {
  id: string
  name: string
  role: string
  color: string
  face: Face
  prompt: string
  connectionId: string
  model: string
}
export type Workspace = { path: string; enabled: boolean; files: string[] }
export type Room = {
  id: string
  name: string
  members: string[]
  mode: Mode
  rounds: number
  maxHops: number
  reviewBack: boolean
  demo: boolean
  board: string
  boardVersion: number
  workspace: Workspace
}
export type Speaker = Pick<Bot, 'id' | 'name' | 'color' | 'face'> & { engine: Engine; model: string }
export type Usage = { engine: Engine; model: string; input: number; output: number; demo: boolean }
export type Message = {
  id: number
  roomId: string
  kind: 'user' | 'bot' | 'divider'
  speaker: Speaker | null
  text: string
  createdAt: number
  status: 'done' | 'streaming' | 'stopped' | 'error'
  error?: string
  demo: boolean
  sample?: boolean
  round?: number
  relay?: RelayRecord
}
export type Activity = {
  roomId: string
  botId: string
  position: number
  total: number
  round: number
  mode: Mode
  pending?: Usage
  stage?: Stage
}
export type State = {
  rooms: Room[]
  bots: Bot[]
  connections: Connection[]
  cliEnabled: boolean
  runs: Activity[]
  usage: Record<string, Usage[]>
}
export type StreamEvent =
  | { type: 'sync' }
  | { type: 'message'; message: Message }
  | { type: 'delta'; roomId: string; id: number; text: string; offset: number; pending: Usage }
  | { type: 'activity'; roomId: string; run?: Activity }
  | { type: 'usage'; roomId: string; usage: Usage[] }
  | { type: 'room'; room: Room }
  | { type: 'removed'; roomId: string; id?: number }
  | { type: 'notice'; roomId: string; text: string }
export const limits = {
  message: 32_000,
  board: 96_000,
  files: 8,
  fileSize: 48_000,
  fileTotal: 96_000,
  members: 12,
}
export const presets = [
  {
    name: 'Milo',
    role: '产品经理',
    face: 'cat',
    color: '#FFAF68',
    connectionId: 'anthropic',
    prompt:
      '你是注重真实用户体验的产品经理。先找出用户要解决的具体问题，再给出最小可验证方案、优先级和验收指标。指出本次明确不做什么，必要时向工程同伴确认可行性。',
  },
  {
    name: 'Atlas',
    role: '架构师',
    face: 'robot',
    color: '#A89AFF',
    connectionId: 'deepseek',
    prompt:
      '你是主张简单设计的架构师。结合团队前面的讨论，说明数据流、模块边界、取舍和失败恢复策略。优先复用现有能力，避免过早抽象。给出一个能直接开工的方案。',
  },
  {
    name: 'Byte',
    role: '写码主力',
    face: 'frog',
    color: '#5ACFAD',
    connectionId: 'openai',
    prompt:
      '你是负责交付的资深工程师。基于群里已确认的方案，给出可运行的最小改动和验证步骤。有工作目录授权且任务要求时，可以直接修改文件。清楚区分已执行、已测试和建议执行的内容。',
  },
  {
    name: 'Echo',
    role: '挑刺审稿官',
    face: 'bunny',
    color: '#F593B2',
    connectionId: 'google',
    prompt:
      '你是严谨友善的挑刺审稿官。从反例、异常路径、可维护性和使用者视角复核前面的方案。问题按影响排序，附复现方法和具体修复建议。最后给出通过或需改进的结论。',
  },
] satisfies Omit<Bot, 'id' | 'model'>[]

export const isCli = (id: string): id is Cli => Object.hasOwn(cliNames, id)
export function displayModel(engine: Engine, model: string) {
  switch (engine) {
    case 'anthropic':
    case 'claude':
      return 'Claude'
    case 'google':
    case 'gemini':
      return 'Gemini'
    case 'openai':
      return /codex/i.test(model) ? 'Codex' : 'GPT'
    case 'codex':
      return 'Codex'
    case 'deepseek':
      return 'DeepSeek'
    default:
      return model.split('/').pop() || '自定义'
  }
}
export function speakerFor(bot: Bot, connections: Pick<Connection, 'id' | 'provider' | 'model'>[]): Speaker {
  const conn = connections.find(c => c.id === bot.connectionId)
  return {
    id: bot.id,
    name: bot.name,
    color: bot.color,
    face: bot.face,
    engine: isCli(bot.connectionId) ? bot.connectionId : (conn?.provider ?? 'compatible'),
    model: bot.model || conn?.model || bot.connectionId,
  }
}
export function roomMembers(room: Room, bots: Bot[]) {
  return room.members.map(id => bots.find(b => b.id === id)).filter((b): b is Bot => !!b)
}
export function tally(rows: Usage[]) {
  return rows.reduce((sum, row) => sum + row.input + row.output, 0)
}
export function relayPlan(members: Bot[], reviewBack = true): { bot: Bot; stage: Stage }[] {
  if (members.length <= 1) return members.map(bot => ({ bot, stage: 'solo' }))
  const order = members.length === 2 && reviewBack ? [...members, members[0]!] : members
  return order.map((bot, i) => ({
    bot,
    stage: i === order.length - 1 ? 'review' : i === 0 && order.length > 2 ? 'plan' : 'work',
  }))
}
