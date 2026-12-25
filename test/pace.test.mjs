import test from 'node:test'
import assert from 'node:assert/strict'
import { paceOf, recordSample } from '../pace.js'

const NOW = Date.parse('2026-12-18T12:00:00Z')

function window(overrides = {}) {
  return {
    label: '5h',
    used: 220,
    total: 1000,
    percent: 22,
    resetAt: '2026-12-18T14:00:00Z', // 还有 2h
    subscribeAt: '2026-12-18T11:00:00Z',
    ...overrides,
  }
}

test('窗口净速率：两次采样推断 5h 配速，早于重置耗尽时预警', () => {
  const history = [
    { at: NOW - 60 * 60 * 1000, used: 100 },   // 1 小时前
    { at: NOW - 10 * 60 * 1000, used: 220 },   // 10 分钟前：净速率 120/50min = 144 AFP/h
  ]
  const pace = paceOf(window(), history, NOW)
  assert.equal(pace.remaining, 780)
  assert.equal(pace.remainingPercent, 78)
  assert.ok(Math.abs(pace.ratePerHour - 144) < 0.01, `rate ${pace.ratePerHour}`)
  // 剩 780 AFP ÷ 144/h ≈ 5.42h > 2h 重置 → 不预警
  assert.equal(pace.exhaustsBeforeReset, false)
  assert.equal(pace.basis, 'window-delta')
})

test('配速预警边界：预计耗尽时间早于重置时间 → exhaustsBeforeReset', () => {
  const history = [
    { at: NOW - 60 * 60 * 1000, used: 400 },
    { at: NOW - 10 * 60 * 1000, used: 760 }, // 净速率 360/50min = 432 AFP/h → 剩 240 ≈ 33min 耗尽 < 2h
  ]
  const pace = paceOf(window({ used: 760, percent: 76 }), history, NOW)
  assert.equal(pace.exhaustsBeforeReset, true)
  assert.ok(pace.etaMs != null && pace.etaMs < 60 * 60 * 1000)
})

test('无窗口采样时退化为订阅期平均配速', () => {
  const pace = paceOf(window({ used: 300, subscribeAt: '2026-12-18T10:00:00Z' }), [], NOW)
  // 订阅以来 2h 用 300 → 150 AFP/h
  assert.equal(pace.basis, 'window-average')
  assert.ok(Math.abs(pace.ratePerHour - 150) < 0.01)
  assert.equal(pace.exhaustsBeforeReset, false) // 剩 700 ≈ 4.67h > 2h
})

test('速率非正（无新增消耗）不预警', () => {
  const history = [
    { at: NOW - 60 * 60 * 1000, used: 500 },
    { at: NOW - 10 * 60 * 1000, used: 500 },
  ]
  const pace = paceOf(window({ used: 500, percent: 50 }), history, NOW)
  assert.equal(pace.ratePerHour, null)
  assert.equal(pace.basis, 'window-delta')
  assert.equal(pace.exhaustsBeforeReset, false)
})

test('percent-only 窗口（Coding Plan）：按 used=percent/total=100 归一化，有历史时支持 %/h 配速预警', () => {
  const pace = paceOf({ label: '5h', percent: 30, resetAt: '2026-12-18T14:00:00Z' }, [], NOW)
  assert.equal(pace.remaining, 70)
  assert.equal(pace.remainingPercent, 70)
  assert.equal(pace.ratePerHour, null)
  assert.equal(pace.exhaustsBeforeReset, false)
  const paced = paceOf({ label: '5h', percent: 80, resetAt: '2026-12-18T14:00:00Z' }, [
    { at: NOW - 60 * 60 * 1000, used: 40, resetAt: '2026-12-18T14:00:00Z' },
    { at: NOW - 10 * 60 * 1000, used: 70, resetAt: '2026-12-18T14:00:00Z' },
  ], NOW)
  // 净速率 (70-40)/50min = 36%/h → 剩 20% ≈ 33min 耗尽 < 2h 重置 → 预警
  assert.equal(paced.basis, 'window-delta')
  assert.ok(Math.abs(paced.ratePerHour - 36) < 0.01, `rate ${paced.ratePerHour}`)
  assert.equal(paced.exhaustsBeforeReset, true)
})

test('额度已耗尽：depleted 且 eta=0', () => {
  const pace = paceOf(window({ used: 1000, total: 1000, percent: 100 }), [], NOW)
  assert.equal(pace.depleted, true)
  assert.equal(pace.remaining, 0)
  assert.equal(pace.remainingPercent, 0)
  assert.equal(pace.etaMs, 0)
})

test('缺少 resetAt 时不预警（没有比较基准）', () => {
  const history = [
    { at: NOW - 60 * 60 * 1000, used: 400 },
    { at: NOW - 10 * 60 * 1000, used: 760 },
  ]
  const pace = paceOf(window({ resetAt: null }), history, NOW)
  assert.equal(pace.exhaustsBeforeReset, false)
})

test('recordSample：10 分钟内同值去重、裁剪到 64 条与 30 天', () => {
  let store = { version: 1, samples: {} }
  const base = NOW - 40 * 24 * 3600 * 1000
  for (let i = 0; i < 70; i++) store = recordSample(store, 'agent-plan:5h', 10 + i, 1000, base + i * 3600 * 1000)
  assert.equal(store.samples['agent-plan:5h'].length, 64)
  // 70 条裁到 64：丢弃最早的 6 条（小时级采样，跨度仅 70 小时，未触 30 天线）
  assert.equal(store.samples['agent-plan:5h'][0].at, base + 6 * 3600 * 1000)
  const before = JSON.stringify(store)
  store = recordSample(store, 'agent-plan:5h', store.samples['agent-plan:5h'].at(-1).used, 1000, store.samples['agent-plan:5h'].at(-1).at + 60 * 1000)
  assert.equal(JSON.stringify(store), before)
})

