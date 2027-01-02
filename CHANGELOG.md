# Changelog

## [Unreleased]

（暂无）

## [1.5.4] - 2027-01-02

### Fixed
- `testOutcome(error, scope)`（`errors.js`）覆盖 HTTP `400` 的鉴权业务错：火山引擎 OpenAPI 对 `InvalidAccessKey` / `SignatureDoesNotMatch` 等错误有时返回 `400`（`callOpenApi` 已归类为 `error.code === 'CREDENTIAL'`），此前会落入通用 `ERROR`。现在 `INVALID_CREDENTIAL` 分支为 `status === 401 || (error?.code === 'CREDENTIAL' && status !== 403)`：`400` 鉴权错返回 `{ code: 'INVALID_CREDENTIAL', status: 400, detail: '400：AK/SK 无效或已禁用' }`；`401` 原文案 `401：AK/SK 无效或已禁用` 完全不变，`403` 仍走 `MISSING_PERMISSION`，非鉴权的 `400` 仍为 `ERROR`。
- 未知路由模式下 `products` 变更即时生效（`index.js`）：自定义 `ark-*` 等未显式识别模式的火山路由（`route.mode == null`）此前 `accountSig` 不含产品列表，运行期修改插件配置 `products` 后 60 秒内仍命中旧 `planCache` / 复用旧 `inFlightPlan`。现在该模式下把 `cfg.products.join(',')` 拼入签名，`planCache` 与 `inFlightPlan` 立即按新产品列表生效。
- 测试 140 → 143 项：新增 `testOutcome` 的 `400` 鉴权业务错回归（含 `401` 原文案、`403` 缺权限、非鉴权 `400` 不变）与 `mode=null` 路由下修改 `products` 不命中旧缓存的集成回归，以及 v1.5.4 发布同步校验。

## [1.5.3] - 2026-12-31

### Fixed
- 彻底修复「额度全部刷新后仍显示红字」，三处协同：
  - 余额红字语义（`reduceL1`）：真实欠费（`arrearsBalance > 0`）或负余额（`availableBalance < 0`）在任何模式一律红；可用余额 `= 0` 且未欠费时，仅纯按量路由（`route.mode === 'paygo'`）或当前没有任何已订阅套餐窗口才红 —— 订阅套餐（Agent / Coding Plan）下现金余额 ¥0.00 是常态，套餐额度恢复后底栏不再长期残留红字；`lowBalanceWarn` 黄态仅在余额真正 `> 0` 且低于阈值时提示，订阅套餐 `¥0`（未欠费）不再触发黄 / 红常驻。
  - 跨点自动补刷不再锁死：`resetAt` 跨过当前时间后若 `load(true)` 仍返回同一旧周期（火山侧延迟滚动 / 请求失败 / 返回 stale），同一重置点按 30s tick 最多自动重试 3 次（记录 `{ resetAt, attempts }`），一旦 `resetAt` 真正更新为新周期（crossed 消失或变化）即自动解除，不再出现「文案已显示已刷新但底栏残留旧红字 / 旧百分比」。
  - 重置监控器校验成功即同步底栏：`createResetMonitor` 新增 `subscribe(fn)` 订阅（返回退订函数）；`resolveDue` 拿到有效且非 stale 的真实新周期 payload 时，立即通知挂载中的同 provider 底栏组件同步 `state`（仅当 `payload.route?.provider === providerId` 时生效，不破坏非火山路由隔离），pill 即时退出红字，无需等待 5 分钟轮询。
- DSH 0.4.0-rc.2 实测适配：本机安装已升级至 `@deepseek-ai/dsh` 0.4.0-rc.2（桌面端同为 0.4.0-rc.2），逐项核验宿主契约全部未变 —— Host 侧 `configEditor.configuration()`、`entry.fiber.effectiveConfig`、`credentialRef` / `credentials.resolve`、`launchEnvironmentOf(ctx).get(name) → { value, source }`、schemastery 3.21.0 `.default().volatile()`、`webServer.register`；Client 侧 `window.__ModuleLoader__.load`、react / react-dom 共享表、`ctx.slots.inject/register` 与 `conversation.composer.dock`、`remote:credentials`、`useProjection('modelSelection' | 'tokenUsage')`、`--dsw-*` / `--dsh-*` CSS 变量。宿主引擎校验使用 `semver.satisfies(..., { includePrerelease: true })`，现区间 `>=0.3.0-rc.4 <0.5.0-0` 已覆盖 0.4.0-rc.2，无需放宽上限。官方 `dsh-volcengine-plugin` 仍为 0.8.6：`accessMode` 仍为 `paygo` / `agent-plan` / `coding-plan` 三值、provider 仍为 `volcengine`、`engines.dsh = '*'`，且仍未原生提供额度 / 余额底栏。
- 测试 135 → 140 项：新增订阅套餐 `¥0` 语义（额度已恢复不标红不标黄 / paygo 仍红 / 无已订阅窗口仍红 / 欠费与负余额一律红）、跨点补刷 3 次重试上限与解锁、监控器同步底栏与 provider 过滤共 4 项回归，外加 v1.5.3 发布同步校验；多币种测试的 `≤ 0` 断言同步为新语义（订阅套餐 `$0` 未欠费不标红，paygo `$0` 仍红）。

