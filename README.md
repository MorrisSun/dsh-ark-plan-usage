# 火山方舟助手（Volcengine Ark helper）

<p align="center">
  <img src="icon.svg" width="72" alt="火山方舟助手图标">
</p>

[![test](https://github.com/MorrisSun/dsh-ark-plan-usage/actions/workflows/test.yml/badge.svg)](https://github.com/MorrisSun/dsh-ark-plan-usage/actions/workflows/test.yml)
[![Release](https://img.shields.io/github/v/release/MorrisSun/dsh-ark-plan-usage)](https://github.com/MorrisSun/dsh-ark-plan-usage/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
![DSH](https://img.shields.io/badge/DSH-%E2%89%A50.3.0--rc.4-blue)

简体中文 | [English](README.en.md)

DeepSeek Harness **非官方**轻量插件：在火山方舟模型下，于输入框下方显示套餐剩余额度、实时重置倒计时与账户余额。只读查询、零第三方运行时依赖、无构建脚本、零遥测，AK/SK 仅保存在本机（DSH 凭据存储或环境变量），不上传任何第三方。

> **非官方声明**：本项目是独立社区项目，与 DeepSeek、火山引擎 / 字节跳动无任何关联，未获其认可或担保；相关名称与商标归各自权利人所有，详见 [NOTICE.md](NOTICE.md)。

## 界面预览 / Preview

![界面预览 / Preview](docs/preview.png)

> 预览图中的额度、余额、时间与账号掩码均为脱敏后的虚构示意数据。

## 功能

- **底栏 pill**：`[Agent Plan] · 5h剩 78% 2h15m重置 · 余额 ¥64.20` —— 最紧窗口的余量、实时重置倒计时与账户可用余额；错误 / 未配置状态显示对应提示文案。
- **浮层**：5 小时 / 周 / 月三窗口进度条、按 `resetAt` 实时递减的重置倒计时、配速预警、余额明细、脱敏的当前账号、刷新与设置。
- **控制台直达链接**：浮层内按场景提供火山引擎官方控制台外链（只读、零权限、新窗口 `noopener noreferrer`，不带账号或敏感参数）——余额区「去费用中心」、套餐耗尽 / 配速预警时「查看方舟套餐」、缺权限（403）与设置 IAM 折叠区「打开 IAM 控制台」；L1 常驻条不出现链接。
- **浮层配速参考与备选套餐**：未触发预警时以次级灰字显示常态温和配速参考（`5h 当前配速 ~12 AFP/h · 预计可用 6h20m`）；开启 `showOtherPlans` 时主套餐下方可折叠查看其它已订阅套餐余量。
- **会话缓存效率信号**：中长上下文（输入 ≥ 50k tokens）且缓存命中偏低时，会话行尾轻提示「· 缓存命中偏低」，原生 `title` 悬停可看四桶明细。
- **脱敏诊断一键复制**：设置面板「测试连接」旁的「复制诊断」生成可直接粘贴进 GitHub Bug Report 的精简文本（插件版本、界面语言、路由、掩码账号与来源、配置摘要 `lowBalanceWarn` / `locale` / `showOtherPlans` / `notifyOnReset`、宿主适配 `configSource` / `credService` / `dshVersion`、测试连接结构化状态、当前错误码）；绝不含 AK/SK、原始错误 message 或日志。
- **保存前防呆**：拦截 `ark-` 开头的方舟推理 API Key（它不能查询额度 / 余额），不写入凭据库并给出中英提示。
- **仅火山方舟模型显示**：切到 DeepSeek 等其他模型自动隐藏（固定行为，无开关）。
- **跨模型额度刷新提醒**：独立于底栏的插件级监控器记住各套餐窗口的重置时间与本周期最低剩余；跨过 `resetAt + 5s` 后在右下角弹出常驻浮窗（「火山方舟额度已刷新」，附最新余量或降级文案），提供 `notifyOnReset: all / low / off` 三档策略；等待期间只做本地时钟比对、零网络请求，非火山模型下 pill 仍完全不渲染。
- **只读、最小权限**：只调用火山引擎 OpenAPI 只读查询接口；不修改任何云端资源、不注册模型路由、不向 LLM 注入工具。
- 零第三方运行时依赖、纯 ESM JS、无构建 / 安装脚本。

## 环境要求

- DeepSeek Harness：`engines.dsh >=0.3.0-rc.4 <0.5.0-0`（涵盖 0.3.x / 0.4.x 及预发布；已对照本机探测到的 **0.4.0-rc.2** 安装包运行时 / 类型 / 源码完成适配，同时保留 0.3.0-rc.4 兼容）。
- 会话使用火山方舟模型路由：
  - 官方 `dsh-volcengine-plugin`（provider `volcengine`），按其 `accessMode` 贴 Agent Plan / Coding Plan / PayGo 标签；
  - 或 `llm-pi-ai` 自定义路由：`baseURL` 指向 `volces.com` / `bytepluses.com`，其中路径含 `/api/plan` → Agent Plan、`/api/coding` → Coding Plan、其余 → PayGo；
  - provider ID 以 `ark` 开头或含 `volc` 的路由按火山处理（无标签，平铺展示）。
- 火山引擎 IAM 子账号的 **AccessKey（AK/SK）**，建议仅授予只读策略（见下方「配置凭据」）。

## 安装

### 方式一：插件索引（推荐）

1. 在 DSH 插件页启用实验性的「自定义插件索引」。
2. 打开「发现」→「添加索引源」，填入：

   ```text
   https://raw.githubusercontent.com/MorrisSun/dsh-ark-plan-usage/main/market/index.json
   ```

3. 搜索「火山方舟助手」并安装。

### 方式二：命令行（GitHub 源码）

```sh
dsh plugin --profile <profile> add github:MorrisSun/dsh-ark-plan-usage
```

- 将 `<profile>` 换成你要安装的 profile 名（例如 `web` 或 `desktop`）。
- 需要锁定版本时写 `github:MorrisSun/dsh-ark-plan-usage#<commit>`。
- 本插件为纯 ESM JavaScript，**没有构建步骤**：不需要 `prepare` 脚本，也不需要 pnpm `allowBuilds` 授权。
- `dsh plugin add` 需要本机已安装 `dsh` CLI；桌面端也可以在插件页的「添加插件」里使用上面的 `github:` 地址。

### 方式三：Release 预构建包

从 [Releases 最新版](https://github.com/MorrisSun/dsh-ark-plan-usage/releases/latest) 下载 `dsh-ark-plan-usage-<版本>.tgz`，然后：

```sh
dsh plugin --profile <profile> add ./dsh-ark-plan-usage-<版本>.tgz
```

安装后确认插件已启用。若底栏未立即出现，按一次 **F5** 刷新页面（DSH 热重载后的前端重绘时机）。

## 配置凭据

1. 切换到火山方舟模型，底栏会出现未配置提示：有路由标签时显示 `[Agent Plan] · 未配置 AK/SK`（或对应标签），无标签路由显示 `火山方舟助手 · 未配置 AK/SK`。
2. 点击 pill → 在「粘贴 AK/SK」里粘贴 `AK:SK`（也支持空格、逗号、分号或两行分隔；识别成功会自动填入并清空粘贴框）→「保存」。
3. 点「测试连接」核对两域权限：方舟权限、账单权限分别返回 200 / 401 / 403 的可读说明（检测的是**已保存**的凭据）。
4. 「清除」删除保存的 AK/SK（之后回退到环境变量：`ARK_ACCESS_KEY_ID` / `ARK_ACCESS_KEY_SECRET` 优先，其次回退到 `VOLC_*` / `VOLCENGINE_*` 别名对）。

<details>
<summary><strong>IAM 最小权限配置指引（推荐）</strong></summary>

1. 登录火山引擎控制台，进入「IAM · 用户与角色」→ 新建**子用户**（不要用主账号 AK）。
2. 给该子用户授予两个**只读**系统策略：
   - `ArkReadOnlyAccess`（套餐额度与档位）
   - `BillingReadOnlyAccess`（账户余额）
3. 在子用户详情页创建 **AccessKey**：AccessKey ID 与 Secret Access Key 成对生成；Secret 只在创建时完整显示一次，请当场保存。
4. 回到插件设置，粘贴 `AK:SK` 并保存；点「测试连接」应看到方舟权限、账单权限均为「正常（200）」。

⚠️ **不要使用方舟推理 API Key（`ark-` 开头）**：它无法调用余额 / 额度查询接口。
若怀疑 AK/SK 泄露，立即在火山引擎控制台禁用或轮换该 AccessKey。

</details>

### 环境变量（可选）

也可以不经过界面，在启动 DSH 前设置环境变量。读取优先级与代码一致：**DSH 凭据库 → 默认变量名（`ARK_ACCESS_KEY_ID` / `ARK_ACCESS_KEY_SECRET`）→ 别名变量对（`VOLC_*` / `VOLCENGINE_*`）**；同一来源必须 AK/SK 成对，缺一即跳过，不会跨来源混配。在插件设置里「清除」凭据后，会回退到环境变量：默认变量名优先，其次回退到别名对。

| 用途 | 变量名 |
| --- | --- |
| 默认引用名（最高优先） | `ARK_ACCESS_KEY_ID` + `ARK_ACCESS_KEY_SECRET` |
| 别名对（依次尝试） | `VOLC_ACCESS_KEY` + `VOLC_SECRET_KEY`；`VOLC_ACCESSKEY` + `VOLC_SECRETKEY`；`VOLC_ACCESS_KEY_ID` + `VOLC_SECRET_KEY`；`VOLCENGINE_ACCESS_KEY` + `VOLCENGINE_SECRET_KEY`；`VOLC_ACCESS_KEY` + `VOLC_SECRET_ACCESS_KEY` |

> 请勿将 AK/SK 写入仓库、聊天记录、Issue 或截图。

## 使用说明

- **底栏 pill**：`[Agent Plan]` / `[Coding Plan]` / `[PayGo]` 为路由标签；随后是最紧窗口的余量与实时重置倒计时；最后是账户可用余额。
  - 颜色语义：进度条使用率 **≥ 85%** 或**预计在重置前耗尽**（`exhaustsBeforeReset`）变**黄**；仅窗口已耗尽、鉴权失效、请求失败为**红**。余额维度：真实欠费（`arrearsBalance > 0`）或负余额（`availableBalance < 0`）一律红；可用余额 `= 0` 且未欠费时仅纯按量路由（`paygo`）或当前无已订阅套餐窗口才红（订阅套餐 Agent / Coding Plan 下现金 ¥0.00 是常态，不标红）；可用余额大于 0 且低于 `lowBalanceWarn`（默认 20，`0` 关闭）为黄（仅在非 error 态生效）。Agent Plan 日限额（`AFPDaily`）用尽时 pill 右上角出现小黄点（浮层标题显示「日限额已用尽」）。
  - 多币种：`lowBalanceWarn` 黄态阈值仅对 `CNY` 账户（或未返回 `currency` 字段时）按数值生效；`USD` / `JPY` / `HKD` 等外币账户不会套用人民币默认 `20` 而误变黄。欠费（`arrearsBalance > 0`）或负余额在**所有币种**下仍为红；订阅套餐 `¥0` / `$0`（未欠费）不再标红。
  - 状态提示：未配置 AK/SK、鉴权失效、请求失败、暂无数据等状态会直接显示在 pill 上（保留路由标签）。
- **浮层**（点击 pill）：三窗口进度条（AFP 套餐显示「剩 X / 总量」，Coding Plan 仅显示百分比，并以百分比归一化参与配速）、配速预警、日限额余量与重置倒计时（Agent Plan 返回 `daily` 时在三窗口下方以单行展示）、余额明细、当前账号（`AKLT…后4位`）、「刷新」（15 秒防抖，刷新中显示「刷新中…」）与「设置」。
  - 配速预警在 `pace.ratePerHour > 0` 时附带估算速率：AFP 窗口如 `5h按当前配速（~18 AFP/h）2h15m 后耗尽，早于重置`，Coding Plan 百分比窗口如 `5h按当前配速（~24%/h）2h15m 后耗尽，早于重置`（英文 `5h runs out in 2h15m (~18 AFP/h), before reset` / `(~24%/h)`）；速率 `< 10` 保留 1 位小数、`≥ 10` 取整，无速率时退回不带括号的原文案。
  - 常态温和配速参考：未触发 `exhaustsBeforeReset` 且未耗尽时，对 `pace.basis === 'window-delta'` 且 `ratePerHour > 0`、`etaMs > 0` 的窗口，优先取 5h（否则最紧窗口）以 `.arku-note` 次级灰字显示「5h 当前配速 ~12 AFP/h · 预计可用 6h20m」（Coding Plan `~15%/h`；英文 `5h pace ~12 AFP/h · ~6h20m left`）；触发预警时不重复显示。L1 常驻条不显示。
  - 控制台直达链接（仅浮层）：余额区次级行「去费用中心」→ `https://console.volcengine.com/finance/overview`；窗口已耗尽或配速预警时「查看方舟套餐」→ `https://console.volcengine.com/ark`；余额缺账单权限 / 凭证权限错误（401/403）与设置面板「所需 IAM 只读权限」折叠区「打开 IAM 控制台」→ `https://console.volcengine.com/iam/usermanagement/user`。均为官方标准地址、`target="_blank" rel="noopener noreferrer"`，不拼账号或敏感参数（英文标签 Billing console / Ark console / Open IAM）。
  - 备选套餐余量（需 `showOtherPlans: true`）：浮层主套餐下方默认收起 `<details>`「其它已订阅套餐（Coding Plan · 5h剩 92%）」，展开复用进度条显示各窗口余量与重置倒计时；备选套餐单独在 Host 响应 `otherPlans` 字段，绝不进入 L1 常驻条、`tightestWindow` 或颜色语义。
- **会话级信息**（仅浮层内、余额区块之后）：当 DSH 宿主提供 `tokenUsage` 会话投影时，底部显示一行「本会话 · 缓存命中 X% · 输入 18.4k / 输出 2.1k」（按 `uncachedInputTokens + cacheReadTokens + cacheWriteTokens` 计算总输入，`cacheReadTokens / 总输入` 为命中率；无缓存读取或总输入为 0 时省略命中率）。宿主未提供该投影或会话暂无用量数据时整行**静默不显示**，绝不占用 L1 常驻条。中长上下文（`inputTokens >= 50000`）且缓存命中偏低（`cacheReadTokens === 0` 或命中率 `< 20%`）时，行尾以 `.arku-warn` 追加「· 缓存命中偏低 / · low cache hit」；原生 `title` 悬停详单列出未缓存输入 / 缓存读取 / 缓存写入 / 输出 token 四桶数值（正常命中率不加正文噪音）。
- 点击外部或按 **Esc** 关闭浮层；设置展开 / 收起时浮层自动重新定位。
- **界面语言**：内置中文 / English 双语；按 `locale` 配置（`zh` / `en` / `auto`）→ `document.documentElement.lang` → `navigator.language` 的顺序解析，`zh` 开头用中文、其余英文；数字格式随语言切换（`zh-CN` / `en-US`）。
- **保存前防呆**：`保存` 前若最终 AccessKey ID（输入框或粘贴拆出的 `accessKeyId`）以 `ark-` 开头（忽略大小写），或粘贴框里只有一个 `ark-…` 推理 Key，则直接阻止保存、不写入凭据库，并提示改用 IAM 子用户 AccessKey。
- **复制诊断**（设置面板，`测试连接` 旁）：点击「复制诊断 / Copy diagnostics」把脱敏文本写入剪贴板并提示成功；剪贴板不可用或被拒绝时给出优雅失败提示（不抛异常）。诊断文本字段：`version`、`lang`、`route: provider/mode/tag`、`account: label/source`、`config: lowBalanceWarn/locale/showOtherPlans/notifyOnReset`、`host: configSource=configEditor|legacy|none, credService=prop|remote:credentials|remote.credentials|none, dshVersion=<version>|none`（只读宿主适配诊断，不含敏感数据）、`test.ark` / `test.billing` 的 `code (status)`、`error` 错误码列表（`none` 表示无）。
- 数据更新：成功结果缓存 60 秒；插件显示时每 5 分钟轮询、30 秒更新倒计时；页面不可见（后台）时暂停轮询与倒计时，切回前台立即更新倒计时并调用 `load(false)`（由 Host 按配置的 `cacheSeconds` 决定命中缓存或重新拉取）。倒计时归零（`resetAt` 跨过当前时间）后自动补刷；若上游周期延迟滚动，同一重置点按 30s 最多自动重试 3 次、`resetAt` 真正更新后解除；重置监控器后台校验拿到真实新周期时立即把最新数据推给底栏，红字 / 旧百分比不再残留。Plan 与余额并行请求、并发去重（同一签名含 `accountKey`、`route.mode`、`region`、`openApiHost` 的进行中请求复用）。PayGo 路由仅查询余额、跳过套餐查询。网络 / 上游失败保留上次成功快照并提示「更新失败，显示 MM-DD HH:mm 的快照」；401/403 等确定性错误直接显示，不用旧数据掩盖；未配置凭据时不会显示假 ¥0。

## 常见问题（Troubleshooting）

<details>
<summary>安装后底栏没有出现？</summary>

- 仅火山方舟模型显示：切到火山方舟模型（官方 `dsh-volcengine-plugin` 或自定义 `llm-pi-ai` 路由）。
- 刚启用插件或重载后按 **F5** 刷新页面。
- 自定义 `baseURL` 的主机名必须指向 `volces.com` 或 `bytepluses.com`（严格主机名校验）；路径含 `/api/plan` → Agent Plan、`/api/coding` → Coding Plan、其余 → PayGo。
</details>

<details>
<summary>提示 401 鉴权失败？</summary>

- 确认填的是火山引擎 AccessKey（AK/SK），**不是** `ark-` 开头的方舟推理 API Key。
- AK/SK 必须成对有效；可在设置里重新粘贴保存后点「测试连接」查看两域结果。
</details>

<details>
<summary>余额显示「缺少账单只读权限」？</summary>

- 给 IAM 子账号授予 `BillingReadOnlyAccess`（余额）；套餐还需要 `ArkReadOnlyAccess`。保存后刷新。
</details>

<details>
<summary>没有配速预警？</summary>

- 需要同一 `resetAt` 周期内、间隔至少 5 分钟的两次有效采样；刚重置或采样不足时不会预警。
- Agent Plan（绝对用量）与 Coding Plan（按百分比归一化为 `%/h`）均支持配速；无 `resetAt` 时不预警。
</details>

- **跨模型额度刷新提醒（`notifyOnReset`）**：监控器为插件级单例，不依赖底栏是否挂载或当前模型。收到火山模型有效响应（开启 `showOtherPlans` 时含 `otherPlans`）后，把每个已订阅窗口（`5h` / `weekly` / `monthly`，忽略 `daily`）的 `resetAt` 与本周期最低剩余记录到 `localStorage`（key `arku:reset-watch:v1`，不可用时降级内存状态），并保存最近策略与语言；切换到 DeepSeek 等非火山模型后 pill 仍完全不渲染，等待期间每 30 秒仅做本地时钟比对（`visibilitychange` 回前台立即检查），**零网络请求**。跨过 `resetAt + 5s` 后按 `provider` 合并发起至多 1 次 `refresh=1` 只读校验：成功回写新周期并显示「Agent Plan 5h 额度已刷新 · 当前剩 100%」；失败 / 离线 / 无凭据降级为「Agent Plan 5h 额度已到重置时间」仍提醒。策略：`off` 不提醒；`low` 仅最低剩余 `≤ 20%`（含耗尽 0）提醒；`all` 仅本周期实际有消耗（`< 100%`）提醒。同一 `product:window:resetAt` 持久化去重（保留最近 64 条），超过 24h 的陈旧目标静默清理。浮窗挂载页面右下角（`z-index: 1200`、仅 `createElement` + `textContent`），**常驻不自动消失**，含 `GaugeIcon`、标题、明细行、「知道了」与 ×；多个窗口同刻刷新或后续新到期窗口合并进同一张浮窗，仅手动关闭才移除。仅当页面隐藏且系统通知已授权时尝试 `new Notification`（不主动请求通知权限）。提醒跟踪状态仅存本机 `localStorage`，不含 AK/SK 或账号数据。

## 配置（Config）

在插件管理器的插件配置中修改；默认值适用于大多数用户。

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `accessKeyIdEnv` / `accessKeySecretEnv` | `ARK_ACCESS_KEY_ID` / `ARK_ACCESS_KEY_SECRET` | AK/SK 的 DSH 凭据引用名 |
| `region` / `openApiHost` | `cn-beijing` / `open.volcengineapi.com` | 火山引擎控制面区域与主机（`openApiHost` 只接受纯主机名；高级用户修改） |
| `products` | `[agent-plan, coding-plan]` | 路由无法判定时按顺序查询的套餐 |
| `includeBalance` | `true` | 是否查询账户余额 |
| `showOtherPlans` | `false` | 为 `true` 时浮层内按需附查并折叠展示其它已订阅套餐余量（默认关闭，不发额外上游请求） |
| `cacheSeconds` | `60` | 成功结果缓存秒数（10–3600） |
| `requestTimeoutMs` | `15000` | 单次控制面请求超时毫秒（1000–60000） |
| `lowBalanceWarn` | `20` | 可用余额大于 0 且低于该值时 pill 变黄（仅 `CNY` 或未返回 `currency` 时生效；`0` 关闭；订阅套餐 `¥0` 未欠费不变黄 / 红） |
| `locale` | `auto` | 界面语言：`auto`（跟随宿主）/ `zh` / `en` |
| `notifyOnReset` | `all` | 额度刷新到点提醒策略：`all`（本周期实际有消耗 `< 100%` 的窗口）/ `low`（仅最低剩余 `≤ 20%`，含耗尽 0）/ `off`（关闭）；非法值回退 `all` |
| `snapshotFile` | 空（默认 `~/.dsh/ark-plan-usage/pace-snapshots.json`） | 配速快照文件路径 |

## 隐私与安全（Privacy & security）

- **不收集、不上传任何数据给本项目作者或第三方分析服务**；无遥测、无广告、无额外 Cookie。
- 唯一的对外请求由插件 Host 直接发往 `https://<openApiHost>`（默认 `open.volcengineapi.com`），使用你的 AK/SK 签名调用 `GetAFPUsage`、`GetCodingPlanUsage`、`QueryBalanceAcct` 三个只读接口，属于你与火山引擎之间的直接通信，受火山引擎服务条款与隐私政策约束。
- 本地存储：
  - **AK/SK**：DSH 凭据存储（默认引用 `ARK_ACCESS_KEY_ID` / `ARK_ACCESS_KEY_SECRET`），只由 Host 读取，不下发浏览器、不写日志。
  - **配速快照**：`~/.dsh/ark-plan-usage/pace-snapshots.json`，只保存各套餐窗口的用量采样（时间戳、已用量、总量、`resetAt` 周期）；键带账号短哈希前缀（不可逆），不落明文 AK / 账号 ID，更换 AK 后历史互不混算。
- 插件 HTTP 路由仅两个只读 `GET`：`/api/ark-plan-usage`（+ `?refresh=1&provider=`）与 `/api/ark-plan-usage/test`；无修改类接口，非 GET 返回 405，未认证请求由 DSH Web 层返回 401。前端渲染全部使用 React 文本节点（无 `innerHTML` / `eval`）；无安装脚本、无运行时第三方依赖。
- 仅需只读火山权限；请求经 HTTPS 发送；`openApiHost` 强制校验为纯主机名；凭据按来源成对匹配、不混配。
- 请仅使用你有权访问的火山引擎账号与凭据，并遵守适用法律法规与火山引擎服务条款。
- 漏洞报告与安全边界见 [SECURITY.md](SECURITY.md)（请私密报告，勿在公开 issue 贴密钥）。

## 已知限制 / Limitations

- 已对照 DSH 0.3.0-rc.4 与本机 0.4.0-rc.2（安装包运行时 / 类型 / 源码实测）完成适配；DSH 仍处于快速迭代期，升级后建议先运行 `node --test` 并回归本插件。
- 上游 API 或火山方舟插件的变更可能导致数据不可用；本插件为非官方项目，不提供任何担保（见 MIT 许可）。
- 不包含以下待上游确认的能力：免费推理额度、Team 席位额度、`~/.arkcli` 登录态回退、路由级独立 AK/SK。

## 升级与卸载

- **升级**：插件管理器里检查更新；索引安装的用户在「发现」里重新安装新版本；CLI 用户重跑 `dsh plugin add`（锁定 commit 时更新 commit）。变更记录见 [CHANGELOG.md](CHANGELOG.md)。
- **卸载**：卸载前可在设置里「清除」已保存的 AK/SK；随后在 DSH 插件页禁用 / 卸载本插件（之后不再有任何请求）。如需清理配速历史，删除 `~/.dsh/ark-plan-usage/pace-snapshots.json`（不删也无影响）。

## 开发与测试

```sh
node --test
```

纯 ESM JavaScript + Node 内置测试运行器：签名向量、路由识别、配速边界、解析 fixture、快照落盘、宿主集成（mock fetch / ctx）、客户端状态渲染、发布清单。无构建步骤、无第三方运行时依赖。

## 反馈与问题报告

- 问题与建议请提 [GitHub Issues](https://github.com/MorrisSun/dsh-ark-plan-usage/issues)（bug 请使用 bug 模板，附 DSH 版本、插件版本、路由类型与**脱敏**的「测试连接」结果）。
- **请勿**在 issue / 讨论中粘贴 AK、Secret Access Key、完整请求头或含密钥的日志；安全漏洞请按 [SECURITY.md](SECURITY.md) 私密报告。

## 许可与声明

- 代码与文档以 **MIT License** 发布，见 [LICENSE](LICENSE)。
- 第三方接口、参考实现、商标与非官方声明见 [NOTICE.md](NOTICE.md)。
