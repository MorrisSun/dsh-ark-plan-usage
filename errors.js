/** 错误分类与降级视图：403 独立降级、超时/失败保留上次成功快照。纯函数，可单测。 */

const AUTHS = /accesskey|signature|auth|denied|forbidden|credential|permis|invalidkey|notauthorized/i

export class UsageError extends Error {
  constructor(code, message, status) { super(message); this.code = code; this.status = status ?? null }
}

export function authishCode(code) {
  return AUTHS.test(String(code ?? ''))
}

/**
 * 余额链路的错误视图：
 * - 403 → `missing-billing-permission`（缺 BillingReadOnlyAccess，灰字降级，不影响套餐显示）；
 * - 401 / 其它鉴权错 → `invalid-credential`（真凭证问题）；
 * - 其余（超时/网络/上游）→ 原样透传 code，由调用方保留上次快照标灰。
 */
export function balanceErrorViewOf(error) {
  if (error?.code === 'CREDENTIAL' && error?.status === 403) {
    return { error: { code: 'missing-billing-permission', message: '缺少账单只读权限（BillingReadOnlyAccess）' } }
  }
  if (error?.code === 'CREDENTIAL') {
    return { error: { code: 'invalid-credential', message: `${error.message}。请检查 AK/SK 与 BillingReadOnlyAccess 权限。` } }
  }
  return { error: { code: error?.code ?? 'UPSTREAM', message: error?.message ?? String(error) } }
}

/**
 * Plan 链路按套餐回填：本次失败的套餐若上次成功过，就用上次快照并标 stale；没成功过则保持错误项。
 * 凭证失效（401/403）是确定性结论，不用旧快照掩盖（与 retainStaleBalance 对齐）。
 * @param {object[]} items 本次 buildPlanItems 的结果
 * @param {Record<string, {item:object, fetchedAt:string}>|null|undefined} previousPlanByProduct 上次按套餐成功的条目表
 */
export function withStaleItems(items, previousPlanByProduct) {
  if (!Array.isArray(items) || !previousPlanByProduct) return items
  return items.map(item => {
    if (!item?.error) return item
    if (item.error.code === 'CREDENTIAL') return item
    const previous = previousPlanByProduct?.[item.product]?.item
    const usable = previous && !previous.error && Array.isArray(previous.windows) && previous.windows.length > 0
    return usable ? { ...previous, stale: true, staleFrom: previousPlanByProduct[item.product].fetchedAt ?? null } : item
  })
}

/**
 * 余额链路回填：仅对超时/网络/上游类失败保留上次余额并标 stale；
 * 403 缺权限、401 凭证失效是确定性结论，不能拿旧数值掩盖。
 * @param {object|null|undefined} previous 上次成功的余额对象（可带 fetchedAt）
 * @param {{error?:{code?:string,message?:string}}} view 本次的 balanceErrorViewOf 结果
 */
export function retainStaleBalance(previous, view) {
  const code = view?.error?.code
  if (!previous || code === 'missing-billing-permission' || code === 'invalid-credential') return view
  return { ...previous, stale: true, staleFrom: previous.fetchedAt ?? new Date().toISOString(), error: view.error }
}

/**
 * 测试连接单域结果：保留中文 detail 兼容，同时给出结构化 code / status 供前端按当前语言本地化。
 * code：'OK' | 'MISSING_PERMISSION'（403）| 'INVALID_CREDENTIAL'（401）| 'ERROR'（其余失败）。
 * @param {Error|null} error callOpenApi 抛出的错误；成功传 null
 * @param {'ark'|'billing'} scope 检测域
 */
export function testOutcome(error, scope) {
  if (!error) return { ok: true, status: 200, code: 'OK', detail: '正常（200）' }
  const status = error?.status ?? null
  if (status === 403) {
    return { ok: false, status: 403, code: 'MISSING_PERMISSION', detail: `403：缺 ${scope === 'billing' ? 'BillingReadOnlyAccess' : 'ArkReadOnlyAccess'} 权限` }
  }
  // 火山 OpenAPI 对 InvalidAccessKey / SignatureDoesNotMatch 等鉴权业务错有时返回 HTTP 400（callOpenApi 已归类为 code === 'CREDENTIAL'）：
  // 与 401 同样视为 AK/SK 无效；403 已在上方先走缺权限分支，这里显式排除以防回归。
  if (status === 401 || (error?.code === 'CREDENTIAL' && status !== 403)) {
    return { ok: false, status, code: 'INVALID_CREDENTIAL', detail: `${status ?? 401}：AK/SK 无效或已禁用` }
  }
  return { ok: false, status, code: 'ERROR', detail: `失败：${error?.message ?? error}` }
}
