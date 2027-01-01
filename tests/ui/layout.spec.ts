import { test, expect, type Page } from '@playwright/test'
import { fixture } from '../support.ts'
import type { Room } from '../../shared/model.ts'

async function noClipping(page: Page) {
  const problems = await page.evaluate(() => {
    const selectors = [
      '.workspace',
      '.topbar',
      '.composer-tools',
      '.message-row',
      '.modal-body',
      '.person-row',
      '.message-main',
      '.sidebar-scroll',
      '.board-scroll',
      '.mode-option',
      '.mode-panel',
      '.board-head',
      '.modal-footer',
      '.preset-options',
      '.settings-main',
    ]
    const issues: string[] = []
    for (const el of document.querySelectorAll<HTMLElement>(selectors.join(','))) {
      if (el.offsetWidth === 0) continue
      if (el.scrollWidth > el.clientWidth + 2)
        issues.push(el.className + ': ' + el.scrollWidth + '>' + el.clientWidth)
    }
    const box = document.querySelector('.composer')?.getBoundingClientRect()
    if (!box || box.bottom > innerHeight) issues.push('无法完整看到输入框')
    return issues
  })
  expect(problems).toEqual([])
}
test('320–1920 像素的视口、长房间名、长消息和三栏切换不产生水平溢出', async ({ page: p }) => {
  const f = await fixture()
  try {
    const messages: string[] = []
    p.on('pageerror', e => messages.push(e.message))
    await p.goto(f.url)
    await expect(p.locator('article')).toHaveCount(5)
    await f.request<Room>('rooms/brainstorm', 'PATCH', {
      name: '多智能体产品工程技术架构与需求设计一体化协同项目评审讨论群',
      mode: 'relay',
    })
    await expect(p.locator('h1')).toContainText('多智能体')
    await expect(p.getByRole('button', { name: '顺序' })).toBeVisible()
    for (const width of [
      320, 360, 375, 390, 428, 650, 780, 800, 980, 1080, 1081, 1152, 1280, 1366, 1440, 1920,
    ]) {
      await p.setViewportSize({ width, height: width === 1366 ? 720 : 820 })
      await noClipping(p)
      await p.getByRole('button', { name: '共识白板', exact: true }).click()
      await expect(p.locator('.board')).toBeVisible()
      await noClipping(p)
      await p.getByRole('button', { name: '关闭白板' }).click()
    }
    await f.request('rooms/brainstorm', 'PATCH', { mode: 'free' })
    await f.request('rooms/brainstorm/send', 'POST', {
      text: 'x'.repeat(14_000) + '\n\n```ts\nconst value = "' + 'A'.repeat(12000) + '"\n```',
    })
    await p.setViewportSize({ width: 360, height: 740 })
    await expect(p.locator('article')).toHaveCount(6)
    await noClipping(p)
    expect(messages).toEqual([])
  } finally {
    await f.dispose()
  }
})
test('英文三种模式、窄窗口和桌面白板、房间与 Bot 编辑不溢出', async ({ page: p }) => {
  const app = await fixture()
  const click = (name: string) => p.getByRole('button', { name, exact: true }).click()
  try {
    await p.goto(app.url)
    await click('Switch to English')
    await p.evaluate(() => document.fonts.ready)
    for (const mode of ['round', 'relay', 'free']) {
      await app.request('rooms/brainstorm', 'PATCH', { mode, members: ['milo', 'atlas'] })
      await expect(p.locator('.mode-button')).toHaveText(
        mode === 'round' ? 'Roundtable' : mode === 'relay' ? 'Review relay' : 'Mentions',
      )
      for (const width of [320, 375, 390, 571, 781, 1081, 1280, 1440, 1920]) {
        await p.setViewportSize({ width, height: 760 })
        await noClipping(p)
        if (mode === 'free') {
          await click('Change collaboration mode')
          await noClipping(p)
          await p.keyboard.press('Escape')
          await click('Shared board')
          await noClipping(p)
          await click('Close board')
        }
      }
    }
    for (const action of ['New bot', 'Settings', 'Room settings']) {
      await click(action)
      await expect(p.getByRole('dialog')).toBeVisible()
      for (const width of [320, 390, 781, 1080, 1440]) {
        await p.setViewportSize({ width, height: 760 })
        await noClipping(p)
      }
      await p.keyboard.press('Escape')
    }
  } finally {
    await app.dispose()
  }
})
test.describe('触屏交互', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
  test('初始从示例开头阅读，触屏操作菜单、点名、白板、侧栏、设置和编辑', async ({ page: p }) => {
    const f = await fixture()
    const tap = (name: string) => p.getByRole('button', { name, exact: true }).tap()
    try {
      await p.goto(f.url)
      await expect(p.locator('article')).toHaveCount(5)
      await p.evaluate(() => document.fonts.ready)
      await expect(p.locator('article').first()).toBeInViewport({ ratio: 0.9 })
      await p.locator('article').first().getByRole('button', { name: '消息操作' }).tap()
      await p.locator('article').first().getByRole('button', { name: '添加到白板' }).tap()
      await expect(p.locator('.board')).toContainText('第一版做哪些功能')
      await tap('关闭白板')
      await tap('提及群成员')
      await p.getByRole('option', { name: /Echo/ }).tap()
      await expect(p.locator('.composer textarea')).toHaveValue('@Echo ')
      await tap('打开侧栏')
      await tap('新建 Bot')
      await expect(p.getByRole('dialog')).toBeVisible()
      await noClipping(p)
      await p.getByRole('dialog').getByRole('button', { name: '取消' }).tap()
      await tap('设置')
      await tap('本地 CLI')
      await expect(p.getByRole('switch')).toBeVisible()
      await noClipping(p)
      await p.getByRole('dialog').getByRole('button', { name: '关闭' }).tap()
      await tap('关闭侧栏')
      await tap('群聊设置')
      await noClipping(p)
    } finally {
      await f.dispose()
    }
  })
})
test('同房间的两个窗口同步消息、暂停与共识文档，其他房间独立', async ({ page: p, context }) => {
  const f = await fixture()
  const q = await context.newPage()
  try {
    await Promise.all([p.goto(f.url), q.goto(f.url)])
    for (const page of [p, q]) await expect(page.locator('article')).toHaveCount(5)
    await p.getByLabel('输入群聊消息').fill('@所有人 来讨论')
    await p.getByRole('button', { name: '发送消息' }).click()
    await expect(q.locator('article[data-status=streaming]')).toHaveCount(1)
    await q.getByRole('button', { name: '停止生成' }).click()
    await expect(p.locator('article[data-status=stopped]')).toHaveCount(1)
    await expect(p.locator('article')).toHaveCount(7)
    for (const page of [p, q]) await page.getByRole('button', { name: '共识白板', exact: true }).click()
    await p.getByRole('button', { name: '编辑白板' }).click()
    await p.getByLabel('白板 Markdown 内容').fill('## 多窗口同步')
    await p.getByRole('button', { name: '保存', exact: true }).click()
    await expect(q.locator('.board')).toContainText('多窗口同步')
    await q.getByRole('button', { name: '代码评审群' }).click()
    await expect(q.locator('.board')).not.toContainText('多窗口同步')
    await expect(p.locator('.board')).toContainText('多窗口同步')
  } finally {
    await q.close()
    await f.dispose()
  }
})
