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

function findAllNodes(node, predicate, out = []) {
  if (node == null || typeof node !== 'object') return out
  if (predicate(node)) out.push(node)
  const children = Array.isArray(node.children) ? node.children : node.children ? [node.children] : []
  for (const child of children) findAllNodes(child, predicate, out)
  return out
}

function depsEqual(a, b) { return a.length === b.length && a.every((value, index) => Object.is(value, b[index])) }

/** 构造组件挂载环境：vm 沙箱 + React 最小实现 + 可编程 fetch。 */
function mountClient({ fetchImpl, htmlLang = '', navLanguage = '', tokenUsage = null, clipboard, ctxMode = 'prop', storage, notification, clock }) {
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
  const clipboardWrites = []
  const clearedTimers = new Set()
  const disposeHandlers = []

  // 最小 DOM 节点：支持本插件浮窗使用的安全 API（createElement/NS + textContent + appendChild/removeChild + click）。
  const makeNode = (tag, namespaceURI = null) => {
    const node = {
      tagName: String(tag).toUpperCase(), namespaceURI, attributes: {}, children: [], parentNode: null, style: {}, _text: '', _listeners: {},
      setAttribute(name, value) { this.attributes[name] = String(value) },
      getAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null },
      appendChild(child) {
        if (child.parentNode && child.parentNode !== this) child.parentNode.removeChild(child)
        child.parentNode = this
        this.children.push(child)
        return child
      },
      removeChild(child) { const index = this.children.indexOf(child); if (index >= 0) { this.children.splice(index, 1); child.parentNode = null } return child },
      remove() { if (this.parentNode) this.parentNode.removeChild(this) },
      addEventListener(type, fn) { (this._listeners[type] ??= []).push(fn) },
      removeEventListener(type, fn) { this._listeners[type] = (this._listeners[type] ?? []).filter(fn0 => fn0 !== fn) },
      click() { for (const fn of [...(this._listeners.click ?? [])]) fn({ target: this, preventDefault() {} }) },
      get firstChild() { return this.children[0] ?? null },
    }
    Object.defineProperty(node, 'textContent', {
      configurable: true,
      get() { return this._text + this.children.map(child => child.textContent).join('') },
      set(value) {
        for (const child of [...this.children]) child.parentNode = null
        this.children.length = 0
        this._text = String(value ?? '')
      },
    })
    return node
  }
  const findDomById = (root, id) => {
    if (!root) return null
    if (root.id === id || root.attributes?.id === id) return root
    for (const child of root.children ?? []) {
      const hit = findDomById(child, id)
      if (hit) return hit
    }
    return null
  }
  const headNode = makeNode('head')
  const bodyNode = makeNode('body')
  const documentStub = {
    hidden: false,
    body: bodyNode,
    head: headNode,
    getElementById: id => findDomById(headNode, id) ?? findDomById(bodyNode, id),
    createElement: tag => makeNode(tag),
    createElementNS: (ns, tag) => makeNode(tag, ns),
    addEventListener(type, fn) { (docListeners[type] ??= []).push(fn) },
    removeEventListener(type, fn) { docListeners[type] = (docListeners[type] ?? []).filter(fn0 => fn0 !== fn) },
    documentElement: { lang: htmlLang },
  }
  let NotificationStub = null
  if (notification) {
    NotificationStub = class {
      constructor(title, options) {
        if (notification.throwOnConstruct) throw new Error('notification failed');
        (notification.instances ??= []).push({ title, options });
      }
    }
    NotificationStub.permission = notification.permission ?? 'default'
    NotificationStub.requestPermission = () => { notification.requestPermissionCalls = (notification.requestPermissionCalls ?? 0) + 1; return Promise.resolve(NotificationStub.permission) }
  }

  const sandbox = {
    window: {},
    document: documentStub,
    navigator: {
      language: navLanguage,
      ...(clipboard === undefined
        ? { clipboard: { writeText: async text => { clipboardWrites.push(text) } } }
        : clipboard === null ? {} : { clipboard }),
    },
    setInterval: (fn, ms) => { const id = timers.length + 1; timers.push({ id, fn, ms }); return id },
    clearInterval: id => { clearedTimers.add(id) },
    URLSearchParams,
    fetch: (url, init) => Promise.resolve().then(() => { fetchCalls.push(String(url)); return fetchImpl(String(url), init) }),
    ...(storage !== undefined ? { localStorage: storage } : {}),
    ...(NotificationStub ? { Notification: NotificationStub } : {}),
  }
  if (clock) {
    sandbox.Date = class extends Date {
      constructor(...args) { if (args.length === 0) super(clock.t); else super(...args) }
      static now() { return clock.t }
    }
  }
  let definition
  sandbox.window.__ModuleLoader__ = { load(value) { definition = value } }
  vm.runInNewContext(clientCode, sandbox, { filename: 'client.js' })

  let render = null
  const credentialsService = { set: async (ref, value2) => { credCalls.push([ref, value2]) }, unset: async () => {} }
  const slotsStub = {
    inject(_name, fn) { fn() },
    register(_reg, value) { render = value; return () => {} },
  }
  const pluginModule = definition.factory(name => name === 'react' ? ReactStub : { createPortal: node => node })
  assert.equal(typeof pluginModule.apply, 'function')
  // DSH 0.4.0-rc.1 的 Cordis 关联服务键为 remote:credentials；0.3.x 为 remote.credentials。
  // ctxMode 选择宿主如何把凭据服务暴露给插件（无论哪种，属性访问仍是 ctx.remote.credentials）。
  const baseCtx = {
    slots: slotsStub,
    on(event, handler) {
      if (event === 'dispose') disposeHandlers.push(handler)
      return () => { const index = disposeHandlers.indexOf(handler); if (index >= 0) disposeHandlers.splice(index, 1) }
    },
  }
  const ctxStub = ctxMode === 'colon'
    ? { ...baseCtx, get: key => key === 'remote:credentials' ? credentialsService : undefined }
    : ctxMode === 'dot'
      ? { ...baseCtx, get: key => key === 'remote.credentials' ? credentialsService : undefined }
      : ctxMode === 'none'
        ? { ...baseCtx }
        : { ...baseCtx, remote: { credentials: credentialsService } }
  pluginModule.apply(ctxStub)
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
    get clipboardWrites() { return clipboardWrites },
    get clearedTimers() { return clearedTimers },
    get disposeHandlers() { return disposeHandlers },
    get inject() { return [...pluginModule.inject] },
    get document() { return sandbox.document },
    get output() { return output },
    async settle() { await settle() },
    dispose() { for (const handler of [...disposeHandlers]) handler() },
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
  const ticker = harness.timers.filter(timer => timer.ms === 30000).at(-1)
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
  const ticker = harness.timers.filter(timer => timer.ms === 30000).at(-1)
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
  const listener = harness.docListeners.visibilitychange?.at(-1)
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

test('保存前拦截 ark- 推理 API Key（AK 输入框）：不调用 remote.set、不刷新，zh notice 明确提示', async () => {
  const harness = mountClient({ fetchImpl: fetchServing(FULL_PAYLOAD) })
  await harness.mount('volcengine')
  findNode(harness.output, node => node.type === 'button').props.onClick()
  await harness.settle()
  findNode(harness.output, node => node.type === 'button' && collectText(node) === '设置').props.onClick()
  await harness.settle()
  const akInput = findNode(harness.output, node => node.type === 'input' && node.props?.placeholder === 'ARK_ACCESS_KEY_ID')
  akInput.props.onChange({ target: { value: 'ark-1a2b3c4d5e6f7g8h' } })
  await harness.settle()
  const callsBefore = harness.fetchCalls.length
  const saveButton = findNode(harness.output, node => node.type === 'button' && String(node.props?.className ?? '').includes('arku-button--primary'))
  saveButton.props.onClick()
  await harness.settle()
  assert.equal(harness.credCalls.length, 0, '不得调用 remote.set')
  assert.equal(harness.fetchCalls.length, callsBefore, '被拦截时不应触发刷新请求')
  const text = collectText(harness.output)
  assert.ok(text.includes('检测到方舟推理 API Key（ark- 开头），无法查询额度/余额，请改用 IAM 子用户 AccessKey'), text)
  // 输入内容保留，方便用户修正
  assert.equal(findNode(harness.output, node => node.type === 'input' && node.props?.placeholder === 'ARK_ACCESS_KEY_ID').props.value, 'ark-1a2b3c4d5e6f7g8h')
})

