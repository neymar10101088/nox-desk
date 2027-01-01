// Only these seeded records are localizable. User conversations remain verbatim.
export const sample = [
  '@所有人 想给我们的待办应用加一个「专注模式」，第一版做哪些功能就够了？',
  '我会把入口放在任务旁边，**选好任务，一键进入专注。**\n\n- 默认专注 25 分钟，暂时不用设置时长\n- 屏幕上只留当前任务和倒计时，结束后轻提醒',
  '赞同 @Milo 的方案。计时逻辑可以完全放在本地，用时间戳记录结束时间，切到后台也不会丢失进度。',
  '用结束时间反推剩余时长就行，核心逻辑只需要两行：\n\n```ts\nconst endAt = Date.now() + 25 * 60 * 1000\nconst remainingMs = () => Math.max(0, endAt - Date.now())\n```',
  '再补一个边界情况：**用户提前结束怎么办？** 建议保留实际专注时长，让用户自己勾选任务完成。',
]
export const sampleBoard = [
  '## 专注模式 · 第一版',
  '',
  '任务列表里一键开始，专注期间只展示当前任务和倒计时。',
  '',
  '### 已达成共识',
  '- 默认 25 分钟，允许提前结束。',
  '- 本地保存截止时间，回到页面时校准。',
  '- 结束提醒提供静音选项。',
  '',
  '### 待办',
  '- [ ] Milo 整理开始和退出流程',
  '- [ ] Byte 验证后台恢复与刷新',
  '- [ ] Echo 补充异常场景测试',
].join('\n')
const english = [
  '@everyone I’d like to add a focus mode to our to-do app. What should we include in the first release?',
  'I’d put the start button beside each task. **Pick a task and start focusing with one click.**\n\n- Start with a fixed 25-minute session.\n- Show just the task and timer, with a gentle reminder at the end.',
  'I agree with @Milo. The timer can run locally. Store an end timestamp so switching tabs never loses progress.',
  'Calculate the time left from the end timestamp. It takes just two lines.\n\n```ts\nconst endAt = Date.now() + 25 * 60 * 1000\nconst remainingMs = () => Math.max(0, endAt - Date.now())\n```',
  'One more case. **What if the user stops early?** Keep their actual focus time and let them decide whether to mark the task complete.',
]
const englishBoard = [
  '## Focus mode · First release',
  '',
  'Start from a task in the list. While focusing, show just the task and countdown.',
  '',
  '### Decisions',
  '- Default to 25 minutes. Allow early exit.',
  '- Save the end timestamp locally and recalculate on return.',
  '- Let users mute the end reminder.',
  '',
  '### To do',
  '- [ ] Milo — Map the start and exit flows',
  '- [ ] Byte — Test backgrounding and refresh',
  '- [ ] Echo — Cover unexpected interruptions',
].join('\n')
export const starterMessage = (text: string) => english[sample.indexOf(text)] ?? text

export function starterBoard(text: string, en: boolean) {
  if (!en) return text
  const first = text.slice(0, sampleBoard.length)
  if (first.replaceAll('[x]', '[ ]') !== sampleBoard) return text
  const marks = first.match(/\[[ x]\]/g) || []
  return englishBoard.replaceAll('[ ]', () => marks.shift() || '[ ]') + text.slice(first.length)
}

// Preserve the original language when only a checkbox changes in the example.
export function sourceBoard(next: string, original: string, en: boolean) {
  if (!en || starterBoard(original, true) === original) return next
  const first = next.slice(0, englishBoard.length)
  if (first.replaceAll('[x]', '[ ]') !== englishBoard) return next
  const marks = first.match(/\[[ x]\]/g) || []
  return sampleBoard.replaceAll('[ ]', () => marks.shift() || '[ ]') + next.slice(first.length)
}