## [1.5.2] - 2026-12-28

### Fixed
- 英文界面 `Weekly` / `Monthly` 窗口标签：浮层进度条行 `.arku-bar-row` 的网格首列宽度由 `40px` 调整为 `52px`，保持 `5h` / `Weekly` / `Monthly`（以及中文 `5h` / `周` / `月`）三行进度条左侧严格垂直对齐，避免英文标签拥挤与裁剪；客户端渲染测试断言首列宽度不小于 `48px`。
- README 中英顶部特性列表的「复制诊断 / Copy diagnostics」简述补齐 `showOtherPlans`、`notifyOnReset` 与 `dshVersion`，与正文说明及 `client.js` 的实际输出字段一致。
- 更新 `docs/preview.png` 为高保真预览图：使用仓库真实 `client.js`、DSH 0.4.0-rc.1 的 React 运行时与原生 `--dsw-*` 主题变量渲染，涵盖底栏 pill、展开浮层（温和配速参考、费用中心链接、会话缓存命中行）与右下角重置提醒浮窗；`docs/` 不进入 `npm pack` 白名单。

### Changed
- CI 测试工作流改为 Node `20` / `22` / `24` 版本矩阵（`fail-fast: false`，`actions/setup-node` 读取 `matrix.node-version`），真实覆盖 `package.json` 中 `engines.node >=20.0.0` 的下限声明。
- 客户端测试拆分：共享挂载环境、最小 React/DOM、`localStorage` / `Notification` 桩、可控时钟与载荷构造工具提取至 `test/helpers/client-harness.mjs`；原 47 项客户端用例按职责拆分为 `test/client-render.test.mjs`（23）、`test/client-interactions.test.mjs`（12）与 `test/client-reset-monitor.test.mjs`（12），原有用例与断言零删减，`node --test` 自动发现全部三个文件。
- 测试 132 → 135 项：新增进度条首列宽度回归与 v1.5.2 发布同步校验（Node 20/22/24 矩阵、版本、CHANGELOG、README 顶部诊断字段、预览图与拆分文件），全套通过。

## [1.5.1] - 2026-12-28

### Fixed
- 重置监控器：停留在火山模型时组件刷新先拿到新周期，`observe(payload)` 现检测 `resetAt` 向前滚动（跳过 `item.stale === true`）：旧周期此前未通知、`now - oldResetAt <= 24h` 且满足当前 mode 门槛（`low` → `old.minRemaining <= 20`；`all` → `old.minRemaining < 100`；`off` 不触发）时，立即写入 `notified`（上限 64 条）并记录为已确认刷新条目；写入新周期 `state.targets` 并 `persist()` 后直接调用 `presentDue` 弹出刷新浮窗，不再额外发 `refresh=1` 校验。与 `check()` → `resolveDue()` 预先写入的 `notified` 键协同去重，不重复弹窗。
- `observe(payload)` 与 `freshWindowsFrom(payload)` 显式跳过 `item.stale === true` 的旧快照条目，避免污染跟踪状态或冒充已刷新数据；`resolveDue` 仅在返回 `fresh.resetAt !== target.resetAt || fresh.remaining > target.minRemaining` 时视为真实刷新，否则 `fresh = null` 优雅降级为「已到重置时间 / quota reset time reached」，绝不出现「已刷新 · 当前剩 0%」的自相矛盾文案；并移除 `resolveDue` 对 `state.targets` 的重复写入，由有效非 stale 响应的 `observe(payload)` 统一维护。
- 浮窗文案 `toastLineText(entry, L)` 先通过 `L.windowLabels[entry.windowLabel] ?? entry.windowLabel` 映射窗口标签再传给 `toastRefreshed` / `toastReached`：中文 weekly / monthly 为「周 / 月」，英文为「Weekly / Monthly」，修复 weekly / monthly 弹窗中英混杂（`windowLabels` 同步更新）。
- 监控状态新增脱敏 `account: string | null`（仅保存 `payload.account?.label`，绝不存 AK/SK）：收到 `payload.code === 'MISSING_CREDENTIALS'` 时清空 `state.targets = {}` 与 `state.account = null` 并落盘（保留 `mode` / `lang` / `notified`），避免清除凭据后旧目标 24h 内误弹；有效火山响应的脱敏账号标签与非空旧 `state.account` 不一致时先清空旧账号 `targets` 再记录新账号窗口。
- 浮窗 `.arku-toast` 的 `max-width` 改为 `min(340px, calc(100vw - 32px))` 防窄屏溢出；`toastRoot` 绑定 `keydown` 监听，焦点在浮窗内按 `Escape` 调用 `dismissToast()` 关闭。

