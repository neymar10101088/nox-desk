import { lstatSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, parse, relative, resolve, sep } from 'node:path'
import { limits, type Workspace } from '../shared/model.ts'
import { check, ClientError } from './errors.ts'

const excluded =
  /^(?:\.|node_modules$|dist$|build$|coverage$|target$|vendor$|out$|__pycache__$)|(?:secret|password|credentials?|private[_-]?key|id_rsa|^\.?env\b|\.pem$|\.key$)/i
const textFile =
  /\.(?:mdx?|txt|rst|log|[cm]?[jt]sx?|py|go|java|vue|svelte|css|scss|less|html?|sql|jsonc?|toml|ya?ml|rs|sh|ps1|c|h|cpp|hpp|cs|rb|swift|kt|php|xml|dart|lua|csv)$/i
export function inside(root: string, path: string) {
  const offset = relative(root, path)
  return !isAbsolute(offset) && offset !== '..' && !offset.startsWith('..' + sep)
}

export class Files {
  private dataDir: string
  constructor(dir: string) {
    this.dataDir = realpathSync(dir)
  }
  validate(path: string) {
    check(isAbsolute(path) && !path.includes('\0') && !/^[/\\]{2}/.test(path), '请填写本机的绝对目录路径。')
    let root: string
    try {
      root = realpathSync(path)
      check(statSync(root).isDirectory(), '请选择一个文件夹。')
    } catch {
      throw new ClientError('无法访问此目录，请检查路径及权限。')
    }
    check(root !== parse(root).root && root !== homedir(), '请单独指定项目子目录，避免共享整个磁盘或主目录。')
    check(
      !inside(root, this.dataDir) && !inside(this.dataDir, root),
      '请勿共享黑喵工作台的数据目录或其父目录。',
    )
    return root
  }
  root(ws: Workspace) {
    check(ws.enabled && ws.path, '请先开启本群工作目录读写权限。', 403)
    const root = this.validate(ws.path)
    check(root === ws.path, '目录指向已变化，请重新授权。', 403)
    return root
  }
  list(ws: Workspace) {
    const root = this.root(ws)
    const files: string[] = []
    const dirs = ['']
    let seen = 0
    while (dirs.length && files.length < 600 && seen < 3000) {
      const dir = dirs.shift()!
      const absolute = join(root, dir)
      try {
        if (realpathSync(absolute) !== absolute) continue
        for (const entry of readdirSync(absolute, { withFileTypes: true })) {
          if (++seen > 3000 || files.length >= 600) break
          if (excluded.test(entry.name) || entry.isSymbolicLink()) continue
          const path = (dir ? dir + '/' : '') + entry.name
          if (entry.isDirectory() && path.split('/').length < 8) dirs.push(path)
          else if (entry.isFile() && textFile.test(entry.name)) {
            const stat = statSync(join(root, path))
            if (stat.size <= limits.fileSize && stat.nlink === 1) files.push(path)
          }
        }
      } catch {
        /* Skip unreadable directories. */
      }
    }
    return { files, truncated: dirs.length > 0 || seen >= 3000 || files.length >= 600 }
  }
  text(root: string, path: string) {
    const parts = path.split('/')
    check(
      textFile.test(path) && parts.every(s => s && !excluded.test(s) && !/[:\\\0]/.test(s)),
      '文件名不受支持。',
    )
    const target = resolve(root, path)
    try {
      const stat = lstatSync(target)
      check(
        inside(root, target) && realpathSync(target) === target && stat.isFile() && stat.nlink === 1,
        '不能共享链接或目录外文件。',
      )
      check(stat.size <= limits.fileSize, '单个文件最多 48 KB。')
      const bytes = readFileSync(target)
      check(bytes.length <= limits.fileSize && !bytes.includes(0), '请选择 48 KB 以内的纯文本文件。')
      return bytes
    } catch (err) {
      if (err instanceof ClientError) throw err
      throw new ClientError(`共享文件「${path}」不可读，请重新选择。`)
    }
  }
  read(ws: Workspace) {
    if (!ws.enabled || !ws.files.length) return ''
    const root = this.root(ws)
    let total = 0
    check(ws.files.length <= limits.files, '选择的文件过多。')
    return ws.files
      .map(path => {
        const bytes = this.text(root, path)
        total += bytes.length
        check(total <= limits.fileTotal, '文件过大，单个最多 48 KB，合计最多 96 KB。')
        return JSON.stringify({ path, text: bytes.toString('utf8') })
      })
      .join('\n')
  }
}
