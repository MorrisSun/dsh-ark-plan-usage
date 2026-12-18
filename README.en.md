# Volcengine Ark helper

[简体中文](README.md) | English

**Unofficial DeepSeek Harness plugin · v1.0.1 · MIT**

Shows remaining plan quota, reset countdown, and available account balance below the composer when you use a Volcengine Ark model. Read-only, zero telemetry, and credentials stay in the local DSH credential store.

> **Unofficial notice**: This is an independent community project, not affiliated with, endorsed by, or sponsored by DeepSeek or Volcengine / ByteDance. Names and trademarks belong to their respective owners; see [NOTICE.md](NOTICE.md).

## Features

- **Composer pill**: `[Agent Plan] 5h剩 78% 2h15m重置 · 余额 ¥64.20` — the tightest quota window, a live reset countdown, and available balance.
- **Popover**: 5h / weekly / monthly progress bars, live countdown computed from `resetAt`, pace warning, balance details, masked account label, Refresh and Settings.
- **Ark models only**: the pill is hidden automatically on DeepSeek and other models. This is fixed behavior with no toggle.
- **Read-only and least privilege**: only read-only Volcengine OpenAPI calls; no cloud resource is modified, no model route is registered, and no tool is injected into the LLM.
- No bundled third-party runtime dependencies, no build scripts, no telemetry or analytics.

Amounts, quotas, and account masks in examples are illustrative, not real account data.

## Requirements

- DeepSeek Harness: `engines.dsh >=0.3.0-rc.4 <0.4.0-0` (tested on 0.3.0-rc.4 only).
- A Volcengine Ark model route in the current session: `dsh-volcengine-plugin` is recommended; `llm-pi-ai` routes whose `baseURL` points to `volces.com` / `bytepluses.com` are also recognized.
- A Volcengine IAM sub-account **AccessKey (AK/SK)**, preferably with read-only policies only:
  - `ArkReadOnlyAccess` (plan quotas and tiers)
  - `BillingReadOnlyAccess` (account balance)
- **Do not use an Ark inference API key (`ark-…`)**: it cannot call the quota or balance APIs.

## Installation

### Option 1: Plugin index (recommended)

1. Enable the experimental "custom plugin index" in the DSH Plugins page.
2. Open **Discover → Add index source** and enter:

   ```text
   https://raw.githubusercontent.com/MorrisSun/dsh-ark-plan-usage/main/market/index.json
   ```

3. Search for "Volcengine Ark helper" (火山方舟助手) and install.

### Option 2: CLI (GitHub source)

```sh
dsh plugin --profile <profile> add github:MorrisSun/dsh-ark-plan-usage
```

- Replace `<profile>` with the target profile name (for example `web`; the desktop profile on this machine is `desktop`).
- Pin a commit when you want reproducible installs: `github:MorrisSun/dsh-ark-plan-usage#<commit>`.
- This is plain ESM JavaScript with **no build step**: no `prepare` script and no pnpm `allowBuilds` grant is needed.
- `dsh plugin add` requires the `dsh` CLI. On desktop you can also pass the `github:` spec to "Add plugin" in the Plugins page.

### Option 3: Prebuilt Release package

