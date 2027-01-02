/**
 * index.js 集成级单元测试：mock fetch + mock ctx（零外部依赖，经 test/helpers/host-module-stub-loader.mjs 替换宿主包）。
 * 覆盖：非火山短路、401/403 不被旧快照掩盖、失败不进成功缓存、多路由/多账号隔离、方法与主机名校验。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { register } from 'node:module'

register('./helpers/host-module-stub-loader.mjs', import.meta.url)
const { apply, isValidApiHost } = await import('../index.js')

const NOW = Date.now()

/** GetAFPUsage / GetCodingPlanUsage / QueryBalanceAcct 的成功 Result。 */
const AFP_RESULT = {
  PlanType: 'small',
  AFPFiveHour: { Quota: 2000, Used: 100, ResetTime: NOW + 2 * 3600 * 1000, SubscribeTime: NOW - 3600 * 1000 },
  AFPWeekly: { Quota: 7000, Used: 700, ResetTime: NOW + 3 * 24 * 3600 * 1000 },
  AFPMonthly: { Quota: 20000, Used: 2000, ResetTime: NOW + 20 * 24 * 3600 * 1000 },
}
const CODING_RESULT = {
  PlanType: 'pro',
  QuotaUsage: [
    { Level: 'session', Percent: 30, ResetTimestamp: Math.floor((NOW + 2 * 3600 * 1000) / 1000) },
    { Level: 'weekly', Percent: 20, ResetTimestamp: Math.floor((NOW + 3 * 24 * 3600 * 1000) / 1000) },
    { Level: 'monthly', Percent: 10, ResetTimestamp: Math.floor((NOW + 20 * 24 * 3600 * 1000) / 1000) },
  ],
}
const BALANCE_RESULT = { AvailableBalance: '64.20', CashBalance: '80.00', Currency: 'CNY' }

function okBody(result) { return JSON.stringify({ Result: result }) }
function errorBody(code, message, status) { return JSON.stringify({ ResponseMetadata: { Error: { Code: code, Message: message } } }) }

/** 可编程的 fetch 桩：按 Action 分流，可切换成功/失败/抛错模式。 */
function createFetchMock() {
  const calls = []
  const mock = {
    calls,
    /** 'ok' | {status, code, message} | 'throw' */
    mode: 'ok',
    async fetch(url) {
      calls.push(String(url))
      const action = new URL(String(url)).searchParams.get('Action')
      if (mock.mode === 'throw') throw new Error('network down')
      if (mock.mode === 'ok') {
        const result = action === 'GetAFPUsage' ? AFP_RESULT : action === 'GetCodingPlanUsage' ? CODING_RESULT : BALANCE_RESULT
        return { ok: true, status: 200, text: async () => okBody(result) }
      }
      return { ok: false, status: mock.mode.status, text: async () => errorBody(mock.mode.code ?? 'Error', mock.mode.message ?? 'boom') }
    },
  }
  return mock
}

