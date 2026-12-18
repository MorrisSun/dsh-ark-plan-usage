# 火山方舟助手 · DeepSeek Harness 插件

> 当前版本：**v1.0.0 正式版** · 作者：MorrisSun · 仓库：https://github.com/MorrisSun/dsh-ark-plan-usage

非官方轻量插件（与 `dsh-volcengine-plugin` 官方火山方舟插件配合使用）：在输入框下方显示火山方舟账户可用余额、Coding/Agent Plan 剩余额度与重置节奏。

- **只在火山方舟模型下显示**（固定行为，不提供常驻选项）；切到 DeepSeek 等其他模型时自动隐藏。
- 不注册模型路由、不维护价目表、不打包外部二进制、不向 LLM 注入工具，零上下文 Token 消耗。
- 只读查询，只使用 DSH 主题变量，密钥只留在 Host，不下发浏览器、不写日志。

---

## 使用教程

### 第 1 步：开始前准备

1. 使用带桌面端 / Web 的 DeepSeek Harness（本版在 DSH **0.3.0-rc.4** 上实测）。
2. 在 DSH 中安装并启用官方火山方舟插件 `dsh-volcengine-plugin`（推荐），并确保模型选择器里能看到并选择它的模型（Agent Plan / Coding Plan / PayGo 均可）。若你用的是其他 `llm-pi-ai` 火山路由（baseURL 指向 `volces.com` / `bytepluses.com`），可以不装它。
3. 准备一个**火山引擎 AccessKey（AK/SK）**：
   - 建议使用 IAM 子账号，只授予两个只读系统策略：`ArkReadOnlyAccess`（套餐额度与档位）和 `BillingReadOnlyAccess`（账户余额）。
   - 在火山引擎控制台右上角头像 →「API 访问密钥」里创建 AccessKey；Secret 只在创建时完整显示一次，请当场保存好。
   - ⚠️ **不要填方舟推理 API Key（`ark-` 开头）**：它不能调用查询余额/额度的控制面接口。

### 第 2 步：安装插件

任选一种方式：

- **插件索引（推荐）**：DSH →「插件」→ 打开「发现 / 自定义插件索引」→ 添加索引源
  `https://raw.githubusercontent.com/MorrisSun/dsh-ark-plan-usage/main/market/index.json`
  → 在列表中搜索「火山方舟助手」→ 安装。
- **社区插件市场**：在 DSH 的可视化「插件市场」（dshmarket）中搜索「火山方舟助手」。
  （社区列表收录需等待 `awesome-dsh-plugin` 的 PR 审核，合并后次日索引刷新。）
- **从 GitHub 安装**：在 DSH 插件页的「添加插件」输入 `github:MorrisSun/dsh-ark-plan-usage`；命令行（`dsh web` profile）：
  ```sh
  dsh plugin --profile web add github:MorrisSun/dsh-ark-plan-usage
  ```
