import { sample, sampleBoard } from '../shared/examples.ts'
import { nativeApis, presets, speakerFor, type Bot, type Room } from '../shared/model.ts'

export const initialBots: Bot[] = presets.map(p => ({ ...p, id: p.name.toLowerCase(), model: '' }))
export function blankRoom(id: string, name: string, members: string[]): Room {
  return {
    id,
    name,
    members,
    mode: 'free',
    maxHops: 3,
    rounds: 1,
    reviewBack: true,
    demo: false,
    workspace: { path: '', enabled: false, files: [] },
    board: '',
    boardVersion: 0,
  }
}
export function initialData() {
  const room = blankRoom(
    'brainstorm',
    '产品脑暴群',
    initialBots.map(b => b.id),
  )
  room.demo = true
  room.board = sampleBoard
  const rooms = [
    room,
    blankRoom('review', '代码评审群', ['byte', 'atlas', 'echo']),
    blankRoom('design', '设计灵感库', ['milo', 'echo']),
  ]
  const connections = Object.entries(nativeApis).map(([id, c]) => ({
    ...c,
    id,
    provider: id as keyof typeof nativeApis,
  }))
  const messages = sample.map((text, i) => ({
    roomId: room.id,
    kind: i ? ('bot' as const) : ('user' as const),
    text,
    speaker: i ? speakerFor(initialBots[i - 1]!, connections) : null,
    status: 'done' as const,
    createdAt: Date.now() - (5 - i) * 60_000,
    demo: true,
    sample: true,
  }))
  return { rooms, messages }
}
