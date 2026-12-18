/** 把火山控制面 GetAFPUsage / GetCodingPlanUsage 的 Result 规范化成窗口数组（纯函数，可单测）。 */
const num = value => {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value)
  return null
}

/** 方舟把 Agent Plan 重置时间给毫秒、Coding Plan 给秒；1e11 秒是公元 5138 年，不会出现在正确一侧。 */
function ts(value) {
  const n = num(value)
  if (n == null || n <= 0) return null
  const date = new Date(n > 1e11 ? n : n * 1000)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

const AFP_BUCKETS = [['5h', 'AFPFiveHour'], ['weekly', 'AFPWeekly'], ['monthly', 'AFPMonthly']]
const CODING_LEVELS = { session: '5h', weekly: 'weekly', monthly: 'monthly' }
const WINDOW_ORDER = { '5h': 0, weekly: 1, monthly: 2 }

export function readAfpWindows(result) {
  const windows = []
  for (const [label, key] of AFP_BUCKETS) {
    const bucket = result?.[key]
    if (!bucket || typeof bucket !== 'object') continue
    const used = num(bucket.Used)
    const total = num(bucket.Quota) ?? num(bucket.Total)
    let percent = num(bucket.Percent)
    if (percent == null) {
      // 没有配额（Quota=0）的窗口不算在套餐内，与 arkcli 的过滤一致。
      if (used == null || total == null || total <= 0) continue
      percent = (used / total) * 100
    }
    windows.push({
      label, used, total, percent,
      resetAt: ts(bucket.ResetTime) ?? ts(bucket.ResetTimestamp),
      subscribeAt: ts(bucket.SubscribeTime),
    })
  }
  return windows
}

export function readCodingWindows(result) {
  const list = Array.isArray(result?.QuotaUsage) ? result.QuotaUsage : []
  const windows = []
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue
    const label = CODING_LEVELS[String(entry.Level ?? '').trim().toLowerCase()]
    if (!label) continue
    windows.push({ label, used: null, total: null, percent: num(entry.Percent), resetAt: ts(entry.ResetTimestamp) })
  }
  return windows.sort((a, b) => (WINDOW_ORDER[a.label] ?? 9) - (WINDOW_ORDER[b.label] ?? 9))
}

export function parseResult(product, result) {
  // 档位实测在 PlanType（如 "small"）；兼容 Tier / TierName / Plan 便于上游改名。
  const tier = text(result?.PlanType) ?? text(result?.Tier) ?? text(result?.TierName) ?? text(result?.Plan)
  if (product === 'agent-plan') {
    const windows = readAfpWindows(result)
    // 日限额（视觉/语音等）单独返回，供「局部小黄点」判断，不进常规窗口列表。
    const dailyBucket = result?.AFPDaily
    const daily = dailyBucket && typeof dailyBucket === 'object'
      ? { quota: num(dailyBucket.Quota) ?? num(dailyBucket.Total), used: num(dailyBucket.Used), resetAt: ts(dailyBucket.ResetTime) ?? ts(dailyBucket.ResetTimestamp) }
      : null
    return { tier, subscribed: windows.length > 0, windows, daily }
  }
  const windows = readCodingWindows(result)
  // Coding Plan 未订阅时后端返回 Status（如 "Reclaimed"）且无 QuotaUsage。
  return { tier, status: text(result?.Status), subscribed: windows.length > 0, windows }
}

/**
 * 把费用中心 QueryBalanceAcct 的 Result 规范化。字段按官方文档：AccountID、AvailableBalance、CashBalance、
 * CreditLimit、FreezeAmount、ArrearsBalance、Currency；金额为字符串。缺字段保持 null，不补 0。
 */
export function parseBalance(result) {
  const pick = (...names) => {
    for (const name of names) {
      const value = result?.[name]
      if (typeof value === 'string' && value.trim() !== '') return value.trim()
      if (typeof value === 'number' && Number.isFinite(value)) return String(value)
    }
    return null
  }
  return {
    accountId: pick('AccountID', 'AccountId'),
    availableBalance: pick('AvailableBalance'),
    cashBalance: pick('CashBalance'),
    creditLimit: pick('CreditLimit'),
    freezeAmount: pick('FreezeAmount'),
    arrearsBalance: pick('ArrearsBalance'),
    currency: pick('Currency'),
  }
}

function text(value) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}
