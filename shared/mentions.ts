import type { Bot } from './model.ts'

// Longest name first, with no matches inside code, email addresses or longer identifiers.
export function mentions(text: string, members: Bot[]) {
  const names = ['所有人', 'everyone', ...members.map(b => b.name)].sort((a, b) => b.length - a.length)
  const escaped = names.map(name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
  const re = new RegExp('(?<![a-zA-Z0-9_@])[@＠](' + escaped + ')(?![a-zA-Z0-9_-])', 'giu')
  const clean = text.replace(/```[\s\S]*?(?:```|$)|`[^`\n]*`|\\[@＠]/g, t => ' '.repeat(t.length))
  return [...clean.matchAll(re)].map(m => ({
    index: m.index,
    length: m[0].length,
    targets:
      m[1] === '所有人' || m[1]!.toLowerCase() === 'everyone'
        ? members
        : members.filter(b => b.name.toLowerCase() === m[1]!.toLowerCase()),
  }))
}
export function namedBots(text: string, members: Bot[]) {
  return [...new Set(mentions(text, members).flatMap(match => match.targets))]
}