test('保存前拦截 ark- 推理 API Key（粘贴框单个推理 Key / 成对形式）：英文 notice、不是「请至少填写一项」', async () => {
  const payload = { ...FULL_PAYLOAD, config: { lowBalanceWarn: 20, locale: 'en' } }
  const harness = mountClient({ fetchImpl: fetchServing(payload) })
  await harness.mount('volcengine')
  findNode(harness.output, node => node.type === 'button').props.onClick()
  await harness.settle()
  findNode(harness.output, node => node.type === 'button' && collectText(node) === 'Settings').props.onClick()
  await harness.settle()
  const paste = findNode(harness.output, node => node.type === 'input' && node.props?.placeholder === 'Paste AK:SK or two lines')
  paste.props.onChange({ target: { value: 'ark-9z8y7x6w5v4u3t2s' } })
  await harness.settle()
  const saveButton = findNode(harness.output, node => node.type === 'button' && String(node.props?.className ?? '').includes('arku-button--primary'))
  saveButton.props.onClick()
  await harness.settle()
  assert.equal(harness.credCalls.length, 0)
  let text = collectText(harness.output)
  assert.ok(text.includes('Ark inference API key (ark-…) cannot query quota/balance — use an IAM sub-user AccessKey instead'), text)
  assert.ok(!text.includes('Fill in at least one field'), text)
  // 成对形式（ark- 作 ID 前缀）：仍拦截
  paste.props.onChange({ target: { value: 'ark-9z8y7x6w5v4u3t2s:secret123456789' } })
  await harness.settle()
  findNode(harness.output, node => node.type === 'button' && String(node.props?.className ?? '').includes('arku-button--primary')).props.onClick()
  await harness.settle()
  text = collectText(harness.output)
  assert.ok(text.includes('Ark inference API key (ark-…) cannot query quota/balance — use an IAM sub-user AccessKey instead'), text)
  assert.equal(harness.credCalls.length, 0)
})

