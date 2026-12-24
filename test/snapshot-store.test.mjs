import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { defaultSnapshotFile, loadSnapshots, saveSnapshots, recordAndSave } from '../snapshot-store.js'
import { HISTORY_MAX_AGE_MS } from '../pace.js'

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'arku-snap-'))

test('默认快照路径在 ~/.dsh/ark-plan-usage/pace-snapshots.json', () => {
  assert.equal(defaultSnapshotFile(), path.join(os.homedir(), '.dsh', 'ark-plan-usage', 'pace-snapshots.json'))
})

test('loadSnapshots：缺失 / 损坏 / 结构不对都返回空结构，不抛异常', (t) => {
  const dir = tmpDir()
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'snapshots.json')
  assert.deepEqual(loadSnapshots(file), { version: 1, samples: {} })
  fs.writeFileSync(file, 'not json {{{')
  assert.deepEqual(loadSnapshots(file), { version: 1, samples: {} })
  fs.writeFileSync(file, JSON.stringify({ samples: 'wrong' }))
  assert.deepEqual(loadSnapshots(file), { version: 1, samples: {} })
  fs.writeFileSync(file, JSON.stringify({ version: 9, samples: { 'agent-plan:5h': [{ at: 1, used: 2 }] } }))
  assert.deepEqual(loadSnapshots(file), { version: 1, samples: { 'agent-plan:5h': [{ at: 1, used: 2 }] } })
})

test('saveSnapshots 原子写并可由 loadSnapshots 读回', (t) => {
  const dir = tmpDir()
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'nested', 'snapshots.json')
  const store = { version: 1, samples: { 'agent-plan:5h': [{ at: 1000, used: 42, total: 2000 }] } }
  assert.equal(saveSnapshots(file, store), true)
  assert.deepEqual(loadSnapshots(file), store)
  assert.equal(fs.existsSync(`${file}.tmp`), false)
})

test('recordAndSave：首次写入、同值 10 分钟去重、超龄裁剪、键数上限', (t) => {
  const dir = tmpDir()
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'snapshots.json')
  const now = 1_800_000_000_000

  const first = recordAndSave(file, { version: 1, samples: {} }, [['agent-plan:5h', 100, 2000]], now)
  assert.deepEqual(first.samples['agent-plan:5h'], [{ at: now, used: 100, total: 2000 }])
  assert.deepEqual(loadSnapshots(file), first)

  // 同值且 10 分钟内：不新增、返回原对象、不写文件
  const mtimeBefore = fs.statSync(file).mtimeMs
  const same = recordAndSave(file, first, [['agent-plan:5h', 100, 2000]], now + 60_000)
  assert.strictEqual(same, first)
  assert.equal(fs.statSync(file).mtimeMs, mtimeBefore)

  // 新消耗：追加
  const second = recordAndSave(file, same, [['agent-plan:5h', 150, 2000]], now + 11 * 60_000)
  assert.equal(second.samples['agent-plan:5h'].length, 2)
  assert.equal(second.samples['agent-plan:5h'][1].used, 150)

  // 超龄样本在新采样到来时被裁掉
  const old = { version: 1, samples: { 'agent-plan:weekly': [{ at: now - HISTORY_MAX_AGE_MS - 1, used: 1 }] } }
  const pruned = recordAndSave(file, old, [['agent-plan:weekly', 2, 100]], now)
  assert.deepEqual(pruned.samples['agent-plan:weekly'].map(s => s.used), [2])

  // 长期不用的键也有总量上限（256）
  const many = { version: 1, samples: Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`old:${i}`, [{ at: now, used: 1 }]])) }
  const capped = recordAndSave(file, many, [['agent-plan:monthly', 3, 10]], now)
  assert.ok(Object.keys(capped.samples).length <= 256)
  assert.ok(Object.hasOwn(capped.samples, 'agent-plan:monthly'))
})

test('recordAndSave：used 为 null 的条目不采样', (t) => {
  const dir = tmpDir()
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'snapshots.json')
  const store = { version: 1, samples: {} }
  const out = recordAndSave(file, store, [['agent-plan:5h', null, 2000]], 123)
  assert.strictEqual(out, store)
  assert.equal(fs.existsSync(file), false)
})

test('recordAndSave：可选 resetAt 周期标识随样本落盘（兼容无该字段的旧条目）', (t) => {
  const dir = tmpDir()
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'snapshots.json')
  const now = 1_800_000_000_000
  const next = recordAndSave(file, { version: 1, samples: {} }, [
    ['agent-plan:5h', 100, 2000, '2026-12-18T14:00:00Z'],
    ['coding-plan:5h', 30, 100],
  ], now)
  assert.deepEqual(next.samples['agent-plan:5h'], [{ at: now, used: 100, total: 2000, resetAt: '2026-12-18T14:00:00Z' }])
  assert.deepEqual(next.samples['coding-plan:5h'], [{ at: now, used: 30, total: 100 }])
  assert.deepEqual(loadSnapshots(file).samples, next.samples)
})
