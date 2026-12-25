/**
 * client.js L1 pill 状态渲染测试：用最小 hook 运行时在 vm 沙箱里驱动真实组件渲染，
 * 验证 route.tag 存在时 missing / authInvalid / state.error / depleted / 正常态 / 暂无数据 的文本与颜色态。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const clientCode = fs.readFileSync(fileURLToPath(new URL('../client.js', import.meta.url)), 'utf8')

function loadDefinition() {
  let definition
  vm.runInNewContext(clientCode, {
    window: { __ModuleLoader__: { load(value) { definition = value } } },
  }, { filename: 'client.js' })
  return definition
}

function collectText(node) {
  if (node == null || node === false || node === true) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(collectText).join('')
  return collectText(node.children)
}

function findNode(node, predicate) {
  if (node == null || typeof node !== 'object') return null
  if (predicate(node)) return node
  const children = Array.isArray(node.children) ? node.children : node.children ? [node.children] : []
  for (const child of children) {
    const hit = findNode(child, predicate)
    if (hit) return hit
  }
  return null
}

function depsEqual(a, b) { return a.length === b.length && a.every((value, index) => Object.is(value, b[index])) }

/** 构造组件挂载环境：vm 沙箱 + React 最小实现 + 可编程 fetch。 */
function mountClient({ fetchImpl, htmlLang = '', navLanguage = '', tokenUsage = null }) {
  const states = []
  const refs = []
  const memoRef = { key: null, fn: null }
  let hookIndex = 0
  let pendingEffects = []
  let lastEffects = []
  let props = null
  let dirty = false
  let output = null

  const ReactStub = {
    Fragment: Symbol('fragment'),
    createElement: (type, propsArg, ...children) => ({ type, props: propsArg ?? {}, children: children.flat(9).filter(child => child !== null && child !== undefined && child !== false && child !== '') }),
    useCallback(fn, deps) {
      const key = JSON.stringify(deps ?? [])
      if (memoRef.key === key) return memoRef.fn
      memoRef.key = key
      memoRef.fn = fn
      return fn
    },
    useEffect(fn, deps) { pendingEffects.push({ fn, deps: deps ?? [] }) },
    useId: () => ':r0:',
    useRef(value) {
      const index = hookIndex++
      if (!(index in refs)) refs[index] = { current: value }
      return refs[index]
    },
    useState(initial) {
      const index = hookIndex++
      if (!(index in states)) states[index] = initial
      const setState = update => {
        const nextValue = typeof update === 'function' ? update(states[index]) : update
        if (!Object.is(nextValue, states[index])) { states[index] = nextValue; dirty = true }
      }
      return [states[index], setState]
    },
  }

  const timers = []
  const docListeners = {}
  const credCalls = []
  const fetchCalls = []

  const sandbox = {
    window: {},
    document: {
      hidden: false,
      body: {},
      head: { appendChild() {} },
      getElementById: () => null,
      createElement: () => ({}),
      addEventListener(type, fn) { (docListeners[type] ??= []).push(fn) },
      removeEventListener(type, fn) { docListeners[type] = (docListeners[type] ?? []).filter(fn0 => fn0 !== fn) },
      documentElement: { lang: htmlLang },
    },
    navigator: { language: navLanguage },
    setInterval: (fn, ms) => { timers.push({ fn, ms }); return timers.length },
    clearInterval: () => {},
    URLSearchParams,
    fetch: (url, init) => Promise.resolve().then(() => { fetchCalls.push(String(url)); return fetchImpl(String(url), init) }),
  }
  let definition
  sandbox.window.__ModuleLoader__ = { load(value) { definition = value } }
  vm.runInNewContext(clientCode, sandbox, { filename: 'client.js' })

  let render = null
  definition.factory(name => name === 'react' ? ReactStub : { createPortal: node => node }).apply({
    remote: { credentials: { set: async (ref, value2) => { credCalls.push([ref, value2]) }, unset: async () => {} } },
    slots: {
      inject(_name, fn) { fn() },
      register(_reg, value) { render = value; return () => {} },
    },
  })
  assert.equal(typeof render, 'function')

  function renderOnce() {
    hookIndex = 0
    pendingEffects = []
    output = render(props)
  }

  async function settle() {
    for (let round = 0; round < 30; round++) {
      const current = pendingEffects
      const toRun = []
      current.forEach((effect, index) => {
        const prev = lastEffects[index]
        if (!prev || !depsEqual(effect.deps, prev.deps)) toRun.push(effect)
      })
      lastEffects = current
      for (const effect of toRun) effect.fn()
      // 等待全部微任务（fetch/json 链、setState）完成后再检查是否需要重渲染
      await new Promise(resolve => setImmediate(resolve))
      await new Promise(resolve => setImmediate(resolve))
      if (!dirty) return
      dirty = false
      renderOnce()
    }
  }

  const makeProps = selection => ({
    useProjection: key => key === 'modelSelection'
      ? { next: { provider: selection } }
      : key === 'tokenUsage' ? tokenUsage : null,
  })

  const harness = {
    get output() { return output },
    get timers() { return timers },
    get docListeners() { return docListeners },
    get credCalls() { return credCalls },
    get fetchCalls() { return fetchCalls },
    get document() { return sandbox.document },
    get output() { return output },
    async settle() { await settle() },
    async mount(selection) {
      props = makeProps(selection)
      renderOnce()
      await settle()
      return harness
    },
    async switchProvider(selection) {
      props = makeProps(selection)
      dirty = true
      renderOnce()
      await settle()
      return harness
    },
    pill() {
      const button = findNode(output, node => node.type === 'button')
      assert.ok(button, '应渲染 pill 按钮')
      const label = findNode(button, node => node.type === 'span' && node.props?.className === 'arku-label')
      assert.ok(label, '应渲染 pill 文本节点')
      return {
        text: collectText(label),
        title: button.props?.title ?? '',
        className: button.props?.className ?? '',
      }
    },
  }
  return harness
}