### Changed
- README 中英「复制诊断 / Copy diagnostics」字段说明补齐 `showOtherPlans`、`notifyOnReset` 与 `host` 行的 `dshVersion`（缺失 `none`）。
- 测试 126 → 132 项：新增停留在火山模型时周期前滚直接弹窗且无二次校验 / 后续 check 不重复、校验返回 stale 旧快照或相同 resetAt 且余量未增时降级、weekly / monthly 双语标签（刷新与降级）、`MISSING_CREDENTIALS` 清空目标与 `account.label` 切换隔离、Escape 关闭浮窗与窄屏 `max-width`，以及 v1.5.1 版本 / 市场索引 / 文档同步校验。

## [1.5.0] - 2026-12-28

### Added
- 跨模型「额度刷新」常驻提醒：新增 `notifyOnReset` 配置（`z.string().default('all').volatile()`；读取时规范化为 `'off' | 'low' | 'all'`，非法值回退 `'all'`；同步 `cordis.patch.yml: notifyOnReset: all`）。`/api/ark-plan-usage` 的正常响应、`MISSING_CREDENTIALS` 响应与**非火山短路分支**均透传 `config: { lowBalanceWarn, locale, showOtherPlans, notifyOnReset }`；非火山分支仍不读凭据、不发任何上游请求。
- 插件级单例重置监控器：`apply(ctx)` 顶层创建（不依赖 `conversation.composer.dock` 是否挂载、不依赖 `isVolc`），并通过 `ctx.on('dispose')` 在卸载时清理定时器、`visibilitychange` 监听与浮窗 DOM。
- 本地持久化跟踪：`localStorage` key `arku:reset-watch:v1`（全部存取包裹 `try/catch`，不可用时降级为内存状态）；每个已订阅窗口（`5h` / `weekly` / `monthly`，忽略 `daily`）记录 `{ product, label, windowLabel, resetAt, minRemaining, provider, updatedAt }`——同一 `resetAt` 周期取 `Math.min(oldMinRemaining, currentRemaining)`，`resetAt` 变更时重置为当前余量；同步保存最近 `mode`（`notifyOnReset`）与 `lang`（`zh` / `en`），重启后直接进入非火山对话也能沿用。
- 零轮询本地时钟检测：每 30 秒纯本地比对，并监听 `visibilitychange` 切回前台立即检查；等待期间零网络请求。`resetAt + 5s` 容差判定触发：`off` 不提醒；`low` 仅当 `minRemaining <= 20`（含耗尽 `0`）；`all` 仅当 `minRemaining < 100`（跳过完全未动用的 `100%` 窗口）；命中即写入 `notified`（键 `${product}:${windowLabel}:${resetAt}`，上限保留最近 64 条）并落盘；超过 24 小时的陈旧目标静默删除、不弹窗。
- 到点一次性只读校验：同一 tick 多个窗口同刻跨点时按 `provider` 合并，至多发起 1 次独立后台 `fetch('/api/ark-plan-usage?refresh=1&provider=…')`（`cache: 'no-store'`，绝不干扰 `ArkPlanUsageEntry` 的 `state` / `loadSeqRef`）；成功时回写新周期 `resetAt` / `minRemaining` 并显示「… 额度已刷新 · 当前剩 N%」，失败 / 离线 / 无凭据优雅降级为「… 额度已到重置时间」仍弹出提醒；同一时刻多窗口合并于同一张浮窗。
- 常驻应用内浮窗：直接挂载 `document.body`（`position: fixed; right: 16px; bottom: 16px; z-index: 1200; max-width: 340px`），复用 `ensureStyle()` 注入 `.arku-toast*` 样式（`--dsw-alias-bg-l2`、`--dsw-alias-border-l2`、`--dsw-alias-shadow-md`、`--dsw-alias-label-primary/secondary`、`--dsw-alias-state-business-primary`）；仅用 `createElement` / `createElementNS` + `textContent`（无 `innerHTML`）；含 `GaugeIcon`、双语标题（火山方舟额度已刷新 / Volcengine Ark quota refreshed）、逐行明细、「知道了 / Got it」与右上角 ×，不自动消失，旧浮窗未关闭时新条目合并进同一节点。
- 后台系统通知补位：仅在 `document.hidden === true` 且 `Notification.permission === 'granted'` 时尝试 `new Notification(title, { body, tag })`，全程 `try/catch` 静默容错；绝不主动调用 `Notification.requestPermission()`。
- 诊断文本：`config:` 行补入 `showOtherPlans` 与 `notifyOnReset`；`host:` 行补入 `dshVersion`（缺失输出 `none`）；仍严格保持白名单脱敏字段。
- 测试 117 → 126 项：Host 覆盖 `notifyOnReset` 默认值 / 非法值规范化 / 正常、`MISSING_CREDENTIALS`、非火山短路三路透传（非火山零上游请求、不读凭据）；Client 覆盖跨模型记录→切非火山（pill 隐藏、等待期零轮询）→跨点一次性校验→常驻浮窗（中英）→手动关闭、三档策略（含 0 与 100% 跳过）、5h/weekly/monthly 全覆盖与同刻合并、旧浮窗追加同一根节点、校验失败降级、持久化去重（含重启）/ 24h 清理 / 64 条上限、后台通知（hidden / granted / 异常 / 中英）、`ctx.on('dispose')` 清理、未挂载 dock 沿用持久化 mode/lang、localStorage 抛错降级、诊断新字段；Release 校验版本 / 市场索引 / Config / cordis.patch.yml / 中英 README / CHANGELOG 同步。

