/**
 * 客户端核心渲染：L1 pill 状态、浮层、双语、控制台链接、配速预警与温和参考、备选套餐、会话缓存视图。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { collectText, findNode, findAllNodes, mountClient, NOW_ISO, ROUTE, REFS, fetchServing, FULL_PAYLOAD } from './helpers/client-harness.mjs'

test('missing：有 tag 时 pill 显示 [Agent Plan] · 未配置 AK/SK，无错误色', async () => {
  const payload = { ok: false, code: 'MISSING_CREDENTIALS', route: ROUTE, refs: REFS, message: '未配置 AK/SK。' }
  const harness = mountClient({ fetchImpl: fetchServing(payload) })
  await harness.mount('volcengine')
  const pill = harness.pill()
  assert.ok(pill.text.includes('[Agent Plan]'), pill.text)
  assert.ok(pill.text.includes('未配置 AK/SK'), pill.text)
  assert.ok(!pill.className.includes('arku-pill--'), pill.className)
})

test('authInvalid：显示鉴权失效（plan CREDENTIAL 与余额 invalid-credential 均触发），错误色', async () => {
  const payload = {
    ok: true, fetchedAt: NOW_ISO, route: ROUTE,
    account: { label: 'AKLT…1234', source: 'env' },
    items: [{ product: 'agent-plan', label: 'Agent Plan', subscribed: false, windows: [], error: { code: 'CREDENTIAL', message: 'InvalidAccessKey' } }],
    balance: { error: { code: 'invalid-credential', message: 'x' } },
  }
  const harness = mountClient({ fetchImpl: fetchServing(payload) })
  await harness.mount('volcengine')
  const pill = harness.pill()
  assert.ok(pill.text.includes('[Agent Plan]'), pill.text)
  assert.ok(pill.text.includes('鉴权失效'), pill.text)
  assert.ok(pill.className.includes('arku-pill--error'), pill.className)
})

test('state.error：切换 provider 后请求失败不残留旧 pill（payload 为空 → 不渲染）', async () => {
  const payload = {
    ok: true, fetchedAt: NOW_ISO, route: ROUTE,
    account: { label: 'AKLT…1234', source: 'env' },
    items: [{ product: 'agent-plan', label: 'Agent Plan', windows: [{ label: '5h', used: 440, total: 2000, percent: 22, resetAt: new Date(Date.now() + 7200000).toISOString(), pace: { remainingPercent: 78, depleted: false, exhaustsBeforeReset: false, resetInMs: 7200000 } }] }],
  }
  let calls = 0
  const harness = mountClient({ fetchImpl: async () => {
    calls++
    if (calls === 1) return { json: async () => payload }
    throw new Error('boom')
  } })
  await harness.mount('volcengine')
  await harness.switchProvider('ark-custom')
  // 跨 provider 报错：payload 被丢弃（route.provider 与当前 providerId 不一致），不残留旧路由的红色 pill
  assert.equal(harness.output, null)
})

test('depleted：显示数据段（剩 0%）且错误色，title 提示窗口额度已耗尽', async () => {
  const payload = {
    ok: true, fetchedAt: NOW_ISO, route: ROUTE,
    account: { label: 'AKLT…1234', source: 'env' },
    items: [{ product: 'agent-plan', label: 'Agent Plan', windows: [{ label: '5h', used: 2000, total: 2000, percent: 100, resetAt: new Date(Date.now() + 7200000).toISOString(), pace: { remainingPercent: 0, depleted: true, etaMs: 0, exhaustsBeforeReset: false, resetInMs: 7200000 } }] }],
  }
  const harness = mountClient({ fetchImpl: fetchServing(payload) })
  await harness.mount('volcengine')
  const pill = harness.pill()
  assert.ok(pill.text.includes('5h剩 0%'), pill.text)
  assert.ok(pill.className.includes('arku-pill--error'), pill.className)
  assert.ok(pill.title.includes('窗口额度已耗尽'), pill.title)
})

test('正常态：标签 + 余量 + 重置 + 余额都渲染，无特殊色', async () => {
  const payload = {
    ok: true, fetchedAt: NOW_ISO, route: ROUTE,
    account: { label: 'AKLT…1234', source: 'env' },
    items: [{ product: 'agent-plan', label: 'Agent Plan', windows: [{ label: '5h', used: 440, total: 2000, percent: 22, resetAt: new Date(Date.now() + 7200000).toISOString(), pace: { remainingPercent: 78, depleted: false, exhaustsBeforeReset: false, resetInMs: 7200000 } }] }],
    balance: { availableBalance: '64.20', currency: 'CNY' },
  }
  const harness = mountClient({ fetchImpl: fetchServing(payload) })
  await harness.mount('volcengine')
  const pill = harness.pill()
  assert.ok(pill.text.includes('[Agent Plan]'), pill.text)
  assert.ok(pill.text.includes('5h剩 78%'), pill.text)
  assert.ok(pill.text.includes('余额 ¥64.20'), pill.text)
  assert.ok(!pill.className.includes('arku-pill--'), pill.className)
})

test('暂无数据：只有路由标签没有额度/余额段时显示「暂无数据」，不显示孤立 [tag]', async () => {
  const payload = { ok: true, fetchedAt: NOW_ISO, route: ROUTE, items: [] }
  const harness = mountClient({ fetchImpl: fetchServing(payload) })
  await harness.mount('volcengine')
  const pill = harness.pill()
  assert.ok(pill.text.includes('暂无数据'), pill.text)
  assert.ok(!pill.text.includes('[Agent Plan]'), pill.text)
})

test('空 providerId：不发请求、不渲染 pill（初始化防闪烁）', async () => {
  const harness = mountClient({ fetchImpl: fetchServing({ ok: true, route: ROUTE, items: [] }) })
  await harness.mount('')
  assert.equal(harness.output, null)
  assert.equal(harness.fetchCalls.length, 0)
})

test('切到非火山模型（请求成功）：不渲染 pill', async () => {
  let calls = 0
  const harness = mountClient({ fetchImpl: async () => {
    calls++
    return { json: async () => calls === 1
      ? { ok: true, fetchedAt: NOW_ISO, route: ROUTE, account: { label: 'AKLT…1234', source: 'env' }, items: [] }
      : { ok: true, route: { provider: 'deepseek-account', volcengine: false, mode: null, tag: null }, items: [] } }
  } })
  await harness.mount('volcengine')
  assert.ok(harness.output, '火山模型下应渲染 pill')
  await harness.switchProvider('deepseek-account')
  assert.equal(harness.output, null)
})

test('低余额（低于 lowBalanceWarn）：pill 变黄', async () => {
  const payload = {
    ok: true, fetchedAt: NOW_ISO, route: ROUTE,
    account: { label: 'AKLT…1234', source: 'env' },
    items: [{ product: 'agent-plan', label: 'Agent Plan', windows: [{ label: '5h', used: 440, total: 2000, percent: 22, resetAt: new Date(Date.now() + 7200000).toISOString(), pace: { remainingPercent: 78, depleted: false, exhaustsBeforeReset: false, resetInMs: 7200000 } }] }],
    balance: { availableBalance: '5.00', currency: 'CNY' },
    config: { lowBalanceWarn: 20 },
  }
  const harness = mountClient({ fetchImpl: fetchServing(payload) })
  await harness.mount('volcengine')
  const pill = harness.pill()
  assert.ok(pill.className.includes('arku-pill--warn'), pill.className)
  assert.ok(!pill.className.includes('arku-pill--error'), pill.className)
})

test('欠费（arrearsBalance > 0）：pill 变红', async () => {
  const payload = {
    ok: true, fetchedAt: NOW_ISO, route: ROUTE,
    account: { label: 'AKLT…1234', source: 'env' },
    items: [{ product: 'agent-plan', label: 'Agent Plan', windows: [{ label: '5h', used: 440, total: 2000, percent: 22, resetAt: new Date(Date.now() + 7200000).toISOString(), pace: { remainingPercent: 78, depleted: false, exhaustsBeforeReset: false, resetInMs: 7200000 } }] }],
    balance: { availableBalance: '64.20', arrearsBalance: '10.00', currency: 'CNY' },
  }
  const harness = mountClient({ fetchImpl: fetchServing(payload) })
  await harness.mount('volcengine')
  const pill = harness.pill()
  assert.ok(pill.className.includes('arku-pill--error'), pill.className)
})

test('日限额：浮层内展示「日限额剩 X / Y · 倒计时」', async () => {
  const payload = {
    ok: true, fetchedAt: NOW_ISO, route: ROUTE,
    account: { label: 'AKLT…1234', source: 'env' },
    items: [{
      product: 'agent-plan', label: 'Agent Plan',
      windows: [{ label: '5h', used: 440, total: 2000, percent: 22, resetAt: new Date(Date.now() + 7200000).toISOString(), pace: { remainingPercent: 78, depleted: false, exhaustsBeforeReset: false, resetInMs: 7200000 } }],
      daily: { quota: 100, used: 40, resetAt: new Date(Date.now() + 3600000).toISOString() },
    }],
  }
  const harness = mountClient({ fetchImpl: fetchServing(payload) })
  await harness.mount('volcengine')
  const button = findNode(harness.output, node => node.type === 'button')
  button.props.onClick()
  await harness.settle()
  const text = collectText(harness.output)
  assert.ok(text.includes('日限额剩 60 / 100'), text)
  assert.ok(text.includes('后重置'), text)
})

test('仅 arrearsBalance > 0（无 availableBalance）仍标红', async () => {
  const payload = { ...FULL_PAYLOAD, balance: { arrearsBalance: '10.00', currency: 'CNY' } }
  const harness = mountClient({ fetchImpl: fetchServing(payload) })
  await harness.mount('volcengine')
  const pill = harness.pill()
  assert.ok(pill.className.includes('arku-pill--error'), pill.className)
})

test('locale=en：pill / 浮层 / 设置 / 测试连接完整英文渲染', async () => {
  const payload = { ...FULL_PAYLOAD, config: { lowBalanceWarn: 20, locale: 'en' } }
  const testPayload = {
    ok: true, account: 'AKLT…1234', source: 'env',
    ark: { ok: true, status: 200, code: 'OK', detail: '正常（200）' },
    billing: { ok: false, status: 403, code: 'MISSING_PERMISSION', detail: '403：缺 BillingReadOnlyAccess 权限' },
  }
  const harness = mountClient({ fetchImpl: async url => ({ json: async () => url.includes('/test') ? testPayload : payload }) })
  await harness.mount('volcengine')
  const pill = harness.pill()
  assert.ok(pill.text.includes('[Agent Plan]'), pill.text)
  assert.ok(pill.text.includes('5h 78% left'), pill.text)
  assert.match(pill.text, /\d+h\d+m reset/, pill.text)
  assert.ok(pill.text.includes('Bal ¥64.20'), pill.text)
  assert.ok(pill.title.startsWith('Ark helper'), pill.title)
  // 展开浮层
  findNode(harness.output, node => node.type === 'button').props.onClick()
  await harness.settle()
  let text = collectText(harness.output)
  assert.ok(text.includes('Updated '), text)
  assert.ok(text.includes('Balance'), text)
  assert.ok(text.includes('Avail ¥64.20'), text)
  assert.ok(text.includes('Cash'), text)
  assert.ok(!text.includes('账户余额'), '英文模式不应出现中文 UI 文案')
  // 打开设置
  findNode(harness.output, node => node.type === 'button' && collectText(node) === 'Settings').props.onClick()
  await harness.settle()
  text = collectText(harness.output)
  assert.ok(text.includes('Paste AK/SK'), text)
  assert.ok(text.includes('Test connection'), text)
  assert.ok(text.includes('Clear'), text)
  assert.ok(text.includes('Required IAM read-only permissions'), text)
  assert.ok(findNode(harness.output, node => node.type === 'input' && node.props?.placeholder === 'Paste AK:SK or two lines'), '英文粘贴框占位符')
  // 测试连接结果（结构化 code → 本地化）
  findNode(harness.output, node => node.type === 'button' && collectText(node) === 'Test connection').props.onClick()
  await harness.settle()
  text = collectText(harness.output)
  assert.ok(text.includes('Ark permission'), text)
  assert.ok(text.includes('OK (200)'), text)
  assert.ok(text.includes('Billing permission'), text)
  assert.ok(text.includes('403: missing BillingReadOnlyAccess'), text)
  assert.ok(text.includes('AKLT…1234 (source: env)'), text)
  assert.ok(!text.includes('正常（200）'), '英文模式测试结果应本地化')
})

test('locale 自动跟随：document.documentElement.lang / navigator.language；显式 locale 优先', async () => {
  // navigator.language = en-US，无 html lang → 英文
  const viaNav = mountClient({ fetchImpl: fetchServing({ ...FULL_PAYLOAD, config: { lowBalanceWarn: 20, locale: 'auto' } }), navLanguage: 'en-US' })
  await viaNav.mount('volcengine')
  assert.ok(viaNav.pill().text.includes('5h 78% left'), viaNav.pill().text)
  // html lang = en-GB 优先于 navigator.language = zh-CN → 英文
  const viaHtml = mountClient({ fetchImpl: fetchServing({ ...FULL_PAYLOAD, config: { lowBalanceWarn: 20 } }), htmlLang: 'en-GB', navLanguage: 'zh-CN' })
  await viaHtml.mount('volcengine')
  assert.ok(viaHtml.pill().text.includes('5h 78% left'), viaHtml.pill().text)
  // 显式 payload.config.locale = 'zh' 优先于 html lang = en-US → 中文
  const explicitZh = mountClient({ fetchImpl: fetchServing({ ...FULL_PAYLOAD, config: { lowBalanceWarn: 20, locale: 'zh' } }), htmlLang: 'en-US' })
  await explicitZh.mount('volcengine')
  assert.ok(explicitZh.pill().text.includes('5h剩 78%'), explicitZh.pill().text)
  // 无任何语言信息 → 中文兜底
  const fallback = mountClient({ fetchImpl: fetchServing(FULL_PAYLOAD) })
  await fallback.mount('volcengine')
  assert.ok(fallback.pill().text.includes('5h剩 78%'), fallback.pill().text)
})

test('会话 token/缓存区块：仅浮层展示，按真实 tokenUsage 字段计算命中率与 token 数', async () => {
  const tokenUsage = { uncachedInputTokens: 6000, cacheReadTokens: 10000, cacheWriteTokens: 2000, outputTokens: 2100 }
  const harness = mountClient({ fetchImpl: fetchServing(FULL_PAYLOAD), tokenUsage })
  await harness.mount('volcengine')
  // 绝不占用 L1 常驻条
  assert.ok(!harness.pill().text.includes('本会话'), harness.pill().text)
  findNode(harness.output, node => node.type === 'button').props.onClick()
  await harness.settle()
  const text = collectText(harness.output)
  // 输入 = 6000 + 10000 + 2000 = 18000 → 18.0k；命中率 = 10000 / 18000 = 55.6%
  assert.ok(text.includes('本会话 · 缓存命中 55.6% · 输入 18.0k / 输出 2.1k'), text)
  // 英文
  const en = mountClient({ fetchImpl: fetchServing({ ...FULL_PAYLOAD, config: { lowBalanceWarn: 20, locale: 'en' } }), tokenUsage })
  await en.mount('volcengine')
  findNode(en.output, node => node.type === 'button').props.onClick()
  await en.settle()
  assert.ok(collectText(en.output).includes('Session · Cache hit 55.6% · In 18.0k / Out 2.1k'), collectText(en.output))
})

test('会话用量静默降级：无投影 / 全零 / 无缓存读取时不显示误导性 0% 或 NaN', async () => {
  const openText = async options => {
    const harness = mountClient({ fetchImpl: fetchServing(FULL_PAYLOAD), ...options })
    await harness.mount('volcengine')
    findNode(harness.output, node => node.type === 'button').props.onClick()
    await harness.settle()
    return collectText(harness.output)
  }
  // 宿主未暴露 tokenUsage（null）
  assert.ok(!(await openText({})).includes('本会话'))
  // 全零（会话尚无用量）
  assert.ok(!(await openText({ tokenUsage: { uncachedInputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0 } })).includes('本会话'))
  // 非法字段
  assert.ok(!(await openText({ tokenUsage: { uncachedInputTokens: NaN, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0 } })).includes('本会话'))
  // 无缓存读取：不显示误导性的 0%，只显示输入/输出
  const noCache = await openText({ tokenUsage: { uncachedInputTokens: 500, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 30 } })
  assert.ok(noCache.includes('本会话 · 输入 500 / 输出 30'), noCache)
  assert.ok(!noCache.includes('缓存命中'), noCache)
})

test('sessionUsageView 可选字段容错：省略 cacheWriteTokens / cacheReadTokens 仍展示输入/输出与命中率', async () => {
  const openText = async tokenUsage => {
    const harness = mountClient({ fetchImpl: fetchServing(FULL_PAYLOAD), tokenUsage })
    await harness.mount('volcengine')
    findNode(harness.output, node => node.type === 'button').props.onClick()
    await harness.settle()
    return collectText(harness.output)
  }
  // 省略 cacheWriteTokens：输入 = 1000 + 3000 = 4000 → 4.0k；命中率 3000/4000 = 75%
  const noWrite = await openText({ uncachedInputTokens: 1000, cacheReadTokens: 3000, outputTokens: 500 })
  assert.ok(noWrite.includes('本会话 · 缓存命中 75% · 输入 4.0k / 输出 500'), noWrite)
  // cacheReadTokens 与 cacheWriteTokens 都省略：只显示输入/输出，不显示缓存命中
  const noCacheFields = await openText({ uncachedInputTokens: 6000, outputTokens: 2100 })
  assert.ok(noCacheFields.includes('本会话 · 输入 6.0k / 输出 2.1k'), noCacheFields)
  assert.ok(!noCacheFields.includes('缓存命中'), noCacheFields)
  // null 视为 0：不出现 NaN，只显示输出
  const nulls = await openText({ uncachedInputTokens: null, cacheReadTokens: null, cacheWriteTokens: null, outputTokens: 30 })
  assert.ok(nulls.includes('本会话 · 输出 30'), nulls)
  assert.ok(!nulls.includes('NaN'), nulls)
  // 负数仍判无效 → 整行隐藏
  assert.ok(!(await openText({ uncachedInputTokens: -5, outputTokens: 10 })).includes('本会话'))
})

test('多币种 lowBalanceWarn：非 CNY（USD / JPY）不误触发黄态；欠费 / 负余额仍红；订阅套餐 ¥0 未欠费不标红；CNY / 缺 currency 按阈值黄', async () => {
  const mountWith = async (balance, overrides = {}) => {
    const payload = { ...FULL_PAYLOAD, balance, ...overrides }
    const harness = mountClient({ fetchImpl: fetchServing(payload) })
    await harness.mount('volcengine')
    return harness.pill()
  }
  const usdLow = await mountWith({ availableBalance: '5.00', currency: 'USD' })
  assert.ok(!usdLow.className.includes('arku-pill--warn'), usdLow.className)
  assert.ok(!usdLow.className.includes('arku-pill--error'), usdLow.className)
  assert.ok(usdLow.text.includes('余额 $5.00'), usdLow.text)
  const jpyLow = await mountWith({ availableBalance: '100', currency: 'JPY' })
  assert.ok(!jpyLow.className.includes('arku-pill--warn'), jpyLow.className)
  const hkdLow = await mountWith({ availableBalance: '5.00', currency: 'HKD' })
  assert.ok(!hkdLow.className.includes('arku-pill--warn'), hkdLow.className)
  // 外币欠费 → 红
  const usdArrears = await mountWith({ availableBalance: '64.20', arrearsBalance: '10.00', currency: 'USD' })
  assert.ok(usdArrears.className.includes('arku-pill--error'), usdArrears.className)
  // v1.5.3：订阅套餐（FULL_PAYLOAD 含已订阅窗口）下外币 $0 未欠费 → 不标红（仅 paygo / 无窗口时 ¥0 才红）
  const usdZero = await mountWith({ availableBalance: '0', currency: 'USD' })
  assert.ok(!usdZero.className.includes('arku-pill--error'), usdZero.className)
  assert.ok(!usdZero.className.includes('arku-pill--warn'), usdZero.className)
  // 纯按量路由（无套餐窗口）下 $0 → 仍红
  const paygoZero = await mountWith({ availableBalance: '0', currency: 'USD' }, { route: { ...ROUTE, mode: 'paygo', tag: 'PayGo' }, items: [] })
  assert.ok(paygoZero.className.includes('arku-pill--error'), paygoZero.className)
  // 负余额（订阅套餐路由）→ 仍红
  const usdNegative = await mountWith({ availableBalance: '-0.01', currency: 'USD' })
  assert.ok(usdNegative.className.includes('arku-pill--error'), usdNegative.className)
  // 仅 arrearsBalance、无 availableBalance、外币 → 红
  const usdOnlyArrears = await mountWith({ arrearsBalance: '3.00', currency: 'JPY' })
  assert.ok(usdOnlyArrears.className.includes('arku-pill--error'), usdOnlyArrears.className)
  // CNY（含大小写）→ 黄
  const cnyLow = await mountWith({ availableBalance: '5.00', currency: 'cny' })
  assert.ok(cnyLow.className.includes('arku-pill--warn'), cnyLow.className)
  // 未返回 currency → 仍按数值阈值黄
  const noCurrency = await mountWith({ availableBalance: '5.00' })
  assert.ok(noCurrency.className.includes('arku-pill--warn'), noCurrency.className)
})

test('配速预警附带估算速率：AFP/h 与 %/h、<10 保留 1 位小数、中英双语', async () => {
  const afpWindow = { label: '5h', used: 180, total: 2000, percent: 9, resetAt: new Date(Date.now() + 8100000).toISOString(), pace: { remainingPercent: 91, depleted: false, exhaustsBeforeReset: true, etaMs: 8100000, ratePerHour: 18.04 } }
  const pctWindow = { label: '5h', used: null, total: null, percent: 60, resetAt: new Date(Date.now() + 8100000).toISOString(), pace: { remainingPercent: 40, depleted: false, exhaustsBeforeReset: true, etaMs: 8100000, ratePerHour: 24.3 } }
  const slowWindow = { label: '5h', used: 180, total: 2000, percent: 9, resetAt: new Date(Date.now() + 8100000).toISOString(), pace: { remainingPercent: 91, depleted: false, exhaustsBeforeReset: true, etaMs: 8100000, ratePerHour: 3.46 } }
  const openText = async (windowFixture, locale) => {
    const payload = {
      ...FULL_PAYLOAD,
      config: { lowBalanceWarn: 20, ...(locale ? { locale } : {}) },
      items: [{ product: 'agent-plan', label: 'Agent Plan', windows: [windowFixture] }],
    }
    const harness = mountClient({ fetchImpl: fetchServing(payload) })
    await harness.mount('volcengine')
    findNode(harness.output, node => node.type === 'button').props.onClick()
    await harness.settle()
    return collectText(harness.output)
  }
  // 中文 AFP
  const zhAfp = await openText(afpWindow)
  assert.ok(zhAfp.includes('5h按当前配速（~18 AFP/h）2h15m 后耗尽，早于重置'), zhAfp)
  // 中文百分比
  const zhPct = await openText(pctWindow)
  assert.ok(zhPct.includes('5h按当前配速（~24%/h）2h15m 后耗尽，早于重置'), zhPct)
  // < 10 保留 1 位小数
  const zhSlow = await openText(slowWindow)
  assert.ok(zhSlow.includes('5h按当前配速（~3.5 AFP/h）2h15m 后耗尽，早于重置'), zhSlow)
  // 英文 AFP / 百分比
  const enAfp = await openText(afpWindow, 'en')
  assert.ok(enAfp.includes('5h runs out in 2h15m (~18 AFP/h), before reset'), enAfp)
  const enPct = await openText(pctWindow, 'en')
  assert.ok(enPct.includes('5h runs out in 2h15m (~24%/h), before reset'), enPct)
  // 没有 ratePerHour → 退回不带速率的原文案
  const legacyWindow = { ...afpWindow, pace: { remainingPercent: 91, depleted: false, exhaustsBeforeReset: true, etaMs: 8100000 } }
  const zhLegacy = await openText(legacyWindow)
  assert.ok(zhLegacy.includes('5h按当前配速 2h15m 后耗尽，早于重置'), zhLegacy)
  assert.ok(!zhLegacy.includes('（~'), zhLegacy)
})

test('控制台直达链接：余额区费用中心、套餐预警 / 耗尽时方舟控制台、缺权限与 IAM 折叠区；新窗口 noopener noreferrer、中英双语', async () => {
  const linksOf = harness => findAllNodes(harness.output, node => node.type === 'a')
  const open = async (payload, { locale, settings = false } = {}) => {
    const p = locale ? { ...payload, config: { ...(payload.config ?? {}), locale } } : payload
    const harness = mountClient({ fetchImpl: fetchServing(p) })
    await harness.mount('volcengine')
    const pill = harness.pill()
    assert.ok(!pill.text.includes('去费用中心') && !pill.text.includes('Billing console'), 'L1 常驻条不应出现控制台链接')
    findNode(harness.output, node => node.type === 'button').props.onClick()
    await harness.settle()
    if (settings) {
      findNode(harness.output, node => node.type === 'button' && collectText(node) === (locale === 'en' ? 'Settings' : '设置')).props.onClick()
      await harness.settle()
    }
    return harness
  }
  // 1) 正常 payload：余额区有费用中心链接；无套餐告警 → 无 Ark console；未开设置 → 无 IAM
  let links = linksOf(await open(FULL_PAYLOAD))
  let billing = links.find(a => a.props.href === 'https://console.volcengine.com/finance/overview')
  assert.ok(billing, '余额区应有费用中心链接')
  assert.equal(billing.props.target, '_blank')
  assert.equal(billing.props.rel, 'noopener noreferrer')
  assert.ok(collectText(billing).includes('去费用中心'))
  assert.equal(links.some(a => a.props.href === 'https://console.volcengine.com/ark'), false, '无告警时不应出现方舟套餐链接')
  assert.equal(links.some(a => a.props.href === 'https://console.volcengine.com/iam/usermanagement/user'), false, '未展开设置且无缺权限时不应出现 IAM 链接')
  // 2) 打开设置：IAM 折叠区出现 IAM 链接
  links = linksOf(await open(FULL_PAYLOAD, { settings: true }))
  let iam = links.find(a => a.props.href === 'https://console.volcengine.com/iam/usermanagement/user')
  assert.ok(iam)
  assert.equal(iam.props.target, '_blank')
  assert.equal(iam.props.rel, 'noopener noreferrer')
  assert.ok(collectText(iam).includes('打开 IAM 控制台'))
  // 3) 套餐预警：出现 Ark console 链接
  const warnPayload = {
    ...FULL_PAYLOAD,
    items: [{ product: 'agent-plan', label: 'Agent Plan', windows: [{ ...FULL_PAYLOAD.items[0].windows[0], pace: { remainingPercent: 20, depleted: false, exhaustsBeforeReset: true, etaMs: 8100000, ratePerHour: 18 } }] }],
  }
  links = linksOf(await open(warnPayload))
  const ark = links.find(a => a.props.href === 'https://console.volcengine.com/ark')
  assert.ok(ark, '预警时应有方舟控制台链接')
  assert.equal(ark.props.target, '_blank')
  assert.equal(ark.props.rel, 'noopener noreferrer')
  assert.ok(collectText(ark).includes('查看方舟套餐'))
  // 3b) 窗口已耗尽同样出现 Ark console
  const depletedPayload = {
    ...FULL_PAYLOAD,
    items: [{ product: 'agent-plan', label: 'Agent Plan', windows: [{ ...FULL_PAYLOAD.items[0].windows[0], pace: { remainingPercent: 0, depleted: true, exhaustsBeforeReset: false, etaMs: 0, ratePerHour: 0 } }] }],
  }
  assert.ok(linksOf(await open(depletedPayload)).some(a => a.props.href === 'https://console.volcengine.com/ark'), '窗口耗尽时应有方舟控制台链接')
  // 4) 余额缺权限（403）：出现 IAM console 链接
  links = linksOf(await open({ ...FULL_PAYLOAD, balance: { error: { code: 'missing-billing-permission', message: '403' } } }))
  assert.ok(links.some(a => a.props.href === 'https://console.volcengine.com/iam/usermanagement/user' && collectText(a).includes('打开 IAM 控制台')))
  // 4b) 套餐 CREDENTIAL（401/403）与余额 invalid-credential 也提供 IAM 链接
  links = linksOf(await open({ ...FULL_PAYLOAD, items: [{ product: 'agent-plan', label: 'Agent Plan', error: { code: 'CREDENTIAL', message: '403：缺 ArkReadOnlyAccess 权限。请检查 AK/SK 与 ArkReadOnlyAccess 权限。' } }] }))
  assert.ok(links.some(a => a.props.href === 'https://console.volcengine.com/iam/usermanagement/user'), '套餐权限错误应给出 IAM 链接')
  links = linksOf(await open({ ...FULL_PAYLOAD, balance: { error: { code: 'invalid-credential', message: '401 invalid' } } }))
  assert.ok(links.some(a => a.props.href === 'https://console.volcengine.com/iam/usermanagement/user'), '余额凭证错误应给出 IAM 链接')
  // 5) 英文标签
  const enTexts = linksOf(await open(warnPayload, { locale: 'en', settings: true })).map(a => collectText(a))
  assert.ok(enTexts.includes('Billing console'), enTexts.join(' | '))
  assert.ok(enTexts.includes('Ark console'), enTexts.join(' | '))
  assert.ok(enTexts.includes('Open IAM'), enTexts.join(' | '))
})

test('浮层常态温和配速参考：未触发预警时显示（AFP/h 与 %/h，中英），触发预警不重复，L1 不变', async () => {
  const baseWindow = FULL_PAYLOAD.items[0].windows[0]
  const payloadWith = (windows, locale) => ({ ...FULL_PAYLOAD, config: { lowBalanceWarn: 20, ...(locale ? { locale } : {}) }, items: [{ product: 'agent-plan', label: 'Agent Plan', windows }] })
  const openText = async payload => {
    const harness = mountClient({ fetchImpl: fetchServing(payload) })
    await harness.mount('volcengine')
    const pillText = harness.pill().text
    findNode(harness.output, node => node.type === 'button').props.onClick()
    await harness.settle()
    return { text: collectText(harness.output), pillText }
  }
  const afpWindow = { ...baseWindow, pace: { remainingPercent: 78, depleted: false, exhaustsBeforeReset: false, basis: 'window-delta', ratePerHour: 12.4, etaMs: 6 * 3600 * 1000 + 20 * 60 * 1000 } }
  const ref = await openText(payloadWith([afpWindow]))
  assert.ok(ref.text.includes('5h 当前配速 ~12 AFP/h · 预计可用 6h20m'), ref.text)
  assert.ok(!ref.pillText.includes('当前配速') && !ref.pillText.includes('配速'), 'L1 常驻条不应出现温和配速文案')
  assert.ok(!ref.text.includes('早于重置'), '未触发预警时不应出现黄色预警句')
  const refEn = await openText(payloadWith([afpWindow], 'en'))
  assert.ok(refEn.text.includes('5h pace ~12 AFP/h · ~6h20m left'), refEn.text)
  // Coding Plan 百分比窗口
  const pctWindow = { label: '5h', used: null, total: null, percent: 60, resetAt: new Date(Date.now() + 7200000).toISOString(), pace: { remainingPercent: 40, depleted: false, exhaustsBeforeReset: false, basis: 'window-delta', ratePerHour: 15.2, etaMs: 22800000 } }
  const pct = await openText(payloadWith([pctWindow]))
  assert.ok(pct.text.includes('5h 当前配速 ~15%/h · 预计可用 6h20m'), pct.text)
  const pctEn = await openText(payloadWith([pctWindow], 'en'))
  assert.ok(pctEn.text.includes('5h pace ~15%/h · ~6h20m left'), pctEn.text)
  // 优先 5h 而非更紧的 weekly（均有 window-delta）
  const weeklyRef = { ...baseWindow, label: 'weekly', pace: { remainingPercent: 20, depleted: false, exhaustsBeforeReset: false, basis: 'window-delta', ratePerHour: 3.4, etaMs: 22800000 } }
  const both = await openText(payloadWith([afpWindow, weeklyRef]))
  assert.ok(both.text.includes('5h 当前配速 ~12 AFP/h'), both.text)
  assert.ok(!both.text.includes('周 当前配速'), both.text)
  // 无 5h（或 5h 无 window-delta）时取带 window-delta 的最紧窗口
  const no5h = await openText(payloadWith([{ ...afpWindow, pace: { ...afpWindow.pace, basis: 'average' } }, { ...weeklyRef, label: 'monthly', pace: { ...weeklyRef.pace, remainingPercent: 15, ratePerHour: 8.2 } }]))
  assert.ok(no5h.text.includes('月 当前配速 ~8.2 AFP/h'), no5h.text)
  assert.ok(!no5h.text.includes('5h 当前配速'), no5h.text)
  // 已触发 exhaustsBeforeReset：仅显示黄色预警（含速率），不重复温和参考
  const warnWindow = { ...afpWindow, pace: { ...afpWindow.pace, exhaustsBeforeReset: true, etaMs: 8100000, ratePerHour: 18.04 } }
  const warn = await openText(payloadWith([warnWindow]))
  assert.ok(warn.text.includes('5h按当前配速（~18 AFP/h）2h15m 后耗尽，早于重置'), warn.text)
  assert.ok(!warn.text.includes('预计可用'), '触发预警时不应重复显示温和参考')
  const warnEn = await openText(payloadWith([warnWindow], 'en'))
  assert.ok(warnEn.text.includes('5h runs out in 2h15m (~18 AFP/h), before reset'), warnEn.text)
  assert.ok(!warnEn.text.includes('pace ~'), warnEn.text)
  // 无 basis / 非 window-delta：不显示温和参考
  const noBasis = await openText(FULL_PAYLOAD)
  assert.ok(!noBasis.text.includes('预计可用') && !noBasis.text.includes('pace ~'), noBasis.text)
})

test('备选套餐 otherPlans：L1 只读 payload.items 不变；浮层内默认折叠 details 展示摘要与窗口进度条（中英）', async () => {
  const future = new Date(Date.now() + 7200000).toISOString()
  const otherPlans = [{
    product: 'coding-plan', label: 'Coding Plan', subscribed: true,
    windows: [
      { label: '5h', used: null, total: null, percent: 8, resetAt: future, pace: { remainingPercent: 92, depleted: false, exhaustsBeforeReset: false, basis: 'window-delta', ratePerHour: 3, etaMs: 3600000 } },
      { label: 'weekly', used: null, total: null, percent: 5, resetAt: future, pace: { remainingPercent: 95, depleted: false, exhaustsBeforeReset: false, basis: 'average', ratePerHour: 1, etaMs: 3600000 } },
    ],
  }]
  const base = { ...FULL_PAYLOAD, version: '1.4.0', config: { lowBalanceWarn: 20, showOtherPlans: true } }
  const baseline = mountClient({ fetchImpl: fetchServing({ ...base, otherPlans: undefined }) })
  await baseline.mount('volcengine')
  const baselinePill = baseline.pill()
  const harness = mountClient({ fetchImpl: fetchServing({ ...base, otherPlans }) })
  await harness.mount('volcengine')
  const pill = harness.pill()
  assert.equal(pill.text, baselinePill.text, 'otherPlans 不得影响 L1 pill 文案')
  assert.equal(pill.className, baselinePill.className, 'otherPlans 不得影响 L1 颜色语义')
  assert.ok(!pill.text.includes('Coding Plan') && !pill.text.includes('92%'), pill.text)
  findNode(harness.output, node => node.type === 'button').props.onClick()
  await harness.settle()
  const details = findNode(harness.output, node => node.type === 'details' && node.props?.className === 'arku-details-toggle')
  assert.ok(details, '应渲染备选套餐 <details>')
  assert.ok(!details.props.open, '备选套餐默认收起')
  const detailsText = collectText(details)
  assert.ok(detailsText.includes('其它已订阅套餐（Coding Plan · 5h剩 92%）'), detailsText)
  assert.ok(detailsText.includes('Coding Plan'), detailsText)
  assert.ok(detailsText.includes('已用 8% · 剩 92%'), detailsText)
  assert.ok(detailsText.includes('已用 5% · 剩 95%'), detailsText)
  assert.ok(findAllNodes(details, node => node.type === 'div' && node.props?.className === 'arku-bars').length >= 1, '应复用 barRow 渲染进度条容器')
  assert.ok(findAllNodes(details, node => node.props?.className === 'arku-bar-row').length === 2, '应渲染备选套餐的两个窗口进度条')
  // 英文摘要
  const en = mountClient({ fetchImpl: fetchServing({ ...base, config: { ...base.config, locale: 'en' }, otherPlans }) })
  await en.mount('volcengine')
  findNode(en.output, node => node.type === 'button').props.onClick()
  await en.settle()
  const enDetails = findNode(en.output, node => node.type === 'details' && node.props?.className === 'arku-details-toggle')
  assert.ok(collectText(enDetails).includes('Other subscribed plans (Coding Plan · 5h 92% left)'), collectText(enDetails))
  // 没有 otherPlans 时不渲染该折叠块
  const none = mountClient({ fetchImpl: fetchServing({ ...FULL_PAYLOAD, config: { lowBalanceWarn: 20 } }) })
  await none.mount('volcengine')
  findNode(none.output, node => node.type === 'button').props.onClick()
  await none.settle()
  assert.equal(findNode(none.output, node => node.type === 'details' && node.props?.className === 'arku-details-toggle'), null)
})

test('会话缓存深化：输入 ≥ 50k 且低命中才提示「缓存命中偏低」；title 含四桶明细；短会话 / 高命中不误报；中英双语', async () => {
  const inspect = async (tokenUsage, locale) => {
    const payload = { ...FULL_PAYLOAD, config: { lowBalanceWarn: 20, ...(locale ? { locale } : {}) } }
    const harness = mountClient({ fetchImpl: fetchServing(payload), tokenUsage })
    await harness.mount('volcengine')
    findNode(harness.output, node => node.type === 'button').props.onClick()
    await harness.settle()
    const session = findNode(harness.output, node => node.type === 'p' && node.props?.className === 'arku-session')
    return { text: collectText(harness.output), session, sessionText: session ? collectText(session) : null }
  }
  // 长上下文 + 无缓存读取
  const lowNone = await inspect({ uncachedInputTokens: 60000, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 1200 })
  assert.ok(lowNone.sessionText.includes('本会话 · 输入 60.0k / 输出 1.2k · 缓存命中偏低'), lowNone.sessionText)
  assert.equal(lowNone.session.props.title, '未缓存输入: 60,000 · 缓存读取: 0 · 缓存写入: 0 · 输出 token: 1,200')
  const warnSpan = findNode(lowNone.session, node => node.type === 'span' && node.props?.className === 'arku-warn')
  assert.ok(warnSpan && collectText(warnSpan).includes('缓存命中偏低'))
  // 长上下文 + 命中率 < 20%
  const lowPct = await inspect({ uncachedInputTokens: 56000, cacheReadTokens: 4000, cacheWriteTokens: 0, outputTokens: 500 })
  assert.ok(lowPct.sessionText.includes('缓存命中 6.7%') && lowPct.sessionText.includes('缓存命中偏低'), lowPct.sessionText)
  const lowPctWarn = findNode(lowPct.session, node => node.type === 'span' && node.props?.className === 'arku-warn')
  assert.ok(lowPctWarn, '低命中提示应使用 .arku-warn 轻提示')
  // 短会话低命中：不提示，title 仍含四桶明细
  const short = await inspect({ uncachedInputTokens: 18000, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 500 })
  assert.ok(short.sessionText.includes('本会话 · 输入 18.0k / 输出 500'), short.sessionText)
  assert.ok(!short.sessionText.includes('缓存命中偏低'), short.sessionText)
  assert.equal(short.session.props.title, '未缓存输入: 18,000 · 缓存读取: 0 · 缓存写入: 0 · 输出 token: 500')
  // 长上下文高命中：不误报，title 仍含四桶明细
  const high = await inspect({ uncachedInputTokens: 10000, cacheReadTokens: 50000, cacheWriteTokens: 0, outputTokens: 1200 })
  assert.ok(high.sessionText.includes('缓存命中 83.3%'), high.sessionText)
  assert.ok(!high.sessionText.includes('缓存命中偏低'), high.sessionText)
  assert.equal(high.session.props.title, '未缓存输入: 10,000 · 缓存读取: 50,000 · 缓存写入: 0 · 输出 token: 1,200')
  // 英文低命中与 title
  const en = await inspect({ uncachedInputTokens: 60000, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 1200 }, 'en')
  assert.ok(en.sessionText.includes('Session · In 60.0k / Out 1.2k · low cache hit'), en.sessionText)
  assert.equal(en.session.props.title, 'Uncached input: 60,000 · Cache read: 0 · Cache write: 0 · Output tokens: 1,200')
})

test('进度条行首列宽度：.arku-bar-row 首列不小于 48px，保证 5h / Weekly / Monthly 与中文标签对齐且不裁剪', async () => {
  const harness = mountClient({ fetchImpl: fetchServing(FULL_PAYLOAD) })
  await harness.mount('volcengine')
  findNode(harness.output, node => node.type === 'button').props.onClick()
  await harness.settle()
  const styleNode = harness.document.head.children.find(node => node.id === 'arku-plan-usage-style')
  assert.ok(styleNode, '应注入样式节点')
  const css = styleNode.textContent
  const rule = css.match(/\.arku-bar-row\s*\{[^}]*grid-template-columns:\s*([^;]+);/)
  assert.ok(rule, '应声明 .arku-bar-row 的 grid-template-columns')
  assert.equal(rule[1].trim(), '52px minmax(60px, 150px) 1fr')
  const firstColumn = Number(rule[1].trim().match(/^(\d+(?:\.\d+)?)px\b/)?.[1])
  assert.ok(Number.isFinite(firstColumn) && firstColumn >= 48, `首列宽度应不小于 48px，实际 ${rule[1]}`)
})

test('订阅套餐 ¥0.00 红字修复：额度已恢复 + 未欠费 → 不标红不标黄，lowBalanceWarn 不误触发', async () => {
  const zeroBalance = { availableBalance: '0.00', cashBalance: '0.00', currency: 'CNY', arrearsBalance: '0.00' }
  const withBalance = (balance, overrides = {}) => ({ ...FULL_PAYLOAD, fetchedAt: NOW_ISO, balance, ...overrides })
  // Agent Plan 已订阅窗口存在（FULL_PAYLOAD 自带 5h 窗口）：¥0.00 不红不黄
  const subscribed = mountClient({ fetchImpl: fetchServing(withBalance(zeroBalance)) })
  await subscribed.mount('volcengine')
  assert.ok(!subscribed.pill().className.includes('arku-pill--error'), subscribed.pill().className)
  assert.ok(!subscribed.pill().className.includes('arku-pill--warn'), subscribed.pill().className)
  assert.ok(subscribed.pill().text.includes('余额 ¥0.00'), subscribed.pill().text)
  // Coding Plan 路由同理：额度 100% + 现金 ¥0.00 不构成红 / 黄
  const coding = mountClient({ fetchImpl: fetchServing(withBalance(zeroBalance, {
    route: { ...ROUTE, mode: 'coding-plan', tag: 'Coding Plan' },
    items: [{ product: 'coding-plan', label: 'Coding Plan', windows: [{ label: '5h', used: null, total: null, percent: 0, resetAt: new Date(Date.now() + 3600000).toISOString(), pace: { remainingPercent: 100, depleted: false, exhaustsBeforeReset: false, resetInMs: 3600000 } }] }],
  })) })
  await coding.mount('volcengine')
  assert.ok(!coding.pill().className.includes('arku-pill--error'), coding.pill().className)
  assert.ok(!coding.pill().className.includes('arku-pill--warn'), coding.pill().className)
})

test('¥0 仍标红的场景：paygo 路由、无已订阅窗口；真实欠费与负余额在任何模式一律红', async () => {
  const zeroBalance = { availableBalance: '0.00', cashBalance: '0.00', currency: 'CNY', arrearsBalance: '0.00' }
  const paygoRoute = { ...ROUTE, mode: 'paygo', tag: 'PayGo' }
  const withBalance = (balance, overrides = {}) => ({ ...FULL_PAYLOAD, fetchedAt: NOW_ISO, balance, ...overrides })
  // 纯按量路由（paygo，无套餐窗口）：¥0.00 → 红
  const paygo = mountClient({ fetchImpl: fetchServing(withBalance(zeroBalance, { route: paygoRoute, items: [] })) })
  await paygo.mount('volcengine')
  assert.ok(paygo.pill().className.includes('arku-pill--error'), paygo.pill().className)
  // 套餐路由但当前无任何已订阅窗口（查询失败）：¥0.00 → 红
  const noWindows = mountClient({ fetchImpl: fetchServing(withBalance(zeroBalance, {
    items: [{ product: 'agent-plan', label: 'Agent Plan', error: { code: 'UPSTREAM', message: 'boom' } }],
  })) })
  await noWindows.mount('volcengine')
  assert.ok(noWindows.pill().className.includes('arku-pill--error'), noWindows.pill().className)
  // 真实欠费（arrearsBalance > 0）与负余额：订阅套餐 / paygo 任何模式一律红
  for (const balance of [
    { availableBalance: '64.20', arrearsBalance: '3.00', currency: 'CNY' },
    { availableBalance: '-1.50', arrearsBalance: '0.00', currency: 'CNY' },
    { availableBalance: '-0.01', currency: 'CNY' },
  ]) {
    const subscribed = mountClient({ fetchImpl: fetchServing(withBalance(balance)) })
    await subscribed.mount('volcengine')
    assert.ok(subscribed.pill().className.includes('arku-pill--error'), `${JSON.stringify(balance)} → ${subscribed.pill().className}`)
    const paygoBalance = mountClient({ fetchImpl: fetchServing(withBalance(balance, { route: paygoRoute, items: [] })) })
    await paygoBalance.mount('volcengine')
    assert.ok(paygoBalance.pill().className.includes('arku-pill--error'), `${JSON.stringify(balance)} (paygo) → ${paygoBalance.pill().className}`)
  }
})
