import { useLanguage } from './i18n.ts'
import { Check, Copy } from 'lucide-react'
import { Children, isValidElement, memo, useState, type ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { Bot } from '../shared/model.ts'
import { mentions } from '../shared/mentions.ts'

const plugins = [remarkGfm]
const aliases: Record<string, string> = {
  ts: 'TypeScript',
  tsx: 'TSX',
  js: 'JavaScript',
  jsx: 'JSX',
  py: 'Python',
  sh: 'Shell',
  css: 'CSS',
  html: 'HTML',
  sql: 'SQL',
  json: 'JSON',
  md: 'Markdown',
  typescript: 'TypeScript',
  javascript: 'JavaScript',
}
function syntax(code: string, lang: string) {
  if (!/^(tsx?|jsx?|typescript|javascript|py|python|go|rust|json|java|bash|sh|css|sql)$/i.test(lang))
    return code
  const token =
    /(\/\/[^\n]*|#[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`[^`]*`|\b(?:const|let|var|if|as|for|in|function|type|interface|class|return|else|new|import|from|export|async|await|def|void|true|false|null|undefined|try|catch|while|of|break|continue)\b|\b\d+(?:\.\d+)?\b|\b[a-zA-Z_$]\w*(?=\()|\b(?:Date|Math|Promise|Array|String|Number|Object|JSON)\b)/g
  return code.split(token).map((v, i) => {
    if (!(i % 2)) return v
    const kind = /^(?:\/\/|#)/.test(v)
      ? 'comment'
      : /^["'`]/.test(v)
        ? 'string'
        : /^\d/.test(v)
          ? 'number'
          : /^(?:Date|Math|Promise|Array|String|Number|Object|JSON)$/.test(v)
            ? 'object'
            : /^(const|let|var|if|as|for|in|function|type|interface|class|return|else|new|import|from|export|async|await|def|void|true|false|null|undefined|try|catch|while|of|break|continue)$/.test(
                  v,
                )
              ? 'keyword'
              : 'function'
    return (
      <span key={i} className={'code-' + kind}>
        {v}
      </span>
    )
  })
}
function CodeBlock({ children }: { children?: ReactNode }) {
  const { t } = useLanguage()

  const [copied, setCopied] = useState(false)
  const [failure, setFailure] = useState(false)
  const child = Children.toArray(children)[0]
  if (!isValidElement<{ className?: string; children?: ReactNode }>(child)) return <pre>{children}</pre>
  const lang = child.props.className?.match(/language-([^ ]+)/)?.[1] || ''
  const code = String(child.props.children || '').replace(/\n$/, '')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      setTimeout(() => setCopied(false), 1400)
    } catch {
      setFailure(true)
      setTimeout(() => setFailure(false), 2000)
    }
  }
  return (
    <div className="code-block">
      <div className="code-bar">
        <span>{aliases[lang] || lang || t('代码')}</span>
        <button title={t('复制代码')} aria-label={t('复制代码')} onClick={copy}>
          {copied ? <Check size={14} /> : <Copy size={14} />}{' '}
          {copied ? t('已复制') : failure ? t('请手动复制') : t('复制')}
        </button>
      </div>
      <pre>
        <code>{syntax(code, lang)}</code>
      </pre>
    </div>
  )
}

function highlight(children: ReactNode, bots?: Bot[]) {
  if (!bots) return children
  return Children.map(children, part => {
    if (typeof part !== 'string' || !/[@＠]/.test(part)) return part
    const elements: ReactNode[] = []
    let i = 0
    for (const match of mentions(part, bots)) {
      elements.push(part.slice(i, match.index))
      i = match.index + match.length
      elements.push(
        <span className="mention" key={i}>
          {part.slice(match.index, i)}
        </span>,
      )
    }
    return [...elements, part.slice(i)]
  })
}

export const Markdown = memo(
  function Markdown({
    text,
    members,
    onTask,
  }: {
    text: string
    members?: Bot[]
    onTask?: (next: string) => void
  }) {
    const { t } = useLanguage()

    return (
      <div className="markdown">
        <ReactMarkdown
          remarkPlugins={plugins}
          skipHtml
          components={{
            pre: CodeBlock,
            img: ({ alt }) => <span>{alt && t('[图片：') + alt + ']'}</span>,
            a: ({ href, children }) =>
              href && /^https?:\/\//i.test(href) ? (
                <a href={href} target="_blank" rel="noreferrer noopener">
                  {children}
                </a>
              ) : (
                <>{children}</>
              ),
            p: ({ children }) => <p>{highlight(children, members)}</p>,
            li: ({ children, className, node }) => {
              const start = node?.position?.start.offset
              if (onTask && start !== undefined && className?.includes('task-list-item')) {
                const match = text.slice(start).match(/^(?:[-+*]|\d+[.)])\s+\[([xX ])\]/)
                if (match) {
                  const index = start + match[0].length - 2
                  const checked = match[1] !== ' '
                  const next = text.slice(0, index) + (checked ? ' ' : 'x') + text.slice(index + 1)
                  return (
                    <li className={className + ' editable-task'}>
                      <button
                        role="checkbox"
                        type="button"
                        aria-label={text
                          .slice(index + 2)
                          .split('\n')[0]
                          ?.trim()}
                        aria-checked={checked}
                        className={'checkbox' + (checked ? ' checked' : '')}
                        onClick={() => onTask(next)}
                      >
                        {checked && <Check size={13} />}
                      </button>
                      {children}
                    </li>
                  )
                }
              }
              return <li className={className}>{highlight(children, members)}</li>
            },
            table: ({ children }) => (
              <div className="md-table">
                <table>{children}</table>
              </div>
            ),
          }}
        >
          {text}
        </ReactMarkdown>
      </div>
    )
  },
  (a, b) =>
    a.text === b.text &&
    a.onTask === b.onTask &&
    a.members?.length === b.members?.length &&
    !a.members?.some((m, i) => m.name !== b.members?.[i]?.name),
)
