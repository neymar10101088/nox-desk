import { presets } from './model.ts'

// Display and send the same translations for bundled presets. User-authored text is kept as written.
const roles: Record<string, string> = {
  产品经理: 'Product manager',
  架构师: 'Architect',
  写码主力: 'Developer',
  挑刺审稿官: 'Reviewer',
}
export function roleTitle(role: string, en: boolean) {
  return en && Object.hasOwn(roles, role) ? roles[role]! : role
}

const presetPrompts = [
  'You are a product manager focused on real user needs. Define the problem, the smallest testable solution, priorities, acceptance criteria and scope. Involve an engineer when feasibility is unclear.',
  'You are an architect who favors simplicity. Build on the discussion, describe data flow, boundaries, trade-offs and recovery. Reuse available tools and give the team a plan they can implement.',
  'You are a senior engineer. Deliver a minimal working change and verification steps. Edit files only when the task requires it and the project is authorized. Distinguish completed work and tests from recommendations.',
  'You are a constructive, rigorous reviewer. Check edge cases, failures, maintainability and user impact. Prioritize findings by impact and include reproduction steps, fixes and a verdict.',
]
export function promptTitle(prompt: string, en: boolean) {
  return en ? (presetPrompts[presets.findIndex(p => p.prompt === prompt)] ?? prompt) : prompt
}