### Changed
- `README.md` / `README.en.md` 同步新增 `notifyOnReset` 配置项与跨模型重置提醒说明；`package.json` / `market/index.json` 升至 1.5.0；`cordis.patch.yml` 与 `Config` 键一致性校验通过。

## [1.4.0] - 2026-12-28

### Added
- 场景化控制台直达链接（仅浮层内、火山引擎官方标准地址、不带账号或敏感参数、`target="_blank" rel="noopener noreferrer"`）：余额区次级行「去费用中心 / Billing console」→ `https://console.volcengine.com/finance/overview`；套餐窗口耗尽或出现配速预警时「查看方舟套餐 / Ark console」→ `https://console.volcengine.com/ark`；余额缺账单权限 / 凭证权限错误（401/403）与设置面板「所需 IAM 只读权限」折叠区「打开 IAM 控制台 / Open IAM」→ `https://console.volcengine.com/iam/usermanagement/user`。
- 浮层内常态温和配速参考（仅 `PlanSection`、次级 `.arku-note`）：未触发 `exhaustsBeforeReset` 且未耗尽时，对 `pace.basis === 'window-delta'` 且 `ratePerHour > 0`、`etaMs > 0` 的窗口优先 5h、否则最紧窗口显示「5h 当前配速 ~12 AFP/h · 预计可用 6h20m」（Coding Plan `~15%/h`；英文 `5h pace ~12 AFP/h · ~6h20m left`）；L1 常驻条逻辑与文案不变；触发预警时不重复显示。
- 双套餐备选余量按需查看：`showOtherPlans` 配置（默认 `false`，同步 `cordis.patch.yml` 并随 `config` 透传）。开启时 Host 在查询主套餐 / 余额的同时并发附查其它未查询套餐（agent-plan ↔ coding-plan；paygo → `cfg.products`），写入独立 `otherPlans` 字段（仅已订阅且有窗口数据、附带 `pace`，不混入 `items`）；使用独立缓存命名空间（`cacheVariant:'other'`）与单飞签名，不影响主路由缓存与 fallback 语义；关闭时不发额外请求、不返回该字段。Client 浮层主套餐下方以默认收起的 `<details class="arku-details-toggle">` 展示备选套餐摘要（最紧窗口余量）与各窗口 `barRow`；L1 只读 `payload.items`。
- 会话缓存效率深化：`sessionUsageView` 保留 `uncachedInputTokens` / `cacheReadTokens` / `cacheWriteTokens` / `outputTokens` / `inputTokens` / `cacheHitPercent` / `lowCacheHit`；`inputTokens >= 50000` 且（`cacheReadTokens === 0` 或 `cacheHitPercent < 20`）时在会话行尾以 `.arku-warn` 追加「· 缓存命中偏低 / · low cache hit」；会话行原生 `title` 悬浮详单列出未缓存输入 / 缓存读取 / 缓存写入 / 输出 token 四桶完整数值（本地化千分位；中英），正常命中率不增加正文噪音。
- 宿主诊断增强：`/api/ark-plan-usage` 响应附带只读 `host: { configSource: 'configEditor' | 'legacy' | 'none', dshVersion: string | null }`（`dshVersion` 只读 `DSH_INSTALL_DIR/package.json`，包名须为 `@deepseek-ai/dsh`）；客户端 `resolveCredentialService` 返回 `{ service, source }`（`'prop' | 'remote:credentials' | 'remote.credentials' | 'none'`），`buildDiagnosticsText` 新增 `host: configSource=…, credService=…` 行，绝不含敏感数据。

