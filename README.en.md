# Volcengine Ark helper (火山方舟助手)

<p align="center">
  <img src="icon.svg" width="72" alt="Volcengine Ark helper icon">
</p>

[![test](https://github.com/MorrisSun/dsh-ark-plan-usage/actions/workflows/test.yml/badge.svg)](https://github.com/MorrisSun/dsh-ark-plan-usage/actions/workflows/test.yml)
[![Release](https://img.shields.io/github/v/release/MorrisSun/dsh-ark-plan-usage)](https://github.com/MorrisSun/dsh-ark-plan-usage/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
![DSH](https://img.shields.io/badge/DSH-%E2%89%A50.3.0--rc.4-blue)

[简体中文](README.md) | English

An **unofficial** lightweight DeepSeek Harness plugin: on Volcengine Ark models it shows remaining plan quota, a live reset countdown, and your account balance below the composer. Read-only queries, zero third-party runtime dependencies, no build scripts, no telemetry; your AK/SK is stored only on your machine (DSH credential store or environment variables) and is never uploaded to any third party.

> **Unofficial notice**: This is an independent community project, not affiliated with, endorsed by, or sponsored by DeepSeek or Volcengine / ByteDance. Names and trademarks belong to their respective owners; see [NOTICE.md](NOTICE.md).

> **Language**: the built-in UI is bilingual (**简体中文 / English**) and follows `locale` → `document.documentElement.lang` → `navigator.language` (`zh*` → Chinese, otherwise English); numbers are formatted accordingly. Chinese names in parentheses below are the original labels (e.g. **Save (保存)**).

## Preview

![Preview](docs/preview.png)

> Quotas, balances, times, and the account mask in the preview are sanitized, fictional sample data.

*Reading the preview: remaining quota (剩 … / … AFP), reset countdown (… 后重置 · date/time), pace warning (orange line), and available balance (可用 …).*

## Features

- **Composer pill**: `[Agent Plan] · 5h剩 78% 2h15m重置 · 余额 ¥64.20` — the tightest quota window, a live reset countdown, and available balance; error / unconfigured states show their own status text.
- **Popover**: 5-hour / weekly / monthly progress bars, a live countdown computed from `resetAt`, pace warnings, balance details, a masked account label, Refresh and Settings.
- **Console shortcuts**: context-aware links to the official Volcengine console inside the popover only (read-only, zero permission, opened in a new window with `noopener noreferrer`, never carrying account or sensitive parameters) — **Billing console** in the balance section, **Ark console** when a window is exhausted or a pace warning fires, **Open IAM** on permission errors (403) and inside the Settings IAM fold; never shown on the L1 pill.
- **Gentle pace reference & other plans**: without a warning, a secondary-gray pace reference appears in the popover (`5h pace ~12 AFP/h · ~6h20m left`); with `showOtherPlans` enabled, other subscribed plans are available in a collapsed section below the main plan.
- **Session cache signal**: for long contexts (input ≥ 50k tokens) with a low cache hit rate, the session line appends a restrained `· low cache hit` hint and a native `title` tooltip shows all four buckets.
- **Ark models only**: the pill is hidden automatically on DeepSeek and other models (fixed behavior, no toggle).
- **Cross-model quota-reset alert**: a plugin-level monitor remembers each plan window's reset time and lowest remaining percentage for the period; once `resetAt + 5s` passes, a persistent bottom-right toast appears (`Volcengine Ark quota refreshed`, with the fresh remaining or a fallback line). Policy `notifyOnReset: all / low / off`. Waiting uses only local clock comparison with zero network requests, and the pill stays completely hidden on non-Volcengine models.
- **Redacted one-click diagnostics**: **Copy diagnostics** next to **Test connection** in Settings produces compact text ready to paste into a GitHub Bug Report (plugin version, UI language, route, masked account and source, config summary `lowBalanceWarn` / `locale` / `showOtherPlans` / `notifyOnReset`, host adaptation `configSource` / `credService` / `dshVersion`, structured test-connection states, current error codes); it never includes AK/SK, raw error messages, or logs.
- **Save-time guard**: an `ark-` Ark inference API key is blocked before saving (it cannot query quota/balance) — nothing is written to the credential store and a bilingual notice is shown.
- **Read-only, least privilege**: only read-only Volcengine OpenAPI calls; no cloud resources are modified, no model routes registered, no tools injected into the LLM.
- Zero third-party runtime dependencies, plain ESM JavaScript, no build / install scripts.

## Requirements

- DeepSeek Harness: `engines.dsh >=0.3.0-rc.4 <0.5.0-0` (covers 0.3.x / 0.4.x including prereleases; adapted against the locally detected **0.4.0-rc.2** installation's runtime / types / sources while keeping 0.3.0-rc.4 compatibility).
- A Volcengine Ark model route in the session:
  - the official `dsh-volcengine-plugin` (provider `volcengine`), tagged Agent Plan / Coding Plan / PayGo from its `accessMode`;
  - or an `llm-pi-ai` custom route whose `baseURL` points to `volces.com` / `bytepluses.com`: a path containing `/api/plan` → Agent Plan, `/api/coding` → Coding Plan, anything else → PayGo;
  - provider IDs starting with `ark` or containing `volc` are treated as Volcengine (no tag, flattened display).
- **BytePlus / overseas regions**: a custom route is also recognized as Volcengine / BytePlus when its `baseURL` hostname ends with `bytepluses.com` (plan type is still decided by path). For accounts outside the Volcengine China site, set `region` to your account's region and `openApiHost` to the matching platform / regional control-plane OpenAPI host in the plugin config (plain hostname; consult BytePlus console / OpenAPI docs — the default `open.volcengineapi.com` only serves the Volcengine China site).
- A Volcengine IAM sub-account **AccessKey (AK/SK)**; read-only policies only (see "Configure credentials").

## Installation

### Option 1: Plugin index (recommended)

1. Enable the experimental "custom plugin index" on the DSH Plugins page.
2. Open **Discover → Add index source** and enter:

   ```text
   https://raw.githubusercontent.com/MorrisSun/dsh-ark-plan-usage/main/market/index.json
   ```

3. Search for 火山方舟助手 ("Volcengine Ark helper") and install.

### Option 2: CLI (GitHub source)

```sh
dsh plugin --profile <profile> add github:MorrisSun/dsh-ark-plan-usage
```

- Replace `<profile>` with the target profile name (for example `web` or `desktop`).
- Pin a commit for reproducible installs: `github:MorrisSun/dsh-ark-plan-usage#<commit>`.
- Plain ESM JavaScript with **no build step**: no `prepare` script and no pnpm `allowBuilds` grant needed.
- `dsh plugin add` requires the `dsh` CLI. On desktop you can also pass the `github:` spec to "Add plugin" in the Plugins page.

### Option 3: Prebuilt Release package

Download `dsh-ark-plan-usage-<version>.tgz` from the [latest Release](https://github.com/MorrisSun/dsh-ark-plan-usage/releases/latest), then:

```sh
dsh plugin --profile <profile> add ./dsh-ark-plan-usage-<version>.tgz
```

After installation, make sure the plugin is enabled. If the pill does not appear immediately, press **F5** to refresh the page (the DSH front end may need a repaint after a hot plugin reload).

## Configure credentials

1. Switch to a Volcengine Ark model. When no credentials are configured, the pill shows `[Agent Plan] · 未配置 AK/SK` (or the matching route tag); untagged routes show `火山方舟助手 · 未配置 AK/SK`.
2. Click the pill → paste `AK:SK` into **粘贴 AK/SK** ("Paste AK/SK"; spaces, commas, semicolons, or two lines also work — a recognized pair fills the two fields and clears the paste box) → **Save (保存)**.
3. Click **Test connection (测试连接)** to check both permissions: the Ark check and the Billing check each return 200 / 401 / 403 with a readable explanation. It tests the **saved** credentials, not the unsaved text in the input fields.
4. **Clear (清除)** removes the stored AK/SK (falls back to environment variables afterwards: `ARK_ACCESS_KEY_ID` / `ARK_ACCESS_KEY_SECRET` first, then `VOLC_*` / `VOLCENGINE_*` alias pairs).

<details>
<summary><strong>Least-privilege IAM setup (recommended)</strong></summary>

1. In the Volcengine console open "IAM · 用户与角色" and create a **sub-user** (do not use the root account's AK).
2. Grant that sub-user exactly two **read-only** system policies:
   - `ArkReadOnlyAccess` (plan quotas and tiers)
   - `BillingReadOnlyAccess` (account balance)
3. Create an **AccessKey** on the sub-user page: the AccessKey ID and Secret Access Key are generated as a pair; the Secret is shown in full only once — save it immediately.
4. Back in the plugin settings, paste `AK:SK` and save; **Test connection (测试连接)** should show 正常（200）for both checks.

⚠️ **Never use an Ark inference API key (`ark-…`)**: it cannot call the quota or balance APIs.
If you suspect a leak, disable or rotate that AccessKey in the Volcengine console immediately.

</details>

### Environment variables (optional)

Alternatively, set environment variables before starting DSH. Resolution priority matches the code: **DSH credential store → default variable names (`ARK_ACCESS_KEY_ID` / `ARK_ACCESS_KEY_SECRET`) → alias pairs (`VOLC_*` / `VOLCENGINE_*`)**. A source must supply AK and SK as a pair (a missing half is skipped; sources are never mixed). After **Clear (清除)**, the plugin falls back to environment variables: default names first, then alias pairs.

| Purpose | Variable names |
| --- | --- |
| Default references (highest priority) | `ARK_ACCESS_KEY_ID` + `ARK_ACCESS_KEY_SECRET` |
| Alias pairs (in order) | `VOLC_ACCESS_KEY` + `VOLC_SECRET_KEY`; `VOLC_ACCESSKEY` + `VOLC_SECRETKEY`; `VOLC_ACCESS_KEY_ID` + `VOLC_SECRET_KEY`; `VOLCENGINE_ACCESS_KEY` + `VOLCENGINE_SECRET_KEY`; `VOLC_ACCESS_KEY` + `VOLC_SECRET_ACCESS_KEY` |

> Never put AK/SK in repositories, chats, issues, or screenshots.

## Usage

- **Pill**: `[Agent Plan]` / `[Coding Plan]` / `[PayGo]` is the route tag, followed by the tightest quota window with its live reset countdown, then the available balance.
  - Colors: progress bars turn **yellow** at **≥ 85%** usage or when the window is **projected to run out before reset** (`exhaustsBeforeReset`); **red** only when the window is exhausted, authentication failed, or the request failed. Balance: real arrears (`arrearsBalance > 0`) or a negative balance (`availableBalance < 0`) → red in every mode; available balance `= 0` without arrears → red only on pure PayGo routes (`route.mode === 'paygo'`) or when no subscribed plan windows exist (a `¥0.00` cash balance is normal on subscription plans — Agent / Coding Plan stay calm); available balance above 0 and below `lowBalanceWarn` (default 20, `0` disables) → yellow (only when not already in an error state). A small yellow dot appears on the pill when the Agent Plan daily limit (`AFPDaily`) is used up (the popover title shows 日限额已用尽).
  - Multi-currency: the `lowBalanceWarn` yellow threshold applies numerically only to **CNY** accounts (or when `currency` is absent); `USD` / `JPY` / `HKD` accounts are not flagged yellow by the CNY-denominated default `20`. Arrears (`arrearsBalance > 0`) or negative balances stay **red in every currency**; a subscription-plan `¥0` / `$0` without arrears is no longer red.
  - Status text: unconfigured credentials, authentication failure, request failure, and "no data" states are shown directly on the pill (route tag preserved).
- **Popover** (click the pill): three quota windows (AFP plans show "remaining / total"; Coding Plan shows percentages and is normalized to percentages for pace), pace warnings, daily-limit remaining quota and reset countdown (a single line under the bars when Agent Plan returns `daily`), balance details, the masked account label (`AKLT…last4`), **Refresh** (15-second debounce, shows "Refreshing…" while running) and **Settings**.
- **Session info** (inside the popover only, after the balance section): when the DSH host exposes the `tokenUsage` session projection, one compact line appears at the bottom — `Session · Cache hit 55.6% · In 18.0k / Out 2.1k`. Input is `uncachedInputTokens + cacheReadTokens + cacheWriteTokens`; cache hit is `cacheReadTokens / input` (omitted when there is no cache read or zero input). When the projection is unavailable or the session has no usage yet, the line is **silently omitted** — it never takes L1 composer space. For long contexts (`inputTokens >= 50000`) with a low hit rate (`cacheReadTokens === 0` or cache hit `< 20%`), a restrained `.arku-warn` suffix `· low cache hit` is appended; the native `title` tooltip lists all four buckets (uncached input / cache read / cache write / output tokens) without adding body noise for normal hit rates.
  - Pace warnings include the estimated pace when `pace.ratePerHour > 0`: AFP windows read `5h runs out in 2h15m (~18 AFP/h), before reset`, Coding Plan percentage windows read `5h runs out in 2h15m (~24%/h), before reset` (Chinese `5h按当前配速（~18 AFP/h）2h15m 后耗尽，早于重置` / `(~24%/h)`); rates `< 10` keep one decimal, `≥ 10` round to an integer, and windows without a rate fall back to the original text without parentheses.
  - Gentle pace reference: when no window has `exhaustsBeforeReset` or is depleted, the `window-delta` window with `ratePerHour > 0` and `etaMs > 0` (preferring 5h, otherwise the tightest) is shown as secondary `.arku-note` text — `5h pace ~12 AFP/h · ~6h20m left` (Coding Plan `~15%/h`; Chinese `5h 当前配速 ~12 AFP/h · 预计可用 6h20m`); not repeated when a warning is already shown, and never on the L1 pill.
  - Console shortcuts (popover only): **Billing console / 去费用中心** → `https://console.volcengine.com/finance/overview` as a secondary row in the balance section; **Ark console / 查看方舟套餐** → `https://console.volcengine.com/ark` when a window is depleted or a pace warning fires; **Open IAM / 打开 IAM 控制台** → `https://console.volcengine.com/iam/usermanagement/user` on missing-permission / credential errors (401/403) and inside the Settings IAM fold. All use official base URLs with `target="_blank" rel="noopener noreferrer"` and no account or sensitive parameters.
  - Other plans (requires `showOtherPlans: true`): below the main plan the popover renders a default-collapsed `<details>` — `Other subscribed plans (Coding Plan · 5h 92% left)` — reusing `barRow` for each window's remaining quota and reset countdown. Other plans live in the separate Host `otherPlans` field and never enter the L1 pill, `tightestWindow`, or colour semantics.
- Click outside or press **Esc** to close; the popover repositions above the composer when Settings expands or collapses.
- **UI language**: built-in Chinese / English; resolved as `locale` config (`zh` / `en` / `auto`) → `document.documentElement.lang` → `navigator.language`, `zh*` → Chinese, otherwise English; numbers follow (`zh-CN` / `en-US`).
- **Save-time guard**: before saving, if the final AccessKey ID (typed, or the `accessKeyId` parsed from the paste box) starts with `ark-` (case-insensitive), or the paste box holds only a single `ark-…` inference key, the save is blocked without touching the credential store and a bilingual notice asks for an IAM sub-user AccessKey.
- **Copy diagnostics** (Settings, next to **Test connection**): clicking **Copy diagnostics (复制诊断)** writes the redacted text to the clipboard and shows a success notice; when the clipboard is unavailable or denied it shows a graceful failure notice without throwing. Diagnostic fields: `version`, `lang`, `route: provider/mode/tag`, `account: label/source`, `config: lowBalanceWarn/locale/showOtherPlans/notifyOnReset`, `host: configSource=configEditor|legacy|none, credService=prop|remote:credentials|remote.credentials|none, dshVersion=<version>|none` (read-only host adaptation diagnostics, no sensitive data), `test.ark` / `test.billing` as `code (status)`, and `error` (code list, `none` if empty).
- Refresh behavior: successful results are cached for 60 s; while the pill is visible the data is polled every 5 minutes and the countdown ticks every 30 s. When the page is hidden (background), polling and ticking pause; returning to the foreground updates the countdown immediately and calls `load(false)` — the host then decides, based on the configured `cacheSeconds`, whether to serve the cache or refetch. When a `resetAt` crosses the current time, the plugin refreshes automatically; if the upstream rolls the period over late, the same reset point is retried at most 3 times on the 30 s tick and the retry unlocks as soon as `resetAt` actually advances; when the plugin-level reset monitor validates a genuinely new period, it pushes the latest payload to the mounted pill immediately, so stale red text / old percentages clear without waiting for the 5-minute poll. Plan and balance are requested in parallel and de-duplicated in flight (requests sharing the same signature — `accountKey`, `route.mode`, `region`, `openApiHost` — share one request). PayGo routes query only the balance and skip plan queries. On network/upstream failure the last good snapshot is kept with a "stale since MM-DD HH:mm" note; 401/403 errors are shown directly instead of being masked by old data. With no credentials, no fake ¥0 is displayed.

## Troubleshooting

<details>
<summary>The composer pill doesn't appear after installation?</summary>

- Only shown on Volcengine Ark models: switch to an Ark model (official `dsh-volcengine-plugin` or a custom `llm-pi-ai` route).
- Press **F5** to refresh the page right after enabling or reloading the plugin.
- For a custom `baseURL`, the hostname must be `volces.com` or `bytepluses.com` (strict hostname check); paths with `/api/plan` → Agent Plan, `/api/coding` → Coding Plan, anything else → PayGo.
</details>

<details>
<summary>401 authentication failure?</summary>

- Make sure you entered a Volcengine AccessKey (AK/SK), **not** an Ark inference API key (`ark-` prefix).
- AK and SK must be a valid pair; re-paste and save, then use **Test connection (测试连接)** to see both checks.
</details>

<details>
<summary>Balance shows "missing billing read permission"?</summary>

- Grant the IAM sub-user `BillingReadOnlyAccess` (balance) and `ArkReadOnlyAccess` (plan), then refresh.
</details>

<details>
<summary>No pace warning?</summary>

- Needs two valid samples at least 5 minutes apart within the same `resetAt` period; right after a reset or with too few samples there is no warning.
- Both Agent Plan (absolute usage) and Coding Plan (percentages normalized to `%/h`) are supported; no warning without `resetAt`.
</details>

- **Cross-model quota-reset alert (`notifyOnReset`)**: the monitor is a plugin-level singleton independent of the pill/dock and the current model. On every valid Volcengine response (including `otherPlans` when `showOtherPlans` is on) it records each subscribed window (`5h` / `weekly` / `monthly`, ignoring `daily`) with its `resetAt` and period-lowest remaining into `localStorage` (key `arku:reset-watch:v1`; falls back to memory when unavailable), together with the latest policy and language. After switching to DeepSeek or another non-Volcengine model the pill remains unrendered; while waiting it only compares the local clock every 30 s (plus an immediate check on `visibilitychange` back to visible) with **zero network requests**. Once `resetAt + 5s` passes it issues at most one merged read-only validation `refresh=1` request per provider: on success it writes back the new period and shows `Agent Plan 5h quota refreshed · 100% left`; on failure / offline / missing credentials it degrades to `Agent Plan 5h quota reset time reached` and still alerts. Policy: `off` never; `low` only when `minRemaining <= 20%` (including 0); `all` only when really consumed this period (`< 100%`). Each `product:window:resetAt` is deduplicated persistently (latest 64 kept) and targets older than 24 h are silently removed. The toast mounts at the bottom-right (`z-index: 1200`, `createElement` + `textContent` only), **never auto-dismisses**, and contains `GaugeIcon`, a title, detail lines, **Got it** and ×; windows firing together or newly due later merge into the same toast, removed only by a manual click. A `new Notification` is attempted only while the page is hidden and permission is already granted (never calls `requestPermission()`). The watch state lives only in local `localStorage` and contains no AK/SK or account data.

## Configuration

Edit values in the plugin manager. Defaults work for most users.

| Field | Default | Meaning |
| --- | --- | --- |
| `accessKeyIdEnv` / `accessKeySecretEnv` | `ARK_ACCESS_KEY_ID` / `ARK_ACCESS_KEY_SECRET` | DSH credential reference names for AK/SK |
| `region` / `openApiHost` | `cn-beijing` / `open.volcengineapi.com` | Volcengine control-plane region and host (`openApiHost` accepts a plain hostname only; advanced users) |
| `products` | `[agent-plan, coding-plan]` | Plans queried in order when the route cannot be classified |
| `includeBalance` | `true` | Whether to query account balance |
| `showOtherPlans` | `false` | When `true`, queried on demand and shown as a collapsed section inside the popover for other subscribed plans (off by default; adds no extra upstream requests) |
| `cacheSeconds` | `60` | Success cache TTL in seconds (10–3600) |
| `requestTimeoutMs` | `15000` | Per-request timeout in milliseconds (1000–60000) |
| `lowBalanceWarn` | `20` | Available balance above 0 and below this turns the pill yellow (CNY accounts or when `currency` is absent; `0` disables; subscription-plan ¥0 without arrears stays calm) |
| `locale` | `auto` | UI language: `auto` (follow the host) / `zh` / `en` |
| `notifyOnReset` | `all` | Quota-reset alert policy: `all` (windows really consumed this period, `< 100%`) / `low` (only when `minRemaining <= 20%`, including 0) / `off`; invalid values fall back to `all` |
| `snapshotFile` | empty (default `~/.dsh/ark-plan-usage/pace-snapshots.json`) | Pace snapshot file path |

## Privacy & security

- **No data is collected or uploaded to the project author or any analytics service**; no telemetry, no ads, no extra cookies.
- The only outbound request is sent by the plugin host directly to `https://<openApiHost>` (default `open.volcengineapi.com`), signed with your AK/SK, calling three read-only operations: `GetAFPUsage`, `GetCodingPlanUsage`, and `QueryBalanceAcct`. It is direct communication between you and Volcengine and is subject to Volcengine's terms of service and privacy policy.
- Local storage: **AK/SK** in the DSH credential store (by default under the references `ARK_ACCESS_KEY_ID` / `ARK_ACCESS_KEY_SECRET`), read only by the host — never sent to the browser, never written to logs; **pace snapshots** in `~/.dsh/ark-plan-usage/pace-snapshots.json`, containing only per-window usage samples (timestamp, used, total, `resetAt` period). Keys are prefixed with an irreversible short account hash — no plaintext AK / account IDs on disk — and switching AKs never mixes histories.
- The plugin exposes only two read-only `GET` routes: `/api/ark-plan-usage` (with optional `?refresh=1&provider=`) and `/api/ark-plan-usage/test`; no state-changing route, non-GET requests receive 405, and unauthenticated requests receive 401 from the DSH Web session layer. The UI renders React text nodes only (no `innerHTML`/`eval`); no install scripts and no third-party runtime dependencies.
- Only read-only Volcengine permissions are needed; requests are sent over HTTPS; `openApiHost` is validated as a plain hostname; credentials are matched in pairs from a single source (never mixed).
- Use only Volcengine accounts and credentials you are authorized to access, and comply with applicable law and Volcengine's terms.
- Vulnerability reporting and the security boundary are described in [SECURITY.md](SECURITY.md). Please report privately through GitHub Security Advisories and never paste credentials into a public issue.

## Known limitations

- Adapted against DSH 0.3.0-rc.4 and the locally detected 0.4.0-rc.2 host from installed sources / runtime probing; DSH evolves quickly, so after upgrading run `node --test` and re-check this plugin.
- Upstream API or official-plugin changes may break data retrieval. This is an unofficial project provided without warranty (see the MIT License).
- Not included (pending upstream confirmation): free inference quota, Team seat quota, `~/.arkcli` login fallback, per-route independent AK/SK.

## Upgrade & uninstall

- **Upgrade**: check updates in the plugin manager; index users reinstall the new version from Discover; CLI users re-run `dsh plugin add` (update the pinned commit if you used one). See [CHANGELOG.md](CHANGELOG.md) for changes.
- **Uninstall**: click **Clear (清除)** before uninstalling to drop stored AK/SK, then disable/remove the plugin on the DSH Plugins page (no further requests afterwards). To purge pace history, delete `~/.dsh/ark-plan-usage/pace-snapshots.json` (safe to skip).

## Development and testing

```sh
node --test
```

Plain ESM JavaScript with Node's built-in test runner: signing vectors, route detection, pace boundaries, parsing fixtures, snapshot persistence, host integration (mock fetch / ctx), client state rendering, and the release manifest. No build step, no third-party runtime dependencies.

## Feedback

- Please open [GitHub Issues](https://github.com/MorrisSun/dsh-ark-plan-usage/issues) for bugs and suggestions (use the bug template with DSH version, plugin version, route type, and a **sanitized** Test-connection result).
- **Never** paste AK, Secret Access Key, full request headers, or logs containing credentials into issues/discussions; report vulnerabilities privately per [SECURITY.md](SECURITY.md).

## License and notices

- Code and documentation are released under the **MIT License**; see [LICENSE](LICENSE).
- Third-party interfaces, reference implementations, trademarks, and the unofficial notice are in [NOTICE.md](NOTICE.md).
