// 火山方舟助手 — Client half。与 DSH 原生统计 pill 同款交互：无边框 pill + 触发点上方锚定浮层（portal 到 body）。
// 单文件零构建，内部按四层分区：
//   1) i18n 字典与语言解析 → 2) 格式化纯函数 → 3) 视图状态归约（view-model） → 4) React 渲染。
// 样式只用 DSH 主题变量（--dsw-* / --dsh-*，自动适配明/暗主题），数字统一 tabular-nums。
window.__ModuleLoader__.load({
  id: 'dsh-ark-plan-usage',
  factory(require) {
    const React = require('react')
    const { createPortal } = require('react-dom')
    const h = React.createElement
    const { useCallback, useEffect, useId, useRef, useState } = React

    /* ═══════════════ 1. i18n 字典与语言解析 ═══════════════ */
    const I18N = {
      zh: {
        numLocale: 'zh-CN',
        app: '火山方舟助手',
        loading: '加载中…', failed: '请求失败', missing: '未配置 AK/SK', authFailed: '鉴权失效', depleted: '窗口额度已耗尽', noData: '暂无数据',
        refreshed: '已刷新',
        planLeft: (label, pct) => `${label}剩 ${pct}%`,
        resetLeft: dur => `${dur}重置`,
        balancePill: amount => `余额 ${amount}`,
        balanceNoBilling: '余额·缺账单权限',
        updated: time => `更新 ${time}`,
        tagVolc: '火山方舟',
        windowLabels: { '5h': '5h', daily: '今日', weekly: '周', monthly: '月', session: '5h' },
        dailyExhaustedSuffix: ' · 日限额已用尽',
        dailyLeft: (left, quota, reset) => `日限额剩 ${left} / ${quota}${reset}`,
        resetAfter: dur => ` · ${dur} 后重置`,
        monthRemaining: (label, pct) => `${label}余 ${pct}%`,
        noWindows: '没有返回额度窗口',
        fallbackNote: '未订阅 Coding Plan，显示 Agent Plan 额度',
        staleNote: time => `更新失败，显示 ${time} 的快照`,
        paceWarning: (label, dur) => `${label}按当前配速 ${dur} 后耗尽，早于重置`,
        paceWarningRateAfp: (label, dur, rate) => `${label}按当前配速（~${rate} AFP/h）${dur} 后耗尽，早于重置`,
        paceWarningRatePct: (label, dur, rate) => `${label}按当前配速（~${rate}%/h）${dur} 后耗尽，早于重置`,
        paceRefAfp: (label, rate, dur) => `${label} 当前配速 ~${rate} AFP/h · 预计可用 ${dur}`,
        paceRefPct: (label, rate, dur) => `${label} 当前配速 ~${rate}%/h · 预计可用 ${dur}`,
        afpLeft: (left, total) => `剩 ${left} / ${total} AFP`,
        usedLeft: (used, remaining) => `已用 ${used}${remaining != null ? ` · 剩 ${remaining}` : ''}`,
        resetSub: (dur, time) => `${dur} 后重置${time ? ` · ${time}` : ''}`,
        balance: '账户余额',
        available: amount => `可用 ${amount}`,
        missingBilling: '缺少账单只读权限（BillingReadOnlyAccess）',
        cash: '现金余额', frozen: '冻结金额', arrears: '欠费金额', credit: '信控额度',
        noBalanceRows: '未返回余额明细',
        sessionPrefix: '本会话 · ',
        cacheHit: pct => `缓存命中 ${pct}%`,
        inputTokens: value => `输入 ${value}`,
        outputTokens: value => `输出 ${value}`,
        cacheHitLow: '缓存命中偏低',
        sessionDetail: (uncached, read, write, output) => `未缓存输入: ${uncached} · 缓存读取: ${read} · 缓存写入: ${write} · 输出 token: ${output}`,
        otherPlansSummary: plans => `其它已订阅套餐（${plans}）`,
        otherPlansSep: '；',
        billingConsole: '去费用中心',
        arkConsole: '查看方舟套餐',
        iamConsole: '打开 IAM 控制台',
        toastTitle: '火山方舟额度已刷新',
        toastRefreshed: (label, win, pct) => `${label} ${win} 额度已刷新 · 当前剩 ${pct}`,
        toastReached: (label, win) => `${label} ${win} 额度已到重置时间`,
        gotIt: '知道了',
        closeToast: '关闭提醒',
        settingsNote: '优先使用此处保存的密钥；未配置时读取环境变量（ARK_ACCESS_KEY_ID / ARK_ACCESS_KEY_SECRET）。勿填推理 API Key（ark- 开头）。',
        pasteLabel: '粘贴 AK/SK',
        pastePlaceholder: 'AK:SK 或分两行粘贴',
        save: '保存', saving: '保存中…',
        test: '测试连接', clear: '清除',
        copyDiagnostics: '复制诊断',
        diagnosticsCopied: '已复制诊断信息，可粘贴到 GitHub Issue',
        diagnosticsCopyFailed: '复制失败：剪贴板不可用，请检查浏览器权限后重试',
        hintUnsaved: '「测试连接」检测的是已保存的凭据：输入框中的修改尚未保存，先点「保存」再测试。',
        hintSaved: '「测试连接」检测的是已保存的凭据（DSH 凭据库或环境变量）。',
        account: '当前账号',
        sourceSuffix: source => `（来源 ${source}）`,
        arkPermission: '方舟权限',
        billingPermission: '账单权限',
        iamSummary: '所需 IAM 只读权限',
        iamHint: '建议使用 IAM 子账号，仅授予 ArkReadOnlyAccess（套餐）与 BillingReadOnlyAccess（余额）。火山引擎控制台 → IAM · 用户与角色 → 新建/进入子用户 → 创建 AccessKey；Secret 仅创建时完整显示。',
        needOne: '请至少填写一项',
        arkKeyBlocked: '检测到方舟推理 API Key（ark- 开头），无法查询额度/余额，请改用 IAM 子用户 AccessKey',
        identified: '已识别 AK/SK，请点击「保存」',
        savedNotice: '已保存，正在刷新…',
        saveFailed: msg => `保存失败：${msg}`,
        clearedNotice: '已清除，正在刷新…',
        clearFailed: msg => `清除失败：${msg}`,
        tooFast: '刷新太快，请 15 秒后再试',
        requestFailed: err => `请求失败：${err}`,
        missingNote: '未配置 AK/SK。',
        requestFailedShort: '请求失败',
        accountFooter: label => `当前账号：${label}`,
        notSet: '未配置',
        refresh: '刷新', refreshing: '刷新中…',
        settings: '设置', hideSettings: '收起设置',
        dailyDotAria: 'Agent Plan 日限额已用尽',
        testOk: '正常（200）',
        testMissingArk: '403：缺 ArkReadOnlyAccess 权限',
        testMissingBilling: '403：缺 BillingReadOnlyAccess 权限',
        testInvalid: '401：AK/SK 无效或已禁用',
        testError: status => status ? `失败（HTTP ${status}）` : '失败',
        testNoCreds: '未发现可用 AK/SK。',
        credInvalid: 'AK/SK 无效或已禁用',
        credUnavailable: '凭据服务不可用（remote.credentials 未挂载）',
      },
      en: {
        numLocale: 'en-US',
        app: 'Ark helper',
        loading: 'loading…', failed: 'request failed', missing: 'AK/SK not configured', authFailed: 'auth failed', depleted: 'quota exhausted', noData: 'no data',
        refreshed: 'refreshed',
        planLeft: (label, pct) => `${label} ${pct}% left`,
        resetLeft: dur => `${dur} reset`,
        balancePill: amount => `Bal ${amount}`,
        balanceNoBilling: 'Bal · no billing access',
        updated: time => `Updated ${time}`,
        tagVolc: 'Volcengine Ark',
        windowLabels: { '5h': '5h', daily: 'Today', weekly: 'Weekly', monthly: 'Monthly', session: '5h' },
        dailyExhaustedSuffix: ' · daily limit used up',
        dailyLeft: (left, quota, reset) => `Daily left ${left} / ${quota}${reset}`,
        resetAfter: dur => ` · ${dur} reset`,
        monthRemaining: (label, pct) => `${label} ${pct}% left`,
        noWindows: 'No quota windows returned',
        fallbackNote: 'Coding Plan not subscribed — showing Agent Plan quota',
        staleNote: time => `Update failed — showing snapshot from ${time}`,
        paceWarning: (label, dur) => `${label} runs out in ${dur} at current pace, before reset`,
        paceWarningRateAfp: (label, dur, rate) => `${label} runs out in ${dur} (~${rate} AFP/h), before reset`,
        paceWarningRatePct: (label, dur, rate) => `${label} runs out in ${dur} (~${rate}%/h), before reset`,
        paceRefAfp: (label, rate, dur) => `${label} pace ~${rate} AFP/h · ~${dur} left`,
        paceRefPct: (label, rate, dur) => `${label} pace ~${rate}%/h · ~${dur} left`,
        afpLeft: (left, total) => `${left} / ${total} AFP left`,
        usedLeft: (used, remaining) => `Used ${used}${remaining != null ? ` · ${remaining} left` : ''}`,
        resetSub: (dur, time) => `${dur} reset${time ? ` · ${time}` : ''}`,
        balance: 'Balance',
        available: amount => `Avail ${amount}`,
        missingBilling: 'Missing billing read permission (BillingReadOnlyAccess)',
        cash: 'Cash', frozen: 'Frozen', arrears: 'Arrears', credit: 'Credit limit',
        noBalanceRows: 'No balance details returned',
        sessionPrefix: 'Session · ',
        cacheHit: pct => `Cache hit ${pct}%`,
        inputTokens: value => `In ${value}`,
        outputTokens: value => `Out ${value}`,
        cacheHitLow: 'low cache hit',
        sessionDetail: (uncached, read, write, output) => `Uncached input: ${uncached} · Cache read: ${read} · Cache write: ${write} · Output tokens: ${output}`,
        otherPlansSummary: plans => `Other subscribed plans (${plans})`,
        otherPlansSep: '; ',
        billingConsole: 'Billing console',
        arkConsole: 'Ark console',
        iamConsole: 'Open IAM',
        toastTitle: 'Volcengine Ark quota refreshed',
        toastRefreshed: (label, win, pct) => `${label} ${win} quota refreshed · ${pct} left`,
        toastReached: (label, win) => `${label} ${win} quota reset time reached`,
        gotIt: 'Got it',
        closeToast: 'Dismiss notification',
        settingsNote: 'Stored keys are tried first; otherwise environment variables (ARK_ACCESS_KEY_ID / ARK_ACCESS_KEY_SECRET). Do not use an inference API key (starts with ark-).',
        pasteLabel: 'Paste AK/SK',
        pastePlaceholder: 'Paste AK:SK or two lines',
        save: 'Save', saving: 'Saving…',
        test: 'Test connection', clear: 'Clear',
        copyDiagnostics: 'Copy diagnostics',
        diagnosticsCopied: 'Diagnostics copied — paste them into your GitHub issue',
        diagnosticsCopyFailed: 'Copy failed: clipboard unavailable — check browser permissions and try again',
        hintUnsaved: '"Test connection" checks the saved credentials — your edits are not saved yet. Click Save first.',
        hintSaved: '"Test connection" checks the saved credentials (DSH credential store or environment variables).',
        account: 'Account',
        sourceSuffix: source => ` (source: ${source})`,
        arkPermission: 'Ark permission',
        billingPermission: 'Billing permission',
        iamSummary: 'Required IAM read-only permissions',
        iamHint: 'Use an IAM sub-user with only ArkReadOnlyAccess (quota) and BillingReadOnlyAccess (balance). Volcengine console → IAM · Users & Roles → create/open sub-user → create AccessKey; the Secret is shown only once.',
        needOne: 'Fill in at least one field',
        arkKeyBlocked: 'Ark inference API key (ark-…) cannot query quota/balance — use an IAM sub-user AccessKey instead',
        identified: 'AK/SK recognized — click Save',
        savedNotice: 'Saved — refreshing…',
        saveFailed: msg => `Save failed: ${msg}`,
        clearedNotice: 'Cleared — refreshing…',
        clearFailed: msg => `Clear failed: ${msg}`,
        tooFast: 'Too fast — try again in 15 s',
        requestFailed: err => `Request failed: ${err}`,
        missingNote: 'AK/SK not configured.',
        requestFailedShort: 'Request failed',
        accountFooter: label => `Account: ${label}`,
        notSet: 'Not set',
        refresh: 'Refresh', refreshing: 'Refreshing…',
        settings: 'Settings', hideSettings: 'Hide settings',
        dailyDotAria: 'Agent Plan daily limit used up',
        testOk: 'OK (200)',
        testMissingArk: '403: missing ArkReadOnlyAccess',
        testMissingBilling: '403: missing BillingReadOnlyAccess',
        testInvalid: '401: invalid or disabled AK/SK',
        testError: status => status ? `Failed (HTTP ${status})` : 'Failed',
        testNoCreds: 'No usable AK/SK found.',
        credInvalid: 'Invalid or disabled AK/SK',
        credUnavailable: 'Credential service unavailable (remote.credentials not mounted)',
      },
    }

    /**
     * 语言解析优先级：payload.config.locale（非 auto）→ document.documentElement.lang → navigator.language。
     * 以 zh 开头用中文，其余一律英文；三处都缺失时兜底中文（向后兼容）。
     */
    function resolveLang(payload, doc, nav) {
      const configured = payload?.config?.locale
      if (configured === 'zh' || configured === 'en') return configured
      const html = typeof doc?.documentElement?.lang === 'string' ? doc.documentElement.lang.trim() : ''
      if (html) return html.toLowerCase().startsWith('zh') ? 'zh' : 'en'
      const navLang = typeof nav?.language === 'string' ? nav.language.trim() : ''
      if (navLang) return navLang.toLowerCase().startsWith('zh') ? 'zh' : 'en'
      return 'zh'
    }

    /* ═══════════════ 2. 格式化纯函数 ═══════════════ */
    const WINDOW_ORDER = { '5h': 0, weekly: 1, monthly: 2 }
    const DEFAULT_REFS = { accessKeyId: 'ARK_ACCESS_KEY_ID', accessKeySecret: 'ARK_ACCESS_KEY_SECRET' }
    const CURRENCY_SYMBOLS = { CNY: '¥', USD: '$', EUR: '€', GBP: '£', JPY: 'JP¥', KRW: '₩', HKD: 'HK$', TWD: 'NT$', SGD: 'S$', CAD: 'C$', AUD: 'A$' }
    /** 火山引擎官方控制台标准地址（只读外链，不拼任何账号或敏感参数）。 */
    const CONSOLE_URLS = {
      billing: 'https://console.volcengine.com/finance/overview',
      ark: 'https://console.volcengine.com/ark',
      iam: 'https://console.volcengine.com/iam/usermanagement/user',
    }

    /** 与宿主 credentials.js 的 parsePastedCredentials 同规则：AK:SK（首个冒号）、空格/逗号/分号/制表/换行分隔。 */
    const parsePairText = text => {
      let candidates = String(text ?? '').split(/[\r\n;；,，\t ]+/).map(part => part.trim()).filter(Boolean)
      if (candidates.length === 1 && candidates[0].includes(':')) {
        const index = candidates[0].indexOf(':')
        const id = candidates[0].slice(0, index).trim()
        const sk = candidates[0].slice(index + 1).trim()
        candidates = id && sk ? [id, sk] : []
      }
      if (candidates.length === 2 && candidates.every(part => part.length >= 8 && !/\s/.test(part))) {
        return { accessKeyId: candidates[0], secretKey: candidates[1] }
      }
      return null
    }

    /** 方舟推理 API Key 特征：`ark-` 开头（不是控制面 AK，无法调用额度 / 余额只读接口）。 */
    const looksLikeInferenceKey = value => typeof value === 'string' && value.trim().toLowerCase().startsWith('ark-')

    const remainingOf = percent => percent == null ? null : Math.max(0, Math.min(100, 100 - percent))
    const fmtPercent = percent => percent == null ? '—' : `${Math.round(percent * 10) / 10}%`
    const fmtNumber = (value, L) => value == null ? '—' : Intl.NumberFormat(L?.numLocale ?? 'zh-CN', { maximumFractionDigits: 2 }).format(value)
    const money = (value, currency, L) => {
      const n = Number(value)
      if (!Number.isFinite(n)) return String(value)
      const amount = n.toLocaleString(L?.numLocale ?? 'zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      const code = String(currency ?? '').trim()
      const symbol = CURRENCY_SYMBOLS[code.toUpperCase()]
      return symbol ? symbol + amount : code ? `${code} ${amount}` : amount
    }
    /** 紧凑倒计时：2h15m / 3d4h；ms<=0 显示「已刷新 / refreshed」（等待自动补刷的过渡态）。 */
    const fmtDuration = (ms, L) => {
      if (ms == null || !Number.isFinite(ms)) return null
      if (ms <= 0) return L?.refreshed ?? '已刷新'
      const minutes = Math.floor(ms / 60000)
      if (minutes < 60) return `${minutes}m`
      const hours = Math.floor(minutes / 60)
      if (hours < 48) return `${hours}h${String(minutes % 60).padStart(2, '0')}m`
      return `${Math.floor(hours / 24)}d${hours % 24}h`
    }
    const fmtClock = iso => {
      if (!iso) return null
      const date = new Date(iso)
      if (Number.isNaN(date.getTime())) return null
      const pad = n => String(n).padStart(2, '0')
      return `${pad(date.getHours())}:${pad(date.getMinutes())}`
    }
    const fmtDateTime = iso => {
      if (!iso) return null
      const date = new Date(iso)
      if (Number.isNaN(date.getTime())) return null
      const pad = n => String(n).padStart(2, '0')
      return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
    }
    /** 紧凑 token 数：18.4k / 2.1k / 1.2M。 */
    const fmtTokens = value => {
      if (!Number.isFinite(value)) return '—'
      if (value >= 1e6) return `${(value / 1e6).toFixed(1)}M`
      if (value >= 1000) return `${(value / 1000).toFixed(1)}k`
      return String(Math.round(value))
    }
    /** 估算速率文案：< 10 保留 1 位小数，>= 10 取整（如 3.46 → 3.5、18.04 → 18）。 */
    const fmtRatePerHour = rate => rate < 10 ? (Math.round(rate * 10) / 10).toFixed(1) : String(Math.round(rate))
    const titleCase = value => typeof value === 'string' && value ? value.charAt(0).toUpperCase() + value.slice(1) : value
    /** 以 resetAt 计算实时倒计时（跨 tick 更新）；没有 resetAt 时退回宿主随包下发的 resetInMs。 */
    const resetInMsNow = (window, nowMs) => {
      const at = window?.resetAt ? Date.parse(window.resetAt) : NaN
      if (Number.isFinite(at)) return at - nowMs
      const ms = window?.pace?.resetInMs
      return typeof ms === 'number' ? ms : null
    }

    /** 任一已订阅窗口的 resetAt 是否已跨过当前时间（+4s 时钟偏差容差）；返回该重置点标识或 null。 */
    function firstCrossedResetAt(payload) {
      const deadline = Date.now() - 4000
      for (const item of payload?.items ?? []) {
        if (item.error || !Array.isArray(item.windows)) continue
        for (const window of item.windows) {
          const at = window.resetAt ? Date.parse(window.resetAt) : NaN
          if (Number.isFinite(at) && at <= deadline) return String(window.resetAt)
        }
      }
      return null
    }

    /** 选常驻条窗口：剩余最低（最紧）或最早撞墙的 1 个。 */
    function tightestWindow(items, now) {
      const windows = []
      for (const item of items ?? []) {
        if (item.error || !Array.isArray(item.windows)) continue
        for (const window of item.windows) {
          if (window.pace?.depleted) return { item, window }
          const remainingPercent = window.pace?.remainingPercent ?? remainingOf(window.percent)
          if (remainingPercent == null) continue
          const exhausts = window.pace?.exhaustsBeforeReset === true
          windows.push({ item, window, remainingPercent, exhausts })
        }
      }
      if (!windows.length) return null
      windows.sort((a, b) => (b.exhausts - a.exhausts) || (a.remainingPercent - b.remainingPercent))
      return windows[0]
    }

    /** 测试连接结果本地化：优先用结构化 code + status，缺字段时回退宿主中文 detail。 */
    function testDetail(outcome, scope, L) {
      if (!outcome) return ''
      switch (outcome.code) {
        case 'OK': return L.testOk
        case 'MISSING_PERMISSION': return scope === 'billing' ? L.testMissingBilling : L.testMissingArk
        case 'INVALID_CREDENTIAL': return L.testInvalid
        case 'ERROR': return L.testError(outcome.status)
        default: return outcome.detail ?? ''
      }
    }
    function testMessage(result, L) {
      if (result?.code === 'MISSING_CREDENTIALS') return L.testNoCreds
      return result?.message ?? L.requestFailedShort
    }
    /** 宿主错误（可能只有中文 message）按已知 code 本地化，其余回退 message 兜底。 */
    function localizedError(error, L) {
      if (!error) return ''
      if (L === I18N.zh) return error.message ?? ''
      if (error.code === 'CREDENTIAL' || error.code === 'invalid-credential') return L.credInvalid
      if (error.code === 'missing-billing-permission') return L.missingBilling
      return error.message ?? ''
    }

    /* ═══════════════ 3. 视图状态归约（view-model，纯函数） ═══════════════ */

    /**
     * 会话级 token 用量投影（宿主 tokenUsage）→ 视图模型；无数据/无正数时返回 null（静默降级）。
     * 真实字段：{ uncachedInputTokens, outputTokens, cacheReadTokens, cacheWriteTokens }（互斥桶，整会话累计）。
     */
    function sessionUsageView(usage) {
      if (!usage || typeof usage !== 'object') return null
      // 可选字段容错：undefined / null 视为 0（部分模型或宿主版本会省略 cacheWriteTokens / cacheReadTokens）；
      // 非空但不是有限数字（含负数）才判无效并返回 null。
      const bucket = value => {
        if (value === undefined || value === null) return 0
        if (typeof value !== 'number' && typeof value !== 'string') return NaN
        if (typeof value === 'string' && value.trim() === '') return NaN
        const n = Number(value)
        return Number.isFinite(n) && n >= 0 ? n : NaN
      }
      const uncached = bucket(usage.uncachedInputTokens)
      const cacheRead = bucket(usage.cacheReadTokens)
      const cacheWrite = bucket(usage.cacheWriteTokens)
      const output = bucket(usage.outputTokens)
      if (![uncached, cacheRead, cacheWrite, output].every(Number.isFinite)) return null
      const inputTokens = uncached + cacheRead + cacheWrite
      if (inputTokens <= 0 && output <= 0) return null
      // 命中率分母是 prompt 侧三个互斥桶之和；无缓存读取或总输入为 0 时不显示误导性的 0%
      const cacheHitPercent = cacheRead > 0 && inputTokens > 0 ? Math.round((cacheRead / inputTokens) * 1000) / 10 : null
      // 中长上下文（输入 ≥ 50k tokens）且缓存命中偏低：无缓存读取或命中率 < 20%
      const lowCacheHit = inputTokens >= 50000 && (cacheRead === 0 || (cacheHitPercent !== null && cacheHitPercent < 20))
      return {
        uncachedInputTokens: uncached, cacheReadTokens: cacheRead, cacheWriteTokens: cacheWrite, outputTokens: output,
        inputTokens, cacheHitPercent, lowCacheHit,
      }
    }

    /** 会话用量视图 → 紧凑单行文案（如「本会话 · 缓存命中 72% · 输入 18.4k / 输出 2.1k」）；无数据返回 null。 */
    function sessionUsageLine(usage, L) {
      const view = sessionUsageView(usage)
      if (!view) return null
      const parts = []
      if (view.cacheHitPercent != null) parts.push(L.cacheHit(view.cacheHitPercent))
      const tokens = []
      if (view.inputTokens > 0) tokens.push(L.inputTokens(fmtTokens(view.inputTokens)))
      if (view.outputTokens > 0) tokens.push(L.outputTokens(fmtTokens(view.outputTokens)))
      if (tokens.length) parts.push(tokens.join(' / '))
      if (!parts.length) return null
      return `${L.sessionPrefix}${parts.join(' · ')}${view.lowCacheHit ? ` · ${L.cacheHitLow}` : ''}`
    }

    /** 会话行原生 title 悬浮详单：完整四桶 token 数（本地化千分位），不进入正文。 */
    function sessionUsageTitle(view, L) {
      if (!view) return undefined
      return L.sessionDetail(
        fmtNumber(view.uncachedInputTokens, L),
        fmtNumber(view.cacheReadTokens, L),
        fmtNumber(view.cacheWriteTokens, L),
        fmtNumber(view.outputTokens, L),
      )
    }

    /**
     * 生成可直接粘贴进 GitHub Bug Report 的脱敏诊断文本（纯函数，白名单字段）。
     * 只读 payload / state / testResult / lang 的脱敏字段：绝不含 AK/SK、密钥片段、原始错误 message 或日志。
     */
    function buildDiagnosticsText({ payload, state, testResult, lang, credService = 'none' }) {
      const route = payload?.route ?? {}
      const account = payload?.account ?? {}
      const config = payload?.config ?? {}
      const dash = value => value === undefined || value === null || value === '' ? '-' : String(value)
      const outcome = result => result ? `${dash(result.code)} (${dash(result.status)})` : '-'
      // 当前错误码（只收集 code 类标识，绝不带 message 文本）
      const codes = []
      if (state?.error) codes.push('FETCH_FAILED')
      if (payload?.ok === false && payload?.code) codes.push(payload.code)
      for (const item of Array.isArray(payload?.items) ? payload.items : []) if (item?.error?.code) codes.push(item.error.code)
      if (payload?.balance?.error?.code) codes.push(payload.balance.error.code)
      if (testResult?.ok === false && testResult?.code) codes.push(testResult.code)
      const errorCodes = [...new Set(codes.map(code => String(code)))]
      return [
        'Ark helper diagnostics',
        `version: ${dash(payload?.version)}`,
        `lang: ${dash(lang)}`,
        `route: provider=${dash(route.provider)}, mode=${dash(route.mode)}, tag=${dash(route.tag)}`,
        `account: label=${dash(account.label)}, source=${dash(account.source)}`,
        `config: lowBalanceWarn=${dash(config.lowBalanceWarn)}, locale=${dash(config.locale)}, showOtherPlans=${dash(config.showOtherPlans)}, notifyOnReset=${dash(config.notifyOnReset)}`,
        `host: configSource=${payload?.host?.configSource ?? 'none'}, credService=${credService}, dshVersion=${payload?.host?.dshVersion == null || payload?.host?.dshVersion === '' ? 'none' : String(payload.host.dshVersion)}`,
        `test.ark: ${outcome(testResult?.ark)}`,
        `test.billing: ${outcome(testResult?.billing)}`,
        `error: ${errorCodes.length ? errorCodes.join(', ') : 'none'}`,
      ].join('\n')
    }

    /** L1 常驻条视图归约：把 payload/state 归约为 pill 片段、摘要文本、颜色语义与渲染分组。 */
    function reduceL1({ state, providerId, L, now }) {
      const payload = state?.payload
      const route = payload?.route
      const missing = payload?.code === 'MISSING_CREDENTIALS'
      const items = Array.isArray(payload?.items) ? payload.items : []
      const tightest = tightestWindow(items, now)
      const balance = payload?.balance
      const authInvalid = items.some(item => item.error?.code === 'CREDENTIAL')
        || balance?.error?.code === 'invalid-credential' // 余额链路的凭证失效同样触发鉴权失效提示
      const tag = route?.tag ? (route.tag === '火山方舟' ? L.tagVolc : route.tag) : null
      const planParts = []
      if (tightest) {
        const label = L.windowLabels[tightest.window.label] ?? tightest.window.label
        const remaining = tightest.window.pace?.remainingPercent ?? remainingOf(tightest.window.percent)
        if (remaining != null) planParts.push(L.planLeft(label, Math.round(remaining)))
        const resetMs = resetInMsNow(tightest.window, now)
        if (resetMs != null) planParts.push(resetMs > 0 ? L.resetLeft(fmtDuration(resetMs, L)) : L.refreshed)
      }
      const balanceText = balance && balance.availableBalance != null && (balance.stale === true || !balance.error)
        ? L.balancePill(money(balance.availableBalance, balance.currency, L))
        : balance?.error?.code === 'missing-billing-permission' ? L.balanceNoBilling : null
      const l1Segments = []
      if (tag) l1Segments.push({ text: `[${tag}]`, className: 'arku-tag' })
      if (planParts.length) l1Segments.push({ text: planParts.join(' ') })
      if (balanceText) l1Segments.push({ text: balanceText })
      let summaryShort = L.loading
      let tone = ''
      if (state?.error) { summaryShort = L.failed; tone = 'error' }
      else if (missing) summaryShort = L.missing
      else if (payload?.ok === false) { summaryShort = L.failed; tone = 'error' }
      else if (authInvalid) { summaryShort = L.authFailed; tone = 'error' }
      else if (tightest?.window.pace?.depleted) { summaryShort = L.depleted; tone = 'error' }
      else if (l1Segments.length > (tag ? 1 : 0)) summaryShort = l1Segments.filter(segment => !segment.className).map(segment => segment.text).join(' · ')
      else if (payload?.fetchedAt) summaryShort = L.noData
      if (tightest?.window.pace?.exhaustsBeforeReset && tone !== 'error') tone = 'warn'
      // 余额语义：真实欠费（arrearsBalance > 0）或负余额（availableBalance < 0）在任何模式下一律红。
      // 可用为 0 且未欠费：仅纯按量路由（route.mode === 'paygo'）或当前没有任何已订阅套餐窗口才红 ——
      // 订阅套餐（Agent / Coding Plan）下现金余额 ¥0.00 是常态，套餐额度恢复后不得让底栏长期残留红字。
      const lowBalanceWarn = Number(payload?.config?.lowBalanceWarn ?? 0)
      const availNum = balance && balance.availableBalance != null ? Number(balance.availableBalance) : NaN
      const hasArrears = balance ? Number(balance.arrearsBalance) > 0 : false
      const hasSubscribedWindows = items.some(item => !item.error && item.subscribed !== false && Array.isArray(item.windows) && item.windows.length > 0)
      const zeroIsPaygoError = Number.isFinite(availNum) && availNum === 0 && (route?.mode === 'paygo' || !hasSubscribedWindows)
      // 多币种：黄态阈值默认按人民币口径（CNY 或未返回 currency）；USD / JPY / HKD 等外币账户不套用 CNY 数值阈值。
      if (hasArrears || (Number.isFinite(availNum) && availNum < 0) || zeroIsPaygoError) tone = 'error'
      else {
        // 黄态仅在余额真正 > 0 且低于阈值时提示；订阅套餐 ¥0.00（未欠费）不触发黄 / 红常驻。
        const currency = typeof balance?.currency === 'string' ? balance.currency.trim().toUpperCase() : ''
        const warnCurrencyOk = currency === '' || currency === 'CNY'
        if (warnCurrencyOk && Number.isFinite(availNum) && availNum > 0 && lowBalanceWarn > 0 && availNum < lowBalanceWarn && tone !== 'error') tone = 'warn'
      }
      // 错误/未配置状态：保留路由标签并拼接状态文案，避免只显示孤立的 [tag]；
      // 正常状态没有额度/余额段时（如刚拿到路由但暂无数据）同样退回 summaryText。
      const errorState = Boolean(state?.error || missing || payload?.ok === false || authInvalid)
      const statusSegments = errorState
        ? [...(tag ? [{ text: `[${tag}]`, className: 'arku-tag' }] : []), { text: summaryShort }]
        : null
      const pillSegments = statusSegments ?? (l1Segments.length > (tag ? 1 : 0) ? l1Segments : null)
      const dailyDot = items.some(item => item.daily && item.daily.quota > 0 && (item.daily.used ?? 0) >= item.daily.quota)
      const subscribedItems = items.filter(item => !item.error && Array.isArray(item.windows) && item.windows.length > 0)
      const failedItems = items.filter(item => item.error)
      return {
        route, missing, items, tightest, balance, authInvalid, tag,
        summaryShort, summaryText: `${L.app} · ${summaryShort}`, tone,
        errorState, statusSegments, pillSegments, dailyDot, subscribedItems, failedItems,
      }
    }

    /* ═══════════════ 4. React 渲染 ═══════════════ */

    const GAUGE_OUTLINE = 'M3.4041 13.096C2.49514 12.187 1.87614 11.0288 1.62537 9.76798C1.37459 8.50716 1.50331 7.20028 1.99525 6.01261C2.48719 4.82494 3.32025 3.80981 4.3891 3.09557C5.45795 2.38134 6.71458 2.00008 8.0001 2C9.28563 2.00008 10.5423 2.38134 11.6111 3.09557C12.68 3.80981 13.513 4.82494 14.005 6.01261C14.4969 7.20028 14.6256 8.50716 14.3748 9.76798C14.1241 11.0288 13.5051 12.187 12.5961 13.096'
    const GAUGE_NEEDLE = 'M8 8.49994L11.6114 4.88855'
    const GAUGE_HUB = 'M8 9.75C8.69036 9.75 9.25 9.19036 9.25 8.5C9.25 7.80964 8.69036 7.25 8 7.25C7.30964 7.25 6.75 7.80964 6.75 8.5C6.75 9.19036 7.30964 9.75 8 9.75Z'
    /** 14px 线性仪表图标（currentColor），沿用原生 ActivityPill 的 gauge-outline 图形（见 NOTICE）。 */
    function GaugeIcon() {
      return h('svg', { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', 'aria-hidden': true },
        h('path', { d: GAUGE_OUTLINE, stroke: 'currentColor', strokeWidth: 1, vectorEffect: 'non-scaling-stroke' }),
        h('path', { d: GAUGE_NEEDLE, stroke: 'currentColor', strokeWidth: 1, vectorEffect: 'non-scaling-stroke' }),
        h('path', { d: GAUGE_HUB, fill: 'currentColor' }),
      )
    }
    /** 用原生 DOM 安全 API 创建同一仪表图标（供插件级常驻浮窗使用；不使用 HTML 字符串注入）。 */
    function createGaugeIconElement(doc) {
      const SVG_NS = 'http://www.w3.org/2000/svg'
      const svg = doc.createElementNS(SVG_NS, 'svg')
      for (const [name, value] of [['viewBox', '0 0 16 16'], ['width', '14'], ['height', '14'], ['fill', 'none'], ['aria-hidden', 'true']]) svg.setAttribute(name, value)
      const addPath = (d, attrs) => {
        const pathNode = doc.createElementNS(SVG_NS, 'path')
        pathNode.setAttribute('d', d)
        for (const [name, value] of Object.entries(attrs)) pathNode.setAttribute(name, String(value))
        svg.appendChild(pathNode)
      }
      addPath(GAUGE_OUTLINE, { stroke: 'currentColor', 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke' })
      addPath(GAUGE_NEEDLE, { stroke: 'currentColor', 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke' })
      addPath(GAUGE_HUB, { fill: 'currentColor' })
      return svg
    }
    function CoinIcon() {
      return h('svg', { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', 'aria-hidden': true },
        h('circle', { cx: 8, cy: 8, r: 5.4, stroke: 'currentColor', strokeWidth: 1.4 }),
        h('path', { d: 'M5.6 6.6h4.8M5.6 9.4h4.8M8 4.9v1.7M8 9.4v1.7', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round' }),
      )
    }
    /** 浮层内极简外链文字按钮：新窗口打开官方控制台；绝不出现在 L1 常驻条。 */
    function consoleLink(kind, label, key) {
      return h('a', { key, className: 'arku-console-link', href: CONSOLE_URLS[kind], target: '_blank', rel: 'noopener noreferrer' }, label)
    }
    const CSS = `
.arku-anchor { display: inline-flex; min-width: 0; font-size: calc(var(--dsh-content-font-size-secondary, 13px) - 1px); line-height: calc(20px + var(--dsh-content-font-delta-secondary, 0px)); }
.arku-pill { display: inline-flex; align-items: center; gap: 6px; box-sizing: border-box; max-width: 100%; padding: 1px 8px; border: none; border-radius: var(--dsw-radius-sm); background: transparent; color: var(--dsw-alias-label-tertiary); font: inherit; font-variant-numeric: tabular-nums; line-height: inherit; white-space: nowrap; cursor: pointer; position: relative; }
.arku-pill svg { width: 14px; height: 14px; flex: none; }
@media (hover: hover) { .arku-pill:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-secondary); } }
.arku-pill[aria-expanded="true"] { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-secondary); }
.arku-pill:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 1px; }
.arku-pill.arku-pill--warn { color: var(--dsw-alias-state-warn-label); }
.arku-pill.arku-pill--error { color: var(--dsw-alias-state-error-primary); }
.arku-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.arku-tag { color: inherit; }
.arku-sep { color: var(--dsw-alias-separator-primary); margin: 0 6px; }
.arku-dot { position: absolute; top: 1px; right: 2px; width: 5px; height: 5px; border-radius: 50%; background: var(--dsw-alias-state-warn-label); }

.arku-panel { position: fixed; z-index: 1100; box-sizing: border-box; width: max-content; min-width: min(300px, calc(100vw - 24px)); max-width: min(440px, calc(100vw - 24px)); padding: 16px; border: 0; border-radius: var(--dsw-radius-lg); background: var(--dsw-specific-menu); backdrop-filter: var(--dsw-menu-backdrop-filter); --dsw-elevation-stroke-color: var(--dsw-alias-border-l1); box-shadow: var(--dsw-elevation-prominent); font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); cursor: default; max-height: calc(100dvh - 12px - max(12px, var(--dsh-frame-overlay-top, 12px))); overflow-x: hidden; overflow-y: auto; --dsh-scrollbar-thumb: var(--dsw-alias-scrollbar-bg-l2); --dsh-scrollbar-thumb-hover: var(--dsw-alias-scrollbar-hover-l2); position-area: none; top: max(12px, var(--dsh-frame-overlay-top, 12px)); bottom: calc(anchor(top) + 8px); left: anchor(left); right: 12px; position-try-fallbacks: --arku-stat-window, --arku-stat-opposite, --arku-stat-wide-opposite, --arku-stat-tall, --arku-stat-viewport; align-self: end; justify-self: start; height: fit-content; min-height: 0; margin: 0; }
@position-try --arku-stat-window { position-area: none; top: max(12px, var(--dsh-frame-overlay-top, 12px)); bottom: calc(anchor(top) + 8px); left: 12px; right: 12px; margin: 0; align-self: safe end; justify-self: safe end; }
@position-try --arku-stat-opposite { top: calc(anchor(bottom) + 8px); bottom: 12px; align-self: start; }
@position-try --arku-stat-wide-opposite { top: calc(anchor(bottom) + 8px); bottom: 12px; left: 12px; right: 12px; align-self: start; justify-self: safe end; }
@position-try --arku-stat-tall { position-area: none; top: max(12px, var(--dsh-frame-overlay-top, 12px)); bottom: 12px; left: anchor(left); right: 12px; margin: 0; align-self: safe start; justify-self: start; }
@position-try --arku-stat-viewport { position-area: none; inset: max(12px, var(--dsh-frame-overlay-top, 12px)) 12px 12px; margin: 0; align-self: safe start; justify-self: safe end; }

.arku-title { display: flex; justify-content: space-between; align-items: center; gap: 16px; margin-bottom: 8px; color: var(--dsw-alias-label-primary); font-weight: 500; }
.arku-title-label { display: inline-flex; align-items: center; gap: 6px; min-width: 0; overflow-wrap: anywhere; }
.arku-title-label svg { width: 14px; height: 14px; flex: none; }
.arku-title-value { font-variant-numeric: tabular-nums; white-space: nowrap; }
.arku-rule { margin-bottom: 10px; border-top: 0.5px solid var(--dsw-alias-border-l2); }
.arku-details { display: grid; grid-template-columns: minmax(76px, auto) minmax(0, 1fr); gap: 6px 16px; margin: 0; color: var(--dsw-alias-label-tertiary); }
.arku-details dt, .arku-details dd { min-width: 0; margin: 0; }
.arku-details dd { color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; text-align: right; overflow-wrap: anywhere; }
.arku-sub { display: block; color: var(--dsw-alias-label-tertiary); font-size: 11px; line-height: 16px; margin-top: 1px; }
.arku-warn { color: var(--dsw-alias-state-warn-label); }
.arku-error-text { color: var(--dsw-alias-state-error-primary); }
.arku-muted { color: var(--dsw-alias-label-tertiary); }
.arku-section + .arku-section { margin-top: 14px; }
.arku-empty { color: var(--dsw-alias-label-tertiary); margin: 0; }
.arku-error { color: var(--dsw-alias-state-error-primary); font-size: 11px; line-height: 16px; overflow-wrap: anywhere; margin: 0; }
.arku-note { margin: 0; color: var(--dsw-alias-label-tertiary); font-size: 11px; line-height: 16px; }
.arku-session { margin: 12px 0 0; color: var(--dsw-alias-label-tertiary); font-size: 11px; line-height: 16px; overflow-wrap: anywhere; }
.arku-toast { position: fixed; right: 16px; bottom: 16px; z-index: 1200; max-width: min(340px, calc(100vw - 32px)); box-sizing: border-box; display: flex; align-items: flex-start; gap: 10px; padding: 12px 14px; border: 0.5px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-lg); background: var(--dsw-alias-bg-l2); box-shadow: var(--dsw-alias-shadow-md); color: var(--dsw-alias-label-primary); font-size: 12px; line-height: 18px; }
.arku-toast-icon { flex: none; display: inline-flex; margin-top: 1px; color: var(--dsw-alias-state-business-primary); }
.arku-toast-icon svg { width: 14px; height: 14px; display: block; }
.arku-toast-body { min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.arku-toast-title { font-weight: 500; color: var(--dsw-alias-label-primary); }
.arku-toast-list { display: flex; flex-direction: column; gap: 2px; color: var(--dsw-alias-label-secondary); }
.arku-toast-line { overflow-wrap: anywhere; }
.arku-toast-dismiss { align-self: flex-start; margin-top: 2px; height: 24px; padding: 0 8px; border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 6px; background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 11px; line-height: 22px; cursor: pointer; }
.arku-toast-dismiss:hover { color: var(--dsw-alias-state-business-primary); border-color: currentColor; }
.arku-toast-close { flex: none; appearance: none; border: 0; background: transparent; padding: 0 2px; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 16px; line-height: 16px; cursor: pointer; }
.arku-toast-close:hover { color: var(--dsw-alias-label-primary); }
.arku-bars { display: flex; flex-direction: column; gap: 8px; margin-top: 2px; }
    .arku-bar-row { display: grid; grid-template-columns: 52px minmax(60px, 150px) 1fr; align-items: center; gap: 10px; }
.arku-bar-label { color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.arku-bar { display: block; height: 4px; border-radius: 999px; corner-shape: round; background: var(--dsw-alias-interactive-bg-hover); overflow: hidden; }
.arku-bar-fill { display: block; height: 100%; border-radius: 1px; background: var(--dsw-alias-label-tertiary); }
.arku-bar-fill--warn { background: var(--dsw-alias-state-warn-label); }
.arku-bar-fill--error { background: var(--dsw-alias-state-error-primary); }
.arku-bar-value { color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; text-align: right; white-space: nowrap; }
.arku-pace { margin: 8px 0 0; color: var(--dsw-alias-state-warn-label); font-size: 11px; line-height: 16px; }
.arku-footer { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 14px; padding-top: 10px; border-top: 0.5px solid var(--dsw-alias-border-l2); }
.arku-footer-note { color: var(--dsw-alias-label-tertiary); font-size: 11px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.arku-actions { display: inline-flex; align-items: center; gap: 4px; flex: none; }
.arku-link { appearance: none; border: 0; background: transparent; padding: 2px 6px; border-radius: 6px; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 11px; line-height: 18px; cursor: pointer; white-space: nowrap; }
.arku-link:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.arku-link:disabled { opacity: 0.45; cursor: not-allowed; }
.arku-console-row { margin: 8px 0 0; }
.arku-console-link { color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 16px; text-decoration: none; white-space: nowrap; }
.arku-console-link:hover { color: var(--dsw-alias-state-business-primary); text-decoration: underline; }
.arku-console-link:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 1px; border-radius: 3px; }
.arku-setup { display: flex; flex-direction: column; gap: 8px; margin-top: 12px; padding-top: 12px; border-top: 0.5px solid var(--dsw-alias-border-l2); }
.arku-hint { margin: 0; color: var(--dsw-alias-label-tertiary); font-size: 11px; line-height: 16px; overflow-wrap: anywhere; }
.arku-field { display: flex; flex-direction: column; gap: 4px; }
.arku-field-label { color: var(--dsw-alias-label-tertiary); font-size: 11px; }
.arku-input { box-sizing: border-box; width: 100%; height: 30px; padding: 0 9px; border: 0.5px solid var(--dsw-alias-border-l4); border-radius: var(--dsw-radius-md, 8px); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; }
.arku-input:focus { outline: none; border-color: var(--dsw-alias-state-business-primary); }
.arku-form-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.arku-button { height: 28px; padding: 0 10px; border: 0.5px solid var(--dsw-alias-border-l4); border-radius: 8px; background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; cursor: pointer; }
.arku-button:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
.arku-button:disabled { opacity: 0.45; cursor: not-allowed; }
.arku-button--primary { border-color: transparent; background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-primary-foreground); }
.arku-button--primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover); }
.arku-notice { margin: 0; font-size: 11px; line-height: 16px; color: var(--dsw-alias-state-success-primary); overflow-wrap: anywhere; }
.arku-details-toggle { margin: 0; }
.arku-details-toggle summary { cursor: pointer; color: var(--dsw-alias-label-secondary); font-size: 11px; list-style: none; }
.arku-details-toggle summary::-webkit-details-marker { display: none; }
.arku-details-toggle[open] summary { margin-bottom: 6px; }
.arku-test { display: grid; gap: 4px; margin-top: 6px; }
.arku-test-row { display: flex; justify-content: space-between; gap: 12px; }
.arku-test-ok { color: var(--dsw-alias-state-success-primary); }
.arku-test-bad { color: var(--dsw-alias-state-error-primary); }
`
    const STYLE_ID = 'arku-plan-usage-style'
    /** 挂载时注入单例样式节点：倒计时 tick 重渲染不再反复挂载/比对 <style>。 */
    function ensureStyle() {
      if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return
      const node = document.createElement('style')
      node.id = STYLE_ID
      node.textContent = CSS
      document.head.appendChild(node)
    }

    /** 进度条行：色仅语义化（warn/error），正常态用原生次级色。 */
    function barRow(window, label, nowMs, L) {
      const pace = window.pace ?? {}
      const remaining = pace.remainingPercent ?? remainingOf(window.percent)
      const usedPercent = remaining == null ? null : 100 - remaining
      const tone = pace.depleted || usedPercent >= 100 ? 'error' : pace.exhaustsBeforeReset || usedPercent >= 85 ? 'warn' : ''
      const resetMs = resetInMsNow(window, nowMs)
      // resetAt 跨过当前时间后短暂展示「已刷新 / refreshed」（fmtDuration 的 ms<=0 分支），等待自动补刷
      const resetLabel = resetMs == null ? null
        : resetMs > 0 ? L.resetSub(fmtDuration(resetMs, L), window.resetAt ? fmtDateTime(window.resetAt) : '')
        : L.refreshed
      const value = window.used != null && window.total != null
        ? L.afpLeft(fmtNumber(window.total - window.used, L), fmtNumber(window.total, L))
        : L.usedLeft(fmtPercent(window.percent), remaining != null ? fmtPercent(remaining) : null)
      return h('div', { className: 'arku-bar-row', key: window.label },
        h('span', { className: 'arku-bar-label' }, label),
        h('span', { className: 'arku-bar' }, h('span', {
          className: `arku-bar-fill${tone ? ` arku-bar-fill--${tone}` : ''}`,
          style: { width: `${Math.max(1, Math.min(100, usedPercent ?? 0))}%` },
        })),
        h('span', { className: 'arku-bar-value' },
          value,
          resetLabel ? h('span', { className: 'arku-sub' }, resetLabel) : null,
        ),
      )
    }

    function PlanSection(item, now, L) {
      const windows = (Array.isArray(item.windows) ? item.windows : []).filter(w => w.label !== 'daily')
        .slice().sort((a, b) => (WINDOW_ORDER[a.label] ?? 9) - (WINDOW_ORDER[b.label] ?? 9))
      const monthly = windows.find(w => w.label === 'monthly') ?? windows[0]
      const remaining = monthly ? (monthly.pace?.remainingPercent ?? remainingOf(monthly.percent)) : null
      const heading = item.tier ? `${item.label} · ${titleCase(item.tier)}` : item.label
      const exhaustedDaily = item.daily && item.daily.quota != null && item.daily.quota > 0 && (item.daily.used ?? 0) >= item.daily.quota
      const dailyResetMs = item.daily?.resetAt ? Date.parse(item.daily.resetAt) - now : null
      const dailyLabel = item.daily && item.daily.quota > 0
        ? L.dailyLeft(
          fmtNumber(Math.max(0, item.daily.quota - (item.daily.used ?? 0)), L),
          fmtNumber(item.daily.quota, L),
          dailyResetMs != null && dailyResetMs > 0 ? L.resetAfter(fmtDuration(dailyResetMs, L)) : '',
        )
        : null
      const paceWarnings = windows
        .filter(w => w.pace?.exhaustsBeforeReset === true && w.pace?.depleted !== true && (w.pace?.etaMs ?? 0) > 0)
        .map(w => {
          const label = L.windowLabels[w.label] ?? w.label
          const dur = fmtDuration(w.pace.etaMs, L)
          const rate = Number(w.pace.ratePerHour)
          if (Number.isFinite(rate) && rate > 0) {
            const rateText = fmtRatePerHour(rate)
            // AFP 绝对用量窗口 → AFP/h；Coding Plan 百分比窗口（used 缺失、仅 percent）→ %/h
            if (w.used != null && w.total != null) return L.paceWarningRateAfp(label, dur, rateText)
            if (w.used == null && w.percent != null) return L.paceWarningRatePct(label, dur, rateText)
          }
          return L.paceWarning(label, dur)
        })
      const hasPaceWarning = windows.some(w => w.pace?.exhaustsBeforeReset === true)
      const hasDepleted = windows.some(w => w.pace?.depleted === true || (w.pace?.remainingPercent ?? remainingOf(w.percent)) === 0)
      // 常态温和配速参考：未触发任何预警且未耗尽时，优先 5h（否则最紧窗口），仅在浮层以次级灰字展示
      const paceRefCandidates = hasPaceWarning || hasDepleted ? [] : windows.filter(w => w.pace?.basis === 'window-delta' && Number(w.pace?.ratePerHour) > 0 && Number(w.pace?.etaMs) > 0)
      const gentleWindow = paceRefCandidates.find(w => w.label === '5h')
        ?? paceRefCandidates.slice().sort((a, b) => (a.pace?.remainingPercent ?? remainingOf(a.percent) ?? 101) - (b.pace?.remainingPercent ?? remainingOf(b.percent) ?? 101))[0]
      let gentleNote = null
      if (gentleWindow) {
        const label = L.windowLabels[gentleWindow.label] ?? gentleWindow.label
        const rate = fmtRatePerHour(Number(gentleWindow.pace.ratePerHour))
        const dur = fmtDuration(Number(gentleWindow.pace.etaMs), L)
        if (gentleWindow.used != null && gentleWindow.total != null) gentleNote = L.paceRefAfp(label, rate, dur)
        else if (gentleWindow.used == null && gentleWindow.percent != null) gentleNote = L.paceRefPct(label, rate, dur)
      }
      return h('div', { className: 'arku-section', key: item.product },
        h('div', { className: 'arku-title' },
          h('span', { className: 'arku-title-label' }, h(GaugeIcon), h('span', null, heading, exhaustedDaily ? h('span', { className: 'arku-warn' }, L.dailyExhaustedSuffix) : null)),
          h('span', { className: 'arku-title-value' }, remaining != null && monthly ? L.monthRemaining(L.windowLabels[monthly.label] ?? monthly.label, Math.round(remaining)) : ''),
        ),
        h('div', { className: 'arku-rule', 'aria-hidden': true }),
        windows.length
          ? h('div', { className: 'arku-bars' }, windows.map(window => barRow(window, L.windowLabels[window.label] ?? window.label, now, L)))
          : h('p', { className: 'arku-empty' }, L.noWindows),
        dailyLabel ? h('p', { className: 'arku-note', style: { marginTop: 6 }, key: 'daily' }, dailyLabel) : null,
        item.fallbackFor ? h('p', { className: 'arku-note', style: { marginTop: 6 } }, L.fallbackNote) : null,
        item.stale ? h('p', { className: 'arku-note', style: { marginTop: 6 } }, L.staleNote(fmtDateTime(item.staleFrom))) : null,
        paceWarnings.map((text, index) => h('p', { className: 'arku-pace', key: index }, text)),
        gentleNote ? h('p', { className: 'arku-note', style: { marginTop: 6 }, key: 'pace-ref' }, gentleNote) : null,
        hasPaceWarning || hasDepleted ? h('p', { className: 'arku-console-row', key: 'ark-console' }, consoleLink('ark', L.arkConsole)) : null,
      )
    }

    /** 备选套餐余量（仅浮层、默认折叠）：摘要显示套餐名与最紧窗口余量；展开后复用 barRow。 */
    function OtherPlansSection(items, now, L) {
      const briefs = items.map(item => {
        const tight = tightestWindow([item], now)
        if (!tight) return item.label
        const label = L.windowLabels[tight.window.label] ?? tight.window.label
        return `${item.label} · ${L.planLeft(label, Math.round(tight.remainingPercent))}`
      })
      const blocks = items.map(item => {
        const windows = (Array.isArray(item.windows) ? item.windows : []).filter(w => w.label !== 'daily')
          .slice().sort((a, b) => (WINDOW_ORDER[a.label] ?? 9) - (WINDOW_ORDER[b.label] ?? 9))
        return h('div', { key: item.product ?? item.label, style: { marginTop: 8 } },
          h('div', { className: 'arku-note', style: { fontWeight: 500, marginBottom: 4 } }, item.label),
          h('div', { className: 'arku-bars' }, windows.map(window => barRow(window, L.windowLabels[window.label] ?? window.label, now, L))),
        )
      })
      return h('details', { className: 'arku-details-toggle', key: 'other-plans', style: { marginTop: 10 } },
        h('summary', null, L.otherPlansSummary(briefs.join(L.otherPlansSep))),
        h('div', null, blocks),
      )
    }

    function BalanceSection(balance, L) {
      if (!balance) return null
      if (balance.error?.code === 'missing-billing-permission') {
        return h('div', { className: 'arku-section' },
          h('div', { className: 'arku-title' }, h('span', { className: 'arku-title-label' }, h(CoinIcon), h('span', null, L.balance))),
          h('div', { className: 'arku-rule', 'aria-hidden': true }),
          h('p', { className: 'arku-note' }, h('span', { className: 'arku-muted' }, L.missingBilling)),
          h('p', { className: 'arku-console-row' }, consoleLink('iam', L.iamConsole, 'iam-console')),
        )
      }
      if (balance.error && balance.stale !== true) {
        return h('div', { className: 'arku-section' },
          h('div', { className: 'arku-title' }, h('span', { className: 'arku-title-label' }, h(CoinIcon), h('span', null, L.balance))),
          h('div', { className: 'arku-rule', 'aria-hidden': true }),
          h('p', { className: 'arku-error' }, localizedError(balance.error, L)),
          balance.error.code === 'invalid-credential' ? h('p', { className: 'arku-console-row' }, consoleLink('iam', L.iamConsole, 'iam-console')) : null,
        )
      }
      const rows = []
      if (balance.cashBalance != null) rows.push([L.cash, money(balance.cashBalance, balance.currency, L)])
      if (balance.freezeAmount != null) rows.push([L.frozen, money(balance.freezeAmount, balance.currency, L)])
      if (balance.arrearsBalance != null) rows.push([L.arrears, money(balance.arrearsBalance, balance.currency, L)])
      if (balance.creditLimit != null) rows.push([L.credit, money(balance.creditLimit, balance.currency, L)])
      return h('div', { className: 'arku-section' },
        h('div', { className: 'arku-title' },
          h('span', { className: 'arku-title-label' }, h(CoinIcon), h('span', null, L.balance)),
          h('span', { className: 'arku-title-value' }, balance.availableBalance != null ? L.available(money(balance.availableBalance, balance.currency, L)) : ''),
        ),
        h('div', { className: 'arku-rule', 'aria-hidden': true }),
        rows.length
          ? h('dl', { className: 'arku-details' }, rows.map(([label, value]) => h(React.Fragment, { key: label }, h('dt', null, label), h('dd', null, value))))
          : h('p', { className: 'arku-empty' }, L.noBalanceRows),
        balance.stale ? h('p', { className: 'arku-note', style: { marginTop: 6 } }, L.staleNote(fmtDateTime(balance.staleFrom))) : null,
        h('p', { className: 'arku-console-row', key: 'billing-console' }, consoleLink('billing', L.billingConsole)),
      )
    }

    /**
     * 解析 remote.credentials 关联子服务——同时兼容两代 Cordis 关联服务键：
     * DSH 0.4+（Cordis 改为 `remote:<ns>`）与 0.3.x（`remote.<ns>`）。该关联键不写进 inject，
     * 避免任一代宿主把另一代的拼写当作未注册服务而拒绝激活；改为使用时按属性 → 新键 → 旧键依次探测。
     * @returns {{ service: object|null, source: 'prop'|'remote:credentials'|'remote.credentials'|'none' }} 命中的服务及来源（用于脱敏诊断）
     */
    function resolveCredentialService(ctx) {
      try {
        const direct = ctx?.remote?.credentials
        if (direct) return { service: direct, source: 'prop' }
      } catch { /* 继续尝试其它途径 */ }
      for (const key of ['remote:credentials', 'remote.credentials']) {
        try {
          const service = typeof ctx?.get === 'function' ? ctx.get(key) : null
          if (service) return { service, source: key }
        } catch { /* 换下一个键 */ }
      }
      return { service: null, source: 'none' }
    }

    /* ============ 插件级重置监控器（独立于 ArkPlanUsageEntry / isVolc；等待期间零网络请求） ============ */
    const RESET_WATCH_KEY = 'arku:reset-watch:v1'
    const RESET_WATCH_WINDOWS = ['5h', 'weekly', 'monthly']
    const RESET_GRACE_MS = 5000
    const RESET_STALE_MS = 24 * 60 * 60 * 1000
    const RESET_NOTIFIED_MAX = 64

    /** 窗口剩余百分比：优先 pace.remainingPercent，其次 percent，最后 used/total。 */
    const remainingPercentOf = window => {
      if (window?.pace?.remainingPercent != null && Number.isFinite(Number(window.pace.remainingPercent))) return Math.max(0, Math.min(100, Number(window.pace.remainingPercent)))
      if (window?.percent != null && Number.isFinite(Number(window.percent))) return Math.max(0, Math.min(100, 100 - Number(window.percent)))
      if (window?.used != null && window?.total != null && Number(window.total) > 0) return Math.max(0, Math.min(100, 100 * (1 - Number(window.used) / Number(window.total))))
      return null
    }

    const emptyWatchState = () => ({ targets: {}, notified: [], mode: 'all', lang: null, account: null })
    const normalizeWatchState = parsed => {
      const next = emptyWatchState()
      if (!parsed || typeof parsed !== 'object') return next
      if (parsed.targets && typeof parsed.targets === 'object') {
        for (const [key, target] of Object.entries(parsed.targets)) {
          if (!target || typeof target !== 'object') continue
          if (typeof target.product !== 'string' || typeof target.windowLabel !== 'string') continue
          if (typeof target.resetAt !== 'string' || !Number.isFinite(Date.parse(target.resetAt))) continue
          const min = Number(target.minRemaining)
          next.targets[key] = {
            product: target.product,
            label: typeof target.label === 'string' && target.label ? target.label : target.product,
            windowLabel: target.windowLabel,
            resetAt: target.resetAt,
            minRemaining: Number.isFinite(min) ? Math.max(0, Math.min(100, min)) : 100,
            provider: typeof target.provider === 'string' ? target.provider : '',
            updatedAt: typeof target.updatedAt === 'number' ? target.updatedAt : 0,
          }
        }
      }
      next.notified = Array.isArray(parsed.notified) ? parsed.notified.filter(item => typeof item === 'string').slice(-RESET_NOTIFIED_MAX) : []
      next.mode = ['off', 'low', 'all'].includes(parsed.mode) ? parsed.mode : 'all'
      next.lang = parsed.lang === 'zh' || parsed.lang === 'en' ? parsed.lang : null
      next.account = typeof parsed.account === 'string' && parsed.account.trim() ? parsed.account.trim() : null
      return next
    }

    function createResetMonitor(ctx) {
      const doc = typeof document !== 'undefined' ? document : null
      const nav = typeof navigator !== 'undefined' ? navigator : null
      let storage = null
      try { storage = typeof localStorage !== 'undefined' ? localStorage : null } catch { storage = null }
      let state = (() => {
        try {
          const raw = storage && typeof storage.getItem === 'function' ? storage.getItem(RESET_WATCH_KEY) : null
          return raw ? normalizeWatchState(JSON.parse(raw)) : emptyWatchState()
        } catch { return emptyWatchState() }
      })()
      const persist = () => {
        try { if (storage && typeof storage.setItem === 'function') storage.setItem(RESET_WATCH_KEY, JSON.stringify(state)) } catch { /* localStorage 不可用时仅保留内存状态 */ }
      }
      let disposed = false
      let timer = null
      let toastRoot = null
      const toastEntries = new Map()
      // 订阅最新已验证 payload：resolveDue 拿到真实新周期时，通知挂载中的同 provider 底栏组件立即同步，
      // 使「已刷新」提示与 pill 状态一致（监控器绝不触碰组件的 load 时序，只推送已验证数据）。
      const subscribers = new Set()
      const subscribe = fn => {
        if (typeof fn !== 'function') return () => {}
        subscribers.add(fn)
        return () => { subscribers.delete(fn) }
      }
      const notifySubscribers = payload => {
        for (const fn of [...subscribers]) {
          try { fn(payload) } catch { /* 单个订阅者异常不影响监控器 */ }
        }
      }

      const currentLang = () => state.lang === 'zh' || state.lang === 'en' ? state.lang : resolveLang(null, doc, nav)

      /**
       * 记录 / 更新已订阅窗口跟踪项；同步最近 mode（notifyOnReset）、lang 与脱敏账号标签。
       * - MISSING_CREDENTIALS：清空旧目标与账号（保留 mode / lang / notified）。
       * - 火山有效响应且脱敏账号标签变更：先清空旧账号目标再记录新账号窗口。
       * - 同一窗口 resetAt 向前滚动且旧周期未通知 / 未超 24h / 满足 mode 门槛：立即写入 notified，
       *   写入新周期目标并落盘后直接 presentDue（不再额外发 refresh=1 校验）。
       * - item.stale === true 的旧快照条目全部跳过，不污染跟踪状态。
       */
      const observe = payload => {
        if (!payload || typeof payload !== 'object') return
        let dirty = false
        const cfg = payload.config ?? {}
        if ((cfg.notifyOnReset === 'off' || cfg.notifyOnReset === 'low' || cfg.notifyOnReset === 'all') && state.mode !== cfg.notifyOnReset) {
          state.mode = cfg.notifyOnReset
          dirty = true
        }
        const lang = resolveLang(payload, doc, nav)
        if ((lang === 'zh' || lang === 'en') && state.lang !== lang) { state.lang = lang; dirty = true }
        // 清除 AK/SK：旧目标失效（保留 mode / lang / notified；重新配置后由新响应重建目标）
        if (payload.code === 'MISSING_CREDENTIALS') {
          if (Object.keys(state.targets).length > 0 || state.account !== null) { state.targets = {}; state.account = null; dirty = true }
          persist()
          return
        }
        if (payload.ok !== true || payload.route?.volcengine !== true) { if (dirty) persist(); return }
        const provider = typeof payload.route?.provider === 'string' ? payload.route.provider : ''
        // 账号隔离：仅保存 / 比对已脱敏的账号掩码标签（payload.account.label），绝不存 AK/SK
        const accountLabel = typeof payload.account?.label === 'string' && payload.account.label.trim() ? payload.account.label.trim() : null
        if (accountLabel) {
          if (state.account && state.account !== accountLabel) { state.targets = {}; dirty = true } // 切换了火山账号：清空旧账号目标
          if (state.account !== accountLabel) { state.account = accountLabel; dirty = true }
        }
        const now = Date.now()
        const mode = state.mode === 'off' || state.mode === 'low' || state.mode === 'all' ? state.mode : 'all'
        const plans = []
        if (Array.isArray(payload.items)) plans.push(...payload.items)
        if (cfg.showOtherPlans === true && Array.isArray(payload.otherPlans)) plans.push(...payload.otherPlans)
        const rolledOver = []
        for (const item of plans) {
          if (!item || item.error || item.subscribed === false || item.stale === true) continue
          for (const window of Array.isArray(item.windows) ? item.windows : []) {
            if (!window || !RESET_WATCH_WINDOWS.includes(window.label)) continue
            const newResetMs = typeof window.resetAt === 'string' ? Date.parse(window.resetAt) : NaN
            if (!Number.isFinite(newResetMs)) continue
            const remaining = remainingPercentOf(window)
            if (remaining == null) continue
            const key = `${item.product}:${window.label}`
            const old = state.targets[key]
            if (old && old.resetAt !== window.resetAt) {
              const oldResetMs = Date.parse(old.resetAt)
              if (Number.isFinite(oldResetMs) && newResetMs > oldResetMs) {
                // 周期向前滚动：旧周期此前未通知且仍新鲜、满足当前策略门槛 → 直接确认为已刷新
                const notifiedKey = `${item.product}:${window.label}:${old.resetAt}`
                const oldMin = Number(old.minRemaining)
                const qualifies = mode === 'low' ? oldMin <= 20 : mode === 'all' ? oldMin < 100 : false
                if (!state.notified.includes(notifiedKey) && now - oldResetMs <= RESET_STALE_MS && qualifies) {
                  state.notified.push(notifiedKey)
                  if (state.notified.length > RESET_NOTIFIED_MAX) state.notified = state.notified.slice(-RESET_NOTIFIED_MAX)
                  rolledOver.push({
                    key: notifiedKey,
                    label: typeof item.label === 'string' && item.label ? item.label : item.product,
                    windowLabel: window.label,
                    fresh: { remaining, resetAt: window.resetAt },
                  })
                  dirty = true
                }
              }
            }
            const samePeriod = Boolean(old) && old.resetAt === window.resetAt
            const oldMinValue = samePeriod && Number.isFinite(Number(old.minRemaining)) ? Number(old.minRemaining) : remaining
            state.targets[key] = {
              product: item.product,
              label: typeof item.label === 'string' && item.label ? item.label : item.product,
              windowLabel: window.label,
              resetAt: window.resetAt,
              minRemaining: samePeriod ? Math.min(oldMinValue, remaining) : remaining,
              provider,
              updatedAt: now,
            }
            dirty = true
          }
        }
        if (dirty) persist()
        if (rolledOver.length) presentDue(rolledOver)
      }

      const domNode = (tag, className, text) => {
        const node = doc.createElement(tag)
        if (className) node.setAttribute('class', className)
        if (text !== undefined && text !== null) node.textContent = text
        return node
      }
      const dismissToast = () => {
        if (toastRoot && toastRoot.parentNode) toastRoot.parentNode.removeChild(toastRoot)
        toastRoot = null
        toastEntries.clear()
      }
      const toastLineText = (entry, L) => {
        const win = L.windowLabels[entry.windowLabel] ?? entry.windowLabel
        return entry.refreshed && entry.remaining != null
          ? L.toastRefreshed(entry.label, win, fmtPercent(entry.remaining))
          : L.toastReached(entry.label, win)
      }
      /** 常驻应用内浮窗：同一根节点合并旧 / 新条目，不自动消失，仅手动关闭按钮（知道了 / ×）才移除。 */
      const renderToast = () => {
        if (disposed || !doc || !doc.body) return
        if (!toastEntries.size) { dismissToast(); return }
        ensureStyle()
        const L = I18N[currentLang()]
        if (!toastRoot || !toastRoot.parentNode) {
          toastRoot = domNode('div', 'arku-toast')
          toastRoot.setAttribute('role', 'status')
          toastRoot.setAttribute('aria-live', 'polite')
          // 焦点在浮窗内按 Escape 关闭（keydown 从内部按钮冒泡到根节点）
          toastRoot.addEventListener('keydown', event => { if (event?.key === 'Escape') { event.preventDefault?.(); dismissToast() } })
        }
        // 重建内容：只用 createElement + textContent（不写入 HTML 字符串）；沿用同一根节点避免多张浮窗重叠
        toastRoot.textContent = ''
        const icon = domNode('span', 'arku-toast-icon')
        icon.appendChild(createGaugeIconElement(doc))
        const body = domNode('div', 'arku-toast-body')
        body.appendChild(domNode('div', 'arku-toast-title', L.toastTitle))
        const list = domNode('div', 'arku-toast-list')
        for (const entry of toastEntries.values()) list.appendChild(domNode('div', 'arku-toast-line', toastLineText(entry, L)))
        body.appendChild(list)
        const dismissButton = domNode('button', 'arku-toast-dismiss', L.gotIt)
        dismissButton.setAttribute('type', 'button')
        dismissButton.addEventListener('click', dismissToast)
        body.appendChild(dismissButton)
        const closeButton = domNode('button', 'arku-toast-close', '×')
        closeButton.setAttribute('type', 'button')
        closeButton.setAttribute('aria-label', L.closeToast)
        closeButton.addEventListener('click', dismissToast)
        toastRoot.appendChild(icon)
        toastRoot.appendChild(body)
        toastRoot.appendChild(closeButton)
        if (!toastRoot.parentNode) doc.body.appendChild(toastRoot)
      }
      /** 后台系统通知补位：仅 hidden + 已 granted 时尝试；绝不主动 requestPermission，异常静默。 */
      const notifySystem = entries => {
        try {
          if (!doc || doc.hidden !== true) return
          if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
          const L = I18N[currentLang()]
          const body = entries.map(entry => toastLineText(entry, L)).join('\n')
          new Notification(L.toastTitle, { body, tag: 'arku-reset-watch' })
        } catch { /* 系统通知失败不影响应用内浮窗 */ }
      }
      const presentDue = resolved => {
        if (disposed) return
        const freshEntries = []
        for (const item of resolved) {
          const entry = { label: item.label, windowLabel: item.windowLabel, refreshed: Boolean(item.fresh), remaining: item.fresh ? item.fresh.remaining : null }
          toastEntries.set(item.key, entry)
          freshEntries.push(entry)
        }
        renderToast()
        notifySystem(freshEntries)
      }
      const validateProvider = async provider => {
        if (!provider) return null
        try {
          const response = await fetch('/api/ark-plan-usage?refresh=1&provider=' + encodeURIComponent(provider), { headers: { accept: 'application/json' }, cache: 'no-store' })
          return await response.json()
        } catch { return null }
      }
      const freshWindowsFrom = payload => {
        const map = new Map()
        if (!payload || payload.ok !== true || payload.route?.volcengine !== true) return map
        const plans = []
        if (Array.isArray(payload.items)) plans.push(...payload.items)
        if (Array.isArray(payload.otherPlans)) plans.push(...payload.otherPlans)
        for (const item of plans) {
          if (!item || item.error || item.subscribed === false || item.stale === true || !Array.isArray(item.windows)) continue
          for (const window of item.windows) {
            if (!window || !RESET_WATCH_WINDOWS.includes(window.label)) continue
            const remaining = remainingPercentOf(window)
            if (remaining == null) continue
            map.set(`${item.product}:${window.label}`, { remaining, resetAt: typeof window.resetAt === 'string' ? window.resetAt : null })
          }
        }
        return map
      }
      /** 到点一次性只读校验：同一 tick 每个 provider 至多 1 次独立后台 fetch（绝不触碰组件 state / loadSeqRef）。 */
      const resolveDue = async due => {
        const providers = [...new Set(due.map(target => typeof target.provider === 'string' ? target.provider : '').filter(Boolean))]
        const responses = new Map()
        await Promise.all(providers.map(async provider => { responses.set(provider, await validateProvider(provider)) }))
        for (const payload of responses.values()) { if (payload && payload.ok === true) observe(payload) }
        const resolved = due.map(target => {
          const payload = responses.get(target.provider) ?? null
          let fresh = payload ? (freshWindowsFrom(payload).get(`${target.product}:${target.windowLabel}`) ?? null) : null
          // 仅当返回的是真实新周期（resetAt 变化）或余量确有回升时才视为「已刷新」；否则降级为「已到重置时间」。
          // 有效的非 stale 响应已由上面的 observe(payload) 统一维护 state.targets，此处不再重复写入。
          if (fresh) {
            const advanced = typeof fresh.resetAt === 'string' && fresh.resetAt !== target.resetAt
            const gained = fresh.remaining > Number(target.minRemaining)
            if (!advanced && !gained) fresh = null
          }
          return { ...target, fresh }
        })
        // 校验拿到真实新周期 → 把最新 payload 推给挂载中的同 provider 底栏组件（红字 / 旧百分比即时退出）。
        const notifiedProviders = new Set()
        for (const target of resolved) {
          if (!target.fresh) continue
          const provider = typeof target.provider === 'string' ? target.provider : ''
          if (!provider || notifiedProviders.has(provider)) continue
          const payload = responses.get(provider)
          if (payload && payload.ok === true) { notifiedProviders.add(provider); notifySubscribers(payload) }
        }
        return resolved
      }
      const check = () => {
        if (disposed) return
        const now = Date.now()
        let changed = false
        const due = []
        for (const [key, target] of Object.entries(state.targets)) {
          const resetMs = Date.parse(target.resetAt)
          if (!Number.isFinite(resetMs)) { delete state.targets[key]; changed = true; continue }
          if (now - resetMs > RESET_STALE_MS) { delete state.targets[key]; changed = true; continue } // >24h 陈旧记录静默清理，不弹窗
          if (now < resetMs + RESET_GRACE_MS) continue
          const notifiedKey = `${target.product}:${target.windowLabel}:${target.resetAt}`
          if (state.notified.includes(notifiedKey)) continue
          const mode = state.mode === 'off' || state.mode === 'low' || state.mode === 'all' ? state.mode : 'all'
          if (mode === 'off') continue
          const minRemaining = Number(target.minRemaining)
          if (mode === 'low' && !(minRemaining <= 20)) continue
          if (mode === 'all' && !(minRemaining < 100)) continue
          // 命中后立即写入 notified 并落盘（上限 64 条），防并发 tick / 多窗口重复弹
          state.notified.push(notifiedKey)
          if (state.notified.length > RESET_NOTIFIED_MAX) state.notified = state.notified.slice(-RESET_NOTIFIED_MAX)
          changed = true
          due.push({ ...target, key: notifiedKey })
        }
        if (changed) persist()
        if (!due.length) return
        void resolveDue(due).then(presentDue).catch(() => {
          // 极端失败也优雅降级为「到重置时间」提示，不抛未捕获异常
          presentDue(due.map(target => ({ ...target, fresh: null })))
        })
      }
      const onVisibility = () => {
        if (disposed) return
        if (doc && doc.hidden === true) return
        check()
      }
      if (doc && typeof doc.addEventListener === 'function') doc.addEventListener('visibilitychange', onVisibility)
      if (typeof setInterval === 'function') timer = setInterval(check, 30000)
      const dispose = () => {
        if (disposed) return
        disposed = true
        try { clearInterval(timer) } catch { /* ignore */ }
        if (doc && typeof doc.removeEventListener === 'function') doc.removeEventListener('visibilitychange', onVisibility)
        dismissToast()
      }
      try { if (typeof ctx?.on === 'function') ctx.on('dispose', dispose) } catch { /* ignore */ }
      return { observe, check, subscribe, dispose }
    }

    function ArkUsageEntry(ctx, monitor) {
      /** ownerProps 注入的会话投影读取器；缺省时安全降级。 */
      return function ArkPlanUsageEntry(props) {
        const useProjection = typeof props?.useProjection === 'function' ? props.useProjection : null
        const selection = useProjection ? useProjection('modelSelection') : null
        // 会话级 token 用量投影（DSH token-meter 提供：uncachedInputTokens/outputTokens/cacheReadTokens/cacheWriteTokens）；
        // 宿主未暴露或无数据时为 undefined，下方视图归约静默不渲染。
        const tokenUsage = useProjection ? useProjection('tokenUsage') : null
        const providerId = selection?.next?.provider ?? selection?.lastUsed?.provider ?? ''

        const [state, setState] = useState({ payload: null, error: null })
        const [open, setOpen] = useState(false)
        const [settingsOpen, setSettingsOpen] = useState(false)
        const [testResult, setTestResult] = useState(null)
        const [busy, setBusy] = useState(false)
        const [refreshing, setRefreshing] = useState(false)
        const [notice, setNotice] = useState(null)
        const [accessKeyId, setAccessKeyId] = useState('')
        const [secretKey, setSecretKey] = useState('')
        const [pasteText, setPasteText] = useState('')
        const [, setTick] = useState(0)
        const lastRefreshRef = useRef(0)
        const loadSeqRef = useRef(0)
        const visibleRef = useRef(false)
        const stateRef = useRef(null)
        const refreshingRef = useRef(false)
        const autoDoneResetRef = useRef(null) // { resetAt, attempts }：跨点补刷记录，同一重置点最多 3 次
        const rootRef = useRef(null)
        const panelRef = useRef(null)
        const anchorName = '--arku-stat-' + String(useId()).replace(/[^\w-]/g, '')

        const load = useCallback(async refresh => {
          if (!providerId) return false // 路由未就绪：不发请求
          const params = new URLSearchParams()
          if (refresh) params.set('refresh', '1')
          if (providerId) params.set('provider', providerId)
          const seq = ++loadSeqRef.current
          try {
            const response = await fetch('/api/ark-plan-usage' + (params.size ? `?${params}` : ''), { headers: { accept: 'application/json' }, cache: 'no-store' })
            const payload = await response.json()
            if (seq !== loadSeqRef.current) return false
            monitor?.observe?.(payload) // 记录重置跟踪项 / 同步 mode 与 lang；非火山响应只同步 config
            setState({ payload, error: null })
            return payload?.ok !== false // 仅真正成功（含业务状态 ok）才算成功，用于手动刷新防抖
          } catch (error) {
            if (seq !== loadSeqRef.current) return false
            // 路由切换后报错：不得沿用旧路由的 payload（防止残留旧 pill）
            setState(previous => (previous.payload?.route?.provider === providerId
              ? { payload: previous.payload, error: error?.message ?? String(error) }
              : { payload: null, error: error?.message ?? String(error) }))
            return false
          }
        }, [providerId])

        useEffect(() => { load(false) }, [load])
        useEffect(() => {
          const timer = setInterval(() => { if (visibleRef.current && !document.hidden) load(false) }, 300000)
          const ticker = setInterval(() => {
            if (!visibleRef.current || document.hidden) return
            setTick(value => value + 1)
            // resetAt 跨过当前时间（+4s 时钟偏差容差）→ 自动补刷。
            // 火山侧周期滚动可能延迟数秒（或本次请求失败 / 返回旧快照）：同一重置点按 30s tick 最多自动
            // 重试 3 次（记录 { resetAt, attempts }）；一旦 resetAt 真正更新为新周期（crossed 消失或变化）
            // 即自动解除，避免「文案已显示已刷新但底栏残留旧红字 / 旧百分比」的锁死。
            const crossed = firstCrossedResetAt(stateRef.current?.payload)
            if (!crossed) autoDoneResetRef.current = null
            else if (!refreshingRef.current) {
              const same = autoDoneResetRef.current?.resetAt === crossed ? autoDoneResetRef.current : { resetAt: crossed, attempts: 0 }
              if (same.attempts < 3) {
                autoDoneResetRef.current = { resetAt: crossed, attempts: same.attempts + 1 }
                refreshingRef.current = true
                load(true).finally(() => { refreshingRef.current = false })
              }
            }
          }, 30000)
          return () => { clearInterval(timer); clearInterval(ticker) }
        }, [load])
        // 重置监控器后台校验拿到真实新周期时直接同步最新 payload（仅 provider 匹配生效）：
        // pill 立即退出红字 / 旧百分比，无需等待 5 分钟轮询；同时使仍在途的旧 load 失效。
        useEffect(() => {
          if (!monitor?.subscribe) return undefined
          return monitor.subscribe(synced => {
            if (!synced || synced.route?.provider !== providerId) return
            loadSeqRef.current += 1
            setState({ payload: synced, error: null })
          })
        }, [providerId])
        useEffect(() => { ensureStyle() }, [])

        useEffect(() => {
          const onVisibility = () => {
            if (document.hidden) return // 后台：轮询与 tick 由 interval 内的 hidden 检查暂停
            setTick(value => value + 1) // 切回前台：立即刷新倒计时
            // 走 load(false)：不绕过缓存，由 Host 按用户配置的 cacheSeconds 决定命中缓存或重新拉取
            if (visibleRef.current && !refreshingRef.current) {
              refreshingRef.current = true
              load(false).finally(() => { refreshingRef.current = false })
            }
          }
          document.addEventListener('visibilitychange', onVisibility)
          return () => document.removeEventListener('visibilitychange', onVisibility)
        }, [load])

        useEffect(() => {
          if (!open) return
          const onKeyDown = event => { if (event.key === 'Escape') setOpen(false) }
          const onOutside = event => {
            if (rootRef.current?.contains(event.target) === true) return
            if (panelRef.current?.contains(event.target) === true) return
            setOpen(false)
          }
          document.addEventListener('keydown', onKeyDown)
          document.addEventListener('pointerdown', onOutside, true)
          return () => {
            document.removeEventListener('keydown', onKeyDown)
            document.removeEventListener('pointerdown', onOutside, true)
          }
        }, [open])

        const payload = state.payload
        const route = payload?.route
        stateRef.current = state
        const lang = resolveLang(payload, typeof document !== 'undefined' ? document : null, typeof navigator !== 'undefined' ? navigator : null)
        const L = I18N[lang]
        // 路由切换防残留：payload 的 provider 与当前 providerId 不一致视为过渡态；providerId 为空时不渲染
        const staleRoute = route?.provider !== providerId
        const isVolc = Boolean(providerId) && !staleRoute && route?.volcengine === true
        visibleRef.current = isVolc
        if (!isVolc) return null // 固定行为：只在火山模型显示，不提供常驻选项

        const { missing, balance, tone, summaryText, pillSegments, dailyDot, subscribedItems, failedItems } = reduceL1({ state, providerId, L, now: Date.now() })

        const saveKeys = async () => {
          setBusy(true); setNotice(null)
          try {
            const { service: remote } = resolveCredentialService(ctx)
            if (!remote?.set) throw new Error(L.credUnavailable)
            const refs = payload?.refs?.default ?? DEFAULT_REFS
            const id = accessKeyId.trim()
            const sk = secretKey.trim()
            const pasted = pasteText.trim()
            const parsedPair = pasted ? parsePairText(pasted) : null
            const finalId = parsedPair?.accessKeyId ?? id
            const finalSk = parsedPair?.secretKey ?? sk
            // 保存前拦截：最终 AccessKey ID（输入框或粘贴拆出的 accessKeyId）以 ark- 开头（忽略大小写）→ 阻止保存、不调用 remote.set。
            // 单独的粘贴框原文为 ark-… 且没有可用成对值时同样给出该提示（而不是「请至少填写一项」）。
            if (looksLikeInferenceKey(finalId) || (!finalId && !finalSk && looksLikeInferenceKey(pasted))) { setNotice(L.arkKeyBlocked); return }
            if (!finalId && !finalSk) { setNotice(L.needOne); return }
            if (finalId) await remote.set(refs.accessKeyId, finalId)
            if (finalSk) await remote.set(refs.accessKeySecret, finalSk)
            setAccessKeyId(''); setSecretKey(''); setPasteText('')
            setNotice(L.savedNotice)
            await load(true)
            setSettingsOpen(false)
            setNotice(null)
          } catch (error) {
            setNotice(L.saveFailed(error?.message ?? error))
          } finally {
            setBusy(false)
          }
        }

        const clearKeys = async () => {
          setBusy(true); setNotice(null)
          try {
            const { service: remote } = resolveCredentialService(ctx)
            if (!remote?.unset) throw new Error(L.credUnavailable)
            const refs = payload?.refs?.default ?? DEFAULT_REFS
            await remote.unset(refs.accessKeyId)
            await remote.unset(refs.accessKeySecret)
            setAccessKeyId(''); setSecretKey('')
            setNotice(L.clearedNotice)
            await load(true)
            setNotice(null)
          } catch (error) {
            setNotice(L.clearFailed(error?.message ?? error))
          } finally {
            setBusy(false)
          }
        }

        const runTest = async () => {
          setBusy(true); setNotice(null)
          try {
            const response = await fetch('/api/ark-plan-usage/test', { headers: { accept: 'application/json' }, cache: 'no-store' })
            setTestResult(await response.json())
          } catch (error) {
            setTestResult({ ok: false, code: 'ERROR', message: error?.message ?? String(error) })
          } finally {
            setBusy(false)
          }
        }

        /** 复制脱敏诊断包：剪贴板不可用 / 被拒绝时优雅降级为 notice 提示，不抛未捕获异常。 */
        const copyDiagnostics = async () => {
          try {
            const { source: credService } = resolveCredentialService(ctx)
            const text = buildDiagnosticsText({ payload, state, testResult, lang, credService })
            const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : null
            if (!clipboard || typeof clipboard.writeText !== 'function') throw new Error('clipboard unavailable')
            await clipboard.writeText(text)
            setNotice(L.diagnosticsCopied)
          } catch {
            setNotice(L.diagnosticsCopyFailed)
          }
        }

        const refreshWithDebounce = () => {
          if (refreshing || refreshingRef.current) return
          const now = Date.now()
          if (now - lastRefreshRef.current < 15000) { setNotice(L.tooFast); return }
          setNotice(null)
          refreshingRef.current = true
          setRefreshing(true)
          // 仅在本次 load(true) 成功返回（未进 catch 且 payload.ok !== false）后写入防抖时间；失败允许立即重试
          load(true).then(ok => { if (ok) lastRefreshRef.current = Date.now() }).finally(() => { refreshingRef.current = false; setRefreshing(false) })
        }

        const settings = settingsOpen || missing ? h('div', { className: 'arku-setup' },
          h('p', { className: 'arku-note' }, L.settingsNote),
          h('label', { className: 'arku-field' },
            h('span', { className: 'arku-field-label' }, L.pasteLabel),
            h('input', {
              className: 'arku-input', value: pasteText,
              onPaste: event => {
                const pair = parsePairText(event.clipboardData?.getData('text'))
                if (!pair) return // 不成对时交给默认粘贴，用户可手动整理
                event.preventDefault()
                setAccessKeyId(pair.accessKeyId)
                setSecretKey(pair.secretKey)
                setPasteText('')
                setNotice(L.identified)
              },
              onChange: event => {
                const text = event.target.value
                const pair = parsePairText(text)
                if (pair) {
                  // 与 onPaste 一致：识别出成对 AK/SK 后立即清空粘贴框，避免明文 Secret 残留
                  setAccessKeyId(pair.accessKeyId)
                  setSecretKey(pair.secretKey)
                  setPasteText('')
                  setNotice(L.identified)
                  return
                }
                setPasteText(text)
              },
              placeholder: L.pastePlaceholder, autoComplete: 'off', spellCheck: false,
              onKeyDown: event => { if (event.key === 'Enter' && !busy) saveKeys() },
            }),
          ),
          h('label', { className: 'arku-field' },
            h('span', { className: 'arku-field-label' }, 'AccessKey ID'),
            h('input', { className: 'arku-input', value: accessKeyId, onChange: event => setAccessKeyId(event.target.value), onKeyDown: event => { if (event.key === 'Enter' && !busy) saveKeys() }, placeholder: (payload?.refs?.default ?? DEFAULT_REFS).accessKeyId, autoComplete: 'off', spellCheck: false }),
          ),
          h('label', { className: 'arku-field' },
            h('span', { className: 'arku-field-label' }, 'Secret Access Key'),
            h('input', { className: 'arku-input', type: 'password', value: secretKey, onChange: event => setSecretKey(event.target.value), onKeyDown: event => { if (event.key === 'Enter' && !busy) saveKeys() }, placeholder: (payload?.refs?.default ?? DEFAULT_REFS).accessKeySecret, autoComplete: 'new-password' }),
          ),
          h('div', { className: 'arku-form-actions' },
            h('button', { type: 'button', className: 'arku-button arku-button--primary', disabled: busy, onClick: saveKeys }, busy ? L.saving : L.save),
            h('button', { type: 'button', className: 'arku-button', disabled: busy, onClick: runTest }, L.test),
            h('button', { type: 'button', className: 'arku-button', onClick: copyDiagnostics }, L.copyDiagnostics),
            !missing ? h('button', { type: 'button', className: 'arku-button', disabled: busy, onClick: clearKeys }, L.clear) : null,
          ),
          h('p', { className: 'arku-hint' }, pasteText || accessKeyId || secretKey ? L.hintUnsaved : L.hintSaved),
          testResult ? h('div', { className: 'arku-test' },
            testResult.message ? h('p', { className: 'arku-error' }, testMessage(testResult, L)) : null,
            testResult.account ? h('div', { className: 'arku-test-row' }, h('span', { className: 'arku-muted' }, L.account), h('span', null, `${testResult.account}${L.sourceSuffix(testResult.source)}`)) : null,
            testResult.ark ? h('div', { className: 'arku-test-row' }, h('span', { className: 'arku-muted' }, L.arkPermission), h('span', { className: testResult.ark.ok ? 'arku-test-ok' : 'arku-test-bad' }, testDetail(testResult.ark, 'ark', L))) : null,
            testResult.billing ? h('div', { className: 'arku-test-row' }, h('span', { className: 'arku-muted' }, L.billingPermission), h('span', { className: testResult.billing.ok ? 'arku-test-ok' : 'arku-test-bad' }, testDetail(testResult.billing, 'billing', L))) : null,
          ) : null,
          h('details', { className: 'arku-details-toggle' },
            h('summary', null, L.iamSummary),
            h('div', null,
              h('p', { className: 'arku-hint' }, L.iamHint),
              h('p', { className: 'arku-console-row' }, consoleLink('iam', L.iamConsole, 'iam-console')),
            ),
          ),
        ) : null

        const body = []
        if (state.error) body.push(h('p', { className: 'arku-error', key: 'fetch-error' }, L.requestFailed(state.error)))
        if (missing) body.push(h('p', { className: 'arku-note', key: 'missing' }, L.missingNote))
        else if (payload?.ok === false) body.push(h('p', { className: 'arku-error', key: 'payload-error' }, localizedError(payload, L) || L.requestFailedShort))
        else if (payload?.ok) {
          // 区块 1：Plan 周期与配速（Coding 未订阅已由宿主自动回落 Agent Plan；均未订阅则不显示额度区块）
          for (const item of subscribedItems) body.push(PlanSection(item, Date.now(), L))
          for (const item of failedItems) {
            body.push(h('div', { className: 'arku-section', key: item.product + '-error' },
              h('div', { className: 'arku-title' }, h('span', { className: 'arku-title-label' }, h(GaugeIcon), h('span', null, item.label))),
              h('div', { className: 'arku-rule', 'aria-hidden': true }),
              h('p', { className: 'arku-error' }, localizedError(item.error, L)),
              item.error?.code === 'CREDENTIAL' ? h('p', { className: 'arku-console-row' }, consoleLink('iam', L.iamConsole, 'iam-console')) : null,
            ))
          }
          // 区块 1b：备选套餐余量（仅浮层、默认折叠；L1 常驻条只读 payload.items，绝不受 otherPlans 影响）
          const otherPlans = Array.isArray(payload.otherPlans) ? payload.otherPlans : []
          if (otherPlans.length) body.push(OtherPlansSection(otherPlans, Date.now(), L))
          // 区块 2：余额
          if (payload.balance !== undefined) body.push(BalanceSection(payload.balance, L))
          // 区块 3：会话级 token / 缓存（仅浮层展开时渲染；宿主无 tokenUsage 投影或无数据时静默跳过）
          const sessionView = sessionUsageView(tokenUsage)
          const sessionLine = sessionView ? sessionUsageLine(tokenUsage, L) : null
          if (sessionLine) {
            const hint = sessionView.lowCacheHit ? ` · ${L.cacheHitLow}` : ''
            const main = hint && sessionLine.endsWith(hint) ? sessionLine.slice(0, -hint.length) : sessionLine
            body.push(h('p', { className: 'arku-session', key: 'session', title: sessionUsageTitle(sessionView, L) },
              main,
              hint ? h('span', { className: 'arku-warn', key: 'low-cache' }, hint) : null,
            ))
          }
        }

        const panel = open ? createPortal(
          h('div', {
            ref: panelRef,
            // 内容由「设置展开」的高面板缩回时，让浏览器重新做一次锚点定位（否则 position-try fallback 的贴顶位置会被沿用）。
            key: settingsOpen ? 'arku-panel-settings' : 'arku-panel',
            className: 'arku-panel',
            role: 'dialog',
            'aria-label': L.app,
            style: { positionAnchor: anchorName },
          },
            h('div', { className: 'arku-title' },
              h('span', { className: 'arku-title-label' }, h(GaugeIcon), h('span', null, L.app)),
              h('span', { className: 'arku-title-value' }, payload?.fetchedAt ? L.updated(fmtClock(payload.fetchedAt)) : ''),
            ),
            h('div', { className: 'arku-rule', 'aria-hidden': true }),
            body,
            settings,
            notice ? h('p', { className: 'arku-notice', 'aria-live': 'polite' }, notice) : null,
            h('div', { className: 'arku-footer' },
              h('span', { className: 'arku-footer-note' }, L.accountFooter(payload?.account?.label ?? L.notSet)),
              h('span', { className: 'arku-actions' },
                h('button', { type: 'button', className: 'arku-link', disabled: refreshing || busy, onClick: refreshWithDebounce }, refreshing ? L.refreshing : L.refresh),
                h('button', { type: 'button', className: 'arku-link', onClick: () => { setSettingsOpen(value => !value); setNotice(null) } }, settingsOpen ? L.hideSettings : L.settings),
              ),
            ),
          ),
          document.body,
        ) : null

        return h('span', { ref: rootRef, style: { anchorName }, className: 'arku-anchor', 'data-arku-stat': 'usage' },
          h('button', {
            type: 'button',
            className: `arku-pill${tone ? ` arku-pill--${tone}` : ''}`,
            'aria-haspopup': 'dialog',
            'aria-expanded': open,
            'aria-label': summaryText,
            title: summaryText,
            onClick: () => { setOpen(value => !value) },
          },
            h(GaugeIcon),
            h('span', { className: 'arku-label' },
              pillSegments
                ? pillSegments.flatMap((segment, index) => [
                  index > 0 ? h('span', { key: `sep-${index}`, className: 'arku-sep', 'aria-hidden': true }, '·') : null,
                  h('span', { key: `seg-${index}`, className: segment.className ?? undefined }, segment.text),
                ])
                : summaryText,
            ),
            dailyDot ? h('span', { className: 'arku-dot', 'aria-label': L.dailyDotAria }) : null,
          ),
          panel,
        )
      }
    }

    return {
      // 关联子服务 remote.credentials 不放进 inject（0.3.x 点号键与 0.4+ 冒号键不可互通）；
      // 保存 / 清除时经 resolveCredentialService 同时探测两代键名；都缺失时给出双语 notice。
      inject: ['slots', 'remote'],
      apply(ctx) {
        // 插件级单例：先于 slot 注册启动；独立于组件挂载与 isVolc，等待刷新期间仅本地时钟比对
        const monitor = createResetMonitor(ctx)
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register(
          { name: 'conversation.composer.dock', id: 'ark-plan-usage', order: 10, label: '火山方舟助手' },
          ArkUsageEntry(ctx, monitor),
        ))
      },
    }
  },
})