test('非 ark- 前缀的正常 AK/SK 仍可正常保存（拦截不误伤）', async () => {
  const harness = mountClient({ fetchImpl: fetchServing(FULL_PAYLOAD) })
  await harness.mount('volcengine')
  findNode(harness.output, node => node.type === 'button').props.onClick()
  await harness.settle()
  findNode(harness.output, node => node.type === 'button' && collectText(node) === '设置').props.onClick()
  await harness.settle()
  const paste = findNode(harness.output, node => node.type === 'input' && node.props?.placeholder === 'AK:SK 或分两行粘贴')
  paste.props.onChange({ target: { value: 'ARKLTvalidkey1234:secret12345678' } })
  await harness.settle()
  const saveButton = findNode(harness.output, node => node.type === 'button' && String(node.props?.className ?? '').includes('arku-button--primary'))
  saveButton.props.onClick()
  await harness.settle()
  assert.deepEqual([...harness.credCalls], [
    ['ARK_ACCESS_KEY_ID', 'ARKLTvalidkey1234'],
    ['ARK_ACCESS_KEY_SECRET', 'secret12345678'],
  ])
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

test('多币种 lowBalanceWarn：非 CNY（USD / JPY）不误触发黄态，但欠费或 ≤0 仍红；CNY / 缺 currency 按阈值黄', async () => {
  const mountWith = async balance => {
    const payload = { ...FULL_PAYLOAD, balance }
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
  // 外币可用 ≤ 0 → 红
  const usdZero = await mountWith({ availableBalance: '0', currency: 'USD' })
  assert.ok(usdZero.className.includes('arku-pill--error'), usdZero.className)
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

test('复制诊断：成功写入剪贴板（仅脱敏字段，绝不含密钥）并给出 notice；en 错误码场景', async () => {
  const payload = {
    ...FULL_PAYLOAD, version: '1.3.0',
    config: { lowBalanceWarn: 20, locale: 'auto' },
  }
  const testPayload = {
    ok: true, account: 'AKLT…1234', source: 'env',
    ark: { ok: true, status: 200, code: 'OK', detail: '正常（200）' },
    billing: { ok: false, status: 403, code: 'MISSING_PERMISSION', detail: '403：缺 BillingReadOnlyAccess 权限' },
  }
  const harness = mountClient({ fetchImpl: async url => ({ json: async () => url.includes('/test') ? testPayload : payload }) })
  await harness.mount('volcengine')
  findNode(harness.output, node => node.type === 'button').props.onClick()
  await harness.settle()
  findNode(harness.output, node => node.type === 'button' && collectText(node) === '设置').props.onClick()
  await harness.settle()
  // 在输入框里填上"密钥"，验证诊断文本绝不包含它们
  findNode(harness.output, node => node.type === 'input' && node.props?.placeholder === 'ARK_ACCESS_KEY_ID').props.onChange({ target: { value: 'AKLTsecretVALUE123456' } })
  await harness.settle()
  findNode(harness.output, node => node.type === 'input' && node.props?.placeholder === 'ARK_ACCESS_KEY_SECRET').props.onChange({ target: { value: 'superSecretValue987654' } })
  await harness.settle()
  findNode(harness.output, node => node.type === 'button' && collectText(node) === '测试连接').props.onClick()
  await harness.settle()
  findNode(harness.output, node => node.type === 'button' && collectText(node) === '复制诊断').props.onClick()
  await harness.settle()
  assert.equal(harness.clipboardWrites.length, 1)
  const text = harness.clipboardWrites[0]
  for (const needle of [
    'version: 1.3.0', 'lang: zh', 'provider=volcengine', 'mode=agent-plan', 'tag=Agent Plan',
    'label=AKLT…1234', 'source=env', 'lowBalanceWarn=20', 'locale=auto',
    'test.ark: OK (200)', 'test.billing: MISSING_PERMISSION (403)', 'error: none',
  ]) assert.ok(text.includes(needle), `诊断缺少 ${needle}: ${text}`)
  assert.ok(!text.includes('AKLTsecretVALUE123456'), text)
  assert.ok(!text.includes('superSecretValue987654'), text)
  assert.ok(collectText(harness.output).includes('已复制诊断信息，可粘贴到 GitHub Issue'))

  // en + 当前错误码（ok:false payload）：只输出 code，不泄露 message 原文
  const errorPayload = { ok: false, code: 'INTERNAL', version: '1.3.0', route: ROUTE, message: '内部细节：should-not-leak-TOKEN-XYZ', config: { lowBalanceWarn: 20, locale: 'en' } }
  const en = mountClient({ fetchImpl: fetchServing(errorPayload) })
  await en.mount('volcengine')
  findNode(en.output, node => node.type === 'button').props.onClick()
  await en.settle()
  findNode(en.output, node => node.type === 'button' && collectText(node) === 'Settings').props.onClick()
  await en.settle()
  findNode(en.output, node => node.type === 'button' && collectText(node) === 'Copy diagnostics').props.onClick()
  await en.settle()
  const enText = en.clipboardWrites[0]
  assert.ok(enText.includes('lang: en'), enText)
  assert.ok(enText.includes('locale=en'), enText)
  assert.ok(enText.includes('error: INTERNAL'), enText)
  assert.ok(enText.includes('test.ark: -'), enText)
  assert.ok(!enText.includes('should-not-leak-TOKEN-XYZ'), enText)
  assert.ok(collectText(en.output).includes('Diagnostics copied — paste them into your GitHub issue'))
})

test('复制诊断降级：剪贴板不可用 / 写入被拒绝时给出双语 notice，不抛未捕获异常', async () => {
  const openAndCopy = async ({ locale, clipboard }) => {
    const payload = { ...FULL_PAYLOAD, version: '1.3.0', config: { lowBalanceWarn: 20, ...(locale ? { locale } : {}) } }
    const harness = mountClient({ fetchImpl: fetchServing(payload), clipboard })
    await harness.mount('volcengine')
    findNode(harness.output, node => node.type === 'button').props.onClick()
    await harness.settle()
    findNode(harness.output, node => node.type === 'button' && collectText(node) === (locale === 'en' ? 'Settings' : '设置')).props.onClick()
    await harness.settle()
    findNode(harness.output, node => node.type === 'button' && collectText(node) === (locale === 'en' ? 'Copy diagnostics' : '复制诊断')).props.onClick()
    await harness.settle()
    return harness
  }
  // 无 navigator.clipboard
  const noClipboard = await openAndCopy({ clipboard: null })
  assert.equal(noClipboard.clipboardWrites.length, 0)
  assert.ok(collectText(noClipboard.output).includes('复制失败：剪贴板不可用，请检查浏览器权限后重试'))
  // writeText throws（权限拒绝）
  const deniedEn = await openAndCopy({ locale: 'en', clipboard: { writeText: async () => { throw new Error('denied') } } })
  assert.ok(collectText(deniedEn.output).includes('Copy failed: clipboard unavailable — check browser permissions and try again'))
})

test('client inject 与凭据服务解析：兼容 0.4+ remote:credentials 与 0.3.x remote.credentials，两代拼写均不写进 inject', async () => {
  const probe = mountClient({ fetchImpl: fetchServing(FULL_PAYLOAD) })
  assert.deepEqual(probe.inject, ['slots', 'remote'])
  assert.ok(!probe.inject.some(key => key.includes('credentials')), '关联子服务键代际有差异，应使用时探测而非静态 inject')

  const saveVia = async ctxMode => {
    const harness = mountClient({ fetchImpl: fetchServing(FULL_PAYLOAD), ctxMode })
    await harness.mount('volcengine')
    findNode(harness.output, node => node.type === 'button').props.onClick()
    await harness.settle()
    findNode(harness.output, node => node.type === 'button' && collectText(node) === '设置').props.onClick()
    await harness.settle()
    findNode(harness.output, node => node.type === 'input' && node.props?.placeholder === 'AK:SK 或分两行粘贴').props.onChange({ target: { value: 'AKLTcompat0001:secretcompat001' } })
    await harness.settle()
    findNode(harness.output, node => node.type === 'button' && String(node.props?.className ?? '').includes('arku-button--primary')).props.onClick()
    await harness.settle()
    return harness
  }
  const expectedCalls = [['ARK_ACCESS_KEY_ID', 'AKLTcompat0001'], ['ARK_ACCESS_KEY_SECRET', 'secretcompat001']]
  // 0.4.0-rc.1（Cordis 关联服务键 remote:credentials）：仅 ctx.get('remote:credentials') 可用
  const colon = await saveVia('colon')
  assert.deepEqual([...colon.credCalls], expectedCalls)
  // 0.3.x（remote.credentials）：仅 ctx.get('remote.credentials') 可用
  const dot = await saveVia('dot')
  assert.deepEqual([...dot.credCalls], expectedCalls)
  // 属性访问 ctx.remote.credentials（现有宿主 / 测试默认途径）
  const prop = await saveVia('prop')
  assert.deepEqual([...prop.credCalls], expectedCalls)
  // 两代均不可用：优雅双语 notice、不抛异常、不写入
  const none = await saveVia('none')
  assert.equal(none.credCalls.length, 0)
  assert.ok(collectText(none.output).includes('保存失败：凭据服务不可用（remote.credentials 未挂载）'), collectText(none.output))
})

test('手动刷新防抖：失败（抛错 / payload.ok=false）不锁 15s 允许立即重试；成功后立即再点才提示太快', async () => {
  let phase = 'ok'
  const harness = mountClient({ fetchImpl: async () => {
    if (phase === 'throw') throw new Error('network down')
    if (phase === 'bad') return { json: async () => ({ ok: false, code: 'INTERNAL', route: ROUTE, version: '1.4.0', message: 'boom' }) }
    return { json: async () => FULL_PAYLOAD }
  } })
  await harness.mount('volcengine')
  findNode(harness.output, node => node.type === 'button').props.onClick()
  await harness.settle()
  const refreshButton = () => findNode(harness.output, node => node.type === 'button' && collectText(node) === '刷新')
  const before = harness.fetchCalls.length
  phase = 'throw'
  refreshButton().props.onClick()
  await harness.settle()
  assert.equal(harness.fetchCalls.length, before + 1)
  assert.ok(!collectText(harness.output).includes('刷新太快'), '失败后不应提示太快')
  phase = 'bad'
  refreshButton().props.onClick()
  await harness.settle()
  assert.equal(harness.fetchCalls.length, before + 2, 'payload.ok=false 后应允许立即重试')
  phase = 'ok'
  refreshButton().props.onClick()
  await harness.settle()
  assert.equal(harness.fetchCalls.length, before + 3)
  assert.equal(refreshButton().props.disabled, false, '成功后 refreshing 应复位')
  refreshButton().props.onClick()
  await harness.settle()
  assert.equal(harness.fetchCalls.length, before + 3, '成功后 15 秒内应被防抖拦截')
  assert.ok(collectText(harness.output).includes('刷新太快，请 15 秒后再试'))
})

test('复制诊断补入 host 行：configSource 与 credService 来源（prop / remote:credentials / remote.credentials / none）', async () => {
  const payload = { ...FULL_PAYLOAD, version: '1.5.0', host: { configSource: 'configEditor', dshVersion: '0.4.0-rc.1' }, config: { lowBalanceWarn: 20, locale: 'auto', showOtherPlans: false, notifyOnReset: 'all' } }
  const copyVia = async (ctxMode, p = payload) => {
    const harness = mountClient({ fetchImpl: fetchServing(p), ctxMode })
    await harness.mount('volcengine')
    findNode(harness.output, node => node.type === 'button').props.onClick()
    await harness.settle()
    findNode(harness.output, node => node.type === 'button' && collectText(node) === '设置').props.onClick()
    await harness.settle()
    findNode(harness.output, node => node.type === 'button' && collectText(node) === '复制诊断').props.onClick()
    await harness.settle()
    return harness.clipboardWrites[0]
  }
  assert.ok((await copyVia('prop')).includes('host: configSource=configEditor, credService=prop'))
  assert.ok((await copyVia('colon')).includes('host: configSource=configEditor, credService=remote:credentials'))
  assert.ok((await copyVia('dot')).includes('host: configSource=configEditor, credService=remote.credentials'))
  assert.ok((await copyVia('none')).includes('host: configSource=configEditor, credService=none'))
  // 新字段：config 行含 showOtherPlans / notifyOnReset；host 行含 dshVersion
  const full = await copyVia('prop')
  assert.ok(full.includes('config: lowBalanceWarn=20, locale=auto, showOtherPlans=false, notifyOnReset=all'), full)
  assert.ok(full.includes('host: configSource=configEditor, credService=prop, dshVersion=0.4.0-rc.1'), full)
  // 缺失 dshVersion 输出 none
  const noVersion = await copyVia('prop', { ...FULL_PAYLOAD, version: '1.5.0', host: { configSource: 'legacy' }, config: { lowBalanceWarn: 20, locale: 'auto', showOtherPlans: true, notifyOnReset: 'low' } })
  assert.ok(noVersion.includes('config: lowBalanceWarn=20, locale=auto, showOtherPlans=true, notifyOnReset=low'), noVersion)
  assert.ok(noVersion.includes('host: configSource=legacy, credService=prop, dshVersion=none'), noVersion)
  // 旧 payload 无 host 字段时安全回退 configSource=none
  assert.ok((await copyVia('prop', { ...FULL_PAYLOAD, version: '1.5.0' })).includes('host: configSource=none, credService=prop, dshVersion=none'))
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

/* ==================== v1.5.0 插件级重置监控 / 常驻浮窗 测试辅助 ==================== */
const WATCH_KEY = 'arku:reset-watch:v1'

function makeStorage(initial = {}) {
  const map = new Map(Object.entries(initial))
  return {
    map,
    getItem: key => map.has(key) ? map.get(key) : null,
    setItem: (key, value) => { map.set(String(key), String(value)) },
    removeItem: key => { map.delete(String(key)) },
  }
}

function findAllDomNodes(node, predicate, out = []) {
  if (!node || typeof node !== 'object') return out
  if (predicate(node)) out.push(node)
  for (const child of node.children ?? []) findAllDomNodes(child, predicate, out)
  return out
}
const toastsIn = harness => findAllDomNodes(harness.document.body, node => String(node.attributes?.class ?? '').split(/\s+/).includes('arku-toast'))
const byClass = (root, className) => findAllDomNodes(root, node => String(node.attributes?.class ?? '').split(/\s+/).includes(className))
const toastButton = (toast, text) => findAllDomNodes(toast, node => node.tagName === 'BUTTON' && node.textContent === text)[0]
const makeWatchWindow = (label, { resetAt, remaining = 85 } = {}) => ({
  label, used: null, total: null, percent: 100 - remaining, resetAt,
  pace: { remainingPercent: remaining, depleted: false, exhaustsBeforeReset: false, basis: null, ratePerHour: null, etaMs: null },
})
const makeVolcPayload = ({ windows = [], locale = 'zh', notifyOnReset = 'all', showOtherPlans = false, otherPlans, version = '1.5.0' } = {}) => ({
  ok: true, fetchedAt: new Date().toISOString(), version,
  route: { provider: 'volcengine', volcengine: true, mode: 'agent-plan', tag: 'Agent Plan' },
  account: { label: 'AKLT…1234', source: 'env' },
  items: [{ product: 'agent-plan', label: 'Agent Plan', windows }],
  balance: { availableBalance: '64.20', currency: 'CNY' },
  config: { lowBalanceWarn: 20, locale, showOtherPlans, notifyOnReset },
  ...(otherPlans ? { otherPlans } : {}),
})
const makeNonVolcPayload = ({ locale = 'zh', notifyOnReset = 'all' } = {}) => ({
  ok: true, version: '1.5.0', route: { provider: 'deepseek-account', volcengine: false, mode: null, tag: null }, items: [],
  config: { lowBalanceWarn: 20, locale, showOtherPlans: false, notifyOnReset }, host: { configSource: 'none', dshVersion: null },
})

test('跨模型重置提醒：火山记录 → 切非火山（pill 隐藏、等待期零轮询）→ 跨点一次校验 → 常驻浮窗（zh），手动关闭才消失', async () => {
  const clock = { t: Date.parse('2026-12-28T12:00:00.000Z') }
  const resetAt = new Date(clock.t + 60000).toISOString()
  const freshResetAt = new Date(clock.t + 5 * 3600 * 1000).toISOString()
  const initial = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt, remaining: 85 })] })
  const fresh = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt: freshResetAt, remaining: 100 })] })
  const nonVolc = makeNonVolcPayload()
  const storage = makeStorage()
  const harness = mountClient({
    fetchImpl: async url => ({ json: async () => url.includes('refresh=1') ? fresh : url.includes('provider=deepseek-account') ? nonVolc : initial }),
    clock, storage,
  })
  await harness.mount('volcengine')
  let saved = JSON.parse(storage.getItem(WATCH_KEY))
  assert.equal(saved.targets['agent-plan:5h'].minRemaining, 85)
  assert.equal(saved.targets['agent-plan:5h'].provider, 'volcengine')
  assert.equal(saved.mode, 'all')
  assert.equal(saved.lang, 'zh')
  const monitorTimer = harness.timers.find(timer => timer.ms === 30000)
  // 切到非火山模型：pill 完全不渲染
  await harness.switchProvider('deepseek-account')
  assert.equal(harness.output, null)
  const afterSwitch = harness.fetchCalls.length
  assert.ok(harness.fetchCalls.at(-1).includes('provider=deepseek-account'))
  // 尚未跨过 resetAt + 5s：本地时钟 tick 零网络请求
  clock.t = Date.parse(resetAt) + 4000
  monitorTimer.fn()
  await harness.settle()
  assert.equal(harness.fetchCalls.length, afterSwitch, '等待期间不得轮询任何上游接口')
  assert.equal(toastsIn(harness).length, 0)
  // 跨过 resetAt + 5s：一次性 refresh 校验 + 常驻浮窗
  clock.t = Date.parse(resetAt) + 5000
  monitorTimer.fn()
  await harness.settle()
  assert.equal(harness.fetchCalls.length, afterSwitch + 1)
  assert.ok(harness.fetchCalls.at(-1).includes('/api/ark-plan-usage?refresh=1&provider=volcengine'), harness.fetchCalls.at(-1))
  assert.equal(harness.output, null, '后台校验不得恢复非火山会话的 pill')
  const toasts = toastsIn(harness)
  assert.equal(toasts.length, 1)
  const toast = toasts[0]
  assert.equal(toast.attributes.role, 'status')
  assert.equal(toast.attributes['aria-live'], 'polite')
  assert.ok(toast.textContent.includes('火山方舟额度已刷新'), toast.textContent)
  assert.ok(toast.textContent.includes('Agent Plan 5h 额度已刷新 · 当前剩 100%'), toast.textContent)
  assert.ok(toastButton(toast, '知道了'), '应有「知道了」按钮')
  assert.ok(toastButton(toast, '×'), '应有右上角 × 关闭按钮')
  assert.equal(findAllDomNodes(toast, node => node.tagName === 'SVG').length, 1, '应含 GaugeIcon svg')
  assert.equal(findAllDomNodes(toast, node => node.tagName === 'PATH').length, 3)
  saved = JSON.parse(storage.getItem(WATCH_KEY))
  assert.ok(saved.notified.includes(`agent-plan:5h:${resetAt}`))
  assert.equal(saved.targets['agent-plan:5h'].resetAt, freshResetAt, '校验成功应回写新周期 resetAt')
  assert.equal(saved.targets['agent-plan:5h'].minRemaining, 100)
  // 再 tick：无额外请求，浮窗常驻不自动消失
  clock.t += 30000
  monitorTimer.fn()
  await harness.settle()
  assert.equal(harness.fetchCalls.length, afterSwitch + 1)
  assert.equal(toastsIn(harness).length, 1)
  // 手动点「知道了」才消失
  toastButton(toast, '知道了').click()
  assert.equal(toastsIn(harness).length, 0)
})