### Fixed
- `plainConfig` 增加 `WeakSet` 环检测（重复引用返回 undefined、不抛错），Date / RegExp 等非普通对象原样返回；`pluginConfigOf` 多匹配时优先未禁用（`disabled !== true`）且 fiber 运行中的条目，全部禁用则忽略，避免旧禁用配置干扰当前生效配置。
- 手动刷新（`refreshWithDebounce`）仅在本次 `load(true)` 成功（未进入 catch 且 `payload?.ok !== false`）后写入防抖时间；失败时不再锁 15 秒，可立即重试；成功后仍受 15 秒防抖保护。
- `CHANGELOG.md` 移除 `## [Unreleased]` 前的 UTF-8 BOM；修正 v1.3.1 测试数量记录为 105 项。

### Changed
- README 中英同步补充 `showOtherPlans` 配置项及控制台链接、温和配速参考、会话缓存低命中提示、备选套餐展示、宿主诊断说明。
- `cordis.patch.yml` 与 `Config` 键一致性校验继续通过（新增 `showOtherPlans`）。
- 测试 105 → 117 项。

## [1.3.1] - 2026-12-28

### Compatibility（DSH 0.4.0-rc.1）
- 实测探测本机已安装 DSH：桌面 app `@deepseek-ai/dsh-desktop@0.4.0-rc.1`、`@deepseek-ai/dsh@0.4.0-rc.1`（`Runtime.getVersion` 回显 `0.4.0-rc.1`），schemastery 3.21.0；原 `engines.dsh: >=0.3.0-rc.4 <0.4.0-0` 被宿主以 `incompatible-version` 拒绝激活，现放宽为 `>=0.3.0-rc.4 <0.5.0-0`（同时保留 0.3.0-rc.4 兼容）。
- Client（`client.js`）：Cordis 关联服务键自 0.4.0 起由 `remote.credentials` 改为 `remote:credentials`（旧点号仅临时兼容）；`inject` 不再包含该关联子服务，保存 / 清除时经 `resolveCredentialService` 按 `ctx.remote.credentials` → `ctx.get('remote:credentials')` → `ctx.get('remote.credentials')` 惰性探测；两代都不可用时仍给出「凭据服务不可用」notice。
- Host（`index.js`）：读取官方插件 `accessMode` / `llm-pi-ai` 的 `providers` 表改用 0.4+ 的 `configEditor.configuration()`（取 `entry.fiber.effectiveConfig` 并递归解包 volatile `.get()` 引用；无 fiber 时回退 `entry.options.config`），并保留旧 `ctx.config?.resolveConfigByPackage` 回退与异常安全降级。
- 确认未变化（按安装包源码 / 类型 / 运行时探测）：`credentialRef` 与 `credentials.resolve(ref) → {value}?`、`launchEnvironmentOf(ctx).get(name) → {value, source}?`、schemastery `.default().volatile()`、`ctx.inject(['webServer'])` 与 `webServer.register({kind:'exact',path,resource})`、`window.__ModuleLoader__.load({id,factory})` 与共享模块表 `react` / `react-dom`、`ctx.slots.inject/register`、`conversation.composer.dock`、`useProjection('modelSelection'|'tokenUsage')` 与两投影字段、全部 `--dsw-*` / `--dsh-*` 变量引用、CSS Anchor Positioning、`z-index: 1100`（原生 stat-dialog / ApprovalPanel 同层）。官方 `dsh-volcengine-plugin` 0.8.6 仍为 `paygo / agent-plan / coding-plan` 三模式、provider `volcengine`（+旧别名 `volcengine-live`），未原生实现额度 / 余额查询。
- 测试桩与 harness：`test/helpers/host-module-stub-loader.mjs` 对齐 0.4.0-rc.1 桩契约；`createHarness` 新增 `configEditor` 注入；`mountClient` 新增 `ctxMode: 'prop' | 'colon' | 'dot' | 'none'` 覆盖新旧关联服务键；`client-smoke` 的 inject 断言同步更新。
- 测试 101 → 105 项。

