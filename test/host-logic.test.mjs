import test from 'node:test'
import assert from 'node:assert/strict'
import { classifyProvider, parsePastedCredentials, maskAccount, CREDENTIAL_ENV_PAIRS, AK_ENV_ALIASES, SK_ENV_ALIASES } from '../credentials.js'
import { balanceErrorViewOf, withStaleItems, retainStaleBalance, testOutcome, UsageError } from '../errors.js'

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
  // 空 route（投影尚未就绪）→ 按非火山处理：不发请求、不渲染，避免误判
  assert.deepEqual(classifyProvider('', {}), { volcengine: false, mode: null, tag: null })
  assert.deepEqual(classifyProvider('   ', {}), { volcengine: false, mode: null, tag: null })
})

test('baseURL 主机名严格匹配：路径/查询串欺骗、伪装后缀域名、非法 URL 均判非火山', () => {
  // 查询串里塞 volces.com：旧的正则扫完整 URL 会误判，hostname 解析不会
  assert.deepEqual(
    classifyProvider('evil-entry', { piProviders: { 'evil-entry': { baseURL: 'https://evil.com/?next=https://volces.com/api/plan' } } }),
    { volcengine: false, mode: null, tag: null },
  )
  // 伪装后缀域名：volces.com.evil.com 不以 .volces.com 结尾
  assert.deepEqual(
    classifyProvider('evil-entry', { piProviders: { 'evil-entry': { baseURL: 'https://volces.com.evil.com/api/plan' } } }),
    { volcengine: false, mode: null, tag: null },
  )
  // 合法子域与裸域、带端口
  assert.deepEqual(
    classifyProvider('ark-a', { piProviders: { 'ark-a': { baseURL: 'https://volces.com/api/v3' } } }),
    { volcengine: true, mode: 'paygo', tag: 'PayGo' },
  )
  assert.deepEqual(
    classifyProvider('ark-b', { piProviders: { 'ark-b': { baseURL: 'https://volces.com:8443/api/plan' } } }),
    { volcengine: true, mode: 'agent-plan', tag: 'Agent Plan' },
  )
  assert.deepEqual(
    classifyProvider('ark-c', { piProviders: { 'ark-c': { baseURL: 'https://ark.bytepluses.com/api/coding/v3' } } }),
    { volcengine: true, mode: 'coding-plan', tag: 'Coding Plan' },
  )
  // 非法 URL（无法解析）→ 非火山
  assert.deepEqual(
    classifyProvider('bad-url', { piProviders: { 'bad-url': { baseURL: 'not a url at all' } } }),
    { volcengine: false, mode: null, tag: null },
  )
})

test('粘贴拆分：AK:SK（首个冒号）、分号/逗号/制表符/空格/两行均支持；两段各 ≥8 字符', () => {
  assert.deepEqual(parsePastedCredentials('AKLTabcdef12345678:c2VjcmV0LWV4YW1wbGU='), { accessKeyId: 'AKLTabcdef12345678', secretKey: 'c2VjcmV0LWV4YW1wbGU=' })
  assert.deepEqual(parsePastedCredentials('AKLTabcdef12345678:c2VjcmV0:LWV4YW1wbGU='), { accessKeyId: 'AKLTabcdef12345678', secretKey: 'c2VjcmV0:LWV4YW1wbGU=' })
  assert.deepEqual(parsePastedCredentials('AKLTabcdef12345678，c2VjcmV0LWV4YW1wbGU='), { accessKeyId: 'AKLTabcdef12345678', secretKey: 'c2VjcmV0LWV4YW1wbGU=' })
  assert.deepEqual(parsePastedCredentials('AKLTabcdef12345678; c2VjcmV0LWV4YW1wbGU='), { accessKeyId: 'AKLTabcdef12345678', secretKey: 'c2VjcmV0LWV4YW1wbGU=' })
  assert.deepEqual(parsePastedCredentials('AKLTabcdef12345678\tc2VjcmV0LWV4YW1wbGU='), { accessKeyId: 'AKLTabcdef12345678', secretKey: 'c2VjcmV0LWV4YW1wbGU=' })
  assert.deepEqual(parsePastedCredentials('AKLTabcdef12345678 c2VjcmV0LWV4YW1wbGU='), { accessKeyId: 'AKLTabcdef12345678', secretKey: 'c2VjcmV0LWV4YW1wbGU=' })
  assert.deepEqual(parsePastedCredentials('AKLTabcdef12345678\nc2VjcmV0LWV4YW1wbGU='), { accessKeyId: 'AKLTabcdef12345678', secretKey: 'c2VjcmV0LWV4YW1wbGU=' })
  assert.deepEqual(parsePastedCredentials('control-console-ak\ncontrol-console-sk'), { accessKeyId: 'control-console-ak', secretKey: 'control-console-sk' })
  assert.equal(parsePastedCredentials('只有一段'), null)
  assert.equal(parsePastedCredentials(''), null)
})