Download `dsh-ark-plan-usage-1.0.1.tgz` from the [v1.0.1 Release](https://github.com/MorrisSun/dsh-ark-plan-usage/releases/tag/v1.0.1), then:

```sh
dsh plugin --profile <profile> add ./dsh-ark-plan-usage-1.0.1.tgz
```

After installation, make sure the plugin is enabled. If the pill does not appear immediately, press **F5** to refresh the page (the DSH front end may need a repaint after a hot plugin reload).

## Configure credentials

1. Switch to a Volcengine Ark model; the pill shows `火山方舟助手 · 未配置 AK/SK`.
2. Click the pill → paste `AK:SK` (or fill AccessKey ID and Secret Access Key separately) → **Save**.
3. Click **Test connection** to check both permissions: the Ark check and the Billing check each return 200 / 401 / 403 with a readable explanation.
4. **Clear** removes the stored AK/SK (environment variables are used again afterwards).

Alternatively, set environment variables before starting DSH (any alias works):

| Purpose | Variable names |
| --- | --- |
| AccessKey ID | `ARK_ACCESS_KEY_ID`, `VOLC_ACCESS_KEY`, `VOLC_ACCESSKEY`, `VOLC_ACCESS_KEY_ID`, `VOLCENGINE_ACCESS_KEY` |
| Secret Access Key | `ARK_ACCESS_KEY_SECRET`, `VOLC_SECRET_KEY`, `VOLC_SECRETKEY`, `VOLCENGINE_SECRET_KEY` |

> Never put AK/SK in repositories, chats, issues, or screenshots. If you suspect a leak, disable or rotate that AccessKey in the Volcengine console immediately.

## Usage

- **Pill**: `[Agent Plan]` / `[Coding Plan]` / `[PayGo]` is the route tag, followed by the tightest quota window with its reset countdown, then the available balance. Yellow means the window is projected to run out before reset; red means the window is exhausted or authentication failed.
- **Popover** (click the pill): three quota windows (AFP plans show "remaining / total"; Coding Plan shows percentages), pace warnings, balance details, masked account label (`AKLT…last4`), **Refresh** (15 s debounce), and **Settings**.
- Click outside or press **Esc** to close; the popover repositions above the composer when Settings expands or collapses.
- Refresh behavior: successful results are cached for 60 s; while the pill is visible the data is polled every 5 minutes. On network/upstream failure the last good snapshot is kept with a "stale since …" note; 401/403 errors are shown directly instead of masking them with old data. With no credentials, no fake ¥0 is displayed.

## Configuration

Edit values in the plugin manager. Defaults work for most users.

| Field | Default | Meaning |
| --- | --- | --- |
| `accessKeyIdEnv` / `accessKeySecretEnv` | `ARK_ACCESS_KEY_ID` / `ARK_ACCESS_KEY_SECRET` | DSH credential reference names for AK/SK |
| `region` / `openApiHost` | `cn-beijing` / `open.volcengineapi.com` | Volcengine control-plane region and host (advanced users only) |
| `products` | `[agent-plan, coding-plan]` | Plans queried in order when the route cannot be classified |
| `includeBalance` | `true` | Whether to query account balance |
| `cacheSeconds` | `60` | Success cache TTL in seconds (10–3600) |
| `requestTimeoutMs` | `15000` | Per-request timeout in milliseconds (1000–60000) |
| `snapshotFile` | empty (default `~/.dsh/ark-plan-usage/pace-snapshots.json`) | Pace snapshot file path |

## Privacy and data

- **No data is collected or uploaded to the project author or any analytics service**; there is no telemetry, no advertising, and no extra cookie.
- The only outbound request is sent by the plugin host directly to `https://<openApiHost>` (default `open.volcengineapi.com`), signed with your AK/SK, calling three read-only operations: `GetAFPUsage`, `GetCodingPlanUsage`, and `QueryBalanceAcct`. It is direct communication between you and Volcengine and is subject to Volcengine's terms of service and privacy policy.
- Local storage:
  - **AK/SK**: DSH credential store, by default under the references `ARK_ACCESS_KEY_ID` / `ARK_ACCESS_KEY_SECRET`. Only the plugin host reads them; they are never sent to the browser and never written to logs.
  - **Pace snapshots**: `~/.dsh/ark-plan-usage/pace-snapshots.json`, containing only per-window usage samples (`at`, `used`, `total`) — no AK/SK, account ID, or balance.
- Deleting data: use **Clear** in plugin settings to remove the AK/SK; delete the snapshot file to remove pace history; disabling/uninstalling the plugin stops all requests.
- Use only Volcengine accounts and credentials you are authorized to access, and comply with applicable law and Volcengine's terms.

## Security

- The plugin exposes only two read-only `GET` routes: `/api/ark-plan-usage` (with optional `?refresh=1&provider=`) and `/api/ark-plan-usage/test`. There is no state-changing route; unauthenticated requests receive 401 from the DSH Web session layer.
- Only read-only Volcengine permissions are needed; requests are sent over HTTPS.
- The UI renders React text nodes only (no `innerHTML`/`eval`); there are no install scripts and no third-party runtime dependencies.
- Vulnerability reporting and the security boundary are described in [SECURITY.md](SECURITY.md). Please report privately through GitHub Security Advisories and never paste credentials into a public issue.

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| No pill | Shown only on Volcengine Ark models. Confirm the plugin is enabled and the session uses an Ark route; press F5 after enabling |
| "未配置 AK/SK" | Click the pill → fill and save credentials in Settings, or set the environment variables |
| Pill turns red: authentication failed | AK/SK invalid or disabled; re-enter them and use Test connection to see the 401 reason |
| Balance shows "缺少账单只读权限（BillingReadOnlyAccess）" | Grant `BillingReadOnlyAccess` to that sub-account, then refresh |
| "更新失败，显示 … 的快照" | Network timeout, throttling, or upstream error; the last good data is preserved — refresh manually later |
| No free inference quota or Team seat entries | Not included in v1.0 (pending upstream confirmation) |

## Compatibility

- `engines.dsh`: `>=0.3.0-rc.4 <0.4.0-0`; tested on DSH 0.3.0-rc.4 only. Re-test this plugin after upgrading DSH.
- Upstream API or `dsh-volcengine-plugin` changes may break data retrieval. This is an unofficial project provided without warranty (see the MIT License).

## Development and testing

```sh
node --test test/   # 44 tests: signing vector, 403 degradation, timeout snapshot, route detection, pace boundaries, parsing fixtures, snapshot persistence, client loading, release manifest
```

Plain ESM JavaScript with Node's built-in test runner; no build step and no third-party runtime dependencies.

## License and notices

- Code and documentation are released under the **MIT License**; see [LICENSE](LICENSE).
- Third-party interfaces, reference implementations, trademarks, and the unofficial notice are in [NOTICE.md](NOTICE.md).
