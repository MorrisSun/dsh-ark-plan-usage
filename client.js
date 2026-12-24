// 火山方舟助手 — Client half。与 DSH 原生统计 pill 同款交互：无边框 pill + 触发点上方锚定浮层（portal 到 body）。
// 样式只用 DSH 主题变量（自动适配明/暗主题），数字统一 tabular-nums。
window.__ModuleLoader__.load({
  id: 'dsh-ark-plan-usage',
  factory(require) {
    const React = require('react')
    const { createPortal } = require('react-dom')
    const h = React.createElement
    const { useCallback, useEffect, useId, useRef, useState } = React

    const WINDOW_LABELS = { '5h': '5h', daily: '今日', weekly: '近1周', monthly: '近1月', session: '5h' }
    const WINDOW_ORDER = { '5h': 0, weekly: 1, monthly: 2 }
    const DEFAULT_REFS = { accessKeyId: 'ARK_ACCESS_KEY_ID', accessKeySecret: 'ARK_ACCESS_KEY_SECRET' }
    const CURRENCY_SYMBOLS = { CNY: '¥', USD: '$', EUR: '€', GBP: '£', JPY: 'JP¥', KRW: '₩', HKD: 'HK$', TWD: 'NT$', SGD: 'S$', CAD: 'C$', AUD: 'A$' }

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

    const remainingOf = percent => percent == null ? null : Math.max(0, Math.min(100, 100 - percent))
    const fmtPercent = percent => percent == null ? '—' : `${Math.round(percent * 10) / 10}%`
    const fmtNumber = value => value == null ? '—' : Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format(value)
    const money = (value, currency) => {
      const n = Number(value)
      if (!Number.isFinite(n)) return String(value)
      const amount = n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      const code = String(currency ?? '').trim()
      const symbol = CURRENCY_SYMBOLS[code.toUpperCase()]
      return symbol ? symbol + amount : code ? `${code} ${amount}` : amount
    }
    /** 紧凑倒计时：2h15m / 3d4h / 已过期。 */
    const fmtDuration = ms => {
      if (ms == null || !Number.isFinite(ms)) return null
      if (ms <= 0) return '已刷新'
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

    /** 14px 线性仪表图标（currentColor），与原生 ActivityPill 的 gauge-outline 同一图形。 */
    function GaugeIcon() {
      return h('svg', { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M3.4041 13.096C2.49514 12.187 1.87614 11.0288 1.62537 9.76798C1.37459 8.50716 1.50331 7.20028 1.99525 6.01261C2.48719 4.82494 3.32025 3.80981 4.3891 3.09557C5.45795 2.38134 6.71458 2.00008 8.0001 2C9.28563 2.00008 10.5423 2.38134 11.6111 3.09557C12.68 3.80981 13.513 4.82494 14.005 6.01261C14.4969 7.20028 14.6256 8.50716 14.3748 9.76798C14.1241 11.0288 13.5051 12.187 12.5961 13.096', stroke: 'currentColor', strokeWidth: 1, vectorEffect: 'non-scaling-stroke' }),
        h('path', { d: 'M8 8.49994L11.6114 4.88855', stroke: 'currentColor', strokeWidth: 1, vectorEffect: 'non-scaling-stroke' }),
        h('path', { d: 'M8 9.75C8.69036 9.75 9.25 9.19036 9.25 8.5C9.25 7.80964 8.69036 7.25 8 7.25C7.30964 7.25 6.75 7.80964 6.75 8.5C6.75 9.19036 7.30964 9.75 8 9.75Z', fill: 'currentColor' }),
      )
    }
    function CoinIcon() {
      return h('svg', { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', 'aria-hidden': true },
        h('circle', { cx: 8, cy: 8, r: 5.4, stroke: 'currentColor', strokeWidth: 1.4 }),
        h('path', { d: 'M5.6 6.6h4.8M5.6 9.4h4.8M8 4.9v1.7M8 9.4v1.7', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round' }),
      )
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
.arku-bars { display: flex; flex-direction: column; gap: 8px; margin-top: 2px; }
.arku-bar-row { display: grid; grid-template-columns: 40px minmax(60px, 150px) 1fr; align-items: center; gap: 10px; }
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
    function barRow(window, label, nowMs) {
      const pace = window.pace ?? {}
      const remaining = pace.remainingPercent ?? remainingOf(window.percent)
      const usedPercent = remaining == null ? null : 100 - remaining
      const tone = pace.depleted || usedPercent >= 100 ? 'error' : pace.exhaustsBeforeReset || usedPercent >= 85 ? 'warn' : ''
      const resetMs = resetInMsNow(window, nowMs)
      // resetAt 跨过当前时间后短暂展示「已刷新」（fmtDuration 的 ms<=0 分支），等待自动补刷
      const resetLabel = resetMs == null ? null
        : resetMs > 0 ? `${fmtDuration(resetMs)} 后重置${window.resetAt ? ` · ${fmtDateTime(window.resetAt)}` : ''}`
        : '已刷新'
      const value = window.used != null && window.total != null
        ? `剩 ${fmtNumber(window.total - window.used)} / ${fmtNumber(window.total)} AFP`
        : `已用 ${fmtPercent(window.percent)}${remaining != null ? ` · 剩 ${fmtPercent(remaining)}` : ''}`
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

    function PlanSection(item, now) {
      const windows = (Array.isArray(item.windows) ? item.windows : []).filter(w => w.label !== 'daily')
        .slice().sort((a, b) => (WINDOW_ORDER[a.label] ?? 9) - (WINDOW_ORDER[b.label] ?? 9))
      const monthly = windows.find(w => w.label === 'monthly') ?? windows[0]
      const remaining = monthly ? (monthly.pace?.remainingPercent ?? remainingOf(monthly.percent)) : null
      const heading = item.tier ? `${item.label} · ${titleCase(item.tier)}` : item.label
      const exhaustedDaily = item.daily && item.daily.quota != null && item.daily.quota > 0 && (item.daily.used ?? 0) >= item.daily.quota
      const dailyResetMs = item.daily?.resetAt ? Date.parse(item.daily.resetAt) - now : null
      const dailyLabel = item.daily && item.daily.quota > 0
        ? `日限额剩 ${fmtNumber(Math.max(0, item.daily.quota - (item.daily.used ?? 0)))} / ${fmtNumber(item.daily.quota)}${dailyResetMs != null && dailyResetMs > 0 ? ` · ${fmtDuration(dailyResetMs)} 后重置` : ''}`
        : null
      const paceWarnings = windows
        .filter(w => w.pace?.exhaustsBeforeReset === true && w.pace?.depleted !== true && (w.pace?.etaMs ?? 0) > 0)
        .map(w => `${WINDOW_LABELS[w.label] ?? w.label}按当前配速 ${fmtDuration(w.pace.etaMs)} 后耗尽，早于重置`)
      return h('div', { className: 'arku-section', key: item.product },
        h('div', { className: 'arku-title' },
          h('span', { className: 'arku-title-label' }, h(GaugeIcon), h('span', null, heading, exhaustedDaily ? h('span', { className: 'arku-warn' }, ' · 日限额已用尽') : null)),
          h('span', { className: 'arku-title-value' }, remaining != null && monthly ? `${WINDOW_LABELS[monthly.label] ?? monthly.label}余 ${Math.round(remaining)}%` : ''),
        ),
        h('div', { className: 'arku-rule', 'aria-hidden': true }),
        windows.length
          ? h('div', { className: 'arku-bars' }, windows.map(window => barRow(window, WINDOW_LABELS[window.label] ?? window.label, now)))
          : h('p', { className: 'arku-empty' }, '没有返回额度窗口'),
        dailyLabel ? h('p', { className: 'arku-note', style: { marginTop: 6 }, key: 'daily' }, dailyLabel) : null,
        item.fallbackFor ? h('p', { className: 'arku-note', style: { marginTop: 6 } }, '未订阅 Coding Plan，显示 Agent Plan 额度') : null,
        item.stale ? h('p', { className: 'arku-note', style: { marginTop: 6 } }, `更新失败，显示 ${fmtDateTime(item.staleFrom)} 的快照`) : null,
        paceWarnings.map((text, index) => h('p', { className: 'arku-pace', key: index }, text)),
      )
    }

    function BalanceSection(balance) {
      if (!balance) return null
      if (balance.error?.code === 'missing-billing-permission') {
        return h('div', { className: 'arku-section' },
          h('div', { className: 'arku-title' }, h('span', { className: 'arku-title-label' }, h(CoinIcon), h('span', null, '账户余额'))),
          h('div', { className: 'arku-rule', 'aria-hidden': true }),
          h('p', { className: 'arku-note' }, h('span', { className: 'arku-muted' }, '缺少账单只读权限（BillingReadOnlyAccess）')),
        )
      }
      if (balance.error && balance.stale !== true) {
        return h('div', { className: 'arku-section' },
          h('div', { className: 'arku-title' }, h('span', { className: 'arku-title-label' }, h(CoinIcon), h('span', null, '账户余额'))),
          h('div', { className: 'arku-rule', 'aria-hidden': true }),
          h('p', { className: 'arku-error' }, balance.error.message),
        )
      }
      const rows = []
      if (balance.cashBalance != null) rows.push(['现金余额', money(balance.cashBalance, balance.currency)])
      if (balance.freezeAmount != null) rows.push(['冻结金额', money(balance.freezeAmount, balance.currency)])
      if (balance.arrearsBalance != null) rows.push(['欠费金额', money(balance.arrearsBalance, balance.currency)])
      if (balance.creditLimit != null) rows.push(['信控额度', money(balance.creditLimit, balance.currency)])
      return h('div', { className: 'arku-section' },
        h('div', { className: 'arku-title' },
          h('span', { className: 'arku-title-label' }, h(CoinIcon), h('span', null, '账户余额')),
          h('span', { className: 'arku-title-value' }, balance.availableBalance != null ? `可用 ${money(balance.availableBalance, balance.currency)}` : ''),
        ),
        h('div', { className: 'arku-rule', 'aria-hidden': true }),
        rows.length
          ? h('dl', { className: 'arku-details' }, rows.map(([label, value]) => h(React.Fragment, { key: label }, h('dt', null, label), h('dd', null, value))))
          : h('p', { className: 'arku-empty' }, '未返回余额明细'),
        balance.stale ? h('p', { className: 'arku-note', style: { marginTop: 6 } }, `更新失败，显示 ${fmtDateTime(balance.staleFrom)} 的快照`) : null,
      )
    }

    function ArkUsageEntry(ctx) {
      /** ownerProps 注入的会话投影读取器；缺省时安全降级。 */
      return function ArkPlanUsageEntry(props) {
        const useProjection = typeof props?.useProjection === 'function' ? props.useProjection : null
        const selection = useProjection ? useProjection('modelSelection') : null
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
        const lastFetchedRef = useRef(0)
        const refreshingRef = useRef(false)
        const autoDoneResetRef = useRef(null)
        const rootRef = useRef(null)
        const panelRef = useRef(null)
        const anchorName = '--arku-stat-' + String(useId()).replace(/[^\w-]/g, '')

        const load = useCallback(async refresh => {
          if (!providerId) return // 路由未就绪：不发请求
          const params = new URLSearchParams()
          if (refresh) params.set('refresh', '1')
          if (providerId) params.set('provider', providerId)
          const seq = ++loadSeqRef.current
          try {
            const response = await fetch('/api/ark-plan-usage' + (params.size ? `?${params}` : ''), { headers: { accept: 'application/json' }, cache: 'no-store' })
            const payload = await response.json()
            if (seq !== loadSeqRef.current) return
            lastFetchedRef.current = Date.now()
            setState({ payload, error: null })
          } catch (error) {
            if (seq !== loadSeqRef.current) return
            // 路由切换后报错：不得沿用旧路由的 payload（防止残留旧 pill）
            setState(previous => (previous.payload?.route?.provider === providerId
              ? { payload: previous.payload, error: error?.message ?? String(error) }
              : { payload: null, error: error?.message ?? String(error) }))
          }
        }, [providerId])

        useEffect(() => { load(false) }, [load])
        useEffect(() => {
          const timer = setInterval(() => { if (visibleRef.current && !document.hidden) load(false) }, 300000)
          const ticker = setInterval(() => {
            if (!visibleRef.current || document.hidden) return
            setTick(value => value + 1)
            // resetAt 跨过当前时间（+4s 时钟偏差容差）→ 自动补刷一次；同一重置点只触发一次
            const crossed = firstCrossedResetAt(stateRef.current?.payload)
            if (crossed && !refreshingRef.current && autoDoneResetRef.current !== crossed) {
              autoDoneResetRef.current = crossed
              refreshingRef.current = true
              load(true).finally(() => { refreshingRef.current = false })
            }
          }, 30000)
          return () => { clearInterval(timer); clearInterval(ticker) }
        }, [load])
        useEffect(() => { ensureStyle() }, [])

        useEffect(() => {
          const onVisibility = () => {
            if (document.hidden) return // 后台：轮询与 tick 由 interval 内的 hidden 检查暂停
            setTick(value => value + 1) // 切回前台：立即刷新倒计时
            // 距上次成功拉取超过 60s（宿主默认 cacheSeconds）→ 补刷一次
            if (visibleRef.current && !refreshingRef.current && Date.now() - lastFetchedRef.current > 60000) {
              refreshingRef.current = true
              load(true).finally(() => { refreshingRef.current = false })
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
        // 路由切换防残留：payload 的 provider 与当前 providerId 不一致视为过渡态；providerId 为空时不渲染
        const staleRoute = route?.provider !== providerId
        const isVolc = Boolean(providerId) && !staleRoute && route?.volcengine === true
        visibleRef.current = isVolc
        if (!isVolc) return null // 固定行为：只在火山模型显示，不提供常驻选项

        const saveKeys = async () => {
          setBusy(true); setNotice(null)
          try {
            const remote = ctx.remote?.credentials
            if (!remote?.set) throw new Error('凭据服务不可用（remote.credentials 未挂载）')
            const refs = payload?.refs?.default ?? DEFAULT_REFS
            const id = accessKeyId.trim()
            const sk = secretKey.trim()
            const pasted = pasteText.trim()
            const parsedPair = pasted ? parsePairText(pasted) : null
            const finalId = parsedPair?.accessKeyId ?? id
            const finalSk = parsedPair?.secretKey ?? sk
            if (!finalId && !finalSk) { setNotice('请至少填写一项'); return }
            if (finalId) await remote.set(refs.accessKeyId, finalId)
            if (finalSk) await remote.set(refs.accessKeySecret, finalSk)
            setAccessKeyId(''); setSecretKey(''); setPasteText('')
            setNotice('已保存，正在刷新…')
            await load(true)
            setSettingsOpen(false)
            setNotice(null)
          } catch (error) {
            setNotice(`保存失败：${error?.message ?? error}`)
          } finally {
            setBusy(false)
          }
        }

        const clearKeys = async () => {
          setBusy(true); setNotice(null)
          try {
            const remote = ctx.remote?.credentials
            if (!remote?.unset) throw new Error('凭据服务不可用（remote.credentials 未挂载）')
            const refs = payload?.refs?.default ?? DEFAULT_REFS
            await remote.unset(refs.accessKeyId)
            await remote.unset(refs.accessKeySecret)
            setAccessKeyId(''); setSecretKey('')
            setNotice('已清除，正在刷新…')
            await load(true)
            setNotice(null)
          } catch (error) {
            setNotice(`清除失败：${error?.message ?? error}`)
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
            setTestResult({ ok: false, message: error?.message ?? String(error) })
          } finally {
            setBusy(false)
          }
        }

        const refreshWithDebounce = () => {
          if (refreshing || refreshingRef.current) return
          const now = Date.now()
          if (now - lastRefreshRef.current < 15000) { setNotice('刷新太快，请 15 秒后再试'); return }
          lastRefreshRef.current = now
          setNotice(null)
          refreshingRef.current = true
          setRefreshing(true)
          load(true).finally(() => { refreshingRef.current = false; setRefreshing(false) })
        }

        // --- L1 常驻条：只放最核心的 2-3 个信号 ---
        const missing = payload?.code === 'MISSING_CREDENTIALS'
        const items = Array.isArray(payload?.items) ? payload.items : []
        const tightest = tightestWindow(items, Date.now())
        const balance = payload?.balance
        const authInvalid = items.some(item => item.error?.code === 'CREDENTIAL')
          || balance?.error?.code === 'invalid-credential' // 余额链路的凭证失效同样触发鉴权失效提示
        const planParts = []
        if (tightest) {
          const label = WINDOW_LABELS[tightest.window.label] ?? tightest.window.label
          const remaining = tightest.window.pace?.remainingPercent ?? remainingOf(tightest.window.percent)
          if (remaining != null) planParts.push(`${label}剩 ${Math.round(remaining)}%`)
          const resetMs = resetInMsNow(tightest.window, Date.now())
          if (resetMs != null) planParts.push(resetMs > 0 ? `${fmtDuration(resetMs)}重置` : '已刷新')
        }
        const balanceText = balance && balance.availableBalance != null && (balance.stale === true || !balance.error)
          ? `余额 ${money(balance.availableBalance, balance.currency)}`
          : balance?.error?.code === 'missing-billing-permission' ? '余额·缺账单权限' : null
        const l1Segments = []
        const tag = route?.tag
        if (tag) l1Segments.push({ text: `[${tag}]`, className: 'arku-tag' })
        if (planParts.length) l1Segments.push({ text: planParts.join(' ') })
        if (balanceText) l1Segments.push({ text: balanceText })
        let summaryText = '火山方舟助手 · 加载中…'
        let tone = ''
        if (state.error) { summaryText = '火山方舟助手 · 请求失败'; tone = 'error' }
        else if (missing) summaryText = '火山方舟助手 · 未配置 AK/SK'
        else if (payload?.ok === false) { summaryText = '火山方舟助手 · 请求失败'; tone = 'error' }
        else if (authInvalid) { summaryText = '火山方舟助手 · 鉴权失效'; tone = 'error' }
        else if (tightest?.window.pace?.depleted) { summaryText = '火山方舟助手 · 窗口额度已耗尽'; tone = 'error' }
        else if (l1Segments.length > (tag ? 1 : 0)) summaryText = l1Segments.filter(s => !s.className).map(s => s.text).join(' · ')
        else if (payload?.fetchedAt) summaryText = '火山方舟助手 · 暂无数据'
        if (tightest?.window.pace?.exhaustsBeforeReset && tone !== 'error') tone = 'warn'
        // 余额语义：欠费或可用 ≤0 → 红；可用低于 lowBalanceWarn 阈值 → 黄（仅在非 error 态生效）
        const lowBalanceWarn = Number(payload?.config?.lowBalanceWarn ?? 0)
        const availNum = balance && balance.availableBalance != null ? Number(balance.availableBalance) : NaN
        const hasArrears = balance ? Number(balance.arrearsBalance) > 0 : false
        if (Number.isFinite(availNum) && (availNum <= 0 || hasArrears)) tone = 'error'
        else if (Number.isFinite(availNum) && lowBalanceWarn > 0 && availNum < lowBalanceWarn && tone !== 'error') tone = 'warn'

        // 错误/未配置状态：保留路由标签并拼接状态文案，避免只显示孤立的 [tag]；
        // 正常状态没有额度/余额段时（如刚拿到路由但暂无数据）同样退回 summaryText。
        const errorState = Boolean(state.error || missing || payload?.ok === false || authInvalid)
        const statusSegments = errorState
          ? [...(tag ? [{ text: `[${tag}]`, className: 'arku-tag' }] : []), { text: summaryText.replace(/^火山方舟助手 · /, '') }]
          : null
        const pillSegments = statusSegments ?? (l1Segments.length > (tag ? 1 : 0) ? l1Segments : null)

        const dailyDot = items.some(item => item.daily && item.daily.quota > 0 && (item.daily.used ?? 0) >= item.daily.quota)
        const subscribedItems = items.filter(item => !item.error && Array.isArray(item.windows) && item.windows.length > 0)
        const failedItems = items.filter(item => item.error)

        const settings = settingsOpen || missing ? h('div', { className: 'arku-setup' },
          h('p', { className: 'arku-note' }, '优先使用此处保存的密钥；未配置时读取环境变量（ARK_ACCESS_KEY_ID / ARK_ACCESS_KEY_SECRET）。勿填推理 API Key（ark- 开头）。'),
          h('label', { className: 'arku-field' },
            h('span', { className: 'arku-field-label' }, '粘贴 AK/SK'),
            h('input', {
              className: 'arku-input', value: pasteText,
              onPaste: event => {
                const pair = parsePairText(event.clipboardData?.getData('text'))
                if (!pair) return // 不成对时交给默认粘贴，用户可手动整理
                event.preventDefault()
                setAccessKeyId(pair.accessKeyId)
                setSecretKey(pair.secretKey)
                setPasteText('')
                setNotice('已识别 AK/SK，请点击「保存」')
              },
              onChange: event => {
                const text = event.target.value
                const pair = parsePairText(text)
                if (pair) {
                  // 与 onPaste 一致：识别出成对 AK/SK 后立即清空粘贴框，避免明文 Secret 残留
                  setAccessKeyId(pair.accessKeyId)
                  setSecretKey(pair.secretKey)
                  setPasteText('')
                  setNotice('已识别 AK/SK，请点击「保存」')
                  return
                }
                setPasteText(text)
              },
              placeholder: 'AK:SK 或分两行粘贴', autoComplete: 'off', spellCheck: false,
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
            h('button', { type: 'button', className: 'arku-button arku-button--primary', disabled: busy, onClick: saveKeys }, busy ? '保存中…' : '保存'),
            h('button', { type: 'button', className: 'arku-button', disabled: busy, onClick: runTest }, '测试连接'),
            !missing ? h('button', { type: 'button', className: 'arku-button', disabled: busy, onClick: clearKeys }, '清除') : null,
          ),
          h('p', { className: 'arku-hint' },
            pasteText || accessKeyId || secretKey
              ? '「测试连接」检测的是已保存的凭据：输入框中的修改尚未保存，先点「保存」再测试。'
              : '「测试连接」检测的是已保存的凭据（DSH 凭据库或环境变量）。'),
          testResult ? h('div', { className: 'arku-test' },
            testResult.message ? h('p', { className: 'arku-error' }, testResult.message) : null,
            testResult.account ? h('div', { className: 'arku-test-row' }, h('span', { className: 'arku-muted' }, '当前账号'), h('span', null, `${testResult.account}（来源 ${testResult.source}）`)) : null,
            testResult.ark ? h('div', { className: 'arku-test-row' }, h('span', { className: 'arku-muted' }, '方舟权限'), h('span', { className: testResult.ark.ok ? 'arku-test-ok' : 'arku-test-bad' }, testResult.ark.detail)) : null,
            testResult.billing ? h('div', { className: 'arku-test-row' }, h('span', { className: 'arku-muted' }, '账单权限'), h('span', { className: testResult.billing.ok ? 'arku-test-ok' : 'arku-test-bad' }, testResult.billing.detail)) : null,
          ) : null,
          h('details', { className: 'arku-details-toggle' },
            h('summary', null, '所需 IAM 只读权限'),
            h('div', null,
              h('p', { className: 'arku-hint' }, '建议使用 IAM 子账号，仅授予 ArkReadOnlyAccess（套餐）与 BillingReadOnlyAccess（余额）。火山引擎控制台 → IAM · 用户与角色 → 新建/进入子用户 → 创建 AccessKey；Secret 仅创建时完整显示。'),
            ),
          ),
        ) : null

        const body = []
        if (state.error) body.push(h('p', { className: 'arku-error', key: 'fetch-error' }, `请求失败：${state.error}`))
        if (missing) body.push(h('p', { className: 'arku-note', key: 'missing' }, '未配置 AK/SK。'))
        else if (payload?.ok === false) body.push(h('p', { className: 'arku-error', key: 'payload-error' }, payload.message ?? '请求失败'))
        else if (payload?.ok) {
          // 区块 1：Plan 周期与配速（Coding 未订阅已由宿主自动回落 Agent Plan；均未订阅则不显示额度区块）
          for (const item of subscribedItems) body.push(PlanSection(item, Date.now()))
          for (const item of failedItems) {
            body.push(h('div', { className: 'arku-section', key: item.product + '-error' },
              h('div', { className: 'arku-title' }, h('span', { className: 'arku-title-label' }, h(GaugeIcon), h('span', null, item.label))),
              h('div', { className: 'arku-rule', 'aria-hidden': true }),
              h('p', { className: 'arku-error' }, item.error.message),
            ))
          }
          // 区块 2：余额
          if (payload.balance !== undefined) body.push(BalanceSection(payload.balance))
        }

        const panel = open ? createPortal(
          h('div', {
            ref: panelRef,
            // 内容由「设置展开」的高面板缩回时，让浏览器重新做一次锚点定位（否则 position-try fallback 的贴顶位置会被沿用）。
            key: settingsOpen ? 'arku-panel-settings' : 'arku-panel',
            className: 'arku-panel',
            role: 'dialog',
            'aria-label': '火山方舟助手',
            style: { positionAnchor: anchorName },
          },
            h('div', { className: 'arku-title' },
              h('span', { className: 'arku-title-label' }, h(GaugeIcon), h('span', null, '火山方舟助手')),
              h('span', { className: 'arku-title-value' }, payload?.fetchedAt ? `更新 ${fmtClock(payload.fetchedAt)}` : ''),
            ),
            h('div', { className: 'arku-rule', 'aria-hidden': true }),
            body,
            settings,
            notice ? h('p', { className: 'arku-notice', 'aria-live': 'polite' }, notice) : null,
            h('div', { className: 'arku-footer' },
              h('span', { className: 'arku-footer-note' }, `当前账号：${payload?.account?.label ?? '未配置'}`),
              h('span', { className: 'arku-actions' },
                h('button', { type: 'button', className: 'arku-link', disabled: refreshing || busy, onClick: refreshWithDebounce }, refreshing ? '刷新中…' : '刷新'),
                h('button', { type: 'button', className: 'arku-link', onClick: () => { setSettingsOpen(value => !value); setNotice(null) } }, settingsOpen ? '收起设置' : '设置'),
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
            dailyDot ? h('span', { className: 'arku-dot', 'aria-label': 'Agent Plan 日限额已用尽' }) : null,
          ),
          panel,
        )
      }
    }

    return {
      inject: ['slots', 'remote', 'remote.credentials'],
      apply(ctx) {
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register(
          { name: 'conversation.composer.dock', id: 'ark-plan-usage', order: 10, label: '火山方舟助手' },
          ArkUsageEntry(ctx),
        ))
      },
    }
  },
})