test('三档策略：off 不弹、low 仅 minRemaining <= 20（含 0）、all 对 < 100 弹并跳过未消耗的 100%；中英文案', async () => {
  const runPolicy = async ({ mode, remaining, locale = 'zh' }) => {
    const clock = { t: Date.parse('2026-12-28T12:00:00.000Z') }
    const resetAt = new Date(clock.t + 60000).toISOString()
    const freshResetAt = new Date(clock.t + 5 * 3600 * 1000).toISOString()
    const initial = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt, remaining })], locale, notifyOnReset: mode })
    const fresh = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt: freshResetAt, remaining: 100 })], locale, notifyOnReset: mode })
    const storage = makeStorage()
    const harness = mountClient({ fetchImpl: async url => ({ json: async () => url.includes('refresh=1') ? fresh : initial }), clock, storage })
    await harness.mount('volcengine')
    const before = harness.fetchCalls.length
    clock.t = Date.parse(resetAt) + 5000
    harness.timers.find(timer => timer.ms === 30000).fn()
    await harness.settle()
    return { toasts: toastsIn(harness), extraFetch: harness.fetchCalls.length - before, saved: JSON.parse(storage.getItem(WATCH_KEY)) }
  }
  const off = await runPolicy({ mode: 'off', remaining: 10 })
  assert.equal(off.toasts.length, 0)
  assert.equal(off.extraFetch, 0)
  assert.equal(off.saved.notified.length, 0)
  assert.ok(off.saved.targets['agent-plan:5h'], 'off 仅抑制提醒，不清除跟踪目标')
  const low20 = await runPolicy({ mode: 'low', remaining: 20 })
  assert.equal(low20.toasts.length, 1)
  assert.equal(low20.extraFetch, 1)
  assert.equal(low20.saved.notified.length, 1)
  assert.equal((await runPolicy({ mode: 'low', remaining: 21 })).toasts.length, 0)
  assert.equal((await runPolicy({ mode: 'low', remaining: 0 })).toasts.length, 1, '耗尽 0% 也应提醒')
  const all99 = await runPolicy({ mode: 'all', remaining: 99 })
  assert.equal(all99.toasts.length, 1)
  assert.equal(all99.extraFetch, 1)
  const all100 = await runPolicy({ mode: 'all', remaining: 100 })
  assert.equal(all100.toasts.length, 0, 'all 应跳过完全未动用的 100% 窗口')
  assert.equal(all100.extraFetch, 0)
  assert.equal(all100.saved.notified.length, 0)
  // 英文策略触发（low 20）
  const en = await runPolicy({ mode: 'low', remaining: 20, locale: 'en' })
  assert.equal(en.toasts.length, 1)
  const enToast = en.toasts[0]
  assert.ok(enToast.textContent.includes('Volcengine Ark quota refreshed'), enToast.textContent)
  assert.ok(enToast.textContent.includes('Agent Plan 5h quota refreshed · 100% left'), enToast.textContent)
  assert.ok(toastButton(enToast, 'Got it'))
})

