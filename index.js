/** 火山方舟助手 — Host half。纯 JS 实现火山引擎 OpenAPI V4 签名，数据链路独立请求、独立容错；Client pill 负责渲染。 */
import crypto from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import { launchEnvironmentOf } from '@deepseek-ai/dsh-launch-environment'
import z from '@deepseek-ai/schemastery'
import { signRequest } from './sign.js'
import { parseResult, parseBalance } from './usage.js'
import { paceOf } from './pace.js'
import { UsageError, authishCode, balanceErrorViewOf, withStaleItems, retainStaleBalance, testOutcome } from './errors.js'
import { defaultSnapshotFile, loadSnapshots, recordAndSave } from './snapshot-store.js'
import { classifyProvider, maskAccount, CREDENTIAL_ENV_PAIRS } from './credentials.js'

export const name = 'ark-plan-usage'
export const inject = ['webServer']

/** 启动时读一次插件版本（与 package.json 同源），随响应透传给客户端做脱敏诊断；读不到时退回 0.0.0。 */
const PLUGIN_VERSION = (() => {
  try {
    return String(JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version ?? '0.0.0')
  } catch {
    return '0.0.0'
  }
})()

export const Config = z.object({
  accessKeyIdEnv: z.string().default('ARK_ACCESS_KEY_ID').volatile(),
  accessKeySecretEnv: z.string().default('ARK_ACCESS_KEY_SECRET').volatile(),
  region: z.string().default('cn-beijing').volatile(),
  openApiHost: z.string().default('open.volcengineapi.com').volatile(),
  products: z.array(z.string()).default(['agent-plan', 'coding-plan']).volatile(),
  includeBalance: z.boolean().default(true).volatile(),
  showOtherPlans: z.boolean().default(false).volatile(), // 默认关闭：仅浮层内按需附查其它已订阅套餐
  cacheSeconds: z.number().min(10).max(3600).default(60),
  requestTimeoutMs: z.number().min(1000).max(60000).default(15000),
  lowBalanceWarn: z.number().min(0).default(20).volatile(),
  locale: z.string().default('auto').volatile(), // 'auto' | 'zh' | 'en'（读配置时规范化）
  notifyOnReset: z.string().default('all').volatile(), // 'off' | 'low' | 'all'（读配置时规范化）
  snapshotFile: z.string().default(''),
})

const PRODUCT_ACTIONS = { 'agent-plan': 'GetAFPUsage', 'coding-plan': 'GetCodingPlanUsage' }
const PRODUCT_LABELS = { 'agent-plan': 'Agent Plan', 'coding-plan': 'Coding Plan' }

const read = value => typeof value?.get === 'function' ? value.get() : value

function truncate(text, limit = 300) {
  const value = String(text ?? '').trim().replace(/\s+/g, ' ')
  return value.length > limit ? `${value.slice(0, limit)}…` : value
}

/** openApiHost 只接受纯主机名：拒绝协议头、路径/查询/片段、@ 与空白字符。 */
export function isValidApiHost(host) {
  const value = String(host ?? '').trim()
  return value.length > 0 && value.length <= 253
    && /^[A-Za-z0-9.-]+$/.test(value)
    && !/^[.-]|[.-]$/.test(value)
    && !value.includes('..')
}

