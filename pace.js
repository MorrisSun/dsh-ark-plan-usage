/**
 * 配速引擎：由额度窗口与本地时序快照计算净速率、预计耗尽时间与预警边界。纯函数，可单测。
 * 窗口数据来自 GetAFPUsage / GetCodingPlanUsage；快照由宿主端落盘（snapshot-store.js）。
 */

export const SAMPLE_MIN_SPAN_MS = 5 * 60 * 1000
export const HISTORY_MAX_AGE_MS = 30 * 24 * 3600 * 1000
export const HISTORY_MAX_SAMPLES = 64

const num = value => {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value)
  return null
}

const ts = value => {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value
  if (typeof value === 'string' && value) {
    const parsed = Date.parse(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return null
}

/**
 * 单个窗口的配速计算。
 * @param {{label:string, used?:number|null, total?:number|null, percent?:number|null, resetAt?:string|number|null, subscribeAt?:string|number|null}} window
 * @param {{at:number, used:number}[]} history 该窗口按时间升序的快照（{at, used}）
 * @param {number} now 当前毫秒时间戳
 * @returns {{remaining:number|null, remainingPercent:number|null, depleted:boolean, resetInMs:number|null,
 *   ratePerHour:number|null, etaMs:number|null, exhaustsBeforeReset:boolean, basis:'window-delta'|'window-average'|null}|null}
 */
export function paceOf(window, history, now) {
  if (!window || typeof window !== 'object') return null
  const percent = num(window.percent)
  // Coding Plan 百分比窗口（used 缺失、仅有 percent）：按 used=percent / total=100 归一化参与配速（单位 %/h）。
  const hasRealUsed = num(window.used) != null
  const used = hasRealUsed ? num(window.used) : percent != null ? percent : null
  const total = hasRealUsed ? num(window.total) : percent != null ? 100 : null
  let remaining = null
  let remainingPercent = null
  if (used != null && total != null && total > 0) {
    remaining = total - used
    remainingPercent = Math.max(0, Math.min(100, (remaining / total) * 100))
  } else if (percent != null) {
    remainingPercent = Math.max(0, Math.min(100, 100 - percent))
  } else {
    return null
  }
  const depleted = remaining != null ? remaining <= 0 : remainingPercent != null && remainingPercent <= 0
  const resetAtMs = ts(window.resetAt)
  const resetInMs = resetAtMs != null ? resetAtMs - now : null

  let ratePerHour = null
  let basis = null
  const historyList = Array.isArray(history) ? history.filter(sample => sample && Number.isFinite(sample.at) && Number.isFinite(sample.used) && sample.at <= now) : []
  // 防跨周期污染：样本带 resetAt 且与当前窗口不同 → 上一周期，剔除；
  // 旧快照无 resetAt 时按单调性兜底——used 高于当前值的样本必然来自重置前，同样剔除。
  const pool = used != null
    ? historyList.filter(sample => {
      if (sample.resetAt != null && resetAtMs != null && ts(sample.resetAt) !== resetAtMs) return false
      return !(sample.used > used)
    })
    : historyList
  const last = pool[pool.length - 1]
  // 从最新点向前找最近一个跨度 >= SAMPLE_MIN_SPAN_MS 的采样：5 分钟内连续手动刷新不会误退回平均配速。
  let prev = null
  if (last) {
    for (let index = pool.length - 2; index >= 0; index--) {
      if (last.at - pool[index].at >= SAMPLE_MIN_SPAN_MS) { prev = pool[index]; break }
    }
  }
  const hasWindowDelta = Boolean(last && prev)
  if (used != null && hasWindowDelta) {
    const perMs = (last.used - prev.used) / (last.at - prev.at)
    if (Number.isFinite(perMs) && perMs > 0) { ratePerHour = perMs * 3600 * 1000; basis = 'window-delta' }
    else { basis = 'window-delta' } // 最近窗口无新增消耗：不回退平均配速，避免无消耗也预警
  }
  if (ratePerHour == null && basis == null && used != null) {
    const subscribeAtMs = ts(window.subscribeAt)
    if (subscribeAtMs != null) {
      const elapsedMs = now - subscribeAtMs
      if (elapsedMs > SAMPLE_MIN_SPAN_MS && used > 0) { ratePerHour = (used / elapsedMs) * 3600 * 1000; basis = 'window-average' }
    }
  }

  let etaMs = null
  if (remaining != null && ratePerHour != null && ratePerHour > 0) {
    etaMs = remaining <= 0 ? 0 : (remaining / ratePerHour) * 3600 * 1000
  } else if (remainingPercent != null && remainingPercent <= 0) {
    etaMs = 0
  }
  const exhaustsBeforeReset = etaMs != null && resetInMs != null && resetInMs > 0 && etaMs < resetInMs
  return { remaining, remainingPercent, depleted, resetInMs, ratePerHour, etaMs, exhaustsBeforeReset, basis }
}

/** 追加一个采样点并裁剪：每窗口最多 HISTORY_MAX_SAMPLES 条、超过 HISTORY_MAX_AGE_MS 的丢弃。 */
export function recordSample(store, key, used, total, now, resetAt = null) {
  const next = store && typeof store === 'object' && store.samples && typeof store.samples === 'object'
    ? { version: 1, samples: { ...store.samples } }
    : { version: 1, samples: {} }
  if (used == null) return next
  const list = Array.isArray(next.samples[key]) ? next.samples[key].slice() : []
  const last = list[list.length - 1]
  // 同值采样在同一重置周期内 10 分钟去重，避免文件频繁增长；跨过重置点（resetAt 变化）的 0 值是新周期起点，不能吞掉。
  if (last && last.used === used && (last.resetAt ?? null) === (resetAt ?? null) && now - last.at < 10 * 60 * 1000) return next
  list.push({ at: now, used, ...(total != null ? { total } : {}), ...(resetAt ? { resetAt } : {}) })
  const cutoff = now - HISTORY_MAX_AGE_MS
  const pruned = list.filter(sample => sample.at >= cutoff).slice(-HISTORY_MAX_SAMPLES)
  next.samples[key] = pruned
  return next
}
