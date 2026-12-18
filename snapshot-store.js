/** 宿主端轻量时序快照落盘：JSON 文件、有界、写前先算，失败静默（配速仅是参考视图）。 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { HISTORY_MAX_AGE_MS, HISTORY_MAX_SAMPLES } from './pace.js'

export function defaultSnapshotFile() {
  return path.join(os.homedir(), '.dsh', 'ark-plan-usage', 'pace-snapshots.json')
}

/** 读取快照；文件缺失/损坏返回空结构，绝不抛出。 */
export function loadSnapshots(file) {
  try {
    const text = fs.readFileSync(file, 'utf8')
    const data = JSON.parse(text)
    if (data && typeof data === 'object' && data.samples && typeof data.samples === 'object') {
      return { version: 1, samples: data.samples }
    }
  } catch { /* 首次运行或损坏：视为空 */ }
  return { version: 1, samples: {} }
}

/** 原子写回（tmp + rename）；失败静默并返回 false。 */
export function saveSnapshots(file, store) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = `${file}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(store), 'utf8')
    fs.renameSync(tmp, file)
    return true
  } catch {
    return false
  }
}

/** 合并一次采样（沿用 pace.js 的去重与裁剪规则），需要时先裁掉过期项再落盘。 */
export function recordAndSave(file, store, entries, now) {
  let next = { version: 1, samples: { ...store.samples } }
  for (const [key, used, total] of entries) {
    if (used == null) continue
    const list = Array.isArray(next.samples[key]) ? next.samples[key].slice() : []
    const last = list[list.length - 1]
    if (last && last.used === used && now - last.at < 10 * 60 * 1000) continue
    list.push({ at: now, used, ...(total != null ? { total } : {}) })
    const cutoff = now - HISTORY_MAX_AGE_MS
    next.samples[key] = list.filter(sample => sample.at >= cutoff).slice(-HISTORY_MAX_SAMPLES)
  }
  // 长期不用的窗口键也做总量裁剪，避免无限增长。
  next.samples = Object.fromEntries(Object.entries(next.samples).slice(-256))
  const changed = JSON.stringify(next) !== JSON.stringify(store)
  if (changed) saveSnapshots(file, next)
  return changed ? next : store
}