async function callOpenApi({ host, region, action, accessKeyId, secretKey, timeoutMs, service, version, bodyObj }) {
  if (!isValidApiHost(host)) throw new UsageError('CONFIG', `openApiHost 配置不合法（${truncate(host)}）：只能是纯主机名，如 open.volcengineapi.com`)
  const body = JSON.stringify(bodyObj ?? {})
  const { xDate, contentSha, authorization, query } = signRequest({ accessKeyId, secretKey, region, host, action, now: new Date(), service, version, body })
  let response
  try {
    response = await fetch(`https://${host}/?${query}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-date': xDate,
        'x-content-sha256': contentSha,
        'authorization': authorization,
        'accept': 'application/json',
      },
      body,
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (error) {
    const stale = error?.name === 'TimeoutError' || error?.name === 'AbortError'
    throw new UsageError(stale ? 'TIMEOUT' : 'NETWORK', `无法连接火山引擎控制面（${host}）：${error?.message ?? error}`)
  }
  const text = await response.text()
  let data
  try { data = JSON.parse(text) } catch {
    throw new UsageError('UPSTREAM', `${action} 返回非 JSON（HTTP ${response.status}）：${truncate(text)}`, response.status)
  }
  const wireError = data?.ResponseMetadata?.Error
  if (wireError && (wireError.Code || wireError.Message)) {
    const code = authishCode(wireError.Code) ? 'CREDENTIAL' : 'UPSTREAM'
    throw new UsageError(code, `${wireError.Code || 'Error'}: ${truncate(wireError.Message ?? '')}`, response.status)
  }
  if (!response.ok) {
    const code = response.status === 401 || response.status === 403 ? 'CREDENTIAL' : 'UPSTREAM'
    throw new UsageError(code, `HTTP ${response.status}：${truncate(text)}`, response.status)
  }
  return data
}

export async function apply(ctx, config) {
  const planCache = new Map() // accountKey -> {signature, at, payload}
  const balanceCache = new Map()
  const lastGood = new Map() // accountKey -> {plan, balance, at}
  const inFlightPlan = new Map() // `${accountKey}|${mode}` -> Promise<planState>（并发去重）
  const inFlightBalance = new Map() // accountKey -> Promise<balance>
  let snapshotStore = { version: 1, samples: {} }
  let snapshotLoadedFile = null

  /** 快照惰性加载：仅首次读写或 snapshotFile 配置变化时读盘，避免每次缓存过期都同步 IO。 */
  const ensureSnapshots = () => {
    const file = snapshotFile()
    if (snapshotLoadedFile !== file) {
      snapshotStore = loadSnapshots(file)
      snapshotLoadedFile = file
    }
  }

  /** 把本次真实结果写进配速快照（键带账号短哈希；Coding Plan 百分比窗口按 used=percent/total=100 归一化）。 */
  const recordSnapshotSamples = (accountKey, items) => {
    ensureSnapshots()
    const entries = []
    for (const item of items) {
      if (item.error || item.stale || !Array.isArray(item.windows)) continue
      for (const window of item.windows) {
        if (window.used == null && window.percent == null) continue
        const used = window.used != null ? window.used : window.percent
        const total = window.used != null ? (window.total ?? null) : 100
        entries.push([`${accountKey}:${item.product}:${window.label}`, used, total, window.resetAt ?? null])
      }
    }
    if (entries.length) snapshotStore = recordAndSave(snapshotFile(), snapshotStore, entries, Date.now())
  }

  /**
   * Plan 链路加载（含缓存与单飞并发去重）：同一 `accountKey|mode` 的进行中请求会被复用，
   * refresh=true 也加入同参数刷新，避免多标签页/快速切会话时的缓存击穿与快照读写竞态。
   */
  const fetchPlanState = (cfg, cred, route, accountKey, accountSig, refresh, options = {}) => {
    // cacheVariant 让「备选套餐附查」使用独立缓存命名空间，不覆盖 / 复用主路由缓存（后者带 fallback 语义）
    const cacheKey = `${accountKey}|${route.mode ?? 'any'}${options.cacheVariant ? `|${options.cacheVariant}` : ''}`
    const cached = planCache.get(cacheKey)
    if (!refresh && cached && cached.signature === accountSig && Date.now() - cached.at < Math.max(10, cfg.cacheSeconds) * 1000) {
      return Promise.resolve(cached.payload)
    }
    // 单飞按完整签名（含 region / openApiHost / route.mode）隔离：运行期切换配置不会误复用旧参数的在途请求
    const existing = inFlightPlan.get(accountSig)
    if (existing) return existing
    const promise = (async () => {
      let items = await buildPlanItems(cfg, cred, route, options)
      const fetchedAt = new Date().toISOString()
      const allFresh = items.every(item => !item.error) // 回填 stale 之前判定：本次上游无错误才算成功
      items = withStaleItems(items, lastGood.get(accountKey)?.plan)
      const planState = { items, fetchedAt }
      if (allFresh) {
        planCache.set(cacheKey, { signature: accountSig, at: Date.now(), payload: planState })
        // lastGood 按套餐合并保留：切到另一条路由查询别的套餐时，不清掉本套餐的容错快照。
        const planByProduct = { ...lastGood.get(accountKey)?.plan }
        for (const item of items) planByProduct[item.product] = { item, fetchedAt }
        lastGood.set(accountKey, { ...lastGood.get(accountKey), plan: planByProduct, at: Date.now() })
        recordSnapshotSamples(accountKey, planState.items)
      }
      return planState
    })()
    inFlightPlan.set(accountSig, promise)
    promise.catch(() => { /* 单飞引用的兜底拒绝处理；真实调用方仍会收到拒绝 */ })
    promise.finally(() => inFlightPlan.delete(accountSig))
    return promise
  }

  /** Balance 链路加载（含缓存与单飞并发去重）：余额与路由无关，按账号合并。 */
  const fetchBalance = (cfg, cred, accountKey, balanceSig, refresh) => {
    const cached = balanceCache.get(accountKey)
    if (!refresh && cached && cached.signature === balanceSig && Date.now() - cached.at < Math.max(10, cfg.cacheSeconds) * 1000) {
      return Promise.resolve(cached.payload)
    }
    // 单飞按 balanceSig（accountKey + region + openApiHost）隔离，切换控制面主机时不会误复用旧在途请求
    const existing = inFlightBalance.get(balanceSig)
    if (existing) return existing
    const promise = (async () => {
      try {
        const balance = await balanceCall(cfg, cred)
        const stamp = { ...balance, fetchedAt: new Date().toISOString() }
        balanceCache.set(accountKey, { signature: balanceSig, at: Date.now(), payload: stamp })
        lastGood.set(accountKey, { ...lastGood.get(accountKey), balance: stamp, at: Date.now() })
        return stamp
      } catch (error) {
        return retainStaleBalance(lastGood.get(accountKey)?.balance, balanceErrorViewOf(error))
      }
    })()
    inFlightBalance.set(balanceSig, promise)
    promise.catch(() => { /* 同上：兜底拒绝处理 */ })
    promise.finally(() => inFlightBalance.delete(balanceSig))
    return promise
  }

  const snapshotFile = () => {
    const configured = read(config.snapshotFile)
    return typeof configured === 'string' && configured.trim() ? configured.trim() : defaultSnapshotFile()
  }

  const readConfig = () => ({
    accessKeyIdEnv: read(config.accessKeyIdEnv),
    accessKeySecretEnv: read(config.accessKeySecretEnv),
    region: read(config.region),
    openApiHost: read(config.openApiHost),
    products: (read(config.products) ?? []).filter(x => typeof x === 'string' && x),
    includeBalance: read(config.includeBalance) !== false,
    showOtherPlans: read(config.showOtherPlans) === true,
    cacheSeconds: read(config.cacheSeconds) ?? 60,
    requestTimeoutMs: read(config.requestTimeoutMs) ?? 15000,
    lowBalanceWarn: read(config.lowBalanceWarn) ?? 20,
    locale: ['zh', 'en'].includes(read(config.locale)) ? read(config.locale) : 'auto',
    notifyOnReset: ['off', 'low', 'all'].includes(read(config.notifyOnReset)) ? read(config.notifyOnReset) : 'all',
  })

  /** 普通对象（字面量 / null 原型）判定：Date / RegExp / Map 等非普通对象原样返回，不递归。 */
  const isPlainObject = value => {
    if (!value || typeof value !== 'object') return false
    const proto = Object.getPrototypeOf(value)
    return proto === Object.prototype || proto === null
  }

  /**
   * 递归解包 volatile 配置（SyncedConfigRef 带 .get()）；数组 / 普通对象逐层展开。
   * WeakSet 环检测：重复引用返回 undefined（不抛错）；非普通对象（Date / RegExp 等）直接返回原值。
   */
  const plainConfig = value => {
    const seen = new WeakSet()
    const walk = item => {
      if (item && typeof item.get === 'function') {
        if (seen.has(item)) return undefined
        seen.add(item)
        return walk(item.get())
      }
      if (!item || typeof item !== 'object') return item
      if (Array.isArray(item)) {
        if (seen.has(item)) return undefined
        seen.add(item)
        return item.map(walk)
      }
      if (!isPlainObject(item)) return item
      if (seen.has(item)) return undefined
      seen.add(item)
      return Object.fromEntries(Object.entries(item).map(([key, child]) => [key, walk(child)]))
    }
    return walk(value)
  }

  /** 只读探测 DSH 宿主版本（DSH_INSTALL_DIR 指向 @deepseek-ai/dsh 包）；读不到或包名不符返回 null（每个实例只读一次）。 */
  let dshVersionResolved = false
  let dshVersionValue = null
  const dshVersion = () => {
    if (dshVersionResolved) return dshVersionValue
    dshVersionResolved = true
    try {
      const dir = process.env.DSH_INSTALL_DIR
      if (typeof dir === 'string' && dir.trim()) {
        const manifest = JSON.parse(readFileSync(path.join(dir.trim(), 'package.json'), 'utf8'))
        if (manifest?.name === '@deepseek-ai/dsh' && typeof manifest.version === 'string' && manifest.version) dshVersionValue = manifest.version
      }
    } catch { /* 读不到为 null */ }
    return dshVersionValue
  }

  /** 汇总一次响应内各次配置读取的来源：configEditor 优先，其次 legacy，都没有为 none。 */
  const summarizeConfigSource = lookups => lookups.includes('configEditor') ? 'configEditor' : lookups.includes('legacy') ? 'legacy' : 'none'
  const hostView = lookups => ({ configSource: summarizeConfigSource(lookups), dshVersion: dshVersion() })

  /**
   * 只读获取其它已安装插件的有效配置（读不到返回 null，绝不抛错），并把来源记入 lookups。
   * - DSH 0.4+：`ctx.get('configEditor').configuration()` 返回 `{ entry, inherited, override }`；
   *   `entry.options.name` 为模块包名，`entry.fiber.effectiveConfig` 为补全默认值后的生效配置（volatile 字段是带 .get() 的引用）。
   *   多个匹配时优先选未禁用（disabled !== true）且 fiber 仍在运行的条目；全部禁用则忽略，改走旧途径。
   * - 旧版 DSH / 测试桩：保留 `ctx.config?.resolveConfigByPackage(name)` 读取途径。
   */
  const pluginConfigOf = (names, lookups = []) => {
    const list = Array.isArray(names) ? names : [names]
    try {
      const editor = typeof ctx.get === 'function' ? ctx.get('configEditor') : null
      const rows = typeof editor?.configuration === 'function' ? editor.configuration() : null
      if (Array.isArray(rows)) {
        const matches = rows.filter(row => list.includes(row?.entry?.options?.name))
        const enabled = matches.filter(row => row?.entry?.options?.disabled !== true)
        const hasRunningFiber = row => {
          const fiber = row?.entry?.fiber
          return Boolean(fiber) && fiber.runtime !== null // cordis Fiber 运行中；undefined runtime 视为测试桩 fiber
        }
        const chosen = enabled.find(hasRunningFiber) ?? enabled[0]
        if (chosen) {
          let effective
          try { effective = chosen.entry.fiber?.effectiveConfig } catch { effective = undefined }
          const raw = effective !== undefined && effective !== null ? plainConfig(effective) : plainConfig(chosen.entry.options.config ?? {})
          if (raw && typeof raw === 'object') {
            lookups.push('configEditor')
            return raw
          }
        }
      }
    } catch { /* 继续尝试旧途径 */ }
    for (const name of list) {
      try {
        const synced = ctx.config?.resolveConfigByPackage?.(name)
        const value = typeof synced?.get === 'function' ? synced.get() : synced
        if (value && typeof value === 'object') {
          lookups.push('legacy')
          return value
        }
      } catch { /* 换下一个名字 */ }
    }
    lookups.push('none')
    return null
  }

  /** 官方插件的接入模式（paygo / agent-plan / coding-plan），读不到时为 null。 */
  const officialMode = (lookups = []) => {
    const value = pluginConfigOf('dsh-volcengine-plugin', lookups)
    const mode = value?.accessMode
    return mode === 'agent-plan' || mode === 'coding-plan' || mode === 'paygo' ? mode : null
  }

  /** llm-pi-ai 的 providers 表（arkcli-* / 旧版 ark-*-cn / 自定义路由）。 */
  const piProviders = (lookups = []) => {
    const value = pluginConfigOf(['@deepseek-ai/dsh-llm-pi-ai', 'llm-pi-ai'], lookups)
    return value?.providers && typeof value.providers === 'object' ? value.providers : null
  }

  /** 从环境变量别名对里读一组 AK/SK（launch 环境；同一对都设置才算，不落日志）。 */
  const envPairCredentials = launch => {
    for (const [idName, skName] of CREDENTIAL_ENV_PAIRS) {
      const id = launch.get(idName)?.value
      if (!id) continue
      const sk = launch.get(skName)?.value
      if (sk) return { accessKeyId: id, secretKey: sk, source: 'env', envPair: `${idName}/${skName}` }
    }
    return null
  }

  /**
   * 凭据发现：同一来源优先成对匹配，避免「凭据库里的 AK + 环境变量里的 SK」这类静默混配：
   * 1) DSH 凭据库成对读取；2) 默认环境变量名成对；3) 别名环境变量成对。任一来源缺一即跳过。
   */
  const resolveCredentials = async cfg => {
    const launch = launchEnvironmentOf(ctx)
    const store = ctx.get('credentials')
    const fromStore = async name => store ? (await store.resolve(credentialRef(name)))?.value : undefined
    const storeId = await fromStore(cfg.accessKeyIdEnv)
    const storeSk = await fromStore(cfg.accessKeySecretEnv)
    if (storeId && storeSk) return { accessKeyId: storeId, secretKey: storeSk, source: 'dsh' }
    const envId = launch.get(cfg.accessKeyIdEnv)?.value
    const envSk = launch.get(cfg.accessKeySecretEnv)?.value
    if (envId && envSk) return { accessKeyId: envId, secretKey: envSk, source: 'env', envPair: `${cfg.accessKeyIdEnv}/${cfg.accessKeySecretEnv}` }
    return envPairCredentials(launch)
  }

  /** 账号短哈希：内存缓存与落盘快照键都用它，避免明文 AK 出现在磁盘文件里。 */
  const accountKeyOf = accessKeyId => crypto.createHash('sha256').update(String(accessKeyId), 'utf8').digest('hex').slice(0, 16)

  const planCall = async (cfg, product, cred) => {
    const action = PRODUCT_ACTIONS[product]
    if (!action) throw new UsageError('INVALID_PRODUCT', `未知套餐类型：${product}`)
    const data = await callOpenApi({ host: cfg.openApiHost, region: cfg.region, action, accessKeyId: cred.accessKeyId, secretKey: cred.secretKey, timeoutMs: cfg.requestTimeoutMs })
    return parseResult(product, data?.Result)
  }

  const balanceCall = async (cfg, cred) => {
    const data = await callOpenApi({ host: cfg.openApiHost, region: cfg.region, accessKeyId: cred.accessKeyId, secretKey: cred.secretKey, timeoutMs: cfg.requestTimeoutMs, service: 'billing', version: '2022-01-01', action: 'QueryBalanceAcct' })
    return { ...parseBalance(data?.Result), error: null }
  }

  /** Plan 链路：按路由模式选套餐；Coding 未订阅自动回落 Agent Plan；均未订阅返回空。 */
  const buildPlanItems = async (cfg, cred, route, options = {}) => {
    if (route.mode === 'paygo') return [] // 纯按量路由：跳过套餐查询，只看余额
    const products = [...new Set(route.mode === 'agent-plan' ? ['agent-plan']
      : route.mode === 'coding-plan' ? ['coding-plan']
      : (cfg.products.includes('coding-plan') || cfg.products.includes('agent-plan')) ? cfg.products : ['agent-plan', 'coding-plan'])]
    // 多产品并发查询，互不阻塞；单产品失败不拖累其它产品。
    const results = await Promise.all(products.map(async product => {
      const label = PRODUCT_LABELS[product] ?? product
      try {
        const parsed = await planCall(cfg, product, cred)
        return { product, label, ...parsed }
      } catch (error) {
        return { product, label, subscribed: false, windows: [], error: { code: error?.code ?? 'UPSTREAM', message: error?.code === 'CREDENTIAL' ? `${error.message}。请检查 AK/SK 与 ArkReadOnlyAccess 权限。` : error?.message ?? String(error) } }
      }
    }))
    const items = [...results]
    // Coding 未订阅 → 回落 Agent Plan（个人版）。
    const coding = results.find(entry => entry.product === 'coding-plan')
    if (coding && !coding.error && coding.subscribed === false && !products.includes('agent-plan') && options.allowFallback !== false) {
      try {
        const fallback = await planCall(cfg, 'agent-plan', cred)
        if (fallback.subscribed) items.push({ product: 'agent-plan', label: PRODUCT_LABELS['agent-plan'], fallbackFor: 'coding-plan', ...fallback })
      } catch (error) {
        items.push({ product: 'agent-plan', label: PRODUCT_LABELS['agent-plan'], subscribed: false, windows: [], error: { code: error?.code ?? 'UPSTREAM', message: error?.message ?? String(error) } })
      }
    }
    return items
  }

  /** showOtherPlans：当前路由之外、尚未查询的其它套餐（agent-plan ↔ coding-plan；paygo → cfg.products）。 */
  const otherProductsFor = (cfg, route) => {
    const known = ['agent-plan', 'coding-plan']
    if (route.mode === 'agent-plan') return ['coding-plan']
    if (route.mode === 'coding-plan') return ['agent-plan']
    if (route.mode === 'paygo') return [...new Set(cfg.products.filter(product => known.includes(product)))]
    return []
  }

  /**
   * 附查其它已订阅套餐：与主套餐并行，使用独立缓存命名空间（cacheVariant:'other'）与单飞签名，
   * 且不触发「Coding 未订阅回落 Agent Plan」的额外查询；仅返回已订阅且有窗口数据、尚未附加 pace 的条目。
   * 单个备选套餐失败 / 未订阅会被静默过滤，绝不影响主套餐与余额。
   */
  const fetchOtherPlans = async (cfg, cred, route, accountKey, refresh) => {
    const products = otherProductsFor(cfg, route)
    if (!products.length) return []
    const states = await Promise.all(products.map(product => {
      const sig = [accountKey, cfg.region, cfg.openApiHost, product, 'other'].join('|')
      return fetchPlanState(cfg, cred, { ...route, mode: product }, accountKey, sig, refresh, { allowFallback: false, cacheVariant: 'other' }).catch(() => null)
    }))
    return states.flatMap(state => state?.items ?? [])
      .filter(item => item && !item.error && item.subscribed !== false && Array.isArray(item.windows) && item.windows.length > 0)
  }

  const buildPayload = async ({ refresh = false, provider = '' } = {}) => {
    const configLookups = []
    const cfg = readConfig()
    const publicConfig = { lowBalanceWarn: cfg.lowBalanceWarn, locale: cfg.locale, showOtherPlans: cfg.showOtherPlans, notifyOnReset: cfg.notifyOnReset }
    const route = classifyProvider(provider, { mode: officialMode(configLookups), piProviders: piProviders(configLookups) })
    if (!route.volcengine) {
      // 非火山路由：不读凭据、不发任何上游请求（前端对非火山路由也不渲染）；仅回传最新 config（如 notifyOnReset）供客户端即时生效。
      return { ok: true, route: { provider, ...route }, items: [], version: PLUGIN_VERSION, host: hostView(configLookups), config: publicConfig }
    }
    const cred = await resolveCredentials(cfg)
    const refs = { default: { accessKeyId: cfg.accessKeyIdEnv, accessKeySecret: cfg.accessKeySecretEnv } }
    if (!cred) {
      return {
        ok: false,
        code: 'MISSING_CREDENTIALS',
        version: PLUGIN_VERSION,
        host: hostView(configLookups),
        route: { provider, ...route },
        refs,
        config: publicConfig,
      message: '未配置 AK/SK。可在设置中填写，或配置环境变量（ARK_ACCESS_KEY_ID / ARK_ACCESS_KEY_SECRET 等）。',
      }
    }
    const accountKey = accountKeyOf(cred.accessKeyId)
    const account = { label: maskAccount(cred.accessKeyId), source: cred.source }
    // 未知路由模式（自定义 ark-* 等未显式识别 mode）下把 products 拼入签名：运行期修改 products 后
    // planCache / inFlightPlan 立即按新产品列表生效，不再沿用 TTL 内的旧产品列表缓存。
    const accountSig = [accountKey, cfg.region, cfg.openApiHost, route.mode ?? 'any', route.mode == null ? cfg.products.join(',') : ''].join('|')
    const balanceSig = [accountKey, cfg.region, cfg.openApiHost].join('|') // 余额与当前模型路由无关

    // --- Plan 与 Balance 并行加载（各自带缓存、单飞并发去重与独立容错） ---
    const planPromise = fetchPlanState(cfg, cred, route, accountKey, accountSig, refresh)
    const balancePromise = cfg.includeBalance ? fetchBalance(cfg, cred, accountKey, balanceSig, refresh) : Promise.resolve(undefined)
    // showOtherPlans=true 时与主套餐 / 余额并行附查其它已订阅套餐（默认关闭：不发任何额外请求）
    const otherPlanPromise = cfg.showOtherPlans ? fetchOtherPlans(cfg, cred, route, accountKey, refresh) : Promise.resolve([])
    const [planState, balance, otherRaw] = await Promise.all([planPromise, balancePromise, otherPlanPromise])

    // --- 配速：给每个窗口附上 pace 视图（纯本地计算；快照惰性加载） ---
    ensureSnapshots()
    const withPace = planItems => (planItems ?? []).map(item => {
      if (item.error || !Array.isArray(item.windows)) return item
      const windows = item.windows.map(window => {
        const history = snapshotStore.samples?.[`${accountKey}:${item.product}:${window.label}`] ?? []
        return { ...window, pace: paceOf(window, history, Date.now()) }
      })
      return { ...item, windows }
    })
    const items = withPace(planState?.items)
    const otherPlans = cfg.showOtherPlans ? withPace(otherRaw) : undefined

    // 顶层 fetchedAt：PayGo（无套餐查询）优先取余额时间；其它路由取 Plan / Balance 两者中较新的时间。
    const planFetchedAt = planState?.fetchedAt
    const balanceFetchedAt = balance?.fetchedAt
    const newer = (...stamps) => {
      const valid = stamps.filter(stamp => typeof stamp === 'string' && Number.isFinite(Date.parse(stamp)))
      valid.sort((a, b) => Date.parse(a) - Date.parse(b))
      return valid[valid.length - 1]
    }
    const fetchedAt = route.mode === 'paygo'
      ? (balanceFetchedAt ?? planFetchedAt ?? new Date().toISOString())
      : (newer(planFetchedAt, balanceFetchedAt) ?? new Date().toISOString())

    return {
      ok: true,
      fetchedAt,
      version: PLUGIN_VERSION,
      host: hostView(configLookups),
      route: { provider, ...route },
      account,
      refs,
      config: publicConfig,
      balance: balance ?? undefined,
      items,
      ...(cfg.showOtherPlans ? { otherPlans } : {}),
    }
  }

  /** 一键测试连接：分域回报 200 / 401 / 403 与人话原因。 */
  const runTest = async () => {
    const cfg = readConfig()
    const cred = await resolveCredentials(cfg)
    if (!cred) return { ok: false, code: 'MISSING_CREDENTIALS', message: '未发现可用 AK/SK。' }
    const result = { ok: true, account: maskAccount(cred.accessKeyId), source: cred.source, ark: null, billing: null }
    // 两域并行探测，互不阻塞；每域返回结构化 { ok, code, status, detail }（detail 保留中文兼容，code/status 供前端本地化）。
    const [ark, billing] = await Promise.all([
      callOpenApi({ host: cfg.openApiHost, region: cfg.region, action: 'GetAFPUsage', accessKeyId: cred.accessKeyId, secretKey: cred.secretKey, timeoutMs: cfg.requestTimeoutMs })
        .then(() => testOutcome(null, 'ark'), error => testOutcome(error, 'ark')),
      callOpenApi({ host: cfg.openApiHost, region: cfg.region, service: 'billing', version: '2022-01-01', action: 'QueryBalanceAcct', accessKeyId: cred.accessKeyId, secretKey: cred.secretKey, timeoutMs: cfg.requestTimeoutMs })
        .then(() => testOutcome(null, 'billing'), error => testOutcome(error, 'billing')),
    ])
    result.ark = ark
    result.billing = billing
    return result
  }

  const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } })

  ctx.inject(['webServer'], child => {
    const disposers = []
    disposers.push(child.webServer.register({
      kind: 'exact',
      path: '/api/ark-plan-usage',
      resource: async request => {
        if (request?.method && request.method !== 'GET') return json({ ok: false, code: 'METHOD_NOT_ALLOWED', message: '仅支持 GET', version: PLUGIN_VERSION, host: { configSource: 'none', dshVersion: dshVersion() } }, 405)
        let url
        try { url = new URL(request.url) } catch { url = null }
        const refresh = url?.searchParams?.get('refresh') === '1'
        const provider = url?.searchParams?.get('provider') ?? ''
        let payload
        try { payload = await buildPayload({ refresh, provider }) }
        catch (error) {
          const lookups = []
          const routeInfo = { provider, ...classifyProvider(provider, { mode: officialMode(lookups), piProviders: piProviders(lookups) }) }
          payload = {
            ok: false,
            code: 'INTERNAL',
            version: PLUGIN_VERSION,
            host: hostView(lookups),
            message: error?.message ?? String(error),
            route: routeInfo,
          }
        }
        return json(payload)
      },
    }))
    disposers.push(child.webServer.register({
      kind: 'exact',
      path: '/api/ark-plan-usage/test',
      resource: async request => {
        if (request?.method && request.method !== 'GET') return json({ ok: false, code: 'METHOD_NOT_ALLOWED', message: '仅支持 GET' }, 405)
        try { return json(await runTest()) }
        catch (error) { return json({ ok: false, message: error?.message ?? String(error) }) }
      },
    }))
    child.effect(() => () => { for (const dispose of disposers) dispose() }, 'ark-plan-usage: register routes')
  })

  ctx.logger.info('火山方舟助手已注册：/api/ark-plan-usage（余额+套餐+配速）、/test（分域测试）')
}