test('窗口全覆盖与合并：5h / weekly / monthly 同刻跨点只发 1 次校验并合并在一张浮窗（忽略 daily）；后续新到期窗口追加到同一浮窗，× 关闭', async () => {
  const clock = { t: Date.parse('2026-12-28T12:00:00.000Z') }
  const resetAt = new Date(clock.t + 60000).toISOString()
  const nextAt = new Date(clock.t + 5 * 3600 * 1000).toISOString()
  const initial = makeVolcPayload({
    windows: [
      makeWatchWindow('5h', { resetAt, remaining: 80 }),
      makeWatchWindow('weekly', { resetAt, remaining: 70 }),
      makeWatchWindow('monthly', { resetAt, remaining: 60 }),
      makeWatchWindow('daily', { resetAt, remaining: 10 }),
    ],
  })
  const fresh = makeVolcPayload({
    windows: [
      makeWatchWindow('5h', { resetAt: nextAt, remaining: 100 }),
      makeWatchWindow('weekly', { resetAt: new Date(clock.t + 8 * 24 * 3600 * 1000).toISOString(), remaining: 100 }),
      makeWatchWindow('monthly', { resetAt: new Date(clock.t + 40 * 24 * 3600 * 1000).toISOString(), remaining: 100 }),
    ],
  })
  const storage = makeStorage()
  const harness = mountClient({ fetchImpl: async url => ({ json: async () => url.includes('refresh=1') ? fresh : initial }), clock, storage })
  await harness.mount('volcengine')
  const before = harness.fetchCalls.length
  clock.t = Date.parse(resetAt) + 5000
  const monitorTimer = harness.timers.find(timer => timer.ms === 30000)
  monitorTimer.fn()
  await harness.settle()
  assert.equal(harness.fetchCalls.length, before + 1, '同一 tick 多窗口同 provider 只发至多 1 次校验')
  assert.equal(toastsIn(harness).length, 1)
  const toast = toastsIn(harness)[0]
  const lines = byClass(toast, 'arku-toast-line')
  assert.equal(lines.length, 3, '5h / weekly / monthly 合并为 3 行，daily 被忽略')
  assert.ok(lines.some(line => line.textContent.includes('Agent Plan 5h 额度已刷新 · 当前剩 100%')))
  assert.ok(lines.some(line => line.textContent.includes('Agent Plan 周 额度已刷新 · 当前剩 100%')))
  assert.ok(lines.some(line => line.textContent.includes('Agent Plan 月 额度已刷新 · 当前剩 100%')))
  assert.ok(!toast.textContent.includes('daily'))
  const saved = JSON.parse(storage.getItem(WATCH_KEY))
  assert.deepEqual(Object.keys(saved.targets).sort(), ['agent-plan:5h', 'agent-plan:monthly', 'agent-plan:weekly'])
  assert.equal(saved.notified.length, 3)
  // 追加场景：同一浮窗未关闭时后续又有新窗口到期 → 同根节点追加行，不出现第二张
  const clock2 = { t: Date.parse('2026-12-28T12:00:00.000Z') }
  const earlyAt = new Date(clock2.t + 60000).toISOString()
  const lateAt = new Date(clock2.t + 120000).toISOString()
  const freshEarlyAt = new Date(clock2.t + 5 * 3600 * 1000).toISOString()
  const freshLateAt = new Date(clock2.t + 8 * 24 * 3600 * 1000).toISOString()
  const initial2 = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt: earlyAt, remaining: 80 }), makeWatchWindow('weekly', { resetAt: lateAt, remaining: 70 })] })
  let refreshCount = 0
  const harness2 = mountClient({
    fetchImpl: async url => {
      if (url.includes('refresh=1')) {
        refreshCount++
        if (refreshCount === 1) return { json: async () => makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt: freshEarlyAt, remaining: 100 }), makeWatchWindow('weekly', { resetAt: lateAt, remaining: 70 })] }) }
        return { json: async () => makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt: freshEarlyAt, remaining: 100 }), makeWatchWindow('weekly', { resetAt: freshLateAt, remaining: 100 })] }) }
      }
      return { json: async () => initial2 }
    },
    clock: clock2,
  })
  await harness2.mount('volcengine')
  const monitor2 = harness2.timers.find(timer => timer.ms === 30000)
  clock2.t = Date.parse(earlyAt) + 5000
  monitor2.fn()
  await harness2.settle()
  const firstToast = toastsIn(harness2)[0]
  assert.equal(firstToast && byClass(firstToast, 'arku-toast-line').length, 1)
  clock2.t = Date.parse(lateAt) + 5000
  monitor2.fn()
  await harness2.settle()
  assert.equal(toastsIn(harness2).length, 1, '新到期窗口应合并进现有浮窗，不堆叠第二张')
  assert.equal(toastsIn(harness2)[0], firstToast, '沿用同一浮窗根节点')
  assert.equal(byClass(firstToast, 'arku-toast-line').length, 2)
  assert.ok(firstToast.textContent.includes('Agent Plan 5h 额度已刷新 · 当前剩 100%'))
  assert.ok(firstToast.textContent.includes('Agent Plan 周 额度已刷新 · 当前剩 100%'))
  assert.equal(refreshCount, 2)
  // × 关闭按钮
  toastButton(firstToast, '×').click()
  assert.equal(toastsIn(harness2).length, 0)
})

test('校验失败降级仍弹窗、持久化去重（含重启）；>24h 陈旧目标静默清理；notified 保留最近 64 条', async () => {
  const clock = { t: Date.parse('2026-12-28T12:00:00.000Z') }
  const resetAt = new Date(clock.t + 60000).toISOString()
  const payload = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt, remaining: 60 })] })
  const storage = makeStorage()
  const offline = async url => { if (url.includes('refresh=1')) throw new Error('offline'); return { json: async () => payload } }
  const harness = mountClient({ fetchImpl: offline, clock, storage })
  await harness.mount('volcengine')
  const before = harness.fetchCalls.length
  clock.t = Date.parse(resetAt) + 5000
  harness.timers.find(timer => timer.ms === 30000).fn()
  await harness.settle()
  assert.equal(harness.fetchCalls.length, before + 1)
  const toast = toastsIn(harness)[0]
  assert.ok(toast && toast.textContent.includes('Agent Plan 5h 额度已到重置时间'), toast?.textContent)
  assert.ok(!toast.textContent.includes('当前剩'), '校验失败不得伪造最新余量')
  let saved = JSON.parse(storage.getItem(WATCH_KEY))
  assert.ok(saved.notified.includes(`agent-plan:5h:${resetAt}`))
  // 同一 resetAt 已 notified：再 tick 不重复校验 / 不重复追加行
  harness.timers.find(timer => timer.ms === 30000).fn()
  await harness.settle()
  assert.equal(harness.fetchCalls.length, before + 1)
  assert.equal(byClass(toast, 'arku-toast-line').length, 1)
  // 重启（共享 localStorage）：已通知集合持久化 → 不再弹 / 不再校验
  harness.dispose()
  const second = mountClient({ fetchImpl: offline, clock, storage })
  await second.mount('volcengine')
  const secondBefore = second.fetchCalls.length
  second.timers.find(timer => timer.ms === 30000).fn()
  await second.settle()
  assert.equal(second.fetchCalls.length, secondBefore)
  assert.equal(toastsIn(second).length, 0)

  // >24h 陈旧目标：静默删除，不弹窗、不请求
  const staleClock = { t: Date.parse('2026-12-28T12:00:00.000Z') }
  const staleAt = new Date(staleClock.t - 25 * 3600 * 1000).toISOString()
  const stalePayload = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt: staleAt, remaining: 50 })] })
  const staleStorage = makeStorage()
  const staleHarness = mountClient({ fetchImpl: fetchServing(stalePayload), clock: staleClock, storage: staleStorage })
  await staleHarness.mount('volcengine')
  assert.ok(JSON.parse(staleStorage.getItem(WATCH_KEY)).targets['agent-plan:5h'])
  const staleBefore = staleHarness.fetchCalls.length
  staleHarness.timers.find(timer => timer.ms === 30000).fn()
  await staleHarness.settle()
  const staleSaved = JSON.parse(staleStorage.getItem(WATCH_KEY))
  assert.equal(staleSaved.targets['agent-plan:5h'], undefined, '超过 24h 的陈旧目标应被静默删除')
  assert.equal(staleSaved.notified.length, 0)
  assert.equal(toastsIn(staleHarness).length, 0)
  assert.equal(staleHarness.fetchCalls.length, staleBefore)

  // notified 上限 64：预置 64 条旧键，新通知挤掉最旧一条
  const capClock = { t: Date.parse('2026-12-28T12:00:00.000Z') }
  const capResetAt = new Date(capClock.t - 6000).toISOString()
  const capPayload = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt: capResetAt, remaining: 80 })] })
  const oldKeys = Array.from({ length: 64 }, (_, index) => `old:${index}`)
  const capStorage = makeStorage({ [WATCH_KEY]: JSON.stringify({ targets: {}, notified: oldKeys, mode: 'all', lang: 'zh' }) })
  const capHarness = mountClient({ fetchImpl: fetchServing(capPayload), clock: capClock, storage: capStorage })
  await capHarness.mount('volcengine')
  capHarness.timers.find(timer => timer.ms === 30000).fn()
  await capHarness.settle()
  const capSaved = JSON.parse(capStorage.getItem(WATCH_KEY))
  assert.equal(capSaved.notified.length, 64)
  assert.equal(capSaved.notified[63], `agent-plan:5h:${capResetAt}`)
  assert.ok(!capSaved.notified.includes('old:0'), '超过上限应裁剪最旧的一条')
  assert.equal(capSaved.notified.filter(key => key.startsWith('old:')).length, 63)
  assert.equal(toastsIn(capHarness).length, 1)
})

