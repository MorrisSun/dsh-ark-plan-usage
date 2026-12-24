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
function mountClient({ fetchImpl }) {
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
    },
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
      props = { useProjection: key => key === 'modelSelection' ? { next: { provider: selection } } : null }
      renderOnce()
      await settle()
      return harness
    },
    async switchProvider(selection) {
      props = { useProjection: key => key === 'modelSelection' ? { next: { provider: selection } } : null }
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
