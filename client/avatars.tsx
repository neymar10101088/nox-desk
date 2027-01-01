import type { CSSProperties } from 'react'
import claude from '@lobehub/icons-static-svg/icons/claude-color.svg'
import codex from '@lobehub/icons-static-svg/icons/codex-color.svg'
import deepseek from '@lobehub/icons-static-svg/icons/deepseek-color.svg'
import gemini from '@lobehub/icons-static-svg/icons/gemini-color.svg'
import openai from '@lobehub/icons-static-svg/icons/openai.svg'
import { Boxes } from 'lucide-react'
import { displayModel, type Bot, type Engine, type Face } from '../shared/model.ts'

// Tiny original sprites. Each cell is a single pixel at the native 20×20 size.
const sprites: Record<Face, string[]> = {
  cat: [
    '..kkk........kkk..',
    '..kookk....kkook..',
    '..koopkkkkkkpook..',
    '..kopoooooooopok..',
    '.kkooooossoooookk.',
    '.kooooossssoooook.',
    'kwoooooooooooooowk',
    'kwoookooooookooowk',
    'koowwkowwwwwkwwook',
    'koppwwwkwkwwwwppok',
    '.koowwwwkwwwwwoooK',
    '.kksoowwwwwwooskk.',
    '...kkkkkkkkkkkk...',
  ],
  robot: [
    '.......kkk......',
    '.......kwk......',
    '.......kkk......',
    '........k.......',
    '...kkkkkkkkkk...',
    '..kwwwoooooook..',
    '.kooooooooooosk.',
    '.kokkkkkkkkkksk.',
    'kkkddddddddddkkk',
    'kskdwwddddwwdksk',
    'kskdwwddddwwdksk',
    'kkkddddddddddkkk',
    '.kokkkkwwkkkksk.',
    '..kssssssssssk..',
    '...kkkkkkkkkk...',
  ],
  frog: [
    '...kkk......kkk...',
    '..kwwwk....kwwwk..',
    '.kowwkwkkkkwkwWok.',
    '.kowkkwoooowkkwok.',
    '.koowwoooooowwook.',
    'kooooooooooooooook',
    'koppookkkkkkooppok',
    'kooooooooooooooook',
    '.koowwwwwwwwwwook.',
    '.kkwwwwwwwwwwwwkk.',
    '...kkkkkkkkkkkk...',
  ],
  bunny: [
    '...kkk....kkk...',
    '..kwwwk..kwwwk..',
    '..kwpwk..kwpwk..',
    '..kwpwk..kwpwk..',
    '..kwpwkkkkwpwk..',
    '..kwwwwwwwwwwk..',
    '.kwwwwwwwwwwwwk.',
    '.kwwwwwwwwwwwwk.',
    'kwwwkwwwwwwkwwwk',
    'kwwwkwwwwwwkwwwk',
    'kwppwwwkkwwwppwk',
    'kwwwwwwwwwwwwwwk',
    '.koowwwwwwwwwok.',
    '..kkkooooookkk..',
    '.....kkkkkk.....',
  ],
  bear: [
    '..kkk......kkk..',
    '.kookkkkkkkkook.',
    'kosoowoooooosook',
    'ksoooooooooooosk',
    '.kooooooooooook.',
    '.kooooooooooook.',
    'kooookoooookoook',
    'kooookowwwokoook',
    'koppowwkkwwoppok',
    '.koowwwwwwwwoOk.',
    '..kssssssssssk..',
    '...kkkkkkkkkk...',
  ],
  alien: [
    '..kk........kk..',
    '....kk....kk....',
    '...kkkkkkkkkk...',
    '..kooooooooook..',
    '.kooooowwoooook.',
    'koookkoooookkook',
    'koookkoooookkook',
    'kkooooooooooookk',
    'k.koookkkkoook.k',
    'k.kkooooooookk.k',
    '....kkkkkkkk....',
    '...kk......kk...',
  ],
}
const drawings = Object.fromEntries(
  Object.entries(sprites).map(([face, rows]) => {
    const parts: Record<string, string> = {}
    const width = Math.max(...rows.map(r => r.length))
    rows.forEach((row, y) =>
      [...row.toLowerCase()].forEach((c, x) => {
        if (c !== '.')
          parts[c] =
            (parts[c] || '') +
            `M${x + Math.floor((20 - width) / 2)} ${y + Math.ceil((20 - rows.length) / 2)}h1v1h-1Z`
      }),
    )
    return [face, Object.entries(parts)]
  }),
)
export function Avatar({ bot, size = 40 }: { bot?: Pick<Bot, 'color' | 'face'>; size?: number }) {
  if (!bot)
    return (
      <img
        src="/portrait.png"
        alt=""
        width={size}
        height={size}
        className="avatar"
        style={{ borderRadius: Math.round(size * 0.3) }}
      />
    )
  const { face, color } = bot
  const map: Record<string, string> = {
    k: '#292534',
    d: '#41375e',
    o: color,
    p: '#f7878c',
    w: '#fff9ed',
    s: 'color-mix(in srgb, var(--face) 78%, #432342)',
    g: '#fff',
  }
  return (
    <span
      className="avatar"
      aria-hidden="true"
      style={
        { '--face': color, width: size, height: size, borderRadius: Math.round(size * 0.29) } as CSSProperties
      }
    >
      <svg viewBox="0 0 20 20" shapeRendering="crispEdges" width="100%" height="100%">
        {drawings[face]!.map(([k, d]) => (
          <path key={k} fill={map[k!]} d={d} />
        ))}
      </svg>
    </span>
  )
}
export function ModelIcon({
  engine,
  model = '',
  size = 15,
}: {
  engine: Engine
  model?: string
  size?: number
}) {
  if (engine === 'compatible') return <Boxes size={size} />
  const icon = {
    openai: /codex/i.test(model) ? codex : openai,
    codex,
    anthropic: claude,
    claude,
    deepseek,
    google: gemini,
    gemini,
  }[engine]
  return <img className={icon === openai ? 'openai-mark' : ''} src={icon} width={size} height={size} alt="" />
}
export function ModelTag({ engine, model }: { engine: Engine; model: string }) {
  return (
    <span title={model} className="model-tag">
      <ModelIcon engine={engine} model={model} size={13} />
      <span className="truncate">{displayModel(engine, model)}</span>
    </span>
  )
}