### Documentation & community（含 v1.3.0 之后未发版的维护改动）
- 社区健康度：新增 `CODE_OF_CONDUCT.md`（Contributor Covenant v2.1 精简双语版，举报渠道为 GitHub Issues / Security Advisories）与 `.github/pull_request_template.md`（变更摘要、验证方式与四条红线自查清单）；二者均不进入 npm 发包（`files` 白名单不变）。
- 发版自动化：`.github/workflows/release.yml` 的发布步骤改用内置 `node` 从 `CHANGELOG.md` 提取当前版本 `## [<version>]` 段落写入 `/tmp/release-notes.md`，以 `--notes-file` 传给 `gh release create`；未匹配到非空段落时回退 `--generate-notes`；已存在 Release 时覆盖上传资产并在提取成功时同步更新 notes。
- README 中英同步：DSH 版本要求区间与实测适配说明更新为 0.4.0-rc.1。

## [1.3.0] - 2026-12-25

### Added
- 保存前防呆：`saveKeys` 在写入 `remote.credentials.set` 之前检查最终 AccessKey ID（输入框或粘贴拆出的 `accessKeyId`）是否以 `ark-` 开头（忽略大小写）；命中即阻止保存、不调用 `remote.set`，并用双语 `notice` 提示改用 IAM 子用户 AccessKey（单独粘贴一个 `ark-…` 推理 Key 同样命中）。
- 插件版本透传：`index.js` 启动时读取一次 `package.json` 的 `version`，`/api/ark-plan-usage` 的成功、`MISSING_CREDENTIALS`、非火山短路、`INTERNAL` 与 405 响应均附带 `version` 字段。
- 一键复制脱敏诊断：视图归约层新增纯函数 `buildDiagnosticsText({ payload, state, testResult, lang })`，只输出白名单脱敏字段（`version`、`lang`、`route: provider/mode/tag`、`account: label/source`、`config: lowBalanceWarn/locale`、`test.ark` / `test.billing` 的 `code (status)`、`error` 错误码列表）；设置面板「测试连接」旁新增「复制诊断 / Copy diagnostics」按钮，调用 `navigator.clipboard.writeText` 并给出双语成功 / 失败 `notice`，剪贴板不可用或被拒绝时优雅降级、不抛未捕获异常。
- 多币种低余额阈值：`lowBalanceWarn` 黄态阈值仅对 `CNY`（或未返回 `currency`）账户生效；`USD` / `JPY` / `HKD` 等外币不再套用人民币默认 `20`；欠费或可用余额 `≤ 0` 在所有币种下仍为红。
- 可解释配速：`pace.ratePerHour > 0` 时配速预警附带估算速率（AFP 窗口 `~18 AFP/h`，Coding Plan 百分比窗口 `~24%/h`；`< 10` 保留 1 位小数、`≥ 10` 取整；中英双语），无速率时退回原文案。
- 发版自动化：`.github/workflows/release.yml` 监听 `push.tags: ['v*']`、`permissions: contents: write`，依次 checkout → setup-node 24 → 校验 tag 与 `package.json` 版本一致 → `node --test` → `npm pack` → 用 runner 内置 `gh release`（无第三方 Action）创建或更新 Release 并上传 `.tgz`（已存在时 `--clobber` 覆盖资产）。
- 社区协作：新增中英双语 `CONTRIBUTING.md`（四条红线、本地检查、发版检查清单）与 `.github/ISSUE_TEMPLATE/feature_request.md`；不纳入 npm 发包文件。

### Fixed
- `sessionUsageView` 可选字段容错：`undefined` / `null` 视为 `0`（省略 `cacheWriteTokens` / `cacheReadTokens` 时不再整行隐藏），仅非空且非有限数字或负数才判无效。