test('后台系统通知补位：仅 document.hidden && permission=granted 时 new Notification；绝不 requestPermission；异常静默；中英标题', async () => {
  const runNote = async ({ hidden, notification, locale = 'zh' }) => {
    const clock = { t: Date.parse('2026-12-28T12:00:00.000Z') }
    const resetAt = new Date(clock.t + 60000).toISOString()
    const freshResetAt = new Date(clock.t + 5 * 3600 * 1000).toISOString()
    const initial = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt, remaining: 80 })], locale })
    const fresh = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt: freshResetAt, remaining: 100 })], locale })
    const harness = mountClient({ fetchImpl: async url => ({ json: async () => url.includes('refresh=1') ? fresh : initial }), clock, notification })
    await harness.mount('volcengine')
    harness.document.hidden = hidden
    clock.t = Date.parse(resetAt) + 5000
    harness.timers.find(timer => timer.ms === 30000).fn()
    await harness.settle()
    return harness
  }
  const granted = { permission: 'granted', instances: [] }
  const hiddenHarness = await runNote({ hidden: true, notification: granted })
  assert.equal(toastsIn(hiddenHarness).length, 1, '后台也生成应用内浮窗（回到前台可见）')
  assert.equal(granted.instances.length, 1)
  assert.equal(granted.instances[0].title, '火山方舟额度已刷新')
  assert.ok(granted.instances[0].options.body.includes('Agent Plan 5h 额度已刷新 · 当前剩 100%'), granted.instances[0].options.body)
  assert.ok(typeof granted.instances[0].options.tag === 'string' && granted.instances[0].options.tag.length > 0)
  assert.equal(granted.requestPermissionCalls ?? 0, 0, '绝不主动调用 Notification.requestPermission()')
  // 可见时即使 granted 也不发系统通知
  const visibleNote = { permission: 'granted', instances: [] }
  const visibleHarness = await runNote({ hidden: false, notification: visibleNote })
  assert.equal(toastsIn(visibleHarness).length, 1)
  assert.equal(visibleNote.instances.length, 0)
  // permission !== granted：不尝试
  const denied = { permission: 'default', instances: [] }
  const deniedHarness = await runNote({ hidden: true, notification: denied })
  assert.equal(toastsIn(deniedHarness).length, 1)
  assert.equal(denied.instances.length, 0)
  assert.equal(denied.requestPermissionCalls ?? 0, 0)
  // 构造抛异常：静默降级，不抛未捕获异常，浮窗仍正常
  const throwing = { permission: 'granted', instances: [], throwOnConstruct: true }
  const throwingHarness = await runNote({ hidden: true, notification: throwing })
  assert.equal(toastsIn(throwingHarness).length, 1)
  assert.equal(throwing.instances.length, 0)
  // 英文标题 / 正文
  const enNote = { permission: 'granted', instances: [] }
  await runNote({ hidden: true, notification: enNote, locale: 'en' })
  assert.equal(enNote.instances.length, 1)
  assert.equal(enNote.instances[0].title, 'Volcengine Ark quota refreshed')
  assert.ok(enNote.instances[0].options.body.includes('Agent Plan 5h quota refreshed · 100% left'), enNote.instances[0].options.body)
})

test('dispose 清理：清除监控定时器、移除 visibilitychange 监听、移除浮窗 DOM；之后 tick 不再校验/弹窗', async () => {
  const clock = { t: Date.parse('2026-12-28T12:00:00.000Z') }
  const resetAt = new Date(clock.t + 60000).toISOString()
  const freshResetAt = new Date(clock.t + 5 * 3600 * 1000).toISOString()
  const initial = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt, remaining: 80 })] })
  const fresh = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt: freshResetAt, remaining: 100 })] })
  const harness = mountClient({ fetchImpl: async url => ({ json: async () => url.includes('refresh=1') ? fresh : initial }), clock })
  await harness.mount('volcengine')
  const monitorTimer = harness.timers.find(timer => timer.ms === 30000)
  const listenersBefore = harness.docListeners.visibilitychange.length
  clock.t = Date.parse(resetAt) + 5000
  monitorTimer.fn()
  await harness.settle()
  assert.equal(toastsIn(harness).length, 1)
  assert.equal(harness.disposeHandlers.length, 1, 'apply 应通过 ctx.on(dispose) 注册清理')
  harness.dispose()
  assert.ok(harness.clearedTimers.has(monitorTimer.id), 'dispose 应 clearInterval 监控定时器')
  assert.equal(harness.docListeners.visibilitychange.length, listenersBefore - 1, 'dispose 应移除监控 visibilitychange 监听')
  assert.equal(toastsIn(harness).length, 0, 'dispose 应移除浮窗 DOM')
  const afterDispose = harness.fetchCalls.length
  monitorTimer.fn()
  await harness.settle()
  assert.equal(harness.fetchCalls.length, afterDispose, 'disposed 后 tick 不应再发校验请求')
  assert.equal(toastsIn(harness).length, 0)
})

test('监控器脱离 dock 生命周期：未挂载 slot 的新实例沿用持久化的 targets / mode / lang；off 抑制、low+en 触发英文浮窗；localStorage 抛错时降级内存', async () => {
  const clock = { t: Date.parse('2026-12-28T12:00:00.000Z') }
  const resetAt = new Date(clock.t + 60000).toISOString()
  const freshResetAt = new Date(clock.t + 5 * 3600 * 1000).toISOString()
  const fresh = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt: freshResetAt, remaining: 100 })], locale: 'en', notifyOnReset: 'low' })
  const storedTarget = { product: 'agent-plan', label: 'Agent Plan', windowLabel: '5h', resetAt, minRemaining: 15, provider: 'volcengine', updatedAt: clock.t }
  // off：未挂载 slot，但监控器照常运行并按持久化 mode 抑制提醒
  const offStorage = makeStorage({ [WATCH_KEY]: JSON.stringify({ targets: { 'agent-plan:5h': storedTarget }, notified: [], mode: 'off', lang: 'en' }) })
  const offHarness = mountClient({ fetchImpl: async () => ({ json: async () => fresh }), clock, storage: offStorage })
  assert.equal(offHarness.output, null, '未调用 mount，slot 未渲染')
  assert.ok(offHarness.timers.some(timer => timer.ms === 30000), 'apply 顶层即创建监控定时器（不依赖 dock 挂载）')
  clock.t = Date.parse(resetAt) + 5000
  offHarness.timers.find(timer => timer.ms === 30000).fn()
  await offHarness.settle()
  assert.equal(toastsIn(offHarness).length, 0, '持久化 mode=off 时不提醒')
  assert.equal(offHarness.fetchCalls.length, 0)
  // low + lang=en：新实例未挂载 slot 也能按持久化策略触发，并使用持久化英文语言弹窗 / 校验
  const lowStorage = makeStorage({ [WATCH_KEY]: JSON.stringify({ targets: { 'agent-plan:5h': storedTarget }, notified: [], mode: 'low', lang: 'en' }) })
  const lowClock = { t: Date.parse('2026-12-28T12:00:00.000Z') + 65000 }
  const lowHarness = mountClient({ fetchImpl: async url => ({ json: async () => url.includes('refresh=1') ? fresh : makeNonVolcPayload({ locale: 'zh' }) }), clock: lowClock, storage: lowStorage })
  lowHarness.timers.find(timer => timer.ms === 30000).fn()
  await lowHarness.settle()
  assert.equal(lowHarness.fetchCalls.length, 1)
  assert.ok(lowHarness.fetchCalls[0].includes('refresh=1&provider=volcengine'))
  const lowToast = toastsIn(lowHarness)[0]
  assert.ok(lowToast, '应显示浮窗')
  assert.ok(lowToast.textContent.includes('Volcengine Ark quota refreshed'), lowToast.textContent)
  assert.ok(lowToast.textContent.includes('Agent Plan 5h quota refreshed · 100% left'), lowToast.textContent)
  assert.ok(toastButton(lowToast, 'Got it'))
  // localStorage 读写抛错：不抛出、自动降级内存状态，提醒仍工作
  const badStorage = { getItem() { throw new Error('storage blocked') }, setItem() { throw new Error('storage blocked') } }
  const badClock = { t: Date.parse('2026-12-28T12:00:00.000Z') }
  const badResetAt = new Date(badClock.t + 60000).toISOString()
  const badInitial = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt: badResetAt, remaining: 80 })] })
  const badFresh = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt: new Date(badClock.t + 5 * 3600 * 1000).toISOString(), remaining: 100 })] })
  const badHarness = mountClient({ fetchImpl: async url => ({ json: async () => url.includes('refresh=1') ? badFresh : badInitial }), clock: badClock, storage: badStorage })
  await badHarness.mount('volcengine')
  badClock.t = Date.parse(badResetAt) + 5000
  badHarness.timers.find(timer => timer.ms === 30000).fn()
  await badHarness.settle()
  assert.equal(toastsIn(badHarness).length, 1, 'localStorage 不可用时仍以内存状态正常提醒')
  assert.ok(toastsIn(badHarness)[0].textContent.includes('Agent Plan 5h 额度已刷新 · 当前剩 100%'))
})

