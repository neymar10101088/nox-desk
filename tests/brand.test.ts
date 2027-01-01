import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { appVersion, brandCredit, brandNotice, englishNotice } from '../shared/brand.ts'

const contents = (path: string) => readFileSync(new URL('../' + path, import.meta.url), 'utf8')

test('关于页、页脚、两份 README 和 Windows 文件属性使用同一份 NOX 署名与版权声明', () => {
  assert.equal(
    brandNotice,
    '© 2026–2027 NOX 原创出品，归属 NOX 个人品牌系列作品，未经授权禁止冒用名义二次打包或商业分发。',
  )
  assert.equal(brandCredit, '© 2026–2027 NOX')
  assert.ok(englishNotice.startsWith(brandCredit))
  for (const file of ['README.md', 'desktop/Windows.md']) {
    const text = contents(file).trimEnd()
    assert.equal(text.split(brandNotice).length, 2, file)
    assert.ok(text.endsWith(brandNotice), file)
  }
  const project = contents('desktop/NoxDesk.csproj')
  assert.ok(project.includes(`<Copyright>${brandNotice}</Copyright>`))
  assert.ok(contents('setup/NoxDesk.Setup.csproj').includes(`<Copyright>${brandNotice}</Copyright>`))
  assert.ok(project.includes(`<Version>${appVersion}</Version>`))
  assert.equal(JSON.parse(contents('package.json')).version, appVersion)
})