- **Release 打包件**：下载 [v1.0.0 的 tgz](https://github.com/MorrisSun/dsh-ark-plan-usage/releases/download/v1.0.0/dsh-ark-plan-usage-1.0.0.tgz)，在 DSH 插件页里安装该本地包。

安装后确认插件处于启用状态；若刚启用后底栏没变化，按一次 **F5** 刷新 DSH 页面（DSH 热重载后前端的重绘时机）。

### 第 3 步：切换到火山方舟模型

在会话的**模型选择器**里选一个火山方舟的模型（由官方 `dsh-volcengine-plugin` 或配置了 `baseURL` 指向 `volces.com` / `bytepluses.com` 的 `llm-pi-ai` 路由提供，如 `volcengine`、`ark-*`、`arkcli-*`）。

- 切到火山模型后，输入框下方（DSH 原生统计的右侧）会出现「火山方舟助手」pill。
- 切到 DeepSeek 等其他模型，pill 自动隐藏——**该行为固定，没有开关**。
- 若路由无法判定，按「最紧窗口 + 余额」平铺显示，不贴 `[Agent Plan]` 标签。

### 第 4 步：首次配置 AK/SK

- 没有可用凭据时，pill 会显示 `火山方舟助手 · 未配置 AK/SK`。**点击它**，浮层会自动展开设置区：
  1. 在「粘贴 AK/SK」里粘贴 `AK:SK`（或分两行、分号/逗号分隔均可）——会自动拆分并填入下面两个框；
  2. 也可以直接在「AccessKey ID」「Secret Access Key」两栏分别填写；
  3. 点「**保存**」→ 看到「已保存，正在刷新…」→ 浮层刷新出套餐与余额，底部账号显示为 `当前账号：AKLT…后4位`。
- 想核对权限：点「**测试连接**」，会分别返回「方舟权限」「账单权限」两行的 200 正常 / 401 AK/SK 无效 / 403 缺对应只读权限。
- 也可以不用界面：在启动 DSH 之前设置环境变量 `ARK_ACCESS_KEY_ID` / `ARK_ACCESS_KEY_SECRET`（或别名 `VOLC_ACCESSKEY`、`VOLC_ACCESS_KEY_ID`、`VOLC_SECRET_KEY` 等）。
- 要把凭据换到别的引用名，可在插件 Config 里改 `accessKeyIdEnv` / `accessKeySecretEnv`。

### 第 5 步：看懂展示

**L1 底栏 pill（一行）**：`[Agent Plan] 5h剩 78% 2h15m重置 · 余额 ¥64.20`

- `[Agent Plan]` / `[Coding Plan]` / `[PayGo]`：当前火山路由的接入模式标签。
- `5h剩 78% 2h15m重置`：最紧的那个额度窗口（剩余最低 / 最早耗尽）的余量与实时重置倒计时。
- `余额 ¥64.20`：账户可用余额。
- 颜色语义：正常为次级文字色；按当前配速预计在重置前耗尽 → 黄色；窗口已耗尽 / 鉴权失效 → 红色；Agent Plan 日限额用尽 → 右上角小黄点。
- 多窗口时只把最紧的 1 个放进 pill；切非火山模型自动隐藏。

**L2 浮层（点击 pill 向上展开）**：

- **Agent Plan · 档位**（或 **Coding Plan**）：右上角为月度余量（无月度窗口时取首个窗口）；5h / 近1周 / 近1月 进度条：AFP 套餐显示「剩 X / 总量」，Coding Plan 仅显示百分比；每行带重置倒计时（按 `resetAt` 实时递减）。可能出现黄色配速预警「近1周按当前配速 17h22m 后耗尽，早于重置」。
- **账户余额**：可用 + 现金/冻结/欠费/信控明细；缺 `BillingReadOnlyAccess` 时该区块显示灰字「缺少账单只读权限（BillingReadOnlyAccess）」，套餐照常显示。
- **底部状态栏**：`当前账号：AKLT…xODg`（脱敏）、`刷新`（15 秒防抖）、`设置`（点开后是凭据与 IAM 指引）。
- 点击外部或按 Esc 关闭浮层；设置展开/收起时浮层会自动重新定位回输入框上方。

**数据更新**：成功结果缓存 60 秒；插件显示时每 5 分钟自动轮询一次；手动点「刷新」有 15 秒防抖。网络/上游失败时保留上次成功快照并标「更新失败，显示 MM-DD HH:mm 的快照」；401/403 等确定性错误直接显示鉴权/权限提示（不拿旧数据掩盖）。不会把超时显示成假 ¥0，也不会把未订阅误报。

### 第 6 步：日常操作

- **刷新**：浮层底部「刷新」。
- **改凭据**：点 pill →「设置」→ 改完「保存」，或「清除」删除 DSH 凭据里的 AK/SK（之后回退环境变量）。
- **临时关闭**：在 DSH 的插件页禁用或卸载本插件即可；也可以在 Config 把 `includeBalance` 设为 `false` 只看套餐。

### 第 7 步：常见问题

| 现象 | 原因 / 处理 |
| --- | --- |
| 看不到底栏 pill | 当前不是火山方舟模型（固定隐藏）；确认官方 `dsh-volcengine-plugin` 已启用；刚启用插件后按 F5 刷新页面；`provider` 无法判定时即使显示也会带最紧窗口平铺。 |
| pill 显示「未配置 AK/SK」 | 还没在设置里保存，或环境变量未设置。点击 pill → 设置里填写并保存，或配置 `ARK_ACCESS_KEY_ID` / `ARK_ACCESS_KEY_SECRET`。 |
| pill 变红「鉴权失效」 | AK/SK 无效或已被禁用。重新填写并点「测试连接」看 401 原因。 |
| 余额位灰字「缺少账单只读权限（BillingReadOnlyAccess）」 | AK 没有账单只读权限。给对应 IAM 子账号授予 `BillingReadOnlyAccess` 后刷新。 |
| 「更新失败，显示 …的快照」 | 本次请求超时/被限流/上游出错，已保留上次成功数据；稍后手动刷新即可。 |
| 找不到「免费推理额度」「Team 席位」等入口 | v1.0 不含这些尚未被上游确认的能力（见「升级方向」）。 |
| 用了推理 API Key（`ark-…`） | 不能查询，必须用火山引擎 AccessKey（AccessKey ID 通常以 `AKLT` 开头，另有 Secret Access Key）。 |

### 卸载与清理

- 在 DSH 插件页禁用/卸载本插件；如需清理配速快照，可删除 `~/.dsh/ark-plan-usage/pace-snapshots.json`（不删也不影响其他功能）。
- 若在设置里保存过 AK/SK，卸载前可先点「清除」，或在 DSH 凭据存储里删除 `ARK_ACCESS_KEY_ID` / `ARK_ACCESS_KEY_SECRET`。

---

## 数据链路（互相独立、各自容错）

| 数据 | 来源 | 刷新 | 失败表现 |
| --- | --- | --- | --- |
| Plan 额度与档位 | 方舟管控面 `GetCodingPlanUsage` / `GetAFPUsage`（`ark` / `2024-01-01`） | 60s 缓存 + 5 分钟轮询 | 保留上次成功快照并标灰 |
| 账户可用余额 | 费用中心 `QueryBalanceAcct`（`billing` / `2022-01-01`） | 同上 | 缺 `BillingReadOnlyAccess` → 灰字「缺账单只读权限」；超时/限流保留上次快照标灰 |

- Coding Plan 未订阅时自动回落同账号 Agent Plan；两者都未订阅才隐藏额度区块。
- 5 小时窗口用本地快照算**净速率**；周/月用订阅期平均配速兜底；仅当「按当前配速预计早于重置时间耗尽」时亮语义黄并给一句话预警。
- 快照落在 `~/.dsh/ark-plan-usage/pace-snapshots.json`（有界、原子写、失败静默），可用 Config `snapshotFile` 改路径。
- 会话 Token 与缓存命中率由 DSH 原生底栏统计 / 统计页展示，本插件不再重复显示。

## 凭据（密钥只留在 Host）

- 仅支持火山引擎 AccessKey（AK/SK）V4 签名；**方舟推理 API Key（`ark-` 开头）无法查询余额/额度**。
- 优先级：设置里手动保存的 DSH 凭据 → 环境变量别名（`VOLC_ACCESSKEY` / `VOLC_ACCESS_KEY_ID` / `VOLC_SECRET_KEY` / `ARK_ACCESS_KEY_ID` 等）。
- 建议 IAM 子账号只授 `ArkReadOnlyAccess`（套餐与档位）与 `BillingReadOnlyAccess`（余额）。
- 设置里支持粘贴 `AK:SK`/多行自动拆分。
- AK/SK 保存在 DSH 凭据存储（默认引用 `ARK_ACCESS_KEY_ID` / `ARK_ACCESS_KEY_SECRET`），绝不下发浏览器、不写日志。

## 路由识别

- 官方 `dsh-volcengine-plugin`（provider `volcengine`）：读其 `accessMode`（agent-plan / coding-plan / paygo）。
- `llm-pi-ai` 路由（`arkcli-*`、旧版 `ark-*-plan-cn`、自定义 Provider）：按 `baseURL` 的 `/api/plan`、`/api/coding`、`/api/v3` 判定。
- 无法判定（含投影未就绪）：不贴标签，按最紧窗口 + 余额平铺展示。

## 配置项（Config）

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `accessKeyIdEnv` / `accessKeySecretEnv` | `ARK_ACCESS_KEY_ID` / `ARK_ACCESS_KEY_SECRET` | 默认凭据引用名 |
| `region` / `openApiHost` | `cn-beijing` / `open.volcengineapi.com` | 控制面签名 |
| `products` | `[agent-plan, coding-plan]` | 未知路由时查询的套餐 |
| `includeBalance` | `true` | 是否查余额 |
| `cacheSeconds` | `60` | 缓存秒数 |
| `requestTimeoutMs` | `15000` | 单次控制面请求超时（毫秒，1000–60000） |
| `snapshotFile` | 空（`~/.dsh/ark-plan-usage/pace-snapshots.json`） | 配速快照文件 |

## 路由与安全

- `GET /api/ark-plan-usage?provider=&refresh=1`、`GET /api/ark-plan-usage/test`：只读，走 DSH Web 层鉴权（Cookie）。
- 不提供修改设置的服务端接口（「仅火山模型显示」为固定行为，无偏好可写）。凭据写入走 DSH 的 `remote.credentials`，不经过插件 HTTP 路由。

## 兼容性

- `engines.dsh`：`>=0.3.0-rc.4 <0.4.0-0`；仅在 DSH **0.3.0-rc.4** 上实测。升级 DSH 后请先回归本插件的展示与设置。

## 升级方向（v1.x 候选，当前版本未包含）

以下能力因上游接口或真实条件无法确认，v1.0 先移除；条件具备后再按表中位置加回：

| 候选 | 需要的条件 | 接入方向 |
| --- | --- | --- |
| 免费推理额度 | 官方公开/确认 `ListResourcePackages` 的必填参数与返回结构 | 新增独立数据链路（低频、仅浮层展开时请求），浮层折叠区展示 |
| Team 席位额度 | 确认 `GetSeatInfo` / `GetSeatAFPUsage` / `GetSeatInfoUsage` 的请求体与返回结构，并有企业席位账号 | 按桶查询、独立容错 |
| `~/.arkcli` 登录态回退 | 确认真实 config 文件路径与字段格式 | 凭据发现的兜底层 |
| 路由级独立 AK/SK | 第二个火山路由 / 账号做端到端验证 | `accountBindings` + 凭据引用 `ARKU_AK_<ROUTE>` / `ARKU_SK_<ROUTE>` + 设置里的绑定表单 |
| 仅火山模型显示的常驻开关 | （产品决策：当前固定只在火山模型显示） | `alwaysVisible` 配置 + 设置开关 |

## 开发

```sh
node --test test/   # 44 项：签名向量、403 降级、超时快照、路由识别、配速边界、解析 fixture、快照落盘、客户端装载、发布清单
```

## 文档说明与反馈

- 文档中的金额、额度与账号掩码（如 `¥64.20`、`AKLT…xODg`）均为格式示意，不是真实账号数据。
- 问题与建议请提 GitHub Issues：https://github.com/MorrisSun/dsh-ark-plan-usage/issues
- **请勿**在 issue / 讨论中粘贴 AK、Secret AccessKey、完整请求头或含密钥的日志；安全漏洞请按 [SECURITY.md](SECURITY.md) 私密报告。
- 本文档描述 v1.0.0 的实际行为；功能更新后请同步修改 README 与 locale。

## 许可

MIT