test('停留在火山模型：组件 load(true) 先返回新周期 → observe 直接弹刷新浮窗，不再发二次校验、后续 check 不重复弹', async () => {
  const clock = { t: Date.parse('2026-12-28T12:00:00.000Z') }
  const oldResetAt = new Date(clock.t + 60000).toISOString()
  const newResetAt = new Date(clock.t + 5 * 3600 * 1000).toISOString()
  const initial = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt: oldResetAt, remaining: 85 })] })
  const fresh = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt: newResetAt, remaining: 100 })] })
  const storage = makeStorage()
  const harness = mountClient({ fetchImpl: async url => ({ json: async () => url.includes('refresh=1') ? fresh : initial }), clock, storage })
  await harness.mount('volcengine')
  const monitorTimer = harness.timers.find(timer => timer.ms === 30000)
  findNode(harness.output, node => node.type === 'button').props.onClick()
  await harness.settle()
  const before = harness.fetchCalls.length
  // 到点但尚未调用 monitor.check()；组件手动刷新先拿到新周期 resetAt
  clock.t = Date.parse(oldResetAt) + 5000
  findNode(harness.output, node => node.type === 'button' && collectText(node) === '刷新').props.onClick()
  await harness.settle()
  assert.equal(harness.fetchCalls.length, before + 1)
  assert.ok(harness.fetchCalls.at(-1).includes('refresh=1&provider=volcengine'))
  const toasts = toastsIn(harness)
  assert.equal(toasts.length, 1, 'observe 检测到周期前滚后应立即弹出刷新浮窗')
  assert.ok(toasts[0].textContent.includes('Agent Plan 5h 额度已刷新 · 当前剩 100%'), toasts[0].textContent)
  let saved = JSON.parse(storage.getItem(WATCH_KEY))
  assert.ok(saved.notified.includes(`agent-plan:5h:${oldResetAt}`), '前滚确认应立即写入 notified')
  assert.equal(saved.targets['agent-plan:5h'].resetAt, newResetAt)
  assert.equal(saved.targets['agent-plan:5h'].minRemaining, 100)
  // 后续 monitor.check：新周期未到点且旧键已 notified → 不再发 refresh 校验、不重复弹/追加行
  monitorTimer.fn()
  await harness.settle()
  assert.equal(harness.fetchCalls.length, before + 1, '不应为同一重置重复发 refresh=1 校验')
  assert.equal(toastsIn(harness).length, 1)
  assert.equal(byClass(toastsIn(harness)[0], 'arku-toast-line').length, 1)
  saved = JSON.parse(storage.getItem(WATCH_KEY))
  assert.equal(saved.notified.filter(key => key === `agent-plan:5h:${oldResetAt}`).length, 1)
})

test('校验返回 stale 旧快照或相同 resetAt 且余量未增 → 降级「已到重置时间」，绝不误报「已刷新 · 当前剩 0%」', async () => {
  const baseTime = Date.parse('2026-12-28T12:00:00.000Z')
  const runDue = async makeFresh => {
    const clock = { t: baseTime }
    const resetAt = new Date(baseTime + 60000).toISOString()
    const initial = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt, remaining: 30 })] })
    const storage = makeStorage()
    const harness = mountClient({ fetchImpl: async url => ({ json: async () => url.includes('refresh=1') ? makeFresh(resetAt) : initial }), clock, storage })
    await harness.mount('volcengine')
    clock.t = Date.parse(resetAt) + 5000
    harness.timers.find(timer => timer.ms === 30000).fn()
    await harness.settle()
    return { harness, storage, toast: toastsIn(harness)[0], resetAt }
  }
  // 1) stale 快照（旧 0% 数据）不得污染跟踪状态，也不得冒充已刷新数据
  const staleResult = await runDue(resetAt => {
    const payload = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt, remaining: 0 })] })
    payload.items = payload.items.map(item => ({ ...item, stale: true, staleFrom: new Date(baseTime).toISOString() }))
    return payload
  })
  assert.ok(staleResult.toast, '失败降级仍应弹出提醒')
  const staleLines = byClass(staleResult.toast, 'arku-toast-line').map(node => node.textContent)
  assert.equal(staleLines.length, 1)
  assert.equal(staleLines[0], 'Agent Plan 5h 额度已到重置时间', staleResult.toast.textContent)
  assert.ok(!staleLines[0].includes('已刷新'), staleLines[0])
  assert.ok(!staleLines[0].includes('当前剩 0%'), '绝不能出现「已刷新 · 当前剩 0%」矛盾文案')
  const staleSaved = JSON.parse(staleResult.storage.getItem(WATCH_KEY))
  assert.equal(staleSaved.targets['agent-plan:5h'].resetAt, staleResult.resetAt)
  assert.equal(staleSaved.targets['agent-plan:5h'].minRemaining, 30, 'stale 旧快照不应把 minRemaining 污染为 0')
  // 2) 非 stale 但 resetAt 未变且余量未增加 → 同样降级
  const sameResult = await runDue(resetAt => makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt, remaining: 0 })] }))
  assert.ok(sameResult.toast)
  const sameLines = byClass(sameResult.toast, 'arku-toast-line').map(node => node.textContent)
  assert.equal(sameLines.length, 1)
  assert.equal(sameLines[0], 'Agent Plan 5h 额度已到重置时间', sameResult.toast.textContent)
  assert.ok(!sameLines[0].includes('已刷新'), sameLines[0])
  assert.ok(!sameLines[0].includes('当前剩 0%'), sameLines[0])
})

