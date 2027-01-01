import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync, existsSync, chmodSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  nativeApis,
  type Bot,
  type Connection,
  type Message,
  type Room,
  type Usage,
} from '../shared/model.ts'
import { initialBots, initialData } from './seed.ts'

export type SavedConnection = Omit<Connection, 'configured' | 'keySource'> & { sealed?: string }
export type ApiConnection = Omit<SavedConnection, 'sealed'> & { apiKey: string }

function parse<T>(row: unknown): T {
  return JSON.parse((row as { body: string }).body) as T
}
function messageRow(row: unknown): Message {
  return { ...parse<Message>(row), id: (row as { id: number }).id }
}
export function estimate(text: string) {
  let units = 0
  for (const ch of text) units += ch.charCodeAt(0) > 255 ? 1 : 0.28
  return Math.ceil(units)
}

export class StoreBusy extends Error {
  constructor() {
    super('数据目录已被占用。请使用已打开的黑喵工作台，或为新实例指定独立的 LITESQUAD_DATA_DIR。')
  }
}

export class Store {
  db: DatabaseSync
  private key: Buffer

  constructor(directory: string) {
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    const keyFile = join(directory, 'local.key')
    if (!existsSync(keyFile)) writeFileSync(keyFile, randomBytes(32), { mode: 0o600, flag: 'wx' })
    this.key = readFileSync(keyFile)
    if (this.key.length !== 32) throw new Error('本地密钥文件损坏，请从备份恢复 local.key。')
    const file = join(directory, 'litesquad.sqlite')
    this.db = new DatabaseSync(file)
    try {
      if (process.platform !== 'win32') chmodSync(file, 0o600)
      this.initialize()
    } catch (error) {
      this.db.close()
      const code = (error as { errcode?: number }).errcode
      if (code === 5 || code === 6) throw new StoreBusy()
      throw error
    }
  }

  private initialize() {
    // Lock before recovery so that a second launcher cannot interrupt a live conversation.
    this.db.exec(`
      PRAGMA locking_mode = EXCLUSIVE;
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 3000;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS settings (id TEXT PRIMARY KEY, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS bots (id TEXT PRIMARY KEY, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS rooms (id TEXT PRIMARY KEY, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS connections (id TEXT PRIMARY KEY, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        room TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
        body TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS room_history ON messages(room, id);
      CREATE TABLE IF NOT EXISTS usage (
        room TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
        engine TEXT NOT NULL, model TEXT NOT NULL, demo INTEGER NOT NULL,
        input INTEGER NOT NULL, output INTEGER NOT NULL,
        PRIMARY KEY(room, engine, model, demo)
      );
    `)
    if (!this.get('settings', 'initialized')) this.seed()
    // A cancelled server process must not leave rooms permanently busy.
    this.db.exec(`UPDATE messages SET body=json_set(body,'$.status','stopped')
      WHERE json_extract(body,'$.status')='streaming'`)
  }

  transaction<T>(fn: () => T) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  private seed() {
    this.transaction(() => {
      for (const [id, c] of Object.entries(nativeApis)) {
        this.put('connections', id, { id, name: c.name, provider: id, baseUrl: c.baseUrl, model: c.model })
      }
      for (const bot of initialBots) this.put('bots', bot.id, bot)
      const { rooms, messages } = initialData()
      for (const room of rooms) this.put('rooms', room.id, room)
      let history = ''
      for (const msg of messages) {
        this.add(msg)
        if (msg.speaker) {
          this.charge(msg.roomId, {
            engine: msg.speaker.engine,
            model: msg.speaker.model,
            demo: true,
            input: estimate(history),
            output: estimate(msg.text),
          })
        }
        history += msg.text + '\n'
      }
      this.put('settings', 'initialized', true)
    })
  }

