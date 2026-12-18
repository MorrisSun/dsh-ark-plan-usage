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
 * 把上次成功快照包成 stale 视图：数据保留、时间标注、错误只作为说明行。
 * @param {object|null} previous 上次成功的数据
 * @param {Error} error 本次失败原因
 */
export function wrapStale(previous, error) {
  if (!previous) return null
  return { ...previous, stale: true, staleFrom: new Date().toISOString(), error: { code: error?.code ?? 'UPSTREAM', message: error?.message ?? String(error) } }
}

/**
 * Plan 链路按套餐回填：本次失败的套餐若上次成功过，就用上次快照并标 stale；没成功过则保持错误项。
 * @param {object[]} items 本次 buildPlanItems 的结果
 * @param {{items?:object[], fetchedAt?:string}|null|undefined} previousPlan 上次全部成功的 Plan 状态
 */
export function withStaleItems(items, previousPlan) {
  if (!Array.isArray(items) || !previousPlan) return items
  return items.map(item => {
    if (!item?.error) return item
    const prev = (previousPlan.items ?? []).find(candidate => candidate?.product === item.product && !candidate.error && Array.isArray(candidate.windows) && candidate.windows.length > 0)
    return prev ? { ...prev, stale: true, staleFrom: previousPlan.fetchedAt ?? null } : item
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