test('weekly / monthly 弹窗双语标签：zh 周/月、en Weekly/Monthly（刷新与降级文案均映射 L.windowLabels）', async () => {
  const baseTime = Date.parse('2026-12-28T12:00:00.000Z')
  const runLabels = async ({ locale, fail = false }) => {
    const clock = { t: baseTime }
    const resetAt = new Date(baseTime + 60000).toISOString()
    const nextWeekAt = new Date(baseTime + 8 * 24 * 3600 * 1000).toISOString()
    const nextMonthAt = new Date(baseTime + 40 * 24 * 3600 * 1000).toISOString()
    const initial = makeVolcPayload({
      locale,
      windows: [makeWatchWindow('weekly', { resetAt, remaining: 87 }), makeWatchWindow('monthly', { resetAt, remaining: 62 })],
    })
    const fresh = fail
      ? makeVolcPayload({ locale, windows: [makeWatchWindow('weekly', { resetAt, remaining: 0 }), makeWatchWindow('monthly', { resetAt, remaining: 0 })] })
      : makeVolcPayload({ locale, windows: [makeWatchWindow('weekly', { resetAt: nextWeekAt, remaining: 100 }), makeWatchWindow('monthly', { resetAt: nextMonthAt, remaining: 100 })] })
    const harness = mountClient({ fetchImpl: async url => ({ json: async () => url.includes('refresh=1') ? fresh : initial }), clock })
    await harness.mount('volcengine')
    clock.t = Date.parse(resetAt) + 5000
    harness.timers.find(timer => timer.ms === 30000).fn()
    await harness.settle()
    return toastsIn(harness)[0]
  }
  const zh = await runLabels({ locale: 'zh' })
  assert.ok(zh && zh.textContent.includes('Agent Plan 周 额度已刷新 · 当前剩 100%'), zh?.textContent)
  assert.ok(zh.textContent.includes('Agent Plan 月 额度已刷新 · 当前剩 100%'), zh.textContent)
  assert.ok(!zh.textContent.includes('weekly') && !zh.textContent.includes('monthly'), 'zh 文案不应泄露原始窗口键')
  const en = await runLabels({ locale: 'en' })
  assert.ok(en && en.textContent.includes('Agent Plan Weekly quota refreshed · 100% left'), en?.textContent)
  assert.ok(en.textContent.includes('Agent Plan Monthly quota refreshed · 100% left'), en.textContent)
  assert.ok(!en.textContent.includes('weekly') && !en.textContent.includes('monthly'), 'en 文案不应泄露原始窗口键')
  const enFail = await runLabels({ locale: 'en', fail: true })
  assert.ok(enFail && enFail.textContent.includes('Agent Plan Weekly quota reset time reached'), enFail?.textContent)
  assert.ok(enFail.textContent.includes('Agent Plan Monthly quota reset time reached'), enFail.textContent)
})

test('账号与凭据隔离：MISSING_CREDENTIALS 清空 targets/account 保留 mode/lang/notified；account.label 变更清空旧账号 targets', async () => {
  // 1) MISSING_CREDENTIALS：清除 AK/SK 后旧目标不再弹窗
  const clock = { t: Date.parse('2026-12-28T12:00:00.000Z') }
  const resetAt = new Date(clock.t + 60000).toISOString()
  const initial = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt, remaining: 80 })] })
  const missing = { ok: false, code: 'MISSING_CREDENTIALS', version: '1.5.1', route: ROUTE, config: { lowBalanceWarn: 20, locale: 'zh', showOtherPlans: false, notifyOnReset: 'all' } }
  const storage = makeStorage({ [WATCH_KEY]: JSON.stringify({ targets: {}, notified: ['prev:key'], mode: 'all', lang: 'zh', account: null }) })
  const harness = mountClient({ fetchImpl: async url => ({ json: async () => url.includes('refresh=1') ? missing : initial }), clock, storage })
  await harness.mount('volcengine')
  let saved = JSON.parse(storage.getItem(WATCH_KEY))
  assert.equal(saved.account, 'AKLT…1234')
  assert.ok(saved.targets['agent-plan:5h'])
  findNode(harness.output, node => node.type === 'button').props.onClick()
  await harness.settle()
  findNode(harness.output, node => node.type === 'button' && collectText(node) === '刷新').props.onClick()
  await harness.settle()
  saved = JSON.parse(storage.getItem(WATCH_KEY))
  assert.deepEqual(saved.targets, {}, 'MISSING_CREDENTIALS 应清空旧 targets')
  assert.equal(saved.account, null, 'MISSING_CREDENTIALS 应清空 account')
  assert.deepEqual(saved.notified, ['prev:key'], 'notified 应保留')
  assert.equal(saved.mode, 'all')
  assert.equal(saved.lang, 'zh')
  const afterMissing = harness.fetchCalls.length
  clock.t = Date.parse(resetAt) + 5000
  harness.timers.find(timer => timer.ms === 30000).fn()
  await harness.settle()
  assert.equal(harness.fetchCalls.length, afterMissing, '清空目标后到点不应再校验')
  assert.equal(toastsIn(harness).length, 0, '清除凭据后旧目标不应误弹')

  // 2) 切换火山账号（脱敏 account.label 变更）：先清空旧账号 targets，不再追踪旧账号窗口
  const clock2 = { t: Date.parse('2026-12-28T12:00:00.000Z') }
  const earlyAt = new Date(clock2.t + 60000).toISOString()
  const lateAt = new Date(clock2.t + 2 * 3600 * 1000).toISOString()
  const initialA = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt: earlyAt, remaining: 80 })] })
  initialA.account = { ...initialA.account, label: 'AKLT…1111' }
  const payloadB = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt: lateAt, remaining: 50 })] })
  payloadB.account = { ...payloadB.account, label: 'AKLT…2222' }
  const storage2 = makeStorage()
  const harness2 = mountClient({ fetchImpl: async url => ({ json: async () => url.includes('refresh=1') ? payloadB : initialA }), clock: clock2, storage: storage2 })
  await harness2.mount('volcengine')
  let saved2 = JSON.parse(storage2.getItem(WATCH_KEY))
  assert.equal(saved2.account, 'AKLT…1111')
  assert.equal(saved2.targets['agent-plan:5h'].resetAt, earlyAt)
  findNode(harness2.output, node => node.type === 'button').props.onClick()
  await harness2.settle()
  findNode(harness2.output, node => node.type === 'button' && collectText(node) === '刷新').props.onClick()
  await harness2.settle()
  saved2 = JSON.parse(storage2.getItem(WATCH_KEY))
  assert.equal(saved2.account, 'AKLT…2222')
  assert.equal(saved2.targets['agent-plan:5h'].resetAt, lateAt, '旧账号目标应被清空并仅记录新账号窗口')
  assert.equal(saved2.targets['agent-plan:5h'].minRemaining, 50)
  assert.ok(!saved2.notified.includes(`agent-plan:5h:${earlyAt}`), '账号切换不应把旧账号未通知目标当作本账号刷新')
  assert.equal(toastsIn(harness2).length, 0, '账号切换不应弹出旧账号的刷新提醒')
  const afterRefresh = harness2.fetchCalls.length
  clock2.t = Date.parse(earlyAt) + 5000 // 旧账号 resetAt 到点时刻；新账号 resetAt 尚未到
  harness2.timers.find(timer => timer.ms === 30000).fn()
  await harness2.settle()
  assert.equal(harness2.fetchCalls.length, afterRefresh, '旧账号目标已被清空，不应触发校验')
  assert.equal(toastsIn(harness2).length, 0)
})

test('浮窗 Esc 关闭与窄屏防溢出：toastRoot keydown Escape 调用 dismissToast；.arku-toast max-width 使用 min(340px, calc(100vw - 32px))', async () => {
  const clock = { t: Date.parse('2026-12-28T12:00:00.000Z') }
  const resetAt = new Date(clock.t + 60000).toISOString()
  const freshResetAt = new Date(clock.t + 5 * 3600 * 1000).toISOString()
  const initial = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt, remaining: 80 })] })
  const fresh = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt: freshResetAt, remaining: 100 })] })
  const harness = mountClient({ fetchImpl: async url => ({ json: async () => url.includes('refresh=1') ? fresh : initial }), clock })
  await harness.mount('volcengine')
  clock.t = Date.parse(resetAt) + 5000
  harness.timers.find(timer => timer.ms === 30000).fn()
  await harness.settle()
  const toast = toastsIn(harness)[0]
  assert.ok(toast)
  // 窄屏防溢出 CSS（ensureStyle 注入的样式节点）
  const styleNode = harness.document.head.children.find(node => node.id === 'arku-plan-usage-style')
  assert.ok(styleNode, '应注入样式节点')
  const css = styleNode.textContent
  assert.ok(css.includes('max-width: min(340px, calc(100vw - 32px))'), 'toast 应使用窄屏防溢出 max-width')
  // Esc 监听绑定在 toastRoot 上；非 Escape 不关闭
  const keydown = toast._listeners?.keydown
  assert.ok(Array.isArray(keydown) && keydown.length >= 1, 'toastRoot 应绑定 keydown 监听')
  keydown[0]({ key: 'Enter', preventDefault() {} })
  assert.equal(toastsIn(harness).length, 1, '非 Escape 键不应关闭浮窗')
  let prevented = false
  keydown[0]({ key: 'Escape', preventDefault() { prevented = true } })
  assert.equal(toastsIn(harness).length, 0, '焦点在浮窗内按 Escape 应关闭浮窗')
  assert.equal(prevented, true)
})
