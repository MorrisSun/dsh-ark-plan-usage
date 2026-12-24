# NOTICE

## Unofficial notice and trademarks (English)

"Volcengine Ark helper" / 「火山方舟助手」 is an independent personal community project (`MorrisSun/dsh-ark-plan-usage`).

- It is **not affiliated with, sponsored, endorsed, or guaranteed by** DeepSeek, Volcengine / ByteDance, or their affiliates.
- "DeepSeek", "DeepSeek Harness", "Volcengine", "Volcengine Ark", "Ark", 火山引擎 and 火山方舟 are names or trademarks of their respective owners. They are used here only descriptively, to identify compatibility targets, data sources, and integration points.
- This plugin is not part of any official DeepSeek Harness distribution.

### Third-party interfaces and references

This repository **does not contain** the source code, binaries, or assets of the projects below.

| Project | License / owner | Relationship |
| --- | --- | --- |
| Volcengine OpenAPI (`GetAFPUsage`, `GetCodingPlanUsage`, `QueryBalanceAcct`) | Volcengine; subject to Volcengine OpenAPI terms | The plugin calls these read-only endpoints directly from the user's machine with the user's own AccessKey. Interface and data rights belong to Volcengine. |
| Volcengine OpenAPI V4 signing / `volc-sdk-golang` | Apache License 2.0, Copyright (c) Volcengine | `sign.js` is an independent implementation of the public signing algorithm, aligned with the official SDK's `GetSignRequest` behavior; no SDK source is copied. |
| DeepSeek Harness (DSH) plugin protocol and host types | MIT License, Copyright (c) 2026 DeepSeek | Built against DSH's published Host / Client plugin interfaces. `@deepseek-ai/*` packages are provided by the host and are not redistributed in this package. No DSH source is included. |

### Assets and data

- `icon.svg` is original artwork for this project, released under the MIT License (not a DSH template icon). The small inline `GaugeIcon` used inside the popover/pill follows the gauge-outline glyph of DSH's native ActivityPill (MIT License, Copyright (c) 2026 DeepSeek); `CoinIcon` is original.
- Documentation, test fixtures, and examples are original or fictional; they contain no real accounts, credentials, balances, or usage data.

### Usage note

When using this plugin to access Volcengine services, comply with Volcengine's terms of service, acceptable-use policies, and your organization's compliance requirements. Use only accounts and credentials you are authorized to access. The plugin is provided "as is", without warranty of any kind; see [LICENSE](LICENSE).

---

## 非官方声明与商标（中文）

「火山方舟助手 / Volcengine Ark helper」是独立的个人社区项目，仓库为 `MorrisSun/dsh-ark-plan-usage`。

- 本项目与 DeepSeek（深度求索）、火山引擎（Volcengine）/ 字节跳动及其关联公司**没有任何关联、赞助、认可或担保关系**。
- 「DeepSeek」「DeepSeek Harness」「Volcengine」「火山引擎」「火山方舟」「Ark」「Volcengine Ark」等名称与商标归各自权利人所有。本插件仅在说明兼容对象、数据来源与接入方式时以描述性方式提及这些名称。
- 本插件不是 DeepSeek Harness 官方发行的一部分。

### 第三方接口与参考实现

本仓库**不包含**下列项目的源代码、二进制或资产。

| 项目 | 许可 / 权利人 | 与本插件的关系 |
| --- | --- | --- |
| 火山引擎 OpenAPI（`GetAFPUsage`、`GetCodingPlanUsage`、`QueryBalanceAcct`） | 火山引擎；受火山引擎 OpenAPI 服务条款约束 | 本插件在用户本机直接向 `open.volcengineapi.com` 发起只读查询，使用用户自己的 AccessKey 签名。数据及接口权利归火山引擎所有。 |
| Volcengine OpenAPI V4 签名算法 / `volc-sdk-golang` | Apache License 2.0，Copyright (c) Volcengine | `sign.js` 是对公开签名算法的独立实现，行为与官方 SDK 的 `GetSignRequest` 对齐；未复制其源代码。 |
| DeepSeek Harness（DSH）插件协议与宿主类型 | MIT License，Copyright (c) 2026 DeepSeek | 本插件按 DSH 公开的 Host / Client 插件接口开发（`@deepseek-ai/*` 由宿主提供，不随本包分发）；不包含 DSH 源代码。 |

### 资产与数据

- `icon.svg` 为本项目原创绘制的图形，随项目以 MIT License 发布（非 DSH 模板图标）。浮层 / pill 中的内联 `GaugeIcon` 沿用 DSH 原生 ActivityPill 的 gauge-outline 图形（MIT License，Copyright (c) 2026 DeepSeek）；`CoinIcon` 为本项目原创。
- 文档、测试 fixture 与示例数据均为本项目原创或虚构，不含真实账号、真实 AK/SK、真实余额或真实用量数据。

### 使用提示

- 使用本插件访问火山引擎服务时，请遵守火山引擎的服务条款、可接受使用政策与你的组织内部合规要求；请只使用你有权访问的账号与凭据。
- 本插件按「现状」提供，不附带任何明示或默示担保；详见 [LICENSE](LICENSE)。