### Changed
- README 中英同步：多币种预警语义、BytePlus / 海外区域自定义 `openApiHost` / `region` 指引、配速估算速率示例、保存前防呆与复制诊断说明。
- 测试 89 → 99 项。

## [1.2.0] - 2026-12-25

### Fixed
- 后台切回前台改用 `load(false)`（移除硬编码 60s 判断与 `load(true)`）：由 Host 按用户配置的 `cacheSeconds` 决定命中缓存或重新拉取。
- `recordSample` 的 10 分钟同值去重加入 `resetAt` 周期比较：跨重置周期的起始 `0` 样本不再被上一周期末尾的 `0` 吞掉（旧快照无 `resetAt` 仍按 null 等价）。
- L1 余额红态与 `availableBalance` 解耦：仅 `arrearsBalance > 0`（缺 `availableBalance`）时同样标红。
- 单飞 key 改用 `accountSig` / `balanceSig`：运行期切换 `region` / `openApiHost` 不再误复用旧参数的在途 Promise；顶层 `fetchedAt` 在 PayGo 路由取 `balance.fetchedAt`，其它路由取 Plan 与 Balance 中较新者。
- `cordis.patch.yml` 补齐 `lowBalanceWarn: 20` 与 `locale: auto`，与 `Config` 对齐；`release.test.mjs` 新增 config 键集合同步校验。

### Added
- 轻量双语 UI（`zh` / `en`）：`Config.locale`（`auto` / `zh` / `en`，非法值规范化为 `auto`）；语言解析优先级 `payload.config.locale` → `document.documentElement.lang` → `navigator.language`（`zh` 开头中文，其余英文）；数字格式随语言（`zh-CN` / `en-US`）；`client.js` 按「i18n 字典 → 格式化纯函数 → view-model 归约 → React 渲染」四层分区，单文件零构建。
- `runTest` 结构化结果：`ark` / `billing` 每域保留中文 `detail` 兼容并补充 `code`（`OK` / `MISSING_PERMISSION` / `INVALID_CREDENTIAL` / `ERROR`）与 `status`；客户端按语言本地化渲染（`testOutcome` 纯函数在 `errors.js`）。
- 会话级信息（仅浮层展开时、余额区块之后）：读取 DSH 宿主 `tokenUsage` 会话投影（`uncachedInputTokens` / `outputTokens` / `cacheReadTokens` / `cacheWriteTokens`），显示「本会话 · 缓存命中 X% · 输入 18.4k / 输出 2.1k」；无缓存读取或总输入为 0 时省略命中率；无投影或无数据时静默不渲染（`sessionUsageView` / `sessionUsageLine` 纯函数）。

### Changed
- `/api/ark-plan-usage` 的 `config` 透传 `{ lowBalanceWarn, locale }`；README 中英文补充 `locale` 配置项、双语 UI 与会话级信息展示说明，移除「仅中文 UI」限制。
- 测试 77 → 89 项：切回前台走 `load(false)`、`recordSample` 跨周期同值 0、仅欠费标红、单飞签名隔离、PayGo `fetchedAt`、英文 `locale` 与自动跟随 `en-US` 的完整渲染、会话用量视图归约与静默降级、`testOutcome`、`cordis.patch.yml` 配置键同步等。

## [1.1.0] - 2026-12-25

### Added
- Host 并行与并发去重：Plan 与 Balance 并行加载；多产品并发查询；`runTest` 两域并行探测；`inFlight` 单飞合并（按 `accountKey + route.mode` 分桶，`refresh=true` 可复用进行中的同参数刷新）。
- `lowBalanceWarn` 配置（默认 `20`，`0` 关闭）随响应透传给前端；L1 pill 余额语义：欠费或可用余额 ≤ 0 为红，低于阈值且非错误态为黄。
- Coding Plan 百分比窗口按 `used = percent / total = 100` 归一化参与配速（单位 `%/h`），支持 `exhaustsBeforeReset` 预警。
- 快照采样记录可选 `resetAt` 周期字段；`paceOf` 的 `window-delta` 仅在同一 `resetAt` 周期内差分（旧快照无字段时按 used 单调性兜底），防止跨重置周期污染。
- 前端：倒计时归零自动补刷一次并短暂显示「已刷新」；`visibilitychange` 后台静默降频（不可见时暂停轮询与 tick，切回前台立即更新并按需补刷）；日限额在三窗口下方单行展示（余量与重置倒计时）；设置表单支持 Enter 保存；`notice` 增加 `aria-live`。

