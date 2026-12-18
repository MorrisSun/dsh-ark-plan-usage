import test from 'node:test'
import assert from 'node:assert/strict'
import { classifyProvider, parsePastedCredentials, maskAccount } from '../credentials.js'
import { balanceErrorViewOf, wrapStale, withStaleItems, retainStaleBalance, UsageError } from '../errors.js'

test('路由识别：官方插件按 accessMode 给标签；llm-pi-ai 按 baseURL 判定', () => {
  assert.deepEqual(classifyProvider('volcengine', { mode: 'agent-plan' }), { volcengine: true, mode: 'agent-plan', tag: 'Agent Plan' })
  assert.deepEqual(classifyProvider('volcengine', { mode: 'coding-plan' }), { volcengine: true, mode: 'coding-plan', tag: 'Coding Plan' })
  assert.deepEqual(classifyProvider('volcengine', { mode: 'paygo' }), { volcengine: true, mode: 'paygo', tag: 'PayGo' })
  assert.deepEqual(classifyProvider('volcengine', {}), { volcengine: true, mode: null, tag: '火山方舟' })
  assert.deepEqual(
    classifyProvider('ark-agent-plan-cn', { piProviders: { 'ark-agent-plan-cn': { baseURL: 'https://ark.cn-beijing.volces.com/api/plan/v3' } } }),
    { volcengine: true, mode: 'agent-plan', tag: 'Agent Plan' },
  )
  assert.deepEqual(
    classifyProvider('arkcli-coding-plan', { piProviders: { 'arkcli-coding-plan': { baseURL: 'https://ark.cn-beijing.volces.com/api/coding/v3' } } }),
    { volcengine: true, mode: 'coding-plan', tag: 'Coding Plan' },
  )
  assert.deepEqual(
    classifyProvider('ark-cn', { piProviders: { 'ark-cn': { baseURL: 'https://ark.cn-beijing.volces.com/api/v3' } } }),
    { volcengine: true, mode: 'paygo', tag: 'PayGo' },
  )
  assert.deepEqual(
    classifyProvider('my-gateway', { piProviders: { 'my-gateway': { baseURL: 'https://api.deepseek.com/v1' } } }),
    { volcengine: false, mode: null, tag: null },
  )
  assert.deepEqual(classifyProvider('ark-custom', {}), { volcengine: true, mode: null, tag: null })
  assert.deepEqual(classifyProvider('deepseek-account', {}), { volcengine: false, mode: null, tag: null })
  // 空 route（投影尚未就绪）→ 不隐藏、不贴标签，按未知路由平铺展示
  assert.deepEqual(classifyProvider('', {}), { volcengine: true, mode: null, tag: null })
})

test('粘贴拆分：AK:SK、分号/逗号/制表符/两行均支持；AK 形态校验（AKLT 开头）', () => {
  assert.deepEqual(parsePastedCredentials('AKLTabcdef12345678:c2VjcmV0LWV4YW1wbGU='), { accessKeyId: 'AKLTabcdef12345678', secretKey: 'c2VjcmV0LWV4YW1wbGU=' })
  assert.deepEqual(parsePastedCredentials('AKLTabcdef12345678，c2VjcmV0LWV4YW1wbGU='), { accessKeyId: 'AKLTabcdef12345678', secretKey: 'c2VjcmV0LWV4YW1wbGU=' })
  assert.deepEqual(parsePastedCredentials('AKLTabcdef12345678; c2VjcmV0LWV4YW1wbGU='), { accessKeyId: 'AKLTabcdef12345678', secretKey: 'c2VjcmV0LWV4YW1wbGU=' })
  assert.deepEqual(parsePastedCredentials('AKLTabcdef12345678\tc2VjcmV0LWV4YW1wbGU='), { accessKeyId: 'AKLTabcdef12345678', secretKey: 'c2VjcmV0LWV4YW1wbGU=' })
  assert.deepEqual(parsePastedCredentials('AKLTabcdef12345678\nc2VjcmV0LWV4YW1wbGU='), { accessKeyId: 'AKLTabcdef12345678', secretKey: 'c2VjcmV0LWV4YW1wbGU=' })
  assert.deepEqual(parsePastedCredentials('control-console-ak\ncontrol-console-sk'), { accessKeyId: 'control-console-ak', secretKey: 'control-console-sk' })
  assert.equal(parsePastedCredentials('只有一段'), null)
  assert.equal(parsePastedCredentials(''), null)
})

