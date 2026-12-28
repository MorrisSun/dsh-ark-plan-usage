/**
 * 客户端测试共享工具：真实 client.js 的 vm 挂载、最小 React/DOM/存储/通知桩与测试载荷。
 * 供 client-render / client-interactions / client-reset-monitor 三个测试文件共用。
 */
import fs from 'node:fs'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const clientCode = fs.readFileSync(fileURLToPath(new URL('../../client.js', import.meta.url)), 'utf8')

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

const FULL_PAYLOAD = {
  ok: true, fetchedAt: NOW_ISO, route: ROUTE,
  account: { label: 'AKLT…1234', source: 'env' },
  items: [{ product: 'agent-plan', label: 'Agent Plan', windows: [{ label: '5h', used: 440, total: 2000, percent: 22, resetAt: new Date(Date.now() + 7200000).toISOString(), pace: { remainingPercent: 78, depleted: false, exhaustsBeforeReset: false, resetInMs: 7200000 } }] }],
  balance: { availableBalance: '64.20', cashBalance: '80.00', currency: 'CNY' },
  config: { lowBalanceWarn: 20 },
}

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

export {
  loadDefinition, collectText, findNode, findAllNodes, mountClient, NOW_ISO, ROUTE, REFS, fetchServing, FULL_PAYLOAD, WATCH_KEY, makeStorage, findAllDomNodes, toastsIn, byClass, toastButton, makeWatchWindow, makeVolcPayload, makeNonVolcPayload,
}
