/**
 * 客户端交互：AK/SK 保存与 ark- 拦截、手动刷新防抖、倒计时与前后台行为、复制诊断、双代凭据服务解析。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { collectText, findNode, mountClient, NOW_ISO, ROUTE, REFS, fetchServing, FULL_PAYLOAD } from './helpers/client-harness.mjs'

test('saveKeys：Enter 触发保存、凭据写入凭据库、表单与粘贴框全部清空', async () => {
  const payload = {
    ok: true, fetchedAt: NOW_ISO, route: ROUTE,
    account: { label: 'AKLT…1234', source: 'env' }, refs: REFS,
    items: [{ product: 'agent-plan', label: 'Agent Plan', windows: [{ label: '5h', used: 440, total: 2000, percent: 22, resetAt: new Date(Date.now() + 7200000).toISOString(), pace: { remainingPercent: 78, depleted: false, exhaustsBeforeReset: false, resetInMs: 7200000 } }] }],
  }
  const harness = mountClient({ fetchImpl: fetchServing(payload) })
  await harness.mount('volcengine')
  const button = findNode(harness.output, node => node.type === 'button')
  button.props.onClick()
  await harness.settle()
  const settingsButton = findNode(harness.output, node => node.type === 'button' && collectText(node) === '设置')
  assert.ok(settingsButton, '应渲染「设置」按钮')
  settingsButton.props.onClick()
  await harness.settle()
  const pasteInput = findNode(harness.output, node => node.type === 'input' && node.props?.placeholder === 'AK:SK 或分两行粘贴')
  const akInput = findNode(harness.output, node => node.type === 'input' && node.props?.placeholder === 'ARK_ACCESS_KEY_ID')
  assert.equal(typeof pasteInput.props.onKeyDown, 'function')
  pasteInput.props.onChange({ target: { value: 'AKLTpaste0001:secret000001' } })
  await harness.settle()
  assert.equal(findNode(harness.output, node => node.type === 'input' && node.props?.placeholder === 'ARK_ACCESS_KEY_ID').props.value, 'AKLTpaste0001')
  const saveButton = findNode(harness.output, node => node.type === 'button' && String(node.props?.className ?? '').includes('arku-button--primary'))
  saveButton.props.onClick()
  await harness.settle()
  assert.deepEqual([...harness.credCalls], [
    ['ARK_ACCESS_KEY_ID', 'AKLTpaste0001'],
    ['ARK_ACCESS_KEY_SECRET', 'secret000001'],
  ])
  assert.ok(harness.fetchCalls.some(url => url.includes('refresh=1')), '保存后应带 refresh 刷新')
  assert.equal(findNode(harness.output, node => node.type === 'input' && node.props?.placeholder === 'ARK_ACCESS_KEY_ID'), null, '保存成功后设置区收起')
})

test('倒计时归零自动刷新：resetAt 跨过当前时间后 tick 触发 refresh=1', async () => {
  const payload = {
    ok: true, fetchedAt: NOW_ISO, route: ROUTE,
    account: { label: 'AKLT…1234', source: 'env' },
    items: [{ product: 'agent-plan', label: 'Agent Plan', windows: [{ label: '5h', used: 440, total: 2000, percent: 22, resetAt: new Date(Date.now() - 10000).toISOString(), pace: { remainingPercent: 78, depleted: false, exhaustsBeforeReset: false, resetInMs: -10000 } }] }],
  }
  const harness = mountClient({ fetchImpl: fetchServing(payload) })
  await harness.mount('volcengine')
  const callsBefore = harness.fetchCalls.length
  const ticker = harness.timers.filter(timer => timer.ms === 30000).at(-1)
  assert.ok(ticker, '应注册 30s tick 定时器')
  ticker.fn()
  await harness.settle()
  assert.ok(harness.fetchCalls.some(url => url.includes('refresh=1')), harness.fetchCalls.join(' | '))
  assert.ok(harness.fetchCalls.length > callsBefore)
})

test('后台静默：document.hidden 时 tick 不发请求', async () => {
  const harness = mountClient({ fetchImpl: fetchServing({ ok: true, fetchedAt: NOW_ISO, route: ROUTE, items: [] }) })
  await harness.mount('volcengine')
  const callsBefore = harness.fetchCalls.length
  harness.document.hidden = true
  const ticker = harness.timers.filter(timer => timer.ms === 30000).at(-1)
  ticker.fn()
  await harness.settle()
  assert.equal(harness.fetchCalls.length, callsBefore)
})

test('切回前台走 load(false)：不绕过缓存（URL 不带 refresh=1）', async () => {
  const harness = mountClient({ fetchImpl: fetchServing(FULL_PAYLOAD) })
  await harness.mount('volcengine')
  const callsBefore = harness.fetchCalls.length
  const listener = harness.docListeners.visibilitychange?.at(-1)
  assert.ok(listener, '应注册 visibilitychange 监听')
  listener()
  await harness.settle()
  assert.equal(harness.fetchCalls.length, callsBefore + 1)
  assert.ok(!harness.fetchCalls[harness.fetchCalls.length - 1].includes('refresh=1'), harness.fetchCalls.join(' | '))
})

test('保存前拦截 ark- 推理 API Key（AK 输入框）：不调用 remote.set、不刷新，zh notice 明确提示', async () => {
  const harness = mountClient({ fetchImpl: fetchServing(FULL_PAYLOAD) })
  await harness.mount('volcengine')
  findNode(harness.output, node => node.type === 'button').props.onClick()
  await harness.settle()
  findNode(harness.output, node => node.type === 'button' && collectText(node) === '设置').props.onClick()
  await harness.settle()
  const akInput = findNode(harness.output, node => node.type === 'input' && node.props?.placeholder === 'ARK_ACCESS_KEY_ID')
  akInput.props.onChange({ target: { value: 'ark-1a2b3c4d5e6f7g8h' } })
  await harness.settle()
  const callsBefore = harness.fetchCalls.length
  const saveButton = findNode(harness.output, node => node.type === 'button' && String(node.props?.className ?? '').includes('arku-button--primary'))
  saveButton.props.onClick()
  await harness.settle()
  assert.equal(harness.credCalls.length, 0, '不得调用 remote.set')
  assert.equal(harness.fetchCalls.length, callsBefore, '被拦截时不应触发刷新请求')
  const text = collectText(harness.output)
  assert.ok(text.includes('检测到方舟推理 API Key（ark- 开头），无法查询额度/余额，请改用 IAM 子用户 AccessKey'), text)
  // 输入内容保留，方便用户修正
  assert.equal(findNode(harness.output, node => node.type === 'input' && node.props?.placeholder === 'ARK_ACCESS_KEY_ID').props.value, 'ark-1a2b3c4d5e6f7g8h')
})

test('保存前拦截 ark- 推理 API Key（粘贴框单个推理 Key / 成对形式）：英文 notice、不是「请至少填写一项」', async () => {
  const payload = { ...FULL_PAYLOAD, config: { lowBalanceWarn: 20, locale: 'en' } }
  const harness = mountClient({ fetchImpl: fetchServing(payload) })
  await harness.mount('volcengine')
  findNode(harness.output, node => node.type === 'button').props.onClick()
  await harness.settle()
  findNode(harness.output, node => node.type === 'button' && collectText(node) === 'Settings').props.onClick()
  await harness.settle()
  const paste = findNode(harness.output, node => node.type === 'input' && node.props?.placeholder === 'Paste AK:SK or two lines')
  paste.props.onChange({ target: { value: 'ark-9z8y7x6w5v4u3t2s' } })
  await harness.settle()
  const saveButton = findNode(harness.output, node => node.type === 'button' && String(node.props?.className ?? '').includes('arku-button--primary'))
  saveButton.props.onClick()
  await harness.settle()
  assert.equal(harness.credCalls.length, 0)
  let text = collectText(harness.output)
  assert.ok(text.includes('Ark inference API key (ark-…) cannot query quota/balance — use an IAM sub-user AccessKey instead'), text)
  assert.ok(!text.includes('Fill in at least one field'), text)
  // 成对形式（ark- 作 ID 前缀）：仍拦截
  paste.props.onChange({ target: { value: 'ark-9z8y7x6w5v4u3t2s:secret123456789' } })
  await harness.settle()
  findNode(harness.output, node => node.type === 'button' && String(node.props?.className ?? '').includes('arku-button--primary')).props.onClick()
  await harness.settle()
  text = collectText(harness.output)
  assert.ok(text.includes('Ark inference API key (ark-…) cannot query quota/balance — use an IAM sub-user AccessKey instead'), text)
  assert.equal(harness.credCalls.length, 0)
})

test('非 ark- 前缀的正常 AK/SK 仍可正常保存（拦截不误伤）', async () => {
  const harness = mountClient({ fetchImpl: fetchServing(FULL_PAYLOAD) })
  await harness.mount('volcengine')
  findNode(harness.output, node => node.type === 'button').props.onClick()
  await harness.settle()
  findNode(harness.output, node => node.type === 'button' && collectText(node) === '设置').props.onClick()
  await harness.settle()
  const paste = findNode(harness.output, node => node.type === 'input' && node.props?.placeholder === 'AK:SK 或分两行粘贴')
  paste.props.onChange({ target: { value: 'ARKLTvalidkey1234:secret12345678' } })
  await harness.settle()
  const saveButton = findNode(harness.output, node => node.type === 'button' && String(node.props?.className ?? '').includes('arku-button--primary'))
  saveButton.props.onClick()
  await harness.settle()
  assert.deepEqual([...harness.credCalls], [
    ['ARK_ACCESS_KEY_ID', 'ARKLTvalidkey1234'],
    ['ARK_ACCESS_KEY_SECRET', 'secret12345678'],
  ])
})

test('复制诊断：成功写入剪贴板（仅脱敏字段，绝不含密钥）并给出 notice；en 错误码场景', async () => {
  const payload = {
    ...FULL_PAYLOAD, version: '1.3.0',
    config: { lowBalanceWarn: 20, locale: 'auto' },
  }
  const testPayload = {
    ok: true, account: 'AKLT…1234', source: 'env',
    ark: { ok: true, status: 200, code: 'OK', detail: '正常（200）' },
    billing: { ok: false, status: 403, code: 'MISSING_PERMISSION', detail: '403：缺 BillingReadOnlyAccess 权限' },
  }
  const harness = mountClient({ fetchImpl: async url => ({ json: async () => url.includes('/test') ? testPayload : payload }) })
  await harness.mount('volcengine')
  findNode(harness.output, node => node.type === 'button').props.onClick()
  await harness.settle()
  findNode(harness.output, node => node.type === 'button' && collectText(node) === '设置').props.onClick()
  await harness.settle()
  // 在输入框里填上"密钥"，验证诊断文本绝不包含它们
  findNode(harness.output, node => node.type === 'input' && node.props?.placeholder === 'ARK_ACCESS_KEY_ID').props.onChange({ target: { value: 'AKLTsecretVALUE123456' } })
  await harness.settle()
  findNode(harness.output, node => node.type === 'input' && node.props?.placeholder === 'ARK_ACCESS_KEY_SECRET').props.onChange({ target: { value: 'superSecretValue987654' } })
  await harness.settle()
  findNode(harness.output, node => node.type === 'button' && collectText(node) === '测试连接').props.onClick()
  await harness.settle()
  findNode(harness.output, node => node.type === 'button' && collectText(node) === '复制诊断').props.onClick()
  await harness.settle()
  assert.equal(harness.clipboardWrites.length, 1)
  const text = harness.clipboardWrites[0]
  for (const needle of [
    'version: 1.3.0', 'lang: zh', 'provider=volcengine', 'mode=agent-plan', 'tag=Agent Plan',
    'label=AKLT…1234', 'source=env', 'lowBalanceWarn=20', 'locale=auto',
    'test.ark: OK (200)', 'test.billing: MISSING_PERMISSION (403)', 'error: none',
  ]) assert.ok(text.includes(needle), `诊断缺少 ${needle}: ${text}`)
  assert.ok(!text.includes('AKLTsecretVALUE123456'), text)
  assert.ok(!text.includes('superSecretValue987654'), text)
  assert.ok(collectText(harness.output).includes('已复制诊断信息，可粘贴到 GitHub Issue'))

  // en + 当前错误码（ok:false payload）：只输出 code，不泄露 message 原文
  const errorPayload = { ok: false, code: 'INTERNAL', version: '1.3.0', route: ROUTE, message: '内部细节：should-not-leak-TOKEN-XYZ', config: { lowBalanceWarn: 20, locale: 'en' } }
  const en = mountClient({ fetchImpl: fetchServing(errorPayload) })
  await en.mount('volcengine')
  findNode(en.output, node => node.type === 'button').props.onClick()
  await en.settle()
  findNode(en.output, node => node.type === 'button' && collectText(node) === 'Settings').props.onClick()
  await en.settle()
  findNode(en.output, node => node.type === 'button' && collectText(node) === 'Copy diagnostics').props.onClick()
  await en.settle()
  const enText = en.clipboardWrites[0]
  assert.ok(enText.includes('lang: en'), enText)
  assert.ok(enText.includes('locale=en'), enText)
  assert.ok(enText.includes('error: INTERNAL'), enText)
  assert.ok(enText.includes('test.ark: -'), enText)
  assert.ok(!enText.includes('should-not-leak-TOKEN-XYZ'), enText)
  assert.ok(collectText(en.output).includes('Diagnostics copied — paste them into your GitHub issue'))
})

test('复制诊断降级：剪贴板不可用 / 写入被拒绝时给出双语 notice，不抛未捕获异常', async () => {
  const openAndCopy = async ({ locale, clipboard }) => {
    const payload = { ...FULL_PAYLOAD, version: '1.3.0', config: { lowBalanceWarn: 20, ...(locale ? { locale } : {}) } }
    const harness = mountClient({ fetchImpl: fetchServing(payload), clipboard })
    await harness.mount('volcengine')
    findNode(harness.output, node => node.type === 'button').props.onClick()
    await harness.settle()
    findNode(harness.output, node => node.type === 'button' && collectText(node) === (locale === 'en' ? 'Settings' : '设置')).props.onClick()
    await harness.settle()
    findNode(harness.output, node => node.type === 'button' && collectText(node) === (locale === 'en' ? 'Copy diagnostics' : '复制诊断')).props.onClick()
    await harness.settle()
    return harness
  }
  // 无 navigator.clipboard
  const noClipboard = await openAndCopy({ clipboard: null })
  assert.equal(noClipboard.clipboardWrites.length, 0)
  assert.ok(collectText(noClipboard.output).includes('复制失败：剪贴板不可用，请检查浏览器权限后重试'))
  // writeText throws（权限拒绝）
  const deniedEn = await openAndCopy({ locale: 'en', clipboard: { writeText: async () => { throw new Error('denied') } } })
  assert.ok(collectText(deniedEn.output).includes('Copy failed: clipboard unavailable — check browser permissions and try again'))
})

test('client inject 与凭据服务解析：兼容 0.4+ remote:credentials 与 0.3.x remote.credentials，两代拼写均不写进 inject', async () => {
  const probe = mountClient({ fetchImpl: fetchServing(FULL_PAYLOAD) })
  assert.deepEqual(probe.inject, ['slots', 'remote'])
  assert.ok(!probe.inject.some(key => key.includes('credentials')), '关联子服务键代际有差异，应使用时探测而非静态 inject')

  const saveVia = async ctxMode => {
    const harness = mountClient({ fetchImpl: fetchServing(FULL_PAYLOAD), ctxMode })
    await harness.mount('volcengine')
    findNode(harness.output, node => node.type === 'button').props.onClick()
    await harness.settle()
    findNode(harness.output, node => node.type === 'button' && collectText(node) === '设置').props.onClick()
    await harness.settle()
    findNode(harness.output, node => node.type === 'input' && node.props?.placeholder === 'AK:SK 或分两行粘贴').props.onChange({ target: { value: 'AKLTcompat0001:secretcompat001' } })
    await harness.settle()
    findNode(harness.output, node => node.type === 'button' && String(node.props?.className ?? '').includes('arku-button--primary')).props.onClick()
    await harness.settle()
    return harness
  }
  const expectedCalls = [['ARK_ACCESS_KEY_ID', 'AKLTcompat0001'], ['ARK_ACCESS_KEY_SECRET', 'secretcompat001']]
  // 0.4.0-rc.1（Cordis 关联服务键 remote:credentials）：仅 ctx.get('remote:credentials') 可用
  const colon = await saveVia('colon')
  assert.deepEqual([...colon.credCalls], expectedCalls)
  // 0.3.x（remote.credentials）：仅 ctx.get('remote.credentials') 可用
  const dot = await saveVia('dot')
  assert.deepEqual([...dot.credCalls], expectedCalls)
  // 属性访问 ctx.remote.credentials（现有宿主 / 测试默认途径）
  const prop = await saveVia('prop')
  assert.deepEqual([...prop.credCalls], expectedCalls)
  // 两代均不可用：优雅双语 notice、不抛异常、不写入
  const none = await saveVia('none')
  assert.equal(none.credCalls.length, 0)
  assert.ok(collectText(none.output).includes('保存失败：凭据服务不可用（remote.credentials 未挂载）'), collectText(none.output))
})

test('手动刷新防抖：失败（抛错 / payload.ok=false）不锁 15s 允许立即重试；成功后立即再点才提示太快', async () => {
  let phase = 'ok'
  const harness = mountClient({ fetchImpl: async () => {
    if (phase === 'throw') throw new Error('network down')
    if (phase === 'bad') return { json: async () => ({ ok: false, code: 'INTERNAL', route: ROUTE, version: '1.4.0', message: 'boom' }) }
    return { json: async () => FULL_PAYLOAD }
  } })
  await harness.mount('volcengine')
  findNode(harness.output, node => node.type === 'button').props.onClick()
  await harness.settle()
  const refreshButton = () => findNode(harness.output, node => node.type === 'button' && collectText(node) === '刷新')
  const before = harness.fetchCalls.length
  phase = 'throw'
  refreshButton().props.onClick()
  await harness.settle()
  assert.equal(harness.fetchCalls.length, before + 1)
  assert.ok(!collectText(harness.output).includes('刷新太快'), '失败后不应提示太快')
  phase = 'bad'
  refreshButton().props.onClick()
  await harness.settle()
  assert.equal(harness.fetchCalls.length, before + 2, 'payload.ok=false 后应允许立即重试')
  phase = 'ok'
  refreshButton().props.onClick()
  await harness.settle()
  assert.equal(harness.fetchCalls.length, before + 3)
  assert.equal(refreshButton().props.disabled, false, '成功后 refreshing 应复位')
  refreshButton().props.onClick()
  await harness.settle()
  assert.equal(harness.fetchCalls.length, before + 3, '成功后 15 秒内应被防抖拦截')
  assert.ok(collectText(harness.output).includes('刷新太快，请 15 秒后再试'))
})

test('复制诊断补入 host 行：configSource 与 credService 来源（prop / remote:credentials / remote.credentials / none）', async () => {
  const payload = { ...FULL_PAYLOAD, version: '1.5.0', host: { configSource: 'configEditor', dshVersion: '0.4.0-rc.1' }, config: { lowBalanceWarn: 20, locale: 'auto', showOtherPlans: false, notifyOnReset: 'all' } }
  const copyVia = async (ctxMode, p = payload) => {
    const harness = mountClient({ fetchImpl: fetchServing(p), ctxMode })
    await harness.mount('volcengine')
    findNode(harness.output, node => node.type === 'button').props.onClick()
    await harness.settle()
    findNode(harness.output, node => node.type === 'button' && collectText(node) === '设置').props.onClick()
    await harness.settle()
    findNode(harness.output, node => node.type === 'button' && collectText(node) === '复制诊断').props.onClick()
    await harness.settle()
    return harness.clipboardWrites[0]
  }
  assert.ok((await copyVia('prop')).includes('host: configSource=configEditor, credService=prop'))
  assert.ok((await copyVia('colon')).includes('host: configSource=configEditor, credService=remote:credentials'))
  assert.ok((await copyVia('dot')).includes('host: configSource=configEditor, credService=remote.credentials'))
  assert.ok((await copyVia('none')).includes('host: configSource=configEditor, credService=none'))
  // 新字段：config 行含 showOtherPlans / notifyOnReset；host 行含 dshVersion
  const full = await copyVia('prop')
  assert.ok(full.includes('config: lowBalanceWarn=20, locale=auto, showOtherPlans=false, notifyOnReset=all'), full)
  assert.ok(full.includes('host: configSource=configEditor, credService=prop, dshVersion=0.4.0-rc.1'), full)
  // 缺失 dshVersion 输出 none
  const noVersion = await copyVia('prop', { ...FULL_PAYLOAD, version: '1.5.0', host: { configSource: 'legacy' }, config: { lowBalanceWarn: 20, locale: 'auto', showOtherPlans: true, notifyOnReset: 'low' } })
  assert.ok(noVersion.includes('config: lowBalanceWarn=20, locale=auto, showOtherPlans=true, notifyOnReset=low'), noVersion)
  assert.ok(noVersion.includes('host: configSource=legacy, credService=prop, dshVersion=none'), noVersion)
  // 旧 payload 无 host 字段时安全回退 configSource=none
  assert.ok((await copyVia('prop', { ...FULL_PAYLOAD, version: '1.5.0' })).includes('host: configSource=none, credService=prop, dshVersion=none'))
})

test('跨点补刷不锁死：旧周期（depleted）重试上限 3 次；周期真滚动后经监控器校验立即退出红字', async () => {
  const clock = { t: Date.parse('2026-12-28T12:00:00.000Z') }
  const oldResetAt = new Date(clock.t - 60 * 1000).toISOString()
  const newResetAt = new Date(clock.t + 5 * 3600 * 1000).toISOString()
  const oldWindow = { label: '5h', used: 2000, total: 2000, percent: 100, resetAt: oldResetAt, pace: { remainingPercent: 0, depleted: true, exhaustsBeforeReset: false, resetInMs: 0 } }
  const newWindow = { label: '5h', used: 0, total: 2000, percent: 0, resetAt: newResetAt, pace: { remainingPercent: 100, depleted: false, exhaustsBeforeReset: false, resetInMs: 5 * 3600 * 1000 } }
  const base = { ok: true, fetchedAt: NOW_ISO, route: ROUTE, account: { label: 'AKLT…1234', source: 'env' }, items: [{ product: 'agent-plan', label: 'Agent Plan', windows: [oldWindow] }], balance: { availableBalance: '64.20', currency: 'CNY' }, config: { lowBalanceWarn: 20, notifyOnReset: 'all' } }
  const fresh = { ...base, items: [{ product: 'agent-plan', label: 'Agent Plan', windows: [newWindow] }] }
  const impl = { stale: true } // true：refresh=1 仍返回旧周期（火山侧延迟滚动 / 旧快照）
  let refreshCount = 0
  const harness = mountClient({ fetchImpl: async url => ({ json: async () => {
    if (url.includes('refresh=1')) refreshCount += 1
    return impl.stale ? base : fresh
  } }), clock })
  await harness.mount('volcengine')
  assert.ok(harness.pill().className.includes('arku-pill--error'), harness.pill().className)
  const ticker = harness.timers.filter(timer => timer.ms === 30000).at(-1)
  // 第 1-3 次 tick：旧周期仍未滚动 → 每次都自动补刷（30s 一次）
  for (let attempt = 1; attempt <= 3; attempt++) {
    const before = refreshCount
    ticker.fn()
    await harness.settle()
    assert.equal(refreshCount, before + 1, `第 ${attempt} 次 tick 应自动补刷`)
    assert.ok(harness.pill().className.includes('arku-pill--error'), `第 ${attempt} 次补刷返回旧周期时红字如实保留`)
  }
  // 第 4 次 tick：已达 3 次上限 → 不再重试（避免无限请求）
  ticker.fn()
  await harness.settle()
  assert.equal(refreshCount, 3, '同一重置点最多自动重试 3 次')
  // 火山侧真正滚动周期后：监控器 check 校验拿到新周期 → 底栏立即同步退出红字
  impl.stale = false
  const monitorTimer = harness.timers.find(timer => timer.ms === 30000)
  const beforeMonitor = refreshCount
  monitorTimer.fn()
  await harness.settle()
  assert.equal(refreshCount, beforeMonitor + 1, '监控器同一 tick 只发 1 次校验')
  assert.ok(!harness.pill().className.includes('arku-pill--error'), harness.pill().className)
  assert.ok(harness.pill().text.includes('5h剩 100%'), harness.pill().text)
})