test('账号脱敏：备注优先，否则 AK 前后 4 位', () => {
  assert.equal(maskAccount('AKLTabcdefghij1234', '公司号'), '公司号')
  assert.equal(maskAccount('AKLTabcdefghij1234'), 'AKLT…1234')
  assert.equal(maskAccount(''), '未命名账号')
})

test('403 独立降级：缺 BillingReadOnlyAccess 是灰字提示，不污染套餐区块', () => {
  const view = balanceErrorViewOf(new UsageError('CREDENTIAL', 'AccessDenied: xxx', 403))
  assert.equal(view.error.code, 'missing-billing-permission')
  assert.match(view.error.message, /BillingReadOnlyAccess/)
  const invalid = balanceErrorViewOf(new UsageError('CREDENTIAL', 'InvalidAccessKey: bad key', 401))
  assert.equal(invalid.error.code, 'invalid-credential')
  const upstream = balanceErrorViewOf(new UsageError('TIMEOUT', '超时', null))
  assert.equal(upstream.error.code, 'TIMEOUT')
})

test('超时/失败保留上次成功快照并标注时间；无快照则返回 null', () => {
  const previous = { availableBalance: '64.20', currency: 'CNY', error: null }
  const wrapped = wrapStale(previous, new UsageError('TIMEOUT', '超时'))
  assert.equal(wrapped.availableBalance, '64.20')
  assert.equal(wrapped.stale, true)
  assert.ok(typeof wrapped.staleFrom === 'string')
  assert.equal(wrapped.error.code, 'TIMEOUT')
  assert.equal(wrapStale(null, new UsageError('TIMEOUT', '超时')), null)
})

test('Plan 超时：按套餐回填上次快照并标 stale；没有快照的套餐保留错误项', () => {
  const previousPlan = {
    fetchedAt: '2026-12-18T03:00:00.000Z',
    items: [{ product: 'agent-plan', label: 'Agent Plan', windows: [{ label: '5h', used: 1, total: 10 }], subscribed: true }],
  }
  const fresh = { product: 'coding-plan', label: 'Coding Plan', windows: [], error: { code: 'TIMEOUT', message: '超时' } }
  const failed = { product: 'agent-plan', label: 'Agent Plan', windows: [], error: { code: 'TIMEOUT', message: '超时' } }
  const merged = withStaleItems([failed, fresh], previousPlan)
  assert.equal(merged[0].stale, true)
  assert.equal(merged[0].staleFrom, previousPlan.fetchedAt)
  assert.equal(merged[0].error, undefined)
  assert.equal(merged[0].windows[0].label, '5h')
  assert.equal(merged[1].error.code, 'TIMEOUT')
  assert.equal(withStaleItems([failed], null)[0].error.code, 'TIMEOUT')
})

test('余额超时：保留上次余额并标 stale；403/401 确定性结论不拿旧值掩盖', () => {
  const previous = { availableBalance: '64.20', currency: 'CNY', fetchedAt: '2026-12-18T03:00:00.000Z' }
  const timeout = retainStaleBalance(previous, balanceErrorViewOf(new UsageError('TIMEOUT', '超时')))
  assert.equal(timeout.availableBalance, '64.20')
  assert.equal(timeout.stale, true)
  assert.equal(timeout.staleFrom, previous.fetchedAt)
  assert.equal(timeout.error.code, 'TIMEOUT')
  const denied = retainStaleBalance(previous, balanceErrorViewOf(new UsageError('CREDENTIAL', 'AccessDenied', 403)))
  assert.equal(denied.error.code, 'missing-billing-permission')
  assert.equal(denied.availableBalance, undefined)
  assert.equal(denied.stale, undefined)
  const noPrevious = retainStaleBalance(null, balanceErrorViewOf(new UsageError('TIMEOUT', '超时')))
  assert.equal(noPrevious.error.code, 'TIMEOUT')
  assert.equal(noPrevious.stale, undefined)
})