/** 构造 mock ctx + config；snapshotFile 指向临时目录，绝不触碰真实 ~/.dsh。 */
function createHarness({ officialAccessMode = null, piProviders = null, env = {}, credentialStore = null, configEditor = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arku-host-test-'))
  const routes = []
  const ctx = {
    __env: env,
    config: { resolveConfigByPackage: name => {
      if (name === 'dsh-volcengine-plugin') return officialAccessMode ? { accessMode: officialAccessMode } : null
      if (piProviders && (name === '@deepseek-ai/dsh-llm-pi-ai' || name === 'llm-pi-ai')) return { providers: piProviders }
      return null
    } },
    get(name) {
      if (name === 'credentials') return credentialStore
      if (name === 'configEditor') return configEditor // DSH 0.4.0-rc.1：ConfigEditor 服务（configuration() 读其它插件生效配置）
      return undefined
    },
    logger: { info: () => {} },
    effect() {},
    inject(deps, fn) { fn({ effect: () => {}, webServer: { register: def => routes.push(def) } }) },
  }
  const config = {
    accessKeyIdEnv: 'ARK_ACCESS_KEY_ID',
    accessKeySecretEnv: 'ARK_ACCESS_KEY_SECRET',
    region: 'cn-beijing',
    openApiHost: 'open.volcengineapi.com',
    products: ['agent-plan', 'coding-plan'],
    includeBalance: true,
    showOtherPlans: false,
    cacheSeconds: 60,
    requestTimeoutMs: 15000,
    snapshotFile: path.join(dir, 'snapshots.json'),
  }
  return { dir, routes, ctx, config }
}

async function applyOnce(harness) {
  await apply(harness.ctx, harness.config)
  const resource = path => harness.routes.find(def => def.path === path)?.resource
  return { resource }
}

async function getPayload(harness, resource, { provider = 'volcengine', refresh = false } = {}) {
  const params = new URLSearchParams({ provider })
  if (refresh) params.set('refresh', '1')
  const response = await resource('/api/ark-plan-usage')({ method: 'GET', url: `http://127.0.0.1/api/ark-plan-usage?${params}`, headers: {} })
  return { response, payload: await response.json() }
}

test('isValidApiHost：接受纯主机名，拒绝协议头/路径/查询/片段/@/空白/边界点', () => {
  for (const good of ['open.volcengineapi.com', 'localhost', '127.0.0.1', 'ARK-Host.Example:'.slice(0, -1)]) {
    assert.equal(isValidApiHost(good), true, good)
  }
  for (const bad of ['', '  ', 'https://evil.example', 'evil.example/x', 'x?y', 'x#y', 'x@y', 'x y', '.x', 'x.', 'x..y']) {
    assert.equal(isValidApiHost(bad), false, bad)
  }
})

test('非 GET 请求返回 405', async () => {
  const harness = createHarness()
  const { resource } = await applyOnce(harness)
  for (const route of ['/api/ark-plan-usage', '/api/ark-plan-usage/test']) {
    const response = await resource(route)({ method: 'POST', url: `http://127.0.0.1${route}`, headers: {} })
    assert.equal(response.status, 405)
    const body = await response.json()
    assert.equal(body.code, 'METHOD_NOT_ALLOWED')
  }
})

test('非火山路由短路：不读凭据、不发任何上游请求', async () => {
  const mock = createFetchMock()
  const originalFetch = globalThis.fetch
  globalThis.fetch = mock.fetch
  try {
    const harness = createHarness()
    const { resource } = await applyOnce(harness)
    const { payload } = await getPayload(harness, resource, { provider: 'deepseek-account' })
    assert.equal(payload.ok, true)
    assert.equal(payload.route.volcengine, false)
    assert.deepEqual(payload.items, [])
    assert.equal(payload.balance, undefined)
    assert.equal(payload.account, undefined)
    assert.equal(mock.calls.length, 0)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('Plan 401：凭证失效保留错误项，不被旧快照掩盖；失败的 refresh 不覆盖成功缓存', async () => {
  const mock = createFetchMock()
  const originalFetch = globalThis.fetch
  globalThis.fetch = mock.fetch
  try {
    const harness = createHarness({ env: { ARK_ACCESS_KEY_ID: 'AKLTaaaaaaaa1234', ARK_ACCESS_KEY_SECRET: 'sk-1' } })
    const { resource } = await applyOnce(harness)

    // 1) 首次成功：建立 lastGood 与缓存
    const first = await getPayload(harness, resource, { refresh: true })
    assert.equal(first.payload.items[0].error, undefined)
    assert.equal(first.payload.items[0].windows.length, 3)
    const callsAfterFirst = mock.calls.length

    // 2) 缓存命中：TTL 内不再发请求
    await getPayload(harness, resource)
    assert.equal(mock.calls.length, callsAfterFirst)

    // 3) refresh + 401：错误项保留，不用旧快照掩盖
    mock.mode = { status: 401, code: 'InvalidAccessKey', message: 'bad key' }
    const failed = await getPayload(harness, resource, { refresh: true })
    const failedItem = failed.payload.items[0]
    assert.equal(failedItem.error.code, 'CREDENTIAL')
    assert.equal(failedItem.stale, undefined)
    assert.deepEqual(failedItem.windows, [])
    assert.ok(mock.calls.length > callsAfterFirst)

    // 4) 失败的 refresh 不覆盖成功缓存：TTL 内非 refresh 请求仍命中上次成功结果（标准 TTL 语义）
    const callsBeforeRetry = mock.calls.length
    const served = await getPayload(harness, resource)
    assert.equal(mock.calls.length, callsBeforeRetry)
    assert.equal(served.payload.items[0].error, undefined)
    assert.equal(served.payload.items[0].windows.length, 3)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('Plan 失败结果不写成功缓存：TTL 内不带 refresh 仍会重新请求', async () => {
  const mock = createFetchMock()
  const originalFetch = globalThis.fetch
  globalThis.fetch = mock.fetch
  try {
    mock.mode = { status: 503, code: 'QuotaExceeded-Throttle', message: 'throttled' }
    const harness = createHarness({ env: { ARK_ACCESS_KEY_ID: 'AKLTaaaaaaaa1234', ARK_ACCESS_KEY_SECRET: 'sk-1' } })
    const { resource } = await applyOnce(harness)

    const first = await getPayload(harness, resource, { refresh: true })
    assert.equal(first.payload.items[0].error.code, 'UPSTREAM')
    const callsAfterFailure = mock.calls.length

    const second = await getPayload(harness, resource)
    assert.ok(mock.calls.length > callsAfterFailure)
    assert.equal(second.payload.items[0].error.code, 'UPSTREAM')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('多路由切换：planCache 分桶不互相击穿；lastGood 按套餐合并，跨套餐失败不回填', async () => {
  const mock = createFetchMock()
  const originalFetch = globalThis.fetch
  globalThis.fetch = mock.fetch
  try {
    const harness = createHarness({
      officialAccessMode: 'agent-plan',
      piProviders: { 'arkcli-coding': { baseURL: 'https://ark.cn-beijing.volces.com/api/coding/v3' } },
      env: { ARK_ACCESS_KEY_ID: 'AKLTaaaaaaaa1234', ARK_ACCESS_KEY_SECRET: 'sk-1' },
    })
    const { resource } = await applyOnce(harness)

    const agent = await getPayload(harness, resource, { provider: 'volcengine', refresh: true })
    assert.equal(agent.payload.route.mode, 'agent-plan')
    assert.equal(agent.payload.items.length, 1)
    assert.equal(agent.payload.items[0].product, 'agent-plan')
    const callsAfterAgent = mock.calls.length

    // 切到 coding 路由：不同 planCache 桶 → 重新请求；coding 首次失败，agent 的 lastGood 不跨套餐回填
    mock.mode = 'throw'
    const codingFailed = await getPayload(harness, resource, { provider: 'arkcli-coding', refresh: true })
    assert.equal(codingFailed.payload.route.mode, 'coding-plan')
    assert.equal(codingFailed.payload.items[0].product, 'coding-plan')
    assert.ok(mock.calls.length > callsAfterAgent)
    assert.equal(codingFailed.payload.items[0].error.code, 'NETWORK')
    assert.equal(codingFailed.payload.items[0].stale, undefined)
    const callsAfterCodingFail = mock.calls.length

    // 回到 agent 路由：TTL 内命中自己的缓存桶
    await getPayload(harness, resource, { provider: 'volcengine' })
    assert.equal(mock.calls.length, callsAfterCodingFail)

    // coding 恢复成功 → lastGood 记入 coding 套餐；再失败时同套餐回填生效
    mock.mode = 'ok'
    const codingOk = await getPayload(harness, resource, { provider: 'arkcli-coding', refresh: true })
    assert.equal(codingOk.payload.items[0].error, undefined)
    mock.mode = 'throw'
    const codingStale = await getPayload(harness, resource, { provider: 'arkcli-coding', refresh: true })
    assert.equal(codingStale.payload.items[0].stale, true)
    assert.ok(Array.isArray(codingStale.payload.items[0].windows) && codingStale.payload.items[0].windows.length > 0)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('不同 AK 的配速快照键按账号短哈希隔离，且不落明文 AK', async () => {
  const mock = createFetchMock()
  const originalFetch = globalThis.fetch
  globalThis.fetch = mock.fetch
  try {
    const harness = createHarness({ env: { ARK_ACCESS_KEY_ID: 'AKLTaaaaaaaa1234', ARK_ACCESS_KEY_SECRET: 'sk-1' } })
    const { resource } = await applyOnce(harness)
    await getPayload(harness, resource, { refresh: true })
    const firstContent = fs.readFileSync(harness.config.snapshotFile, 'utf8')
    const firstStore = JSON.parse(firstContent)
    const firstKeys = Object.keys(firstStore.samples)
    assert.ok(firstKeys.length >= 3)
    const hashOf = value => crypto.createHash('sha256').update(value, 'utf8').digest('hex').slice(0, 16)
    const firstHash = hashOf('AKLTaaaaaaaa1234')
    for (const key of firstKeys) assert.ok(key.startsWith(`${firstHash}:`), key)

    // 换一个 AK：新键前缀不同，历史不混算
    harness.ctx.__env.ARK_ACCESS_KEY_ID = 'AKLTbbbbbbbb5678'
    const second = await getPayload(harness, resource, { refresh: true })
    assert.equal(second.payload.items[0].windows.length, 3)
    const secondStore = JSON.parse(fs.readFileSync(harness.config.snapshotFile, 'utf8'))
    const secondHash = hashOf('AKLTbbbbbbbb5678')
    assert.notEqual(firstHash, secondHash)
    const newKeys = Object.keys(secondStore.samples).filter(key => key.startsWith(`${secondHash}:`))
    assert.ok(newKeys.length >= 3)
    assert.ok(!firstContent.includes('AKLTaaaaaaaa') && !firstContent.includes('AKLTbbbbbbbb'))
    assert.ok(!fs.readFileSync(harness.config.snapshotFile, 'utf8').includes('AKLTaaaaaaaa'))
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('凭据成对匹配：凭据库与环境变量不跨来源混配；别名对成对生效', async () => {
  const mock = createFetchMock()
  const originalFetch = globalThis.fetch
  globalThis.fetch = mock.fetch
  try {
    // 场景 1：凭据库只有 AK，环境变量两个都齐 → 不混配，落到默认环境变量名成对（账号掩码来自环境变量 AK）
    const storeAkOnly = { resolve: async ref => ref?.ref === 'ARK_ACCESS_KEY_ID' ? { value: 'AKLTstorezzzz99' } : undefined }
    const harness = createHarness({
      env: { ARK_ACCESS_KEY_ID: 'AKLTenv00000001', ARK_ACCESS_KEY_SECRET: 'sk-env' },
      credentialStore: storeAkOnly,
    })
    const { resource } = await applyOnce(harness)
    const { payload } = await getPayload(harness, resource, { refresh: true })
    assert.equal(payload.account.label, 'AKLT…0001')
    assert.equal(payload.account.source, 'env')

    // 场景 2：凭据库成对 → 优先于环境变量
    const storePair = { resolve: async ref => ref?.ref === 'ARK_ACCESS_KEY_ID' ? { value: 'AKLTstorezzzz99' } : ref?.ref === 'ARK_ACCESS_KEY_SECRET' ? { value: 'sk-store' } : undefined }
    const harnessPair = createHarness({
      env: { ARK_ACCESS_KEY_ID: 'AKLTenv00000001', ARK_ACCESS_KEY_SECRET: 'sk-env' },
      credentialStore: storePair,
    })
    const { resource: resourcePair } = await applyOnce(harnessPair)
    const pairPayload = await getPayload(harnessPair, resourcePair, { refresh: true })
    assert.equal(pairPayload.payload.account.source, 'dsh')
    assert.equal(pairPayload.payload.account.label, 'AKLT…zz99')

    // 场景 3：默认名不成对、别名对成对 → 用别名对
    const harnessAlias = createHarness({ env: { VOLC_ACCESS_KEY: 'AKLTvolcpair01', VOLC_SECRET_KEY: 'sk-volc' } })
    const { resource: resourceAlias } = await applyOnce(harnessAlias)
    const aliasPayload = await getPayload(harnessAlias, resourceAlias, { refresh: true })
    assert.equal(aliasPayload.payload.account.label, 'AKLT…ir01')
    assert.equal(aliasPayload.payload.account.source, 'env')

    // 场景 4：什么都不齐 → MISSING_CREDENTIALS
    const callsBeforeMissing = mock.calls.length
    const harnessMissing = createHarness({ env: { ARK_ACCESS_KEY_ID: 'AKLTonlyak00001' } })
    const { resource: resourceMissing } = await applyOnce(harnessMissing)
    const missingPayload = await getPayload(harnessMissing, resourceMissing, { refresh: true })
    assert.equal(missingPayload.payload.code, 'MISSING_CREDENTIALS')
    assert.equal(mock.calls.length, callsBeforeMissing)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('非法 openApiHost：请求被拒绝且不发出任何上游请求', async () => {
  const mock = createFetchMock()
  const originalFetch = globalThis.fetch
  globalThis.fetch = mock.fetch
  try {
    const harness = createHarness({ env: { ARK_ACCESS_KEY_ID: 'AKLTaaaaaaaa1234', ARK_ACCESS_KEY_SECRET: 'sk-1' } })
    harness.config.openApiHost = 'https://evil.example'
    const { resource } = await applyOnce(harness)
    const { payload } = await getPayload(harness, resource, { refresh: true })
    assert.equal(payload.items[0].error.code, 'CONFIG')
    assert.match(payload.items[0].error.message, /openApiHost/)
    assert.equal(payload.balance.error.code, 'CONFIG')
    assert.equal(mock.calls.length, 0)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('PayGo 路由：跳过套餐查询，只请求余额', async () => {
  const mock = createFetchMock()
  const originalFetch = globalThis.fetch
  globalThis.fetch = mock.fetch
  try {
    const harness = createHarness({ officialAccessMode: 'paygo', env: { ARK_ACCESS_KEY_ID: 'AKLTaaaaaaaa1234', ARK_ACCESS_KEY_SECRET: 'sk-1' } })
    const { resource } = await applyOnce(harness)
    const { payload } = await getPayload(harness, resource, { refresh: true })
    assert.equal(payload.route.mode, 'paygo')
    assert.deepEqual(payload.items, [])
    // PayGo 无套餐查询：顶层 fetchedAt 优先取余额时间
    assert.equal(payload.fetchedAt, payload.balance.fetchedAt)
    assert.equal(payload.balance.availableBalance, '64.20')
    const actions = mock.calls.map(url => new URL(url).searchParams.get('Action'))
    assert.deepEqual(actions, ['QueryBalanceAcct'])
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('并发单飞：并行请求只触发一轮上游调用；refresh=true 合并同参数刷新', async () => {
  const mock = createFetchMock()
  const originalFetch = globalThis.fetch
  globalThis.fetch = mock.fetch
  try {
    const harness = createHarness({ env: { ARK_ACCESS_KEY_ID: 'AKLTaaaaaaaa1234', ARK_ACCESS_KEY_SECRET: 'sk-1' } })
    const { resource } = await applyOnce(harness)
    // 冷缓存下两次并发请求：一轮上游调用（agent-plan + coding-plan + balance = 3 次）而不是 6 次
    const [a, b] = await Promise.all([
      getPayload(harness, resource, { refresh: true }),
      getPayload(harness, resource, { refresh: true }),
    ])
    assert.equal(mock.calls.length, 3, mock.calls.join(' | '))
    assert.equal(a.payload.items.length, 2)
    assert.equal(b.payload.items.length, 2)
    // 再发两次并发 refresh：合并到同一轮进行中的刷新，仍只增加 3 次调用
    const [c, d] = await Promise.all([
      getPayload(harness, resource, { refresh: true }),
      getPayload(harness, resource, { refresh: true }),
    ])
    assert.equal(mock.calls.length, 6, mock.calls.join(' | '))
    assert.equal(c.payload.items[0].error, undefined)
    assert.equal(d.payload.balance.availableBalance, '64.20')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('上游请求并行：一次请求内 agent-plan、coding-plan 与余额同时发出（互不等待）', async () => {
  const originalFetch = globalThis.fetch
  const events = []
  let active = 0
  let peak = 0
  globalThis.fetch = async url => {
    const action = new URL(String(url)).searchParams.get('Action')
    events.push(`start:${action}`)
    active++
    peak = Math.max(peak, active)
    await new Promise(resolve => setTimeout(resolve, 20))
    active--
    events.push(`end:${action}`)
    const result = action === 'GetAFPUsage' ? AFP_RESULT : action === 'GetCodingPlanUsage' ? CODING_RESULT : BALANCE_RESULT
    return { ok: true, status: 200, text: async () => JSON.stringify({ Result: result }) }
  }
  try {
    const harness = createHarness({ env: { ARK_ACCESS_KEY_ID: 'AKLTaaaaaaaa1234', ARK_ACCESS_KEY_SECRET: 'sk-1' } })
    const { resource } = await applyOnce(harness)
    const { payload } = await getPayload(harness, resource, { refresh: true })
    assert.equal(payload.items.length, 2)
    assert.equal(peak, 3, `峰值并发 ${peak}；events=${events.join(', ')}`)
    // 三个 start 都出现在第一个 end 之前
    const firstEnd = events.findIndex(event => event.startsWith('end:'))
    assert.equal(events.slice(0, firstEnd).filter(event => event.startsWith('start:')).length, 3, events.join(', '))
    // runTest 两域并行
    peak = 0
    events.length = 0
    const testRoute = harness.routes.find(def => def.path === '/api/ark-plan-usage/test')?.resource
    const testResp = await testRoute({ method: 'GET', url: 'http://127.0.0.1/api/ark-plan-usage/test', headers: {} })
    const testResult = await testResp.json()
    assert.equal(testResult.ark.ok, true)
    assert.equal(testResult.billing.ok, true)
    assert.equal(peak, 2, `runTest 峰值并发 ${peak}`)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('lowBalanceWarn 配置随响应透传（默认 20，可改）', async () => {
  const mock = createFetchMock()
  const originalFetch = globalThis.fetch
  globalThis.fetch = mock.fetch
  try {
    const harness = createHarness({ env: { ARK_ACCESS_KEY_ID: 'AKLTaaaaaaaa1234', ARK_ACCESS_KEY_SECRET: 'sk-1' } })
    const { resource } = await applyOnce(harness)
    const first = await getPayload(harness, resource, { refresh: true })
    assert.equal(first.payload.config.lowBalanceWarn, 20)
    assert.equal(first.payload.config.locale, 'auto')
    harness.config.lowBalanceWarn = 5
    harness.config.locale = 'en'
    const second = await getPayload(harness, resource, { refresh: true })
    assert.equal(second.payload.config.lowBalanceWarn, 5)
    assert.equal(second.payload.config.locale, 'en')
    harness.config.locale = 'xx' // 非法值规范化为 auto
    const third = await getPayload(harness, resource, { refresh: true })
    assert.equal(third.payload.config.locale, 'auto')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('inFlight 按签名隔离：运行期切换 region 不复用旧参数的在途请求', async () => {
  const originalFetch = globalThis.fetch
  const calls = []
  globalThis.fetch = async url => {
    calls.push(String(url))
    await new Promise(resolve => setTimeout(resolve, 20))
    const action = new URL(String(url)).searchParams.get('Action')
    const result = action === 'GetAFPUsage' ? AFP_RESULT : action === 'GetCodingPlanUsage' ? CODING_RESULT : BALANCE_RESULT
    return { ok: true, status: 200, text: async () => JSON.stringify({ Result: result }) }
  }
  try {
    const harness = createHarness({ env: { ARK_ACCESS_KEY_ID: 'AKLTaaaaaaaa1234', ARK_ACCESS_KEY_SECRET: 'sk-1' } })
    const { resource } = await applyOnce(harness)
    const firstPromise = getPayload(harness, resource, { refresh: true }) // region = cn-beijing
    await new Promise(resolve => setTimeout(resolve, 5)) // 让首请求进入上游在途
    harness.config.region = 'cn-shanghai' // 运行期切换 region
    const secondPromise = getPayload(harness, resource, { refresh: true })
    const [a, b] = await Promise.all([firstPromise, secondPromise])
    // 两次请求各自发起：agent-plan×2 + coding-plan×2 + balance×2 = 6 次（若误复用旧在途只会 3 次）
    assert.equal(calls.length, 6, calls.join(' | '))
    assert.equal(a.payload.items[0].error, undefined)
    assert.equal(b.payload.items[0].error, undefined)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('runTest 结构化结果：403 → MISSING_PERMISSION，401 → INVALID_CREDENTIAL，成功 → OK（保留中文 detail）', async () => {
  const mock = createFetchMock()
  const originalFetch = globalThis.fetch
  globalThis.fetch = mock.fetch
  try {
    const harness = createHarness({ env: { ARK_ACCESS_KEY_ID: 'AKLTaaaaaaaa1234', ARK_ACCESS_KEY_SECRET: 'sk-1' } })
    const { resource } = await applyOnce(harness)
    const testRoute = harness.routes.find(def => def.path === '/api/ark-plan-usage/test').resource
    const callTest = async () => (await testRoute({ method: 'GET', url: 'http://127.0.0.1/api/ark-plan-usage/test', headers: {} })).json()

    mock.mode = { status: 403, code: 'AccessDenied', message: 'denied' }
    let body = await callTest()
    assert.equal(body.ark.code, 'MISSING_PERMISSION')
    assert.equal(body.ark.status, 403)
    assert.match(body.ark.detail, /ArkReadOnlyAccess/)
    assert.equal(body.billing.code, 'MISSING_PERMISSION')
    assert.match(body.billing.detail, /BillingReadOnlyAccess/)

    mock.mode = { status: 401, code: 'InvalidAccessKey', message: 'invalid' }
    body = await callTest()
    assert.equal(body.ark.code, 'INVALID_CREDENTIAL')
    assert.equal(body.ark.status, 401)
    assert.equal(body.billing.code, 'INVALID_CREDENTIAL')

    mock.mode = 'ok'
    body = await callTest()
    assert.equal(body.ark.code, 'OK')
    assert.equal(body.ark.status, 200)
    assert.equal(body.billing.code, 'OK')
    assert.equal(body.billing.status, 200)
    assert.equal(body.ark.detail, '正常（200）')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('fetchedAt：非 PayGo 路由取 Plan / Balance 中较新的时间（余额更晚完成时取余额时间）', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async url => {
    const action = new URL(String(url)).searchParams.get('Action')
    if (action === 'QueryBalanceAcct') await new Promise(resolve => setTimeout(resolve, 25))
    const result = action === 'GetAFPUsage' ? AFP_RESULT : action === 'GetCodingPlanUsage' ? CODING_RESULT : BALANCE_RESULT
    return { ok: true, status: 200, text: async () => JSON.stringify({ Result: result }) }
  }
  try {
    const harness = createHarness({ env: { ARK_ACCESS_KEY_ID: 'AKLTaaaaaaaa1234', ARK_ACCESS_KEY_SECRET: 'sk-1' } })
    const { resource } = await applyOnce(harness)
    const { payload } = await getPayload(harness, resource, { refresh: true })
    assert.equal(payload.fetchedAt, payload.balance.fetchedAt)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('响应透传插件版本号 version：ok / MISSING_CREDENTIALS / 非火山短路分支均与 package.json 一致', async () => {
  const mock = createFetchMock()
  const originalFetch = globalThis.fetch
  globalThis.fetch = mock.fetch
  try {
    const pkgVersion = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version
    const harness = createHarness({ env: { ARK_ACCESS_KEY_ID: 'AKLTaaaaaaaa1234', ARK_ACCESS_KEY_SECRET: 'sk-1' } })
    const { resource } = await applyOnce(harness)
    const ok = await getPayload(harness, resource, { refresh: true })
    assert.equal(ok.payload.ok, true)
    assert.equal(ok.payload.version, pkgVersion)
    // 未配置凭据分支
    const noCreds = createHarness({ env: {} })
    const applied = await applyOnce(noCreds)
    const missing = await getPayload(noCreds, applied.resource)
    assert.equal(missing.payload.code, 'MISSING_CREDENTIALS')
    assert.equal(missing.payload.version, pkgVersion)
    // 非火山短路分支也带 version（不发上游请求）
    const nonVolc = await getPayload(noCreds, applied.resource, { provider: 'deepseek-account' })
    assert.equal(nonVolc.payload.ok, true)
    assert.equal(nonVolc.payload.version, pkgVersion)
    assert.equal(mock.calls.length, 3, '仅 ok 分支的 3 次上游调用，其余分支不应发请求')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('0.4.0-rc.1 配置读取：configEditor.configuration() 的生效配置（volatile 引用）驱动官方 accessMode 标签与 llm-pi-ai 自定义路由', async () => {
  const mock = createFetchMock()
  const originalFetch = globalThis.fetch
  globalThis.fetch = mock.fetch
  try {
    const rows = [
      // DSH 0.4.0-rc.1 ConfigEditor.configuration() 行形状：entry.options.name 为模块名；
      // entry.fiber.effectiveConfig 是补全默认值后的生效配置，volatile 字段为带 .get() 的引用。
      {
        entry: { options: { id: 'llm-volcengine', name: 'dsh-volcengine-plugin', config: {} }, fiber: { effectiveConfig: { accessMode: { get: () => 'agent-plan' }, planProfiles: {} } } },
        inherited: {}, override: {}, inserted: true,
      },
      {
        // 未激活 / 无 fiber 的行：回退 entry.options.config（普通对象）
        entry: { options: { id: 'llm-pi-ai', name: '@deepseek-ai/dsh-llm-pi-ai', config: { providers: { 'my-ark-route': { baseURL: 'https://ark.cn-beijing.volces.com/api/plan/v3' } } } } },
        inherited: {}, override: {}, inserted: false,
      },
    ]
    // 注意：这里不设置 officialAccessMode / piProviders（旧 ctx.config 途径为 null），验证 0.4 新途径单独生效
    const harness = createHarness({ env: { ARK_ACCESS_KEY_ID: 'AKLTaaaaaaaa1234', ARK_ACCESS_KEY_SECRET: 'sk-1' }, configEditor: { configuration: () => rows } })
    const { resource } = await applyOnce(harness)
    // 官方 provider（volcengine）：按 configEditor 读到的 accessMode 打 Agent Plan 标签
    const official = await getPayload(harness, resource)
    assert.equal(official.payload.ok, true)
    assert.equal(official.payload.route.volcengine, true)
    assert.equal(official.payload.route.mode, 'agent-plan')
    assert.equal(official.payload.route.tag, 'Agent Plan')
    // 自定义 llm-pi-ai provider：providers[id].baseURL 路径 /api/plan → agent-plan
    const custom = await getPayload(harness, resource, { provider: 'my-ark-route' })
    assert.equal(custom.payload.route.volcengine, true)
    assert.equal(custom.payload.route.mode, 'agent-plan')
    assert.equal(custom.payload.route.tag, 'Agent Plan')
    assert.ok(mock.calls.some(url => new URL(url).searchParams.get('Action') === 'GetAFPUsage'), '应按 Agent Plan 查询')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('configEditor 读取异常时安全回退到旧途径（不抛错、不影响请求成功）', async () => {
  const mock = createFetchMock()
  const originalFetch = globalThis.fetch
  globalThis.fetch = mock.fetch
  try {
    const harness = createHarness({
      env: { ARK_ACCESS_KEY_ID: 'AKLTaaaaaaaa1234', ARK_ACCESS_KEY_SECRET: 'sk-1' },
      configEditor: { configuration: () => { throw new Error('profile unavailable') } },
      officialAccessMode: 'paygo', // 旧 ctx.config 途径仍可用
    })
    const { resource } = await applyOnce(harness)
    const { payload } = await getPayload(harness, resource, { refresh: true })
    assert.equal(payload.ok, true)
    assert.equal(payload.route.mode, 'paygo')
    assert.equal(payload.route.tag, 'PayGo')
    assert.deepEqual(payload.items, [])
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('configEditor 加固：禁用条目 / 无 fiber 旧条目被跳过；循环引用、Date、RegExp 不破坏有效配置解析', async () => {
  const mock = createFetchMock()
  const originalFetch = globalThis.fetch
  globalThis.fetch = mock.fetch
  try {
    const effective = { accessMode: { get: () => 'coding-plan' }, planProfiles: {}, touchedAt: new Date('2026-01-01T00:00:00Z'), matcher: /ark/i }
    effective.self = effective
    effective.cycleList = [effective]
    const rows = [
      { entry: { options: { id: 'llm-volcengine-disabled', name: 'dsh-volcengine-plugin', disabled: true, config: {} }, fiber: { runtime: {}, effectiveConfig: { accessMode: 'paygo' } } } },
      { entry: { options: { id: 'llm-volcengine-stale', name: 'dsh-volcengine-plugin', config: { accessMode: 'agent-plan' } } } },
      { entry: { options: { id: 'llm-volcengine', name: 'dsh-volcengine-plugin', config: {} }, fiber: { runtime: {}, effectiveConfig: effective } } },
    ]
    const harness = createHarness({ env: { ARK_ACCESS_KEY_ID: 'AKLTaaaaaaaa1234', ARK_ACCESS_KEY_SECRET: 'sk-1' }, configEditor: { configuration: () => rows } })
    const { resource } = await applyOnce(harness)
    const { payload } = await getPayload(harness, resource)
    assert.equal(payload.ok, true)
    assert.equal(payload.route.mode, 'coding-plan', '应跳过禁用与无运行中 fiber 的旧条目，选中运行中的当前条目')
    assert.equal(payload.route.tag, 'Coding Plan')
    assert.equal(payload.host.configSource, 'configEditor')
    assert.ok(mock.calls.some(url => new URL(url).searchParams.get('Action') === 'GetCodingPlanUsage'))
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('host 诊断字段：configSource = configEditor / legacy / none；dshVersion 从 DSH_INSTALL_DIR 只读获取或为 null', async () => {
  const mock = createFetchMock()
  const originalFetch = globalThis.fetch
  globalThis.fetch = mock.fetch
  const savedInstallDir = process.env.DSH_INSTALL_DIR
  try {
    const env = { ARK_ACCESS_KEY_ID: 'AKLTaaaaaaaa1234', ARK_ACCESS_KEY_SECRET: 'sk-1' }
    const ceHarness = createHarness({ env, configEditor: { configuration: () => [{ entry: { options: { name: 'dsh-volcengine-plugin', config: { accessMode: 'agent-plan' } } } }] } })
    const ce = await getPayload(ceHarness, (await applyOnce(ceHarness)).resource)
    assert.equal(ce.payload.host.configSource, 'configEditor')
    assert.ok(ce.payload.host.dshVersion === null || typeof ce.payload.host.dshVersion === 'string')
    const legacyHarness = createHarness({ officialAccessMode: 'agent-plan', env })
    const legacy = await getPayload(legacyHarness, (await applyOnce(legacyHarness)).resource)
    assert.equal(legacy.payload.host.configSource, 'legacy')
    const noneHarness = createHarness({ env })
    const none = await getPayload(noneHarness, (await applyOnce(noneHarness)).resource)
    assert.equal(none.payload.host.configSource, 'none')
    // 可读的 DSH_INSTALL_DIR/package.json → dshVersion 返回版本字符串
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arku-dshver-'))
    try {
      fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh', version: '9.8.7-test' }))
      process.env.DSH_INSTALL_DIR = dir
      const verHarness = createHarness({ env })
      const ver = await getPayload(verHarness, (await applyOnce(verHarness)).resource)
      assert.equal(ver.payload.host.dshVersion, '9.8.7-test')
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
    // 包名不符 / 无 package.json → null
    const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'arku-dshver-'))
    try {
      fs.writeFileSync(path.join(dir2, 'package.json'), JSON.stringify({ name: 'not-dsh', version: '1.0.0' }))
      process.env.DSH_INSTALL_DIR = dir2
      const wrongHarness = createHarness({ env })
      const wrong = await getPayload(wrongHarness, (await applyOnce(wrongHarness)).resource)
      assert.equal(wrong.payload.host.dshVersion, null)
    } finally {
      fs.rmSync(dir2, { recursive: true, force: true })
    }
  } finally {
    if (savedInstallDir === undefined) delete process.env.DSH_INSTALL_DIR
    else process.env.DSH_INSTALL_DIR = savedInstallDir
    globalThis.fetch = originalFetch
  }
})

test('showOtherPlans=false（默认）：不发额外上游请求、不返回 otherPlans；config 透传 showOtherPlans', async () => {
  const mock = createFetchMock()
  const originalFetch = globalThis.fetch
  globalThis.fetch = mock.fetch
  try {
    const harness = createHarness({ officialAccessMode: 'agent-plan', env: { ARK_ACCESS_KEY_ID: 'AKLTaaaaaaaa1234', ARK_ACCESS_KEY_SECRET: 'sk-1' } })
    const { resource } = await applyOnce(harness)
    const { payload } = await getPayload(harness, resource, { refresh: true })
    assert.equal(payload.config.showOtherPlans, false)
    assert.equal('otherPlans' in payload, false)
    assert.deepEqual(payload.items.map(item => item.product), ['agent-plan'])
    assert.deepEqual(mock.calls.map(url => new URL(url).searchParams.get('Action')).sort(), ['GetAFPUsage', 'QueryBalanceAcct'])
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('showOtherPlans=true：agent-plan 并发附查 coding-plan，仅进 otherPlans（带 pace）不混入 items；单飞与缓存复用', async () => {
  const mock = createFetchMock()
  const originalFetch = globalThis.fetch
  globalThis.fetch = mock.fetch
  try {
    const env = { ARK_ACCESS_KEY_ID: 'AKLTaaaaaaaa1234', ARK_ACCESS_KEY_SECRET: 'sk-1' }
    const harness = createHarness({ officialAccessMode: 'agent-plan', env })
    harness.config.showOtherPlans = true
    const { resource } = await applyOnce(harness)
    const [a, b] = await Promise.all([getPayload(harness, resource, { refresh: true }), getPayload(harness, resource, { refresh: true })])
    assert.equal(a.payload.ok, true)
    assert.equal(a.payload.config.showOtherPlans, true)
    assert.deepEqual(a.payload.items.map(item => item.product), ['agent-plan'])
    assert.ok(Array.isArray(a.payload.otherPlans))
    assert.deepEqual(a.payload.otherPlans.map(item => item.product), ['coding-plan'])
    assert.ok(a.payload.otherPlans[0].windows.length > 0)
    assert.ok(a.payload.otherPlans[0].windows.every(window => window.pace && typeof window.pace === 'object'))
    const otherShape = payload => payload.otherPlans.map(item => ({
      product: item.product,
      windows: item.windows.map(window => ({ label: window.label, percent: window.percent, remainingPercent: window.pace.remainingPercent })),
    }))
    assert.deepEqual(otherShape(a.payload), otherShape(b.payload), '并发两响应返回同一轮备选套餐（pace.resetInMs 按各自当前时间计算可差 1ms）')
    assert.deepEqual(mock.calls.map(url => new URL(url).searchParams.get('Action')).sort(), ['GetAFPUsage', 'GetCodingPlanUsage', 'QueryBalanceAcct'], '并发两请求只一轮上游：主套餐 + 备选 + 余额')
    await getPayload(harness, resource)
    assert.equal(mock.calls.length, 3, '非 refresh 应命中主套餐 / 备选 / 余额各自缓存')
    // coding-plan 主路由对称附查 agent-plan
    const codingHarness = createHarness({ officialAccessMode: 'coding-plan', env })
    codingHarness.config.showOtherPlans = true
    const { resource: codingResource } = await applyOnce(codingHarness)
    const coding = await getPayload(codingHarness, codingResource, { refresh: true })
    assert.deepEqual(coding.payload.items.map(item => item.product), ['coding-plan'])
    assert.deepEqual(coding.payload.otherPlans.map(item => item.product), ['agent-plan'])
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('showOtherPlans=true：paygo 路由附查 cfg.products；未订阅 / 无窗口的备选被过滤', async () => {
  const mock = createFetchMock()
  const originalFetch = globalThis.fetch
  globalThis.fetch = mock.fetch
  try {
    const env = { ARK_ACCESS_KEY_ID: 'AKLTaaaaaaaa1234', ARK_ACCESS_KEY_SECRET: 'sk-1' }
    const paygo = createHarness({ officialAccessMode: 'paygo', env })
    paygo.config.showOtherPlans = true
    const { resource } = await applyOnce(paygo)
    const first = await getPayload(paygo, resource, { refresh: true })
    assert.equal(first.payload.route.mode, 'paygo')
    assert.deepEqual(first.payload.items, [])
    assert.deepEqual(first.payload.otherPlans.map(item => item.product).sort(), ['agent-plan', 'coding-plan'])
    assert.ok(first.payload.otherPlans.every(item => item.windows.every(window => window.pace && typeof window.pace === 'object')))
    assert.deepEqual(mock.calls.map(url => new URL(url).searchParams.get('Action')).sort(), ['GetAFPUsage', 'GetCodingPlanUsage', 'QueryBalanceAcct'])
    // 未订阅 coding（Reclaimed、无 QuotaUsage）→ 仅 agent-plan 留在 otherPlans
    const actions = []
    globalThis.fetch = async url => {
      const action = new URL(String(url)).searchParams.get('Action')
      actions.push(action)
      if (action === 'GetCodingPlanUsage') return { ok: true, status: 200, text: async () => JSON.stringify({ Result: { Status: 'Reclaimed' } }) }
      const result = action === 'GetAFPUsage' ? AFP_RESULT : BALANCE_RESULT
      return { ok: true, status: 200, text: async () => okBody(result) }
    }
    const paygo2 = createHarness({ officialAccessMode: 'paygo', env })
    paygo2.config.showOtherPlans = true
    const { resource: r2 } = await applyOnce(paygo2)
    const second = await getPayload(paygo2, r2, { refresh: true })
    assert.deepEqual(second.payload.otherPlans.map(item => item.product), ['agent-plan'])
    assert.ok(actions.includes('GetCodingPlanUsage'), '未订阅的备选仍应被查询一次后过滤')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('notifyOnReset：默认 all、非法值回退 all；火山正常 / MISSING_CREDENTIALS / 非火山短路分支均透传最新 config', async () => {
  const mock = createFetchMock()
  const originalFetch = globalThis.fetch
  globalThis.fetch = mock.fetch
  try {
    const env = { ARK_ACCESS_KEY_ID: 'AKLTaaaaaaaa1234', ARK_ACCESS_KEY_SECRET: 'sk-1' }
    const harness = createHarness({ officialAccessMode: 'agent-plan', env })
    const { resource } = await applyOnce(harness)
    let payload = (await getPayload(harness, resource, { refresh: true })).payload
    assert.equal(payload.config.notifyOnReset, 'all')
    assert.equal(payload.config.showOtherPlans, false)
    harness.config.notifyOnReset = 'low'
    payload = (await getPayload(harness, resource, { refresh: true })).payload
    assert.equal(payload.config.notifyOnReset, 'low')
    harness.config.notifyOnReset = 'not-a-mode'
    payload = (await getPayload(harness, resource, { refresh: true })).payload
    assert.equal(payload.config.notifyOnReset, 'all', '非法值应规范化为 all')
    // 非火山短路：透传最新 config；不读凭据（resolve 抛错也不调用）、不发任何上游请求
    const before = mock.calls.length
    const nonVolcHarness = createHarness({ env, credentialStore: { resolve: () => { throw new Error('credentials must not be read on non-Volc route') } } })
    nonVolcHarness.config.notifyOnReset = 'low'
    nonVolcHarness.config.showOtherPlans = true
    const nonVolc = (await getPayload(nonVolcHarness, (await applyOnce(nonVolcHarness)).resource, { provider: 'deepseek-account', refresh: true })).payload
    assert.equal(nonVolc.ok, true)
    assert.equal(nonVolc.route.volcengine, false)
    assert.deepEqual(nonVolc.items, [])
    assert.equal(nonVolc.config.notifyOnReset, 'low')
    assert.equal(nonVolc.config.showOtherPlans, true)
    assert.equal(nonVolc.config.lowBalanceWarn, 20)
    assert.equal(nonVolc.config.locale, 'auto')
    assert.equal(mock.calls.length, before, '非火山分支不得发起任何上游请求')
    // 未配置凭据分支同样透传 notifyOnReset / showOtherPlans 等
    const noCred = createHarness({ env: {} })
    noCred.config.notifyOnReset = 'off'
    const missing = (await getPayload(noCred, (await applyOnce(noCred)).resource)).payload
    assert.equal(missing.code, 'MISSING_CREDENTIALS')
    assert.equal(missing.config.notifyOnReset, 'off')
    assert.equal(missing.config.showOtherPlans, false)
    assert.equal(missing.config.lowBalanceWarn, 20)
    assert.equal(missing.config.locale, 'auto')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('未知路由模式（ark-* 自定义路由 mode=null）：运行期修改 products 后 accountSig 变化，立即按新产品列表查询而不命中旧 planCache', async () => {
  const mock = createFetchMock()
  const originalFetch = globalThis.fetch
  globalThis.fetch = mock.fetch
  try {
    // 不给 pi-ai baseURL 条目：classifyProvider 按 ark-* 前缀识别为火山路由且 mode=null（未显式识别模式）
    const harness = createHarness({ env: { ARK_ACCESS_KEY_ID: 'AKLTaaaaaaaa1234', ARK_ACCESS_KEY_SECRET: 'sk-1' } })
    const { resource } = await applyOnce(harness)
    const planActions = urls => urls.map(url => new URL(url).searchParams.get('Action')).filter(action => action !== 'QueryBalanceAcct').sort()
    const first = await getPayload(harness, resource, { provider: 'ark-custom' })
    assert.equal(first.payload.route.volcengine, true)
    assert.equal(first.payload.route.mode, null)
    assert.deepEqual(first.payload.items.map(item => item.product), ['agent-plan', 'coding-plan'])
    assert.deepEqual(planActions(mock.calls), ['GetAFPUsage', 'GetCodingPlanUsage'])
    const callsAfterFirst = mock.calls.length
    // TTL 内再次请求：签名未变 → 命中缓存，不发起任何上游请求
    await getPayload(harness, resource, { provider: 'ark-custom' })
    assert.equal(mock.calls.length, callsAfterFirst, '未改配置时应命中 planCache')
    // 运行期修改 products（不带 refresh）：签名随 products 变化 → 立即按新产品列表查询
    harness.config.products = ['agent-plan']
    const changed = await getPayload(harness, resource, { provider: 'ark-custom' })
    assert.ok(mock.calls.length > callsAfterFirst, '修改 products 后不应命中旧 planCache')
    assert.deepEqual(planActions(mock.calls.slice(callsAfterFirst)), ['GetAFPUsage'], '应只查询新的 products 列表')
    assert.deepEqual(changed.payload.items.map(item => item.product), ['agent-plan'])
    // 新签名稳定后再次请求：命中新缓存
    const callsAfterChange = mock.calls.length
    await getPayload(harness, resource, { provider: 'ark-custom' })
    assert.equal(mock.calls.length, callsAfterChange, '签名稳定后应命中新的 planCache')
  } finally {
    globalThis.fetch = originalFetch
  }
})