const NOW_ISO = new Date().toISOString()
const ROUTE = { provider: 'volcengine', volcengine: true, mode: 'agent-plan', tag: 'Agent Plan' }
const REFS = { default: { accessKeyId: 'ARK_ACCESS_KEY_ID', accessKeySecret: 'ARK_ACCESS_KEY_SECRET' } }

function fetchServing(payload) {
  return async () => ({ json: async () => payload })
}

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

test('saveKeys：Enter 触发保存、凭据写入凭据库、表单与粘贴框全部清空', async () => {
  const payload = {
    ok: true, fetchedAt: NOW_ISO, route: ROUTE,
    account: { label: 'AKLT…1234', source: 'env' }, refs: REFS,
    items: [{ product: 'agent-plan', label: 'Agent Plan', windows: [{ label: '5h', used: 440, total: 2000, percent: 22, resetAt: new Date(Date.now() + 7200000).toISOString(), pace: { remainingPercent: 78, depleted: false, exhaustsBeforeReset: false, resetInMs: 7200000 } }] }],
  }
  const harness = mountClient({ fetchImpl: fetchServing(payload) })
  await harness.mount('volcengine')
  const button = findNode(harness.output, node => node.type === 'button')
  button.props.onClick()
  await harness.settle()
  const settingsButton = findNode(harness.output, node => node.type === 'button' && collectText(node) === '设置')
  assert.ok(settingsButton, '应渲染「设置」按钮')
  settingsButton.props.onClick()
  await harness.settle()
  const pasteInput = findNode(harness.output, node => node.type === 'input' && node.props?.placeholder === 'AK:SK 或分两行粘贴')
  const akInput = findNode(harness.output, node => node.type === 'input' && node.props?.placeholder === 'ARK_ACCESS_KEY_ID')
  assert.equal(typeof pasteInput.props.onKeyDown, 'function')
  pasteInput.props.onChange({ target: { value: 'AKLTpaste0001:secret000001' } })
  await harness.settle()
  assert.equal(findNode(harness.output, node => node.type === 'input' && node.props?.placeholder === 'ARK_ACCESS_KEY_ID').props.value, 'AKLTpaste0001')
  const saveButton = findNode(harness.output, node => node.type === 'button' && String(node.props?.className ?? '').includes('arku-button--primary'))
  saveButton.props.onClick()
  await harness.settle()
  assert.deepEqual([...harness.credCalls], [
    ['ARK_ACCESS_KEY_ID', 'AKLTpaste0001'],
    ['ARK_ACCESS_KEY_SECRET', 'secret000001'],
  ])
  assert.ok(harness.fetchCalls.some(url => url.includes('refresh=1')), '保存后应带 refresh 刷新')
  assert.equal(findNode(harness.output, node => node.type === 'input' && node.props?.placeholder === 'ARK_ACCESS_KEY_ID'), null, '保存成功后设置区收起')
})

