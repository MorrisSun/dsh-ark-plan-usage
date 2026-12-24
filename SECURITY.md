# Security Policy

## Reporting a vulnerability

Please do **not** disclose vulnerability details or any AK/SK in a public issue, discussion, or pull request. Report privately through GitHub Security Advisories:
https://github.com/MorrisSun/dsh-ark-plan-usage/security/advisories/new

请勿在公开 issue、讨论或 PR 中披露漏洞细节或任何 AK/SK。请通过上面的 GitHub Security Advisories 链接私密报告。

## Security boundary / 安全边界

- This plugin only uses a Volcengine AccessKey (AK/SK) to call read-only control-plane APIs (`GetAFPUsage`, `GetCodingPlanUsage`, `QueryBalanceAcct`). It does not need or accept an Ark inference API key (`ark-…`).
- Credentials belong only in the DSH credential store (default references `ARK_ACCESS_KEY_ID` / `ARK_ACCESS_KEY_SECRET`) or startup environment variables. The plugin never sends secrets to the browser and never writes them to logs.
- If you suspect an AK/SK leak: disable or rotate that AccessKey in the Volcengine console immediately, and click **Clear (清除)** in plugin settings (or delete the references in the DSH credential store).
- Prefer an IAM sub-account with only the read-only policies `ArkReadOnlyAccess` and `BillingReadOnlyAccess`.

## Supported versions / 支持的版本

Security fixes target the latest **1.x** release published on the [Releases](https://github.com/MorrisSun/dsh-ark-plan-usage/releases) page.

安全修复只覆盖 Releases 页发布的最新 **1.x** 版本。
