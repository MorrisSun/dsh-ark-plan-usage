// fixture 取自 magpie volcengine_usage_test.go：覆盖 Quota/Used 毫秒、Percent、Used/Total 字符串秒、Coding Plan 百分比与未知 Level。
// 档位与日限额字段以 2026-12 实测为准：GetAFPUsage 返回 PlanType（"small"）与 AFPDaily。
import test from 'node:test'
import assert from 'node:assert/strict'
import { parseBalance, parseResult, readAfpWindows, readCodingWindows } from '../usage.js'

test('AFP Quota/Used 形式：算出百分比与毫秒重置时间', () => {
  const windows = readAfpWindows({
    AFPFiveHour: { Quota: 100, Used: 42, ResetTime: 1790000000000 },
    AFPDaily: { Quota: 500, Used: 400 },
    AFPWeekly: { Quota: 0, Used: 5 },
    AFPMonthly: { Quota: 200, Used: 50 },
  })
  assert.equal(windows.length, 2)
  assert.deepEqual(windows[0], { label: '5h', used: 42, total: 100, percent: 42, resetAt: new Date(1790000000000).toISOString(), subscribeAt: null })
  assert.deepEqual(windows[1], { label: 'monthly', used: 50, total: 200, percent: 25, resetAt: null, subscribeAt: null })
})

test('Agent Plan 实测形态：PlanType 档位 + AFPDaily 日限额单列', () => {
  const parsed = parseResult('agent-plan', {
    PlanType: 'small',
    AFPFiveHour: { Quota: 2000, Used: 1995.0641, SubscribeTime: 1797491031000, ResetTime: 1797509031000 },
    AFPWeekly: { Quota: 7000, Used: 4018.127, ResetTime: 1797782400000 },
    AFPMonthly: { Quota: 20000, Used: 9899.5548, ResetTime: 1798646399000 },
    AFPDaily: { Quota: 10000, Used: 0, ResetTime: 1797523200000 },
  })
  assert.equal(parsed.tier, 'small')
  assert.equal(parsed.subscribed, true)
  assert.equal(parsed.windows.length, 3)
  assert.deepEqual(parsed.daily, { quota: 10000, used: 0, resetAt: new Date(1797523200000).toISOString() })
  assert.ok(parsed.windows.every(w => w.label !== 'daily'))
  // SubscribeTime 进窗口，供平均配速兜底
  assert.equal(parsed.windows[0].subscribeAt, new Date(1797491031000).toISOString())
})

test('Agent Plan 日限额用尽 → daily 字段可判定小黄点', () => {
  const parsed = parseResult('agent-plan', { PlanType: 'small', AFPFiveHour: { Quota: 10, Used: 1 }, AFPDaily: { Quota: 500, Used: 500 } })
  assert.ok(parsed.daily.quota > 0 && parsed.daily.used >= parsed.daily.quota)
})

test('AFP Percent / Used-Total 字符串形式：档位透传，秒级重置', () => {
  const parsed = parseResult('agent-plan', {
    PlanType: 'pro',
    AFPFiveHour: { Percent: 12.5, ResetTimestamp: 1790000000 },
    AFPWeekly: { Used: '30', Total: '120', ResetTime: '2026-10-12T00:00:00Z' },
  })
  assert.equal(parsed.tier, 'pro')
  assert.equal(parsed.subscribed, true)
  assert.equal(parsed.windows.length, 2)
  assert.equal(parsed.windows[0].percent, 12.5)
  assert.equal(parsed.windows[0].used, null)
  assert.equal(parsed.windows[0].resetAt, new Date(1790000000 * 1000).toISOString())
  assert.equal(parsed.windows[1].percent, 25)
  assert.equal(parsed.windows[1].total, 120)
})

test('Coding Plan：session/weekly/monthly 百分比、未知 daily 丢弃、按序排列', () => {
  const windows = readCodingWindows({
    Status: 'ok',
    QuotaUsage: [
      { Level: 'monthly', Percent: '30.75', ResetTimestamp: 1758300000 },
      { Level: 'session', Percent: 10.5, ResetTimestamp: 1758100000 },
      { Level: 'daily', Percent: 1 },
      { Level: 'weekly', Percent: 20.25, ResetTimestamp: 1758200000 },
    ],
  })
  assert.deepEqual(windows.map(w => w.label), ['5h', 'weekly', 'monthly'])
  assert.deepEqual(windows.map(w => w.percent), [10.5, 20.25, 30.75])
  assert.equal(windows[2].used, null)
  assert.equal(windows[2].total, null)
  assert.equal(windows[0].resetAt, new Date(1758100000 * 1000).toISOString())
})