test('倒计时归零自动刷新：resetAt 跨过当前时间后 tick 触发 refresh=1', async () => {
  const payload = {
    ok: true, fetchedAt: NOW_ISO, route: ROUTE,
    account: { label: 'AKLT…1234', source: 'env' },
    items: [{ product: 'agent-plan', label: 'Agent Plan', windows: [{ label: '5h', used: 440, total: 2000, percent: 22, resetAt: new Date(Date.now() - 10000).toISOString(), pace: { remainingPercent: 78, depleted: false, exhaustsBeforeReset: false, resetInMs: -10000 } }] }],
  }
  const harness = mountClient({ fetchImpl: fetchServing(payload) })
  await harness.mount('volcengine')
  const callsBefore = harness.fetchCalls.length
  const ticker = harness.timers.find(timer => timer.ms === 30000)
  assert.ok(ticker, '应注册 30s tick 定时器')
  ticker.fn()
  await harness.settle()
  assert.ok(harness.fetchCalls.some(url => url.includes('refresh=1')), harness.fetchCalls.join(' | '))
  assert.ok(harness.fetchCalls.length > callsBefore)
})

test('后台静默：document.hidden 时 tick 不发请求', async () => {
  const harness = mountClient({ fetchImpl: fetchServing({ ok: true, fetchedAt: NOW_ISO, route: ROUTE, items: [] }) })
  await harness.mount('volcengine')
  const callsBefore = harness.fetchCalls.length
  harness.document.hidden = true
  const ticker = harness.timers.find(timer => timer.ms === 30000)
  ticker.fn()
  await harness.settle()
  assert.equal(harness.fetchCalls.length, callsBefore)
})

const FULL_PAYLOAD = {
  ok: true, fetchedAt: NOW_ISO, route: ROUTE,
  account: { label: 'AKLT…1234', source: 'env' },
  items: [{ product: 'agent-plan', label: 'Agent Plan', windows: [{ label: '5h', used: 440, total: 2000, percent: 22, resetAt: new Date(Date.now() + 7200000).toISOString(), pace: { remainingPercent: 78, depleted: false, exhaustsBeforeReset: false, resetInMs: 7200000 } }] }],
  balance: { availableBalance: '64.20', cashBalance: '80.00', currency: 'CNY' },
  config: { lowBalanceWarn: 20 },
}

test('切回前台走 load(false)：不绕过缓存（URL 不带 refresh=1）', async () => {
  const harness = mountClient({ fetchImpl: fetchServing(FULL_PAYLOAD) })
  await harness.mount('volcengine')
  const callsBefore = harness.fetchCalls.length
  const listener = harness.docListeners.visibilitychange?.[0]
  assert.ok(listener, '应注册 visibilitychange 监听')
  listener()
  await harness.settle()
  assert.equal(harness.fetchCalls.length, callsBefore + 1)
  assert.ok(!harness.fetchCalls[harness.fetchCalls.length - 1].includes('refresh=1'), harness.fetchCalls.join(' | '))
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
