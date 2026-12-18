/** 火山引擎 OpenTOP V4 签名（与 volc-sdk-golang GetSignRequest 一致；只签 content-type;host;x-content-sha256;x-date）。 */
import crypto from 'node:crypto'

export const API_VERSION = '2024-01-01'
export const SERVICE = 'ark'

function hmac(key, text) { return crypto.createHmac('sha256', key).update(text, 'utf8').digest() }
function sha256Hex(text) { return crypto.createHash('sha256').update(text, 'utf8').digest('hex') }

/**
 * @param {{accessKeyId:string, secretKey:string, region:string, host:string, action:string, now:Date, service?:string, version?:string, body?:string}} input
 * @returns {{xDate:string, contentSha:string, authorization:string, query:string, body:string}}
 */
export function signRequest({ accessKeyId, secretKey, region, host, action, now, service = SERVICE, version = API_VERSION, body = '{}' }) {
  const pad = n => String(n).padStart(2, '0')
  const xDate = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`
  const date = xDate.slice(0, 8)
  const contentSha = sha256Hex(body)
  const query = `Action=${encodeURIComponent(action)}&Version=${encodeURIComponent(version)}`
  const signedHeaders = 'content-type;host;x-content-sha256;x-date'
  const canonicalHeaders =
    `content-type:application/json\n` +
    `host:${host}\n` +
    `x-content-sha256:${contentSha}\n` +
    `x-date:${xDate}\n`
  const canonical = ['POST', '/', query, canonicalHeaders, signedHeaders, contentSha].join('\n')
  const scope = `${date}/${region}/${service}/request`
  const stringToSign = ['HMAC-SHA256', xDate, scope, sha256Hex(canonical)].join('\n')
  let key = hmac(Buffer.from(secretKey, 'utf8'), date)
  for (const part of [region, service, 'request']) key = hmac(key, part)
  const signature = hmac(key, stringToSign).toString('hex')
  const authorization = `HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`
  return { xDate, contentSha, authorization, query, body }
}