### Changed
- `classifyProvider`：空 `providerId` 按非火山处理（不发请求、不渲染）；`baseURL` 改用 `new URL(...).hostname` 严格匹配 `volces.com` / `bytepluses.com` 主机名后缀（防路径/查询串欺骗）。
- PayGo 路由跳过套餐查询，仅请求账户余额。
- `accountSig` / `balanceSig` 改用账号短哈希 `accountKey`，不再用明文 AK 拼接。
- 快照改为进程内惰性加载一次（首次读写或 `snapshotFile` 配置变化时才读盘）。
- 前端：`providerId` 为空跳过请求；路由切换后报错不沿用旧路由 payload；粘贴框 `onChange` 识别成对 AK/SK 后立即清空；外部点击关闭收敛为单个 `pointerdown` 监听；设置面板 IAM 路径统一为「火山引擎控制台 → IAM · 用户与角色 → 新建/进入子用户 → 创建 AccessKey」。
- 文档：README 中英文同步（`lowBalanceWarn`、新行为、颜色语义修正为黄/红准确表述、IAM 路径统一、合并「隐私与安全」、新增折叠 `Troubleshooting`、英文预览图字段说明等）。
- 测试：新增并行/单飞、PayGo、lowBalanceWarn、跨周期配速、Coding Plan 配速、客户端新状态与交互等用例（共 77 项）。

## [1.0.2] - 2026-12-24

### Fixed
- 底栏 pill：存在路由标签时不再吞掉「未配置 AK/SK / 鉴权失效 / 请求失败 / 暂无数据」等状态文案；鉴权失效同时覆盖余额链路的凭证错误（`invalid-credential`）。
- 非火山模型路由：Host 立即短路返回，不再读取凭据、不再向火山控制面发起任何上游请求。
- Plan 链路 401/403 凭证失效不再被旧快照掩盖（`withStaleItems` 对齐余额链路的确定性结论行为）。
- Plan 缓存只写成功结果（失败不再被缓存 60 秒）；清理不可达的异常处理分支。

### Changed
- 缓存与快照隔离：planCache 按路由模式分桶；lastGood 按套餐合并保留；余额缓存签名与路由解耦。
- 配速快照键加入账号短哈希前缀（不落明文 AK，更换 AK 历史不混算）；原子写临时文件名加进程 / 随机后缀；`recordAndSave` 复用 `pace.js` 的 `recordSample`。
- 配速 `window-delta` 从最新点向前寻找最近一个跨度 ≥5 分钟的采样（5 分钟内连续手动刷新不再误退回平均配速）。
- 凭据解析改为同一来源成对匹配（DSH 凭据库 → 默认环境变量名 → 别名对），不再跨来源混配；新增 `VOLC_SECRET_ACCESS_KEY` 别名；粘贴解析支持空格分隔并按首个冒号拆分。
- `/api/ark-plan-usage(/test)` 非 GET 返回 405；`openApiHost` 强制校验为纯主机名。
- 前端：粘贴识别后立即清空粘贴框、刷新按钮防重复点击并显示「刷新中…」、「测试连接」明确检测已保存凭据、样式节点改为挂载时单例注入。

### Added
- 测试：index.js 集成级单元测试（mock fetch / ctx，零外部依赖）、client.js 状态渲染测试、市场索引与图标一致性校验。
- 文档：README 中英文全面改版（徽章、界面预览图、IAM 指引、已知限制、升级卸载、反馈说明）；Issue 模板；`engines.node` 声明。

## [1.0.1] - 2026-12-18

Documentation, legal, and packaging updates only — **no runtime behavior changes**.

- Rewrote `README.md` as a standard open-source README and added an English translation (`README.en.md`).
- Added `NOTICE.md` (unofficial/trademark disclaimer, third-party references) and this `CHANGELOG.md`.
- Included `README.en.md`, `CHANGELOG.md`, `NOTICE.md`, and `SECURITY.md` in the npm package file list.
- Copyright holder is now "Morris" (`LICENSE`, package author, marketplace index metadata).
- Added a GitHub Actions workflow running `node --test`.
- `market/index.json` now points to the v1.0.1 commit.

## [1.0.0] - 2026-12-18

- Initial public release: composer pill and popover for Volcengine Ark plan quota, reset countdown, and account balance.
- Displayed only on Volcengine Ark models (fixed behavior, no toggle).
- Read-only queries with AK/SK stored in the DSH credential store; no telemetry.