test('Coding Plan 未订阅：Status="Reclaimed" 且无 QuotaUsage → subscribed=false 带状态', () => {
  const parsed = parseResult('coding-plan', { Status: 'Reclaimed', UpdateTimestamp: 1797503504 })
  assert.equal(parsed.subscribed, false)
  assert.equal(parsed.status, 'Reclaimed')
  assert.deepEqual(parsed.windows, [])
})

test('未订阅 / 空结构返回空窗口', () => {
  assert.equal(parseResult('agent-plan', null).subscribed, false)
  assert.equal(parseResult('coding-plan', { QuotaUsage: [] }).subscribed, false)
})

test('套餐档位：PlanType 优先，兼容 Tier/TierName/Plan；缺失为 null', () => {
  assert.equal(parseResult('agent-plan', { PlanType: 'small', AFPFiveHour: { Quota: 100, Used: 1 } }).tier, 'small')
  assert.equal(parseResult('agent-plan', { Tier: 'Medium', AFPFiveHour: { Quota: 100, Used: 1 } }).tier, 'Medium')
  assert.equal(parseResult('coding-plan', { Tier: 'Pro', QuotaUsage: [{ Level: 'session', Percent: 1 }] }).tier, 'Pro')
  assert.equal(parseResult('coding-plan', { QuotaUsage: [{ Level: 'session', Percent: 1 }] }).tier, null)
  assert.equal(parseResult('agent-plan', { Tier: '  ', AFPFiveHour: { Quota: 100, Used: 1 } }).tier, null)
})

test('账户余额：QueryBalanceAcct Result 字符串字段原样规范化，含币种，缺失保持 null', () => {
  const balance = parseBalance({
    AccountID: 210000000,
    AvailableBalance: '77.01',
    CashBalance: '83.01',
    CreditLimit: '0.01',
    FreezeAmount: '0.00',
    ArrearsBalance: '1.01',
    Currency: 'CNY',
  })
  assert.deepEqual(balance, {
    accountId: '210000000',
    availableBalance: '77.01',
    cashBalance: '83.01',
    creditLimit: '0.01',
    freezeAmount: '0.00',
    arrearsBalance: '1.01',
    currency: 'CNY',
  })
  assert.deepEqual(parseBalance(undefined), {
    accountId: null,
    availableBalance: null,
    cashBalance: null,
    creditLimit: null,
    freezeAmount: null,
    arrearsBalance: null,
    currency: null,
  })
})

test('边界：越界时间戳不抛异常，视为无重置时间', () => {
  assert.doesNotThrow(() => readAfpWindows({ AFPFiveHour: { Quota: 100, Used: 10, ResetTime: 1e20 } }))
  const windows = readAfpWindows({ AFPFiveHour: { Quota: 100, Used: 10, ResetTime: 1e20 } })
  assert.equal(windows.length, 1)
  assert.equal(windows[0].resetAt, null)
  const parsed = parseResult('agent-plan', { PlanType: 'small', AFPDaily: { Quota: 10, Used: 1, ResetTime: -1 } })
  assert.equal(parsed.daily.resetAt, null)
  const coding = parseResult('coding-plan', { QuotaUsage: [{ Level: 'session', Percent: 30, ResetTimestamp: 0 }] })
  assert.equal(coding.windows[0].resetAt, null)
})

test('边界：非法/缺失 Percent 与字段类型混杂时给出可用的窗口或跳过', () => {
  const windows = readAfpWindows({
    AFPFiveHour: { Quota: '0', Used: '0', Percent: null },
    AFPWeekly: { Quota: '100', Used: '30' },
    AFPMonthly: { Quota: 'abc', Used: '10' },
  })
  assert.deepEqual(windows.map(w => w.label), ['weekly'])
  assert.equal(windows[0].percent, 30)
  assert.equal(windows[0].used, 30)
  assert.equal(windows[0].total, 100)
  assert.deepEqual(readAfpWindows(null), [])
  assert.deepEqual(readCodingWindows({ QuotaUsage: [null, {}, { Level: 'daily', Percent: 5 }] }), [])
})
