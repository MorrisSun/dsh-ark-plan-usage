/** 宿主端轻量时序快照落盘：JSON 文件、有界、写前先算，失败静默（配速仅是参考视图）。 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { recordSample } from './pace.js'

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

/** 原子写回（tmp + rename，临时文件带进程/随机后缀避免并发冲突）；失败静默并返回 false。 */
export function saveSnapshots(file, store) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(store), 'utf8')
    fs.renameSync(tmp, file)
    return true
  } catch {
    return false
  }
}

/** 合并一次采样（委托 pace.js 的 recordSample：同值去重 + 超龄/条数裁剪），有变化才原子落盘。 */
export function recordAndSave(file, store, entries, now) {
  const base = store && typeof store === 'object' ? store : { version: 1, samples: {} }
  let next = base
  for (const [key, used, total, resetAt] of entries) {
    next = recordSample(next, key, used, total, now, resetAt ?? null)
  }
  // 长期不用的窗口键也做总量裁剪，避免无限增长。
  next = { version: 1, samples: Object.fromEntries(Object.entries(next.samples).slice(-256)) }
  const changed = JSON.stringify(next) !== JSON.stringify(base)
  if (changed) saveSnapshots(file, next)
  return changed ? next : base
}