test('环境变量配对表：AK/SK 扁平别名由配对推导，含 VOLC_SECRET_ACCESS_KEY，且不含默认引用名', () => {
  assert.ok(CREDENTIAL_ENV_PAIRS.length >= 4)
  for (const [id, sk] of CREDENTIAL_ENV_PAIRS) {
    assert.match(id, /^VOLC/)
    assert.match(sk, /^VOLC/)
  }
  assert.ok(SK_ENV_ALIASES.includes('VOLC_SECRET_ACCESS_KEY'))
  assert.ok(!AK_ENV_ALIASES.includes('ARK_ACCESS_KEY_ID'), '默认引用名走独立的默认环境变量名配对，不在别名表里')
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

test('Plan 失败：按套餐回填上次成功快照并标 stale；其它套餐不受影响；凭证失效不回填', () => {
  const previousPlan = {
    'agent-plan': {
      fetchedAt: '2026-12-18T03:00:00.000Z',
      item: { product: 'agent-plan', label: 'Agent Plan', windows: [{ label: '5h', used: 1, total: 10 }], subscribed: true },
    },
  }
  const fresh = { product: 'coding-plan', label: 'Coding Plan', windows: [], error: { code: 'TIMEOUT', message: '超时' } }
  const failed = { product: 'agent-plan', label: 'Agent Plan', windows: [], error: { code: 'TIMEOUT', message: '超时' } }
  const merged = withStaleItems([failed, fresh], previousPlan)
  assert.equal(merged[0].stale, true)
  assert.equal(merged[0].staleFrom, previousPlan['agent-plan'].fetchedAt)
  assert.equal(merged[0].error, undefined)
  assert.equal(merged[0].windows[0].label, '5h')
  assert.equal(merged[1].error.code, 'TIMEOUT')
  assert.equal(withStaleItems([failed], null)[0].error.code, 'TIMEOUT')
  const credentialFailed = { product: 'agent-plan', label: 'Agent Plan', windows: [], error: { code: 'CREDENTIAL', message: 'InvalidAccessKey: bad key' } }
  const kept = withStaleItems([credentialFailed], previousPlan)[0]
  assert.equal(kept.error.code, 'CREDENTIAL')
  assert.equal(kept.stale, undefined)
  assert.equal(kept.staleFrom, undefined)
  assert.deepEqual(kept.windows, [])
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

test('testOutcome：结构化 code/status 与中文 detail 兼容（OK / MISSING_PERMISSION / INVALID_CREDENTIAL / ERROR）', () => {
  assert.deepEqual(testOutcome(null, 'ark'), { ok: true, status: 200, code: 'OK', detail: '正常（200）' })
  const deniedArk = testOutcome(new UsageError('CREDENTIAL', 'AccessDenied', 403), 'ark')
  assert.equal(deniedArk.ok, false)
  assert.equal(deniedArk.status, 403)
  assert.equal(deniedArk.code, 'MISSING_PERMISSION')
  assert.match(deniedArk.detail, /ArkReadOnlyAccess/)
  const deniedBilling = testOutcome(new UsageError('CREDENTIAL', 'AccessDenied', 403), 'billing')
  assert.equal(deniedBilling.code, 'MISSING_PERMISSION')
  assert.match(deniedBilling.detail, /BillingReadOnlyAccess/)
  const invalid = testOutcome(new UsageError('CREDENTIAL', 'InvalidAccessKey', 401), 'ark')
  assert.equal(invalid.code, 'INVALID_CREDENTIAL')
  assert.equal(invalid.status, 401)
  assert.match(invalid.detail, /AK\/SK 无效或已禁用/)
  const timeout = testOutcome(new UsageError('TIMEOUT', '超时', null), 'billing')
  assert.equal(timeout.code, 'ERROR')
  assert.equal(timeout.status, null)
  assert.match(timeout.detail, /失败：超时/)
})

test('testOutcome：HTTP 400 的鉴权业务错（code CREDENTIAL）同样归为 INVALID_CREDENTIAL；401 原文案、403 缺权限、非鉴权 400 均不变', () => {
  // 火山 OpenAPI 对 InvalidAccessKey / SignatureDoesNotMatch 有时返回 400：此前落入通用 ERROR，现与 401 同样视为 AK/SK 无效
  const bad400 = testOutcome(new UsageError('CREDENTIAL', 'InvalidAccessKey: access key is invalid', 400), 'ark')
  assert.deepEqual(bad400, { ok: false, status: 400, code: 'INVALID_CREDENTIAL', detail: '400：AK/SK 无效或已禁用' })
  const sig400 = testOutcome(new UsageError('CREDENTIAL', 'SignatureDoesNotMatch', 400), 'billing')
  assert.equal(sig400.code, 'INVALID_CREDENTIAL')
  assert.equal(sig400.status, 400)
  assert.equal(sig400.detail, '400：AK/SK 无效或已禁用')
  // 401 原文案完全不变
  assert.deepEqual(testOutcome(new UsageError('CREDENTIAL', 'InvalidAccessKey', 401), 'ark'), { ok: false, status: 401, code: 'INVALID_CREDENTIAL', detail: '401：AK/SK 无效或已禁用' })
  // CREDENTIAL 且无 status → detail 以 401 兜底，status 原样为 null
  assert.deepEqual(testOutcome(new UsageError('CREDENTIAL', 'InvalidAccessKey', null), 'ark'), { ok: false, status: null, code: 'INVALID_CREDENTIAL', detail: '401：AK/SK 无效或已禁用' })
  // 403 即便 code 为 CREDENTIAL 仍走缺权限
  assert.equal(testOutcome(new UsageError('CREDENTIAL', 'AccessDenied', 403), 'ark').code, 'MISSING_PERMISSION')
  // 非鉴权的 400 → 仍为通用 ERROR
  const generic400 = testOutcome(new UsageError('UPSTREAM', 'bad request', 400), 'ark')
  assert.equal(generic400.code, 'ERROR')
  assert.equal(generic400.status, 400)
  assert.equal(generic400.detail, '失败：bad request')
})
