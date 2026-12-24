# Changelog

## [Unreleased]

（暂无）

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
- 文档：README 中英文全面改版（徽章、预览占位、IAM 指引、已知限制、升级卸载、反馈说明）；Issue 模板；`engines.node` 声明。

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
