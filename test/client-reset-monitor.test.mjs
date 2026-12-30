/**
 * 客户端重置监控：跨模型跟踪、三档策略、合并提醒、stale 降级、周期滚动、账号隔离、系统通知、Esc 与 dispose。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { collectText, findNode, mountClient, ROUTE, fetchServing, WATCH_KEY, makeStorage, findAllDomNodes, toastsIn, byClass, toastButton, makeWatchWindow, makeVolcPayload, makeNonVolcPayload } from './helpers/client-harness.mjs'

test('跨模型重置提醒：火山记录 → 切非火山（pill 隐藏、等待期零轮询）→ 跨点一次校验 → 常驻浮窗（zh），手动关闭才消失', async () => {
  const clock = { t: Date.parse('2026-12-28T12:00:00.000Z') }
  const resetAt = new Date(clock.t + 60000).toISOString()
  const freshResetAt = new Date(clock.t + 5 * 3600 * 1000).toISOString()
  const initial = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt, remaining: 85 })] })
  const fresh = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt: freshResetAt, remaining: 100 })] })
  const nonVolc = makeNonVolcPayload()
  const storage = makeStorage()
  const harness = mountClient({
    fetchImpl: async url => ({ json: async () => url.includes('refresh=1') ? fresh : url.includes('provider=deepseek-account') ? nonVolc : initial }),
    clock, storage,
  })
  await harness.mount('volcengine')
  let saved = JSON.parse(storage.getItem(WATCH_KEY))
  assert.equal(saved.targets['agent-plan:5h'].minRemaining, 85)
  assert.equal(saved.targets['agent-plan:5h'].provider, 'volcengine')
  assert.equal(saved.mode, 'all')
  assert.equal(saved.lang, 'zh')
  const monitorTimer = harness.timers.find(timer => timer.ms === 30000)
  // 切到非火山模型：pill 完全不渲染
  await harness.switchProvider('deepseek-account')
  assert.equal(harness.output, null)
  const afterSwitch = harness.fetchCalls.length
  assert.ok(harness.fetchCalls.at(-1).includes('provider=deepseek-account'))
  // 尚未跨过 resetAt + 5s：本地时钟 tick 零网络请求
  clock.t = Date.parse(resetAt) + 4000
  monitorTimer.fn()
  await harness.settle()
  assert.equal(harness.fetchCalls.length, afterSwitch, '等待期间不得轮询任何上游接口')
  assert.equal(toastsIn(harness).length, 0)
  // 跨过 resetAt + 5s：一次性 refresh 校验 + 常驻浮窗
  clock.t = Date.parse(resetAt) + 5000
  monitorTimer.fn()
  await harness.settle()
  assert.equal(harness.fetchCalls.length, afterSwitch + 1)
  assert.ok(harness.fetchCalls.at(-1).includes('/api/ark-plan-usage?refresh=1&provider=volcengine'), harness.fetchCalls.at(-1))
  assert.equal(harness.output, null, '后台校验不得恢复非火山会话的 pill')
  const toasts = toastsIn(harness)
  assert.equal(toasts.length, 1)
  const toast = toasts[0]
  assert.equal(toast.attributes.role, 'status')
  assert.equal(toast.attributes['aria-live'], 'polite')
  assert.ok(toast.textContent.includes('火山方舟额度已刷新'), toast.textContent)
  assert.ok(toast.textContent.includes('Agent Plan 5h 额度已刷新 · 当前剩 100%'), toast.textContent)
  assert.ok(toastButton(toast, '知道了'), '应有「知道了」按钮')
  assert.ok(toastButton(toast, '×'), '应有右上角 × 关闭按钮')
  assert.equal(findAllDomNodes(toast, node => node.tagName === 'SVG').length, 1, '应含 GaugeIcon svg')
  assert.equal(findAllDomNodes(toast, node => node.tagName === 'PATH').length, 3)
  saved = JSON.parse(storage.getItem(WATCH_KEY))
  assert.ok(saved.notified.includes(`agent-plan:5h:${resetAt}`))
  assert.equal(saved.targets['agent-plan:5h'].resetAt, freshResetAt, '校验成功应回写新周期 resetAt')
  assert.equal(saved.targets['agent-plan:5h'].minRemaining, 100)
  // 再 tick：无额外请求，浮窗常驻不自动消失
  clock.t += 30000
  monitorTimer.fn()
  await harness.settle()
  assert.equal(harness.fetchCalls.length, afterSwitch + 1)
  assert.equal(toastsIn(harness).length, 1)
  // 手动点「知道了」才消失
  toastButton(toast, '知道了').click()
  assert.equal(toastsIn(harness).length, 0)
})

test('三档策略：off 不弹、low 仅 minRemaining <= 20（含 0）、all 对 < 100 弹并跳过未消耗的 100%；中英文案', async () => {
  const runPolicy = async ({ mode, remaining, locale = 'zh' }) => {
    const clock = { t: Date.parse('2026-12-28T12:00:00.000Z') }
    const resetAt = new Date(clock.t + 60000).toISOString()
    const freshResetAt = new Date(clock.t + 5 * 3600 * 1000).toISOString()
    const initial = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt, remaining })], locale, notifyOnReset: mode })
    const fresh = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt: freshResetAt, remaining: 100 })], locale, notifyOnReset: mode })
    const storage = makeStorage()
    const harness = mountClient({ fetchImpl: async url => ({ json: async () => url.includes('refresh=1') ? fresh : initial }), clock, storage })
    await harness.mount('volcengine')
    const before = harness.fetchCalls.length
    clock.t = Date.parse(resetAt) + 5000
    harness.timers.find(timer => timer.ms === 30000).fn()
    await harness.settle()
    return { toasts: toastsIn(harness), extraFetch: harness.fetchCalls.length - before, saved: JSON.parse(storage.getItem(WATCH_KEY)) }
  }
  const off = await runPolicy({ mode: 'off', remaining: 10 })
  assert.equal(off.toasts.length, 0)
  assert.equal(off.extraFetch, 0)
  assert.equal(off.saved.notified.length, 0)
  assert.ok(off.saved.targets['agent-plan:5h'], 'off 仅抑制提醒，不清除跟踪目标')
  const low20 = await runPolicy({ mode: 'low', remaining: 20 })
  assert.equal(low20.toasts.length, 1)
  assert.equal(low20.extraFetch, 1)
  assert.equal(low20.saved.notified.length, 1)
  assert.equal((await runPolicy({ mode: 'low', remaining: 21 })).toasts.length, 0)
  assert.equal((await runPolicy({ mode: 'low', remaining: 0 })).toasts.length, 1, '耗尽 0% 也应提醒')
  const all99 = await runPolicy({ mode: 'all', remaining: 99 })
  assert.equal(all99.toasts.length, 1)
  assert.equal(all99.extraFetch, 1)
  const all100 = await runPolicy({ mode: 'all', remaining: 100 })
  assert.equal(all100.toasts.length, 0, 'all 应跳过完全未动用的 100% 窗口')
  assert.equal(all100.extraFetch, 0)
  assert.equal(all100.saved.notified.length, 0)
  // 英文策略触发（low 20）
  const en = await runPolicy({ mode: 'low', remaining: 20, locale: 'en' })
  assert.equal(en.toasts.length, 1)
  const enToast = en.toasts[0]
  assert.ok(enToast.textContent.includes('Volcengine Ark quota refreshed'), enToast.textContent)
  assert.ok(enToast.textContent.includes('Agent Plan 5h quota refreshed · 100% left'), enToast.textContent)
  assert.ok(toastButton(enToast, 'Got it'))
})

test('窗口全覆盖与合并：5h / weekly / monthly 同刻跨点只发 1 次校验并合并在一张浮窗（忽略 daily）；后续新到期窗口追加到同一浮窗，× 关闭', async () => {
  const clock = { t: Date.parse('2026-12-28T12:00:00.000Z') }
  const resetAt = new Date(clock.t + 60000).toISOString()
  const nextAt = new Date(clock.t + 5 * 3600 * 1000).toISOString()
  const initial = makeVolcPayload({
    windows: [
      makeWatchWindow('5h', { resetAt, remaining: 80 }),
      makeWatchWindow('weekly', { resetAt, remaining: 70 }),
      makeWatchWindow('monthly', { resetAt, remaining: 60 }),
      makeWatchWindow('daily', { resetAt, remaining: 10 }),
    ],
  })
  const fresh = makeVolcPayload({
    windows: [
      makeWatchWindow('5h', { resetAt: nextAt, remaining: 100 }),
      makeWatchWindow('weekly', { resetAt: new Date(clock.t + 8 * 24 * 3600 * 1000).toISOString(), remaining: 100 }),
      makeWatchWindow('monthly', { resetAt: new Date(clock.t + 40 * 24 * 3600 * 1000).toISOString(), remaining: 100 }),
    ],
  })
  const storage = makeStorage()
  const harness = mountClient({ fetchImpl: async url => ({ json: async () => url.includes('refresh=1') ? fresh : initial }), clock, storage })
  await harness.mount('volcengine')
  const before = harness.fetchCalls.length
  clock.t = Date.parse(resetAt) + 5000
  const monitorTimer = harness.timers.find(timer => timer.ms === 30000)
  monitorTimer.fn()
  await harness.settle()
  assert.equal(harness.fetchCalls.length, before + 1, '同一 tick 多窗口同 provider 只发至多 1 次校验')
  assert.equal(toastsIn(harness).length, 1)
  const toast = toastsIn(harness)[0]
  const lines = byClass(toast, 'arku-toast-line')
  assert.equal(lines.length, 3, '5h / weekly / monthly 合并为 3 行，daily 被忽略')
  assert.ok(lines.some(line => line.textContent.includes('Agent Plan 5h 额度已刷新 · 当前剩 100%')))
  assert.ok(lines.some(line => line.textContent.includes('Agent Plan 周 额度已刷新 · 当前剩 100%')))
  assert.ok(lines.some(line => line.textContent.includes('Agent Plan 月 额度已刷新 · 当前剩 100%')))
  assert.ok(!toast.textContent.includes('daily'))
  const saved = JSON.parse(storage.getItem(WATCH_KEY))
  assert.deepEqual(Object.keys(saved.targets).sort(), ['agent-plan:5h', 'agent-plan:monthly', 'agent-plan:weekly'])
  assert.equal(saved.notified.length, 3)
  // 追加场景：同一浮窗未关闭时后续又有新窗口到期 → 同根节点追加行，不出现第二张
  const clock2 = { t: Date.parse('2026-12-28T12:00:00.000Z') }
  const earlyAt = new Date(clock2.t + 60000).toISOString()
  const lateAt = new Date(clock2.t + 120000).toISOString()
  const freshEarlyAt = new Date(clock2.t + 5 * 3600 * 1000).toISOString()
  const freshLateAt = new Date(clock2.t + 8 * 24 * 3600 * 1000).toISOString()
  const initial2 = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt: earlyAt, remaining: 80 }), makeWatchWindow('weekly', { resetAt: lateAt, remaining: 70 })] })
  let refreshCount = 0
  const harness2 = mountClient({
    fetchImpl: async url => {
      if (url.includes('refresh=1')) {
        refreshCount++
        if (refreshCount === 1) return { json: async () => makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt: freshEarlyAt, remaining: 100 }), makeWatchWindow('weekly', { resetAt: lateAt, remaining: 70 })] }) }
        return { json: async () => makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt: freshEarlyAt, remaining: 100 }), makeWatchWindow('weekly', { resetAt: freshLateAt, remaining: 100 })] }) }
      }
      return { json: async () => initial2 }
    },
    clock: clock2,
  })
  await harness2.mount('volcengine')
  const monitor2 = harness2.timers.find(timer => timer.ms === 30000)
  clock2.t = Date.parse(earlyAt) + 5000
  monitor2.fn()
  await harness2.settle()
  const firstToast = toastsIn(harness2)[0]
  assert.equal(firstToast && byClass(firstToast, 'arku-toast-line').length, 1)
  clock2.t = Date.parse(lateAt) + 5000
  monitor2.fn()
  await harness2.settle()
  assert.equal(toastsIn(harness2).length, 1, '新到期窗口应合并进现有浮窗，不堆叠第二张')
  assert.equal(toastsIn(harness2)[0], firstToast, '沿用同一浮窗根节点')
  assert.equal(byClass(firstToast, 'arku-toast-line').length, 2)
  assert.ok(firstToast.textContent.includes('Agent Plan 5h 额度已刷新 · 当前剩 100%'))
  assert.ok(firstToast.textContent.includes('Agent Plan 周 额度已刷新 · 当前剩 100%'))
  assert.equal(refreshCount, 2)
  // × 关闭按钮
  toastButton(firstToast, '×').click()
  assert.equal(toastsIn(harness2).length, 0)
})

test('校验失败降级仍弹窗、持久化去重（含重启）；>24h 陈旧目标静默清理；notified 保留最近 64 条', async () => {
  const clock = { t: Date.parse('2026-12-28T12:00:00.000Z') }
  const resetAt = new Date(clock.t + 60000).toISOString()
  const payload = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt, remaining: 60 })] })
  const storage = makeStorage()
  const offline = async url => { if (url.includes('refresh=1')) throw new Error('offline'); return { json: async () => payload } }
  const harness = mountClient({ fetchImpl: offline, clock, storage })
  await harness.mount('volcengine')
  const before = harness.fetchCalls.length
  clock.t = Date.parse(resetAt) + 5000
  harness.timers.find(timer => timer.ms === 30000).fn()
  await harness.settle()
  assert.equal(harness.fetchCalls.length, before + 1)
  const toast = toastsIn(harness)[0]
  assert.ok(toast && toast.textContent.includes('Agent Plan 5h 额度已到重置时间'), toast?.textContent)
  assert.ok(!toast.textContent.includes('当前剩'), '校验失败不得伪造最新余量')
  let saved = JSON.parse(storage.getItem(WATCH_KEY))
  assert.ok(saved.notified.includes(`agent-plan:5h:${resetAt}`))
  // 同一 resetAt 已 notified：再 tick 不重复校验 / 不重复追加行
  harness.timers.find(timer => timer.ms === 30000).fn()
  await harness.settle()
  assert.equal(harness.fetchCalls.length, before + 1)
  assert.equal(byClass(toast, 'arku-toast-line').length, 1)
  // 重启（共享 localStorage）：已通知集合持久化 → 不再弹 / 不再校验
  harness.dispose()
  const second = mountClient({ fetchImpl: offline, clock, storage })
  await second.mount('volcengine')
  const secondBefore = second.fetchCalls.length
  second.timers.find(timer => timer.ms === 30000).fn()
  await second.settle()
  assert.equal(second.fetchCalls.length, secondBefore)
  assert.equal(toastsIn(second).length, 0)

  // >24h 陈旧目标：静默删除，不弹窗、不请求
  const staleClock = { t: Date.parse('2026-12-28T12:00:00.000Z') }
  const staleAt = new Date(staleClock.t - 25 * 3600 * 1000).toISOString()
  const stalePayload = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt: staleAt, remaining: 50 })] })
  const staleStorage = makeStorage()
  const staleHarness = mountClient({ fetchImpl: fetchServing(stalePayload), clock: staleClock, storage: staleStorage })
  await staleHarness.mount('volcengine')
  assert.ok(JSON.parse(staleStorage.getItem(WATCH_KEY)).targets['agent-plan:5h'])
  const staleBefore = staleHarness.fetchCalls.length
  staleHarness.timers.find(timer => timer.ms === 30000).fn()
  await staleHarness.settle()
  const staleSaved = JSON.parse(staleStorage.getItem(WATCH_KEY))
  assert.equal(staleSaved.targets['agent-plan:5h'], undefined, '超过 24h 的陈旧目标应被静默删除')
  assert.equal(staleSaved.notified.length, 0)
  assert.equal(toastsIn(staleHarness).length, 0)
  assert.equal(staleHarness.fetchCalls.length, staleBefore)

  // notified 上限 64：预置 64 条旧键，新通知挤掉最旧一条
  const capClock = { t: Date.parse('2026-12-28T12:00:00.000Z') }
  const capResetAt = new Date(capClock.t - 6000).toISOString()
  const capPayload = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt: capResetAt, remaining: 80 })] })
  const oldKeys = Array.from({ length: 64 }, (_, index) => `old:${index}`)
  const capStorage = makeStorage({ [WATCH_KEY]: JSON.stringify({ targets: {}, notified: oldKeys, mode: 'all', lang: 'zh' }) })
  const capHarness = mountClient({ fetchImpl: fetchServing(capPayload), clock: capClock, storage: capStorage })
  await capHarness.mount('volcengine')
  capHarness.timers.find(timer => timer.ms === 30000).fn()
  await capHarness.settle()
  const capSaved = JSON.parse(capStorage.getItem(WATCH_KEY))
  assert.equal(capSaved.notified.length, 64)
  assert.equal(capSaved.notified[63], `agent-plan:5h:${capResetAt}`)
  assert.ok(!capSaved.notified.includes('old:0'), '超过上限应裁剪最旧的一条')
  assert.equal(capSaved.notified.filter(key => key.startsWith('old:')).length, 63)
  assert.equal(toastsIn(capHarness).length, 1)
})

test('后台系统通知补位：仅 document.hidden && permission=granted 时 new Notification；绝不 requestPermission；异常静默；中英标题', async () => {
  const runNote = async ({ hidden, notification, locale = 'zh' }) => {
    const clock = { t: Date.parse('2026-12-28T12:00:00.000Z') }
    const resetAt = new Date(clock.t + 60000).toISOString()
    const freshResetAt = new Date(clock.t + 5 * 3600 * 1000).toISOString()
    const initial = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt, remaining: 80 })], locale })
    const fresh = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt: freshResetAt, remaining: 100 })], locale })
    const harness = mountClient({ fetchImpl: async url => ({ json: async () => url.includes('refresh=1') ? fresh : initial }), clock, notification })
    await harness.mount('volcengine')
    harness.document.hidden = hidden
    clock.t = Date.parse(resetAt) + 5000
    harness.timers.find(timer => timer.ms === 30000).fn()
    await harness.settle()
    return harness
  }
  const granted = { permission: 'granted', instances: [] }
  const hiddenHarness = await runNote({ hidden: true, notification: granted })
  assert.equal(toastsIn(hiddenHarness).length, 1, '后台也生成应用内浮窗（回到前台可见）')
  assert.equal(granted.instances.length, 1)
  assert.equal(granted.instances[0].title, '火山方舟额度已刷新')
  assert.ok(granted.instances[0].options.body.includes('Agent Plan 5h 额度已刷新 · 当前剩 100%'), granted.instances[0].options.body)
  assert.ok(typeof granted.instances[0].options.tag === 'string' && granted.instances[0].options.tag.length > 0)
  assert.equal(granted.requestPermissionCalls ?? 0, 0, '绝不主动调用 Notification.requestPermission()')
  // 可见时即使 granted 也不发系统通知
  const visibleNote = { permission: 'granted', instances: [] }
  const visibleHarness = await runNote({ hidden: false, notification: visibleNote })
  assert.equal(toastsIn(visibleHarness).length, 1)
  assert.equal(visibleNote.instances.length, 0)
  // permission !== granted：不尝试
  const denied = { permission: 'default', instances: [] }
  const deniedHarness = await runNote({ hidden: true, notification: denied })
  assert.equal(toastsIn(deniedHarness).length, 1)
  assert.equal(denied.instances.length, 0)
  assert.equal(denied.requestPermissionCalls ?? 0, 0)
  // 构造抛异常：静默降级，不抛未捕获异常，浮窗仍正常
  const throwing = { permission: 'granted', instances: [], throwOnConstruct: true }
  const throwingHarness = await runNote({ hidden: true, notification: throwing })
  assert.equal(toastsIn(throwingHarness).length, 1)
  assert.equal(throwing.instances.length, 0)
  // 英文标题 / 正文
  const enNote = { permission: 'granted', instances: [] }
  await runNote({ hidden: true, notification: enNote, locale: 'en' })
  assert.equal(enNote.instances.length, 1)
  assert.equal(enNote.instances[0].title, 'Volcengine Ark quota refreshed')
  assert.ok(enNote.instances[0].options.body.includes('Agent Plan 5h quota refreshed · 100% left'), enNote.instances[0].options.body)
})

test('dispose 清理：清除监控定时器、移除 visibilitychange 监听、移除浮窗 DOM；之后 tick 不再校验/弹窗', async () => {
  const clock = { t: Date.parse('2026-12-28T12:00:00.000Z') }
  const resetAt = new Date(clock.t + 60000).toISOString()
  const freshResetAt = new Date(clock.t + 5 * 3600 * 1000).toISOString()
  const initial = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt, remaining: 80 })] })
  const fresh = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt: freshResetAt, remaining: 100 })] })
  const harness = mountClient({ fetchImpl: async url => ({ json: async () => url.includes('refresh=1') ? fresh : initial }), clock })
  await harness.mount('volcengine')
  const monitorTimer = harness.timers.find(timer => timer.ms === 30000)
  const listenersBefore = harness.docListeners.visibilitychange.length
  clock.t = Date.parse(resetAt) + 5000
  monitorTimer.fn()
  await harness.settle()
  assert.equal(toastsIn(harness).length, 1)
  assert.equal(harness.disposeHandlers.length, 1, 'apply 应通过 ctx.on(dispose) 注册清理')
  harness.dispose()
  assert.ok(harness.clearedTimers.has(monitorTimer.id), 'dispose 应 clearInterval 监控定时器')
  assert.equal(harness.docListeners.visibilitychange.length, listenersBefore - 1, 'dispose 应移除监控 visibilitychange 监听')
  assert.equal(toastsIn(harness).length, 0, 'dispose 应移除浮窗 DOM')
  const afterDispose = harness.fetchCalls.length
  monitorTimer.fn()
  await harness.settle()
  assert.equal(harness.fetchCalls.length, afterDispose, 'disposed 后 tick 不应再发校验请求')
  assert.equal(toastsIn(harness).length, 0)
})

test('监控器脱离 dock 生命周期：未挂载 slot 的新实例沿用持久化的 targets / mode / lang；off 抑制、low+en 触发英文浮窗；localStorage 抛错时降级内存', async () => {
  const clock = { t: Date.parse('2026-12-28T12:00:00.000Z') }
  const resetAt = new Date(clock.t + 60000).toISOString()
  const freshResetAt = new Date(clock.t + 5 * 3600 * 1000).toISOString()
  const fresh = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt: freshResetAt, remaining: 100 })], locale: 'en', notifyOnReset: 'low' })
  const storedTarget = { product: 'agent-plan', label: 'Agent Plan', windowLabel: '5h', resetAt, minRemaining: 15, provider: 'volcengine', updatedAt: clock.t }
  // off：未挂载 slot，但监控器照常运行并按持久化 mode 抑制提醒
  const offStorage = makeStorage({ [WATCH_KEY]: JSON.stringify({ targets: { 'agent-plan:5h': storedTarget }, notified: [], mode: 'off', lang: 'en' }) })
  const offHarness = mountClient({ fetchImpl: async () => ({ json: async () => fresh }), clock, storage: offStorage })
  assert.equal(offHarness.output, null, '未调用 mount，slot 未渲染')
  assert.ok(offHarness.timers.some(timer => timer.ms === 30000), 'apply 顶层即创建监控定时器（不依赖 dock 挂载）')
  clock.t = Date.parse(resetAt) + 5000
  offHarness.timers.find(timer => timer.ms === 30000).fn()
  await offHarness.settle()
  assert.equal(toastsIn(offHarness).length, 0, '持久化 mode=off 时不提醒')
  assert.equal(offHarness.fetchCalls.length, 0)
  // low + lang=en：新实例未挂载 slot 也能按持久化策略触发，并使用持久化英文语言弹窗 / 校验
  const lowStorage = makeStorage({ [WATCH_KEY]: JSON.stringify({ targets: { 'agent-plan:5h': storedTarget }, notified: [], mode: 'low', lang: 'en' }) })
  const lowClock = { t: Date.parse('2026-12-28T12:00:00.000Z') + 65000 }
  const lowHarness = mountClient({ fetchImpl: async url => ({ json: async () => url.includes('refresh=1') ? fresh : makeNonVolcPayload({ locale: 'zh' }) }), clock: lowClock, storage: lowStorage })
  lowHarness.timers.find(timer => timer.ms === 30000).fn()
  await lowHarness.settle()
  assert.equal(lowHarness.fetchCalls.length, 1)
  assert.ok(lowHarness.fetchCalls[0].includes('refresh=1&provider=volcengine'))
  const lowToast = toastsIn(lowHarness)[0]
  assert.ok(lowToast, '应显示浮窗')
  assert.ok(lowToast.textContent.includes('Volcengine Ark quota refreshed'), lowToast.textContent)
  assert.ok(lowToast.textContent.includes('Agent Plan 5h quota refreshed · 100% left'), lowToast.textContent)
  assert.ok(toastButton(lowToast, 'Got it'))
  // localStorage 读写抛错：不抛出、自动降级内存状态，提醒仍工作
  const badStorage = { getItem() { throw new Error('storage blocked') }, setItem() { throw new Error('storage blocked') } }
  const badClock = { t: Date.parse('2026-12-28T12:00:00.000Z') }
  const badResetAt = new Date(badClock.t + 60000).toISOString()
  const badInitial = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt: badResetAt, remaining: 80 })] })
  const badFresh = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt: new Date(badClock.t + 5 * 3600 * 1000).toISOString(), remaining: 100 })] })
  const badHarness = mountClient({ fetchImpl: async url => ({ json: async () => url.includes('refresh=1') ? badFresh : badInitial }), clock: badClock, storage: badStorage })
  await badHarness.mount('volcengine')
  badClock.t = Date.parse(badResetAt) + 5000
  badHarness.timers.find(timer => timer.ms === 30000).fn()
  await badHarness.settle()
  assert.equal(toastsIn(badHarness).length, 1, 'localStorage 不可用时仍以内存状态正常提醒')
  assert.ok(toastsIn(badHarness)[0].textContent.includes('Agent Plan 5h 额度已刷新 · 当前剩 100%'))
})

test('停留在火山模型：组件 load(true) 先返回新周期 → observe 直接弹刷新浮窗，不再发二次校验、后续 check 不重复弹', async () => {
  const clock = { t: Date.parse('2026-12-28T12:00:00.000Z') }
  const oldResetAt = new Date(clock.t + 60000).toISOString()
  const newResetAt = new Date(clock.t + 5 * 3600 * 1000).toISOString()
  const initial = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt: oldResetAt, remaining: 85 })] })
  const fresh = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt: newResetAt, remaining: 100 })] })
  const storage = makeStorage()
  const harness = mountClient({ fetchImpl: async url => ({ json: async () => url.includes('refresh=1') ? fresh : initial }), clock, storage })
  await harness.mount('volcengine')
  const monitorTimer = harness.timers.find(timer => timer.ms === 30000)
  findNode(harness.output, node => node.type === 'button').props.onClick()
  await harness.settle()
  const before = harness.fetchCalls.length
  // 到点但尚未调用 monitor.check()；组件手动刷新先拿到新周期 resetAt
  clock.t = Date.parse(oldResetAt) + 5000
  findNode(harness.output, node => node.type === 'button' && collectText(node) === '刷新').props.onClick()
  await harness.settle()
  assert.equal(harness.fetchCalls.length, before + 1)
  assert.ok(harness.fetchCalls.at(-1).includes('refresh=1&provider=volcengine'))
  const toasts = toastsIn(harness)
  assert.equal(toasts.length, 1, 'observe 检测到周期前滚后应立即弹出刷新浮窗')
  assert.ok(toasts[0].textContent.includes('Agent Plan 5h 额度已刷新 · 当前剩 100%'), toasts[0].textContent)
  let saved = JSON.parse(storage.getItem(WATCH_KEY))
  assert.ok(saved.notified.includes(`agent-plan:5h:${oldResetAt}`), '前滚确认应立即写入 notified')
  assert.equal(saved.targets['agent-plan:5h'].resetAt, newResetAt)
  assert.equal(saved.targets['agent-plan:5h'].minRemaining, 100)
  // 后续 monitor.check：新周期未到点且旧键已 notified → 不再发 refresh 校验、不重复弹/追加行
  monitorTimer.fn()
  await harness.settle()
  assert.equal(harness.fetchCalls.length, before + 1, '不应为同一重置重复发 refresh=1 校验')
  assert.equal(toastsIn(harness).length, 1)
  assert.equal(byClass(toastsIn(harness)[0], 'arku-toast-line').length, 1)
  saved = JSON.parse(storage.getItem(WATCH_KEY))
  assert.equal(saved.notified.filter(key => key === `agent-plan:5h:${oldResetAt}`).length, 1)
})

test('校验返回 stale 旧快照或相同 resetAt 且余量未增 → 降级「已到重置时间」，绝不误报「已刷新 · 当前剩 0%」', async () => {
  const baseTime = Date.parse('2026-12-28T12:00:00.000Z')
  const runDue = async makeFresh => {
    const clock = { t: baseTime }
    const resetAt = new Date(baseTime + 60000).toISOString()
    const initial = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt, remaining: 30 })] })
    const storage = makeStorage()
    const harness = mountClient({ fetchImpl: async url => ({ json: async () => url.includes('refresh=1') ? makeFresh(resetAt) : initial }), clock, storage })
    await harness.mount('volcengine')
    clock.t = Date.parse(resetAt) + 5000
    harness.timers.find(timer => timer.ms === 30000).fn()
    await harness.settle()
    return { harness, storage, toast: toastsIn(harness)[0], resetAt }
  }
  // 1) stale 快照（旧 0% 数据）不得污染跟踪状态，也不得冒充已刷新数据
  const staleResult = await runDue(resetAt => {
    const payload = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt, remaining: 0 })] })
    payload.items = payload.items.map(item => ({ ...item, stale: true, staleFrom: new Date(baseTime).toISOString() }))
    return payload
  })
  assert.ok(staleResult.toast, '失败降级仍应弹出提醒')
  const staleLines = byClass(staleResult.toast, 'arku-toast-line').map(node => node.textContent)
  assert.equal(staleLines.length, 1)
  assert.equal(staleLines[0], 'Agent Plan 5h 额度已到重置时间', staleResult.toast.textContent)
  assert.ok(!staleLines[0].includes('已刷新'), staleLines[0])
  assert.ok(!staleLines[0].includes('当前剩 0%'), '绝不能出现「已刷新 · 当前剩 0%」矛盾文案')
  const staleSaved = JSON.parse(staleResult.storage.getItem(WATCH_KEY))
  assert.equal(staleSaved.targets['agent-plan:5h'].resetAt, staleResult.resetAt)
  assert.equal(staleSaved.targets['agent-plan:5h'].minRemaining, 30, 'stale 旧快照不应把 minRemaining 污染为 0')
  // 2) 非 stale 但 resetAt 未变且余量未增加 → 同样降级
  const sameResult = await runDue(resetAt => makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt, remaining: 0 })] }))
  assert.ok(sameResult.toast)
  const sameLines = byClass(sameResult.toast, 'arku-toast-line').map(node => node.textContent)
  assert.equal(sameLines.length, 1)
  assert.equal(sameLines[0], 'Agent Plan 5h 额度已到重置时间', sameResult.toast.textContent)
  assert.ok(!sameLines[0].includes('已刷新'), sameLines[0])
  assert.ok(!sameLines[0].includes('当前剩 0%'), sameLines[0])
})

test('weekly / monthly 弹窗双语标签：zh 周/月、en Weekly/Monthly（刷新与降级文案均映射 L.windowLabels）', async () => {
  const baseTime = Date.parse('2026-12-28T12:00:00.000Z')
  const runLabels = async ({ locale, fail = false }) => {
    const clock = { t: baseTime }
    const resetAt = new Date(baseTime + 60000).toISOString()
    const nextWeekAt = new Date(baseTime + 8 * 24 * 3600 * 1000).toISOString()
    const nextMonthAt = new Date(baseTime + 40 * 24 * 3600 * 1000).toISOString()
    const initial = makeVolcPayload({
      locale,
      windows: [makeWatchWindow('weekly', { resetAt, remaining: 87 }), makeWatchWindow('monthly', { resetAt, remaining: 62 })],
    })
    const fresh = fail
      ? makeVolcPayload({ locale, windows: [makeWatchWindow('weekly', { resetAt, remaining: 0 }), makeWatchWindow('monthly', { resetAt, remaining: 0 })] })
      : makeVolcPayload({ locale, windows: [makeWatchWindow('weekly', { resetAt: nextWeekAt, remaining: 100 }), makeWatchWindow('monthly', { resetAt: nextMonthAt, remaining: 100 })] })
    const harness = mountClient({ fetchImpl: async url => ({ json: async () => url.includes('refresh=1') ? fresh : initial }), clock })
    await harness.mount('volcengine')
    clock.t = Date.parse(resetAt) + 5000
    harness.timers.find(timer => timer.ms === 30000).fn()
    await harness.settle()
    return toastsIn(harness)[0]
  }
  const zh = await runLabels({ locale: 'zh' })
  assert.ok(zh && zh.textContent.includes('Agent Plan 周 额度已刷新 · 当前剩 100%'), zh?.textContent)
  assert.ok(zh.textContent.includes('Agent Plan 月 额度已刷新 · 当前剩 100%'), zh.textContent)
  assert.ok(!zh.textContent.includes('weekly') && !zh.textContent.includes('monthly'), 'zh 文案不应泄露原始窗口键')
  const en = await runLabels({ locale: 'en' })
  assert.ok(en && en.textContent.includes('Agent Plan Weekly quota refreshed · 100% left'), en?.textContent)
  assert.ok(en.textContent.includes('Agent Plan Monthly quota refreshed · 100% left'), en.textContent)
  assert.ok(!en.textContent.includes('weekly') && !en.textContent.includes('monthly'), 'en 文案不应泄露原始窗口键')
  const enFail = await runLabels({ locale: 'en', fail: true })
  assert.ok(enFail && enFail.textContent.includes('Agent Plan Weekly quota reset time reached'), enFail?.textContent)
  assert.ok(enFail.textContent.includes('Agent Plan Monthly quota reset time reached'), enFail.textContent)
})

test('账号与凭据隔离：MISSING_CREDENTIALS 清空 targets/account 保留 mode/lang/notified；account.label 变更清空旧账号 targets', async () => {
  // 1) MISSING_CREDENTIALS：清除 AK/SK 后旧目标不再弹窗
  const clock = { t: Date.parse('2026-12-28T12:00:00.000Z') }
  const resetAt = new Date(clock.t + 60000).toISOString()
  const initial = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt, remaining: 80 })] })
  const missing = { ok: false, code: 'MISSING_CREDENTIALS', version: '1.5.1', route: ROUTE, config: { lowBalanceWarn: 20, locale: 'zh', showOtherPlans: false, notifyOnReset: 'all' } }
  const storage = makeStorage({ [WATCH_KEY]: JSON.stringify({ targets: {}, notified: ['prev:key'], mode: 'all', lang: 'zh', account: null }) })
  const harness = mountClient({ fetchImpl: async url => ({ json: async () => url.includes('refresh=1') ? missing : initial }), clock, storage })
  await harness.mount('volcengine')
  let saved = JSON.parse(storage.getItem(WATCH_KEY))
  assert.equal(saved.account, 'AKLT…1234')
  assert.ok(saved.targets['agent-plan:5h'])
  findNode(harness.output, node => node.type === 'button').props.onClick()
  await harness.settle()
  findNode(harness.output, node => node.type === 'button' && collectText(node) === '刷新').props.onClick()
  await harness.settle()
  saved = JSON.parse(storage.getItem(WATCH_KEY))
  assert.deepEqual(saved.targets, {}, 'MISSING_CREDENTIALS 应清空旧 targets')
  assert.equal(saved.account, null, 'MISSING_CREDENTIALS 应清空 account')
  assert.deepEqual(saved.notified, ['prev:key'], 'notified 应保留')
  assert.equal(saved.mode, 'all')
  assert.equal(saved.lang, 'zh')
  const afterMissing = harness.fetchCalls.length
  clock.t = Date.parse(resetAt) + 5000
  harness.timers.find(timer => timer.ms === 30000).fn()
  await harness.settle()
  assert.equal(harness.fetchCalls.length, afterMissing, '清空目标后到点不应再校验')
  assert.equal(toastsIn(harness).length, 0, '清除凭据后旧目标不应误弹')

  // 2) 切换火山账号（脱敏 account.label 变更）：先清空旧账号 targets，不再追踪旧账号窗口
  const clock2 = { t: Date.parse('2026-12-28T12:00:00.000Z') }
  const earlyAt = new Date(clock2.t + 60000).toISOString()
  const lateAt = new Date(clock2.t + 2 * 3600 * 1000).toISOString()
  const initialA = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt: earlyAt, remaining: 80 })] })
  initialA.account = { ...initialA.account, label: 'AKLT…1111' }
  const payloadB = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt: lateAt, remaining: 50 })] })
  payloadB.account = { ...payloadB.account, label: 'AKLT…2222' }
  const storage2 = makeStorage()
  const harness2 = mountClient({ fetchImpl: async url => ({ json: async () => url.includes('refresh=1') ? payloadB : initialA }), clock: clock2, storage: storage2 })
  await harness2.mount('volcengine')
  let saved2 = JSON.parse(storage2.getItem(WATCH_KEY))
  assert.equal(saved2.account, 'AKLT…1111')
  assert.equal(saved2.targets['agent-plan:5h'].resetAt, earlyAt)
  findNode(harness2.output, node => node.type === 'button').props.onClick()
  await harness2.settle()
  findNode(harness2.output, node => node.type === 'button' && collectText(node) === '刷新').props.onClick()
  await harness2.settle()
  saved2 = JSON.parse(storage2.getItem(WATCH_KEY))
  assert.equal(saved2.account, 'AKLT…2222')
  assert.equal(saved2.targets['agent-plan:5h'].resetAt, lateAt, '旧账号目标应被清空并仅记录新账号窗口')
  assert.equal(saved2.targets['agent-plan:5h'].minRemaining, 50)
  assert.ok(!saved2.notified.includes(`agent-plan:5h:${earlyAt}`), '账号切换不应把旧账号未通知目标当作本账号刷新')
  assert.equal(toastsIn(harness2).length, 0, '账号切换不应弹出旧账号的刷新提醒')
  const afterRefresh = harness2.fetchCalls.length
  clock2.t = Date.parse(earlyAt) + 5000 // 旧账号 resetAt 到点时刻；新账号 resetAt 尚未到
  harness2.timers.find(timer => timer.ms === 30000).fn()
  await harness2.settle()
  assert.equal(harness2.fetchCalls.length, afterRefresh, '旧账号目标已被清空，不应触发校验')
  assert.equal(toastsIn(harness2).length, 0)
})

test('浮窗 Esc 关闭与窄屏防溢出：toastRoot keydown Escape 调用 dismissToast；.arku-toast max-width 使用 min(340px, calc(100vw - 32px))', async () => {
  const clock = { t: Date.parse('2026-12-28T12:00:00.000Z') }
  const resetAt = new Date(clock.t + 60000).toISOString()
  const freshResetAt = new Date(clock.t + 5 * 3600 * 1000).toISOString()
  const initial = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt, remaining: 80 })] })
  const fresh = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt: freshResetAt, remaining: 100 })] })
  const harness = mountClient({ fetchImpl: async url => ({ json: async () => url.includes('refresh=1') ? fresh : initial }), clock })
  await harness.mount('volcengine')
  clock.t = Date.parse(resetAt) + 5000
  harness.timers.find(timer => timer.ms === 30000).fn()
  await harness.settle()
  const toast = toastsIn(harness)[0]
  assert.ok(toast)
  // 窄屏防溢出 CSS（ensureStyle 注入的样式节点）
  const styleNode = harness.document.head.children.find(node => node.id === 'arku-plan-usage-style')
  assert.ok(styleNode, '应注入样式节点')
  const css = styleNode.textContent
  assert.ok(css.includes('max-width: min(340px, calc(100vw - 32px))'), 'toast 应使用窄屏防溢出 max-width')
  // Esc 监听绑定在 toastRoot 上；非 Escape 不关闭
  const keydown = toast._listeners?.keydown
  assert.ok(Array.isArray(keydown) && keydown.length >= 1, 'toastRoot 应绑定 keydown 监听')
  keydown[0]({ key: 'Enter', preventDefault() {} })
  assert.equal(toastsIn(harness).length, 1, '非 Escape 键不应关闭浮窗')
  let prevented = false
  keydown[0]({ key: 'Escape', preventDefault() { prevented = true } })
  assert.equal(toastsIn(harness).length, 0, '焦点在浮窗内按 Escape 应关闭浮窗')
  assert.equal(prevented, true)
})

test('监控器校验拿到新周期 payload：挂载中的同 provider 底栏立即同步退出红字；provider 不匹配不误同步', async () => {
  const clock = { t: Date.parse('2026-12-28T12:00:00.000Z') }
  const resetAt = new Date(clock.t - 30 * 1000).toISOString()
  const freshResetAt = new Date(clock.t + 5 * 3600 * 1000).toISOString()
  const staleWindow = makeWatchWindow('5h', { resetAt, remaining: 0 })
  staleWindow.pace = { ...staleWindow.pace, depleted: true }
  const stale = makeVolcPayload({ windows: [staleWindow], notifyOnReset: 'all' })
  const fresh = makeVolcPayload({ windows: [makeWatchWindow('5h', { resetAt: freshResetAt, remaining: 100 })], notifyOnReset: 'all' })
  // 校验返回真实新周期 → 底栏立即同步（不经 5 分钟轮询、不再残留旧红字）
  const harness = mountClient({ fetchImpl: async url => ({ json: async () => url.includes('refresh=1') ? fresh : stale }), clock, storage: makeStorage() })
  await harness.mount('volcengine')
  assert.ok(harness.pill().className.includes('arku-pill--error'), harness.pill().className)
  const before = harness.fetchCalls.length
  harness.timers.find(timer => timer.ms === 30000).fn() // 监控器 check → validateProvider
  await harness.settle()
  assert.equal(harness.fetchCalls.length, before + 1, '监控器同一 tick 只发 1 次校验')
  assert.ok(harness.fetchCalls.at(-1).includes('/api/ark-plan-usage?refresh=1&provider=volcengine'), harness.fetchCalls.at(-1))
  assert.ok(!harness.pill().className.includes('arku-pill--error'), harness.pill().className)
  assert.ok(harness.pill().text.includes('5h剩 100%'), harness.pill().text)
  // 响应 provider 与当前路由不匹配 → 订阅过滤生效，不误同步（红字保持）
  const mismatched = { ...fresh, route: { ...fresh.route, provider: 'another-provider' } }
  const other = mountClient({ fetchImpl: async url => ({ json: async () => url.includes('refresh=1') ? mismatched : stale }), clock, storage: makeStorage() })
  await other.mount('volcengine')
  assert.ok(other.pill().className.includes('arku-pill--error'), other.pill().className)
  const beforeOther = other.fetchCalls.length
  other.timers.find(timer => timer.ms === 30000).fn()
  await other.settle()
  assert.ok(other.fetchCalls.length > beforeOther, '校验请求仍会发出')
  assert.ok(other.pill().className.includes('arku-pill--error'), 'provider 不匹配不得同步 payload')
})
