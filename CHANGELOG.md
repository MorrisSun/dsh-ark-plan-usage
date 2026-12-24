# Changelog

## [Unreleased]

（暂无）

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
