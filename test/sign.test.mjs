// 用 volc-sdk-golang 生成并固定在 magpie TestVolcSignMatchesSDK 的签名向量验证本插件的 V4 签名实现。
import test from 'node:test'
import assert from 'node:assert/strict'
import { signRequest } from '../sign.js'

test('V4 签名与官方 SDK 固定向量一致', () => {
  const now = new Date('2026-10-09T08:30:15Z')
  const cases = [
    ['cn-beijing', 'GetCodingPlanUsage', 'deb80c0cd8bd77768ca40f6d47c7204621c0994428f6ab77e23b76e15dc4c047'],
    ['cn-shanghai', 'GetAFPUsage', '8a241be0996c93de4dfcd9e8b1db37494bf63170804fcaebe8380ff7dca2bb23'],
  ]
  for (const [region, action, signature] of cases) {
    const out = signRequest({
      accessKeyId: 'AKLTexample',
      secretKey: 'c2VjcmV0LWV4YW1wbGU=',
      region,
      host: 'open.volcengineapi.com',
      action,
      now,
    })
    assert.equal(out.xDate, '20261009T083015Z')
    assert.equal(out.contentSha, '44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a')
    assert.equal(
      out.authorization,
      `HMAC-SHA256 Credential=AKLTexample/20261009/${region}/ark/request, SignedHeaders=content-type;host;x-content-sha256;x-date, Signature=${signature}`,
    )
    assert.equal(out.body, '{}')
    assert.equal(out.query, `Action=${action}&Version=2024-01-01`)
  }
})

test('签名支持其它服务与版本（计费 QueryBalanceAcct：billing / 2022-01-01）', () => {
  const out = signRequest({
    accessKeyId: 'AKLTexample',
    secretKey: 'c2VjcmV0LWV4YW1wbGU=',
    region: 'cn-beijing',
    host: 'open.volcengineapi.com',
    action: 'QueryBalanceAcct',
    now: new Date('2026-10-09T08:30:15Z'),
    service: 'billing',
    version: '2022-01-01',
  })
  assert.equal(out.query, 'Action=QueryBalanceAcct&Version=2022-01-01')
  assert.ok(out.authorization.startsWith('HMAC-SHA256 Credential=AKLTexample/20261009/cn-beijing/billing/request, SignedHeaders=content-type;host;x-content-sha256;x-date, Signature='))
})