  get<T>(table: Table, id: string): T | undefined {
    const row = this.db.prepare(`SELECT body FROM ${table} WHERE id=?`).get(id)
    return row && parse<T>(row)
  }
  put(table: Table, id: string, value: unknown) {
    this.db
      .prepare(`INSERT INTO ${table}(id,body) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body`)
      .run(id, JSON.stringify(value))
  }
  remove(table: Table, id: string) {
    this.db.prepare(`DELETE FROM ${table} WHERE id=?`).run(id)
  }
  private all<T>(table: Table) {
    return this.db
      .prepare(`SELECT body FROM ${table} ORDER BY rowid`)
      .all()
      .map(parse<T>)
  }
  get rooms() {
    return this.all<Room>('rooms')
  }
  get bots() {
    return this.all<Bot>('bots')
  }
  get cliEnabled() {
    return !!this.get('settings', 'cliEnabled')
  }
  get connections() {
    return this.all<SavedConnection>('connections').map(c => this.publicConnection(c))
  }
  publicConnection({ sealed, ...c }: SavedConnection): Connection {
    const env = c.provider !== 'compatible' && process.env[nativeApis[c.provider].env]?.trim()
    return {
      ...c,
      keySource: sealed ? 'local' : env ? 'env' : 'none',
      configured: !!(sealed || env || c.provider === 'compatible'),
    }
  }

  // Bind the encrypted key to its destination. Never return either value to the UI.
  seal(c: SavedConnection, apiKey: string) {
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', this.key, iv)
    cipher.setAAD(Buffer.from(c.id + ' ' + c.baseUrl))
    const data = Buffer.concat([cipher.update(apiKey, 'utf8'), cipher.final()])
    return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64')
  }
  resolve({ sealed, ...c }: SavedConnection): ApiConnection {
    let apiKey = c.provider === 'compatible' ? '' : process.env[nativeApis[c.provider].env]?.trim() || ''
    if (sealed) {
      const bytes = Buffer.from(sealed, 'base64')
      const decipher = createDecipheriv('aes-256-gcm', this.key, bytes.subarray(0, 12))
      decipher.setAAD(Buffer.from(c.id + ' ' + c.baseUrl))
      decipher.setAuthTag(bytes.subarray(12, 28))
      apiKey = Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString()
    }
    return { ...c, apiKey }
  }

  add(data: Omit<Message, 'id'>): Message {
    const { lastInsertRowid } = this.db
      .prepare('INSERT INTO messages(room,body) VALUES (?,?)')
      .run(data.roomId, JSON.stringify(data))
    return { ...data, id: Number(lastInsertRowid) }
  }
  save({ id, ...msg }: Message) {
    this.db
      .prepare('UPDATE messages SET body=? WHERE id=? AND room=?')
      .run(JSON.stringify(msg), id, msg.roomId)
  }
  message(room: string, id: number) {
    const row = this.db.prepare('SELECT * FROM messages WHERE room=? AND id=?').get(room, id)
    return row && messageRow(row)
  }
  review(room: string, taskId: number) {
    const row = this.db
      .prepare(
        `SELECT id,body FROM messages WHERE room=? AND id>? AND
      json_extract(body,'$.relay.taskId')=? AND json_extract(body,'$.relay.stage')='review'
      ORDER BY id DESC LIMIT 1`,
      )
      .get(room, taskId, taskId)
    return row && messageRow(row)
  }
  messages(room: string, before = Number.MAX_SAFE_INTEGER, count = 100) {
    return this.db
      .prepare('SELECT id,body FROM messages WHERE room=? AND id<? ORDER BY id DESC LIMIT ?')
      .all(room, before, count)
      .reverse()
      .map(messageRow)
  }
  context(room: string, before?: number) {
    const rows = this.messages(room, before, 120)
    const lastBreak = rows.findLastIndex(m => m.kind === 'divider')
    return rows.slice(lastBreak + 1).filter(m => m.status === 'done' && m.text)
  }
  clear(room: string, id?: number) {
    if (id) this.db.prepare('DELETE FROM messages WHERE room=? AND id=?').run(room, id)
    else
      this.transaction(() => {
        this.db.prepare('DELETE FROM messages WHERE room=?').run(room)
        this.db.prepare('DELETE FROM usage WHERE room=?').run(room)
      })
  }
  charge(room: string, row: Usage) {
    this.db
      .prepare(
        `INSERT INTO usage(room,engine,model,demo,input,output) VALUES(?,?,?,?,?,?)
      ON CONFLICT(room,engine,model,demo) DO UPDATE SET input=input+excluded.input, output=output+excluded.output`,
      )
      .run(room, row.engine, row.model, Number(row.demo), row.input, row.output)
  }
  usage(room: string): Usage[] {
    return this.db
      .prepare('SELECT engine,model,demo,input,output FROM usage WHERE room=? ORDER BY rowid')
      .all(room)
      .map(row => ({ ...row, demo: !!row.demo }) as Usage)
  }
  close() {
    this.db.close()
  }
}
type Table = 'settings' | 'bots' | 'rooms' | 'connections'
