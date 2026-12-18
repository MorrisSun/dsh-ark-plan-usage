# Security Policy

## 报告漏洞

请不要在公开 issue、讨论或 PR 中披露漏洞细节或任何 AK/SK。请通过本仓库的 GitHub Security Advisories 私密报告：
https://github.com/MorrisSun/dsh-ark-plan-usage/security/advisories/new

## 安全边界

- 本插件只用火山引擎 AccessKey（AK/SK）调用只读控制面接口（`GetAFPUsage`、`GetCodingPlanUsage`、`QueryBalanceAcct`）；不需要也不接受方舟推理 API Key（`ark-` 开头）。
- 密钥只应保存在 DSH 凭据存储（默认引用 `ARK_ACCESS_KEY_ID` / `ARK_ACCESS_KEY_SECRET`）或启动环境变量中；插件不会把密钥下发到浏览器，也不会写入日志。
- 若怀疑 AK/SK 泄露：立即在火山引擎控制台禁用/轮换该 AccessKey，并在插件设置里点「清除」（或在 DSH 凭据存储中删除对应引用）。
- 建议 IAM 子账号只授只读系统策略 `ArkReadOnlyAccess` 与 `BillingReadOnlyAccess`。

## 支持的版本

当前发布版本 v1.0.0；仅在该版本与 DSH 0.3.0-rc.4 上验证。
