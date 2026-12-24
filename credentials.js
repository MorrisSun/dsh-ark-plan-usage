/**
 * 路由识别、凭据解析与脱敏。纯函数，可单测。
 */

/** 常见环境变量配对（按优先级；同一对里两个变量都设置才采用，避免 AK/SK 跨来源混配）。 */
export const CREDENTIAL_ENV_PAIRS = [
  ['VOLC_ACCESS_KEY', 'VOLC_SECRET_KEY'],
  ['VOLC_ACCESSKEY', 'VOLC_SECRETKEY'],
  ['VOLC_ACCESS_KEY_ID', 'VOLC_SECRET_KEY'],
  ['VOLCENGINE_ACCESS_KEY', 'VOLCENGINE_SECRET_KEY'],
  ['VOLC_ACCESS_KEY', 'VOLC_SECRET_ACCESS_KEY'],
]
/** 兼容导出：由配对表推导的扁平别名列表（默认引用名 ARK_ACCESS_KEY_ID / ARK_ACCESS_KEY_SECRET 单独处理）。 */
export const AK_ENV_ALIASES = [...new Set(CREDENTIAL_ENV_PAIRS.map(([id]) => id))]
export const SK_ENV_ALIASES = [...new Set(CREDENTIAL_ENV_PAIRS.map(([, sk]) => sk))]

/**
 * 判定 provider 是否火山路由，并给出其接入模式与 L1 标签。
 * @param {string} providerId 当前会话 modelSelection 的 provider 路由 ID
 * @param {{mode?:string|null, piProviders?:Record<string,{baseURL?:string}|undefined>|null}} sources
 *   mode 是官方 dsh-volcengine-plugin 的 accessMode；piProviders 是 llm-pi-ai 的 providers 表。
 * @returns {{volcengine:boolean, mode:'agent-plan'|'coding-plan'|'paygo'|null, tag:string|null}}
 */
export function classifyProvider(providerId, { mode, piProviders } = {}) {
  const id = String(providerId ?? '').trim()
  // modelSelection 尚未就绪（空 provider）：明确按非火山处理，避免误判并发起提前请求。
  if (!id) return { volcengine: false, mode: null, tag: null }
  const lower = id.toLowerCase()
  if (lower === 'volcengine' || lower === 'volcengine-live') {
    const m = mode === 'agent-plan' || mode === 'coding-plan' ? mode : mode === 'paygo' ? 'paygo' : null
    return { volcengine: true, mode: m, tag: m === 'agent-plan' ? 'Agent Plan' : m === 'coding-plan' ? 'Coding Plan' : m === 'paygo' ? 'PayGo' : '火山方舟' }
  }
  const entry = piProviders && typeof piProviders === 'object' ? piProviders[id] : undefined
  const baseURL = typeof entry?.baseURL === 'string' ? entry.baseURL : ''
  if (baseURL) {
    // URL 解析取 hostname 严格匹配主机名后缀（解析失败视为非火山）；
    // 禁止用正则扫完整 URL 字符串——查询串里的 volces.com 会造成路径欺骗误判。
    let parsed = null
    try { parsed = new URL(baseURL) } catch { parsed = null }
    if (!parsed) return { volcengine: false, mode: null, tag: null }
    const hostname = parsed.hostname.toLowerCase()
    const isArkHost = hostname === 'volces.com' || hostname.endsWith('.volces.com')
      || hostname === 'bytepluses.com' || hostname.endsWith('.bytepluses.com')
    if (!isArkHost) return { volcengine: false, mode: null, tag: null }
    const path = parsed.pathname.toLowerCase()
    if (path.includes('/api/plan')) return { volcengine: true, mode: 'agent-plan', tag: 'Agent Plan' }
    if (path.includes('/api/coding')) return { volcengine: true, mode: 'coding-plan', tag: 'Coding Plan' }
    return { volcengine: true, mode: 'paygo', tag: 'PayGo' }
  }
  if (lower.startsWith('ark') || lower.includes('volc')) {
    return { volcengine: true, mode: null, tag: null }
  }
  return { volcengine: false, mode: null, tag: null }
}

/**
 * 从粘贴文本拆出 AK/SK。支持 `AK:SK`（按第一个冒号拆）、`AK，SK`、`AK;SK`、`AK SK`（空格）、两行各一段。
 * @param {string} text
 * @returns {{accessKeyId:string, secretKey:string}|null}
 */
export function parsePastedCredentials(text) {
  const raw = String(text ?? '')
  let candidates = raw.split(/[\r\n;；,，\t ]+/).map(part => part.trim()).filter(Boolean)
  // 单段 `AK:SK` 形态：按第一个冒号拆开（Secret 内不冒号分隔，避免多冒号文本被切碎）。
  if (candidates.length === 1 && candidates[0].includes(':')) {
    const index = candidates[0].indexOf(':')
    const id = candidates[0].slice(0, index).trim()
    const sk = candidates[0].slice(index + 1).trim()
    candidates = id && sk ? [id, sk] : []
  }
  if (candidates.length === 2 && candidates.every(part => part.length >= 8 && !/\s/.test(part))) {
    return { accessKeyId: candidates[0], secretKey: candidates[1] }
  }
  return null
}

/** 账号脱敏标识：自定义备注优先，否则 AK 前 4 位…后 4 位。 */
export function maskAccount(accessKeyId, label) {
  const note = String(label ?? '').trim()
  if (note) return note
  const key = String(accessKeyId ?? '')
  if (key.length <= 10) return key || '未命名账号'
  return `${key.slice(0, 4)}…${key.slice(-4)}`
}
