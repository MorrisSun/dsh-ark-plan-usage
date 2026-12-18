# 火山方舟助手

DeepSeek Harness 非官方轻量插件 · **v1.0.0** · [GitHub](https://github.com/MorrisSun/dsh-ark-plan-usage)

在火山方舟模型下，于输入框下方显示套餐剩余额度、重置倒计时与账户余额。仅火山模型显示；不注册模型路由、不维护价目表、不向 LLM 注入工具。

## 安装

- **插件索引（推荐）**：DSH → 插件 → 发现 → 添加索引源 `https://raw.githubusercontent.com/MorrisSun/dsh-ark-plan-usage/main/market/index.json` → 安装「火山方舟助手」。
- **命令行**：`dsh plugin --profile web add github:MorrisSun/dsh-ark-plan-usage`
  - 按你使用的 profile 替换 `web`（桌面端本机为 `desktop`）；需要锁定版本可写成 `github:MorrisSun/dsh-ark-plan-usage#<commit>`。
  - 本插件为纯 JS，无构建步骤，不需要 `prepare` 脚本或 pnpm `allowBuilds` 授权。
- **Release**：[v1.0.0 tgz](https://github.com/MorrisSun/dsh-ark-plan-usage/releases/download/v1.0.0/dsh-ark-plan-usage-1.0.0.tgz)；下载后 `dsh plugin --profile web add ./dsh-ark-plan-usage-1.0.0.tgz`

启用后若底栏未出现，按 F5 刷新页面。

## 使用

1. **切到火山方舟模型**（官方 `dsh-volcengine-plugin` 提供；也支持 `llm-pi-ai` 的火山路由）。其他模型下自动隐藏，无开关。
2. **首次配置**：点击底栏 `火山方舟助手 · 未配置 AK/SK` → 粘贴 `AK:SK` 或分两栏填写 → 保存。
   - 用火山引擎 AccessKey；**不要用方舟推理 API Key（`ark-` 开头）**。
   - 建议 IAM 子账号只授只读 `ArkReadOnlyAccess`（套餐）+ `BillingReadOnlyAccess`（余额）。
   - 也可在启动前设置环境变量 `ARK_ACCESS_KEY_ID` / `ARK_ACCESS_KEY_SECRET`。
3. **看用量**：底栏 pill 形如 `[Agent Plan] 5h剩 78% 2h15m重置 · 余额 ¥64.20`；点击展开套餐三窗口进度、重置倒计时、配速预警、余额明细、当前账号、刷新与设置。
4. **设置**里可「测试连接」（方舟 / 账单权限 200/401/403）、保存、清除。

示例数值与账号掩码均为格式示意，非真实数据。

## 常见问题

| 现象 | 处理 |
| --- | --- |
| 看不到 pill | 需火山方舟模型；确认插件已启用；F5 刷新页面 |
| 未配置 AK/SK | 点 pill → 设置里填写保存 |
| 鉴权失效（红） | AK/SK 无效；重填并「测试连接」 |
| 缺账单只读权限（灰字） | 为 AK 授予 `BillingReadOnlyAccess` 后刷新 |
| 更新失败，显示…快照 | 保留上次成功数据；稍后刷新 |

## 说明

- 仅只读调用火山引擎控制面查询接口；AK/SK 存在 DSH 凭据存储（默认引用 `ARK_ACCESS_KEY_ID` / `ARK_ACCESS_KEY_SECRET`），不下发浏览器、不写日志。
- 缓存 60 秒；显示时每 5 分钟轮询；手动刷新 15 秒防抖。网络/上游失败保留上次快照；401/403 直接显示错误提示。
- 兼容 `engines.dsh >=0.3.0-rc.4 <0.4.0-0`（实测 0.3.0-rc.4）。
- 未包含（待上游确认）：免费推理额度、Team 席位、`~/.arkcli` 回退、路由级独立 AK/SK。
- 安全与反馈：[SECURITY.md](SECURITY.md)；请勿在 issue 中粘贴 AK/SK。许可：MIT。

### 配置（Config）

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `accessKeyIdEnv` / `accessKeySecretEnv` | `ARK_ACCESS_KEY_ID` / `ARK_ACCESS_KEY_SECRET` | AK/SK 的凭据引用名 |
| `region` / `openApiHost` | `cn-beijing` / `open.volcengineapi.com` | 控制面区域与主机 |
| `products` | `[agent-plan, coding-plan]` | 未知路由时查询的套餐 |
| `includeBalance` | `true` | 是否查余额 |
| `cacheSeconds` | `60` | 缓存秒数 |
| `requestTimeoutMs` | `15000` | 控制面请求超时（毫秒） |
| `snapshotFile` | 空（`~/.dsh/ark-plan-usage/pace-snapshots.json`） | 配速快照文件 |

在插件管理器的插件配置里修改即可，默认值适用于大多数用户。