test('边界：used 超过 total 时判耗尽，百分比钳制到 0', () => {
  const pace = paceOf(window({ used: 1200, total: 1000, percent: 120 }), [], NOW)
  assert.equal(pace.depleted, true)
  assert.equal(pace.remaining, -200)
  assert.equal(pace.remainingPercent, 0)
  assert.equal(pace.etaMs, 0)
})

test('边界：总配额缺失且无 percent 返回 null；非对象返回 null', () => {
  assert.equal(paceOf({ label: '5h', used: 5, total: 0 }, [], NOW), null)
  assert.equal(paceOf(null, [], NOW), null)
})

test('边界：采样跨度不足 5 分钟不用于净速率；未来样本被忽略', () => {
  const history = [
    { at: NOW - 3 * 60 * 1000, used: 100 },
    { at: NOW - 60 * 1000, used: 200 },
    { at: NOW + 60 * 1000, used: 999 },
  ]
  const pace = paceOf(window({ used: 200, subscribeAt: null }), history, NOW)
  assert.equal(pace.basis, null)
  assert.equal(pace.ratePerHour, null)
  assert.equal(pace.exhaustsBeforeReset, false)
  const avg = paceOf(window({ used: 200, subscribeAt: '2026-12-18T10:00:00Z' }), history, NOW)
  assert.equal(avg.basis, 'window-average')
})

test('边界：额度重置导致采样 used 回落时剔除跨周期样本，回退订阅期平均', () => {
  const history = [
    { at: NOW - 30 * 60 * 1000, used: 900 },
    { at: NOW - 10 * 60 * 1000, used: 5 },
  ]
  const pace = paceOf(window({ used: 5, subscribeAt: '2026-12-18T10:00:00Z' }), history, NOW)
  // used=900 > 当前 5：上一周期残留（旧快照无 resetAt，按单调性剔除）→ 不产生负速率，回退平均配速
  assert.equal(pace.basis, 'window-average')
  assert.ok(Math.abs(pace.ratePerHour - 2.5) < 0.01, `rate ${pace.ratePerHour}`)
  assert.equal(pace.exhaustsBeforeReset, false)
})

test('边界：样本带 resetAt 且与当前窗口不同 → 严格剔除，不越过重置点差分', () => {
  const history = [
    { at: NOW - 30 * 60 * 1000, used: 900, resetAt: '2026-12-18T10:00:00Z' },  // 上一周期
    { at: NOW - 10 * 60 * 1000, used: 5, resetAt: '2026-12-18T14:00:00Z' },    // 当前周期
  ]
  const pace = paceOf(window({ used: 5, subscribeAt: '2026-12-18T10:00:00Z' }), history, NOW)
  assert.equal(pace.basis, 'window-average')
  assert.ok(Math.abs(pace.ratePerHour - 2.5) < 0.01, `rate ${pace.ratePerHour}`)
})

test('边界：最新样本跨度不足 5 分钟时，向前找更早的合格采样算净速率', () => {
  const history = [
    { at: NOW - 30 * 60 * 1000, used: 100 },
    { at: NOW - 2 * 60 * 1000, used: 140 },
    { at: NOW - 30 * 1000, used: 160 },
  ]
  const pace = paceOf(window({ used: 160, subscribeAt: null }), history, NOW)
  // 取 NOW-30m → NOW-30s 的跨度（29.5min ≥ 5min）：净速率 60/29.5min ≈ 122 AFP/h，而不是退回平均配速
  assert.equal(pace.basis, 'window-delta')
  assert.ok(Math.abs(pace.ratePerHour - (60 / (29.5 / 60))) < 0.01, `rate ${pace.ratePerHour}`)
})

test('recordSample：跨重置周期同值 0 不误去重（周期不同即新增采样）；无 resetAt 的旧式样本仍按同值去重', () => {
  const t = 1_800_000_000_000
  const R1 = '2026-12-18T14:00:00Z'
  const R2 = '2026-12-18T19:00:00Z'
  let s = recordSample({ version: 1, samples: {} }, 'agent-plan:5h', 0, 2000, t, R1)
  // 同周期、同值、10 分钟内 → 去重（返回原样内容）
  const same = recordSample(s, 'agent-plan:5h', 0, 2000, t + 60000, R1)
  assert.equal(JSON.stringify(same), JSON.stringify(s))
  // 跨过重置点（resetAt 变化）同一值 0 → 必须新增，不被旧周期末尾的 0 吞掉
  s = recordSample(same, 'agent-plan:5h', 0, 2000, t + 120000, R2)
  assert.equal(s.samples['agent-plan:5h'].length, 2)
  assert.equal(s.samples['agent-plan:5h'][1].resetAt, R2)
  assert.equal(s.samples['agent-plan:5h'][0].resetAt, R1)
  // 旧式样本（无 resetAt）：null 等价，同值仍去重
  const legacy = recordSample({ version: 1, samples: {} }, 'k', 5, 10, t)
  const legacySame = recordSample(legacy, 'k', 5, 10, t + 1000)
  assert.equal(legacySame.samples.k.length, 1)
  // resetAt 有无不同 → 视为不同周期，不误去重
  const withPeriod = recordSample(legacy, 'k', 5, 10, t + 1000, R1)
  assert.equal(withPeriod.samples.k.length, 2)
})
