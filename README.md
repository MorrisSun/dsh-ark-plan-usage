# 火山方舟助手（Volcengine Ark helper）

简体中文 | [English](README.en.md)

**DeepSeek Harness 非官方插件 · v1.0.1 · MIT**

在火山方舟模型下，于输入框下方显示套餐剩余额度、重置倒计时与账户余额。只读查询、零遥测，密钥仅保存在本机 DSH 凭据存储中。

> **非官方声明**：本项目是独立社区项目，与 DeepSeek（深度求索）、火山引擎 / 字节跳动无任何关联，未获其认可或担保。相关名称与商标归各自权利人所有，详见 [NOTICE.md](NOTICE.md)。

## 功能

- **底栏 pill**：`[Agent Plan] 5h剩 78% 2h15m重置 · 余额 ¥64.20`，显示最紧窗口的余量、实时重置倒计时与账户可用余额。
- **浮层**：5 小时 / 周 / 月三窗口进度条、按 `resetAt` 计算的实时倒计时、配速预警、余额明细、「当前账号」脱敏掩码、刷新与设置。
- **仅火山方舟模型显示**：切到 DeepSeek 等其他模型自动隐藏，固定行为无开关。
- **只读、最小权限**：只调用火山引擎 OpenAPI 的只读查询接口；不修改任何云端资源，不注册模型路由，不向 LLM 注入工具。
- 不打包第三方运行时依赖、不含构建脚本、不发送遥测或统计数据。

示例中的金额、额度与账号掩码均为格式示意，不是真实账号数据。

## 环境要求

- DeepSeek Harness：`engines.dsh >=0.3.0-rc.4 <0.4.0-0`（仅在 0.3.0-rc.4 实测）。
- 会话使用火山方舟模型路由：推荐安装 `dsh-volcengine-plugin`；也支持 `baseURL` 指向 `volces.com` / `bytepluses.com` 的 `llm-pi-ai` 路由。
- 火山引擎 IAM 子账号的 **AccessKey（AK/SK）**，建议仅授予只读策略：
  - `ArkReadOnlyAccess`（套餐额度与档位）
  - `BillingReadOnlyAccess`（账户余额）
- **不要使用方舟推理 API Key（`ark-` 开头）**：它无法调用余额/额度查询接口。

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

- 将 `<profile>` 换成你要安装的 profile 名（例如 `web`；本机桌面端为 `desktop`）。
- 建议锁定 commit：`github:MorrisSun/dsh-ark-plan-usage#<commit>`。
- 本插件为纯 ESM JavaScript，**没有构建步骤**：不需要 `prepare` 脚本，也不需要 pnpm `allowBuilds` 授权。
- `dsh plugin add` 要求本机已安装 `dsh` CLI；桌面端也可以在插件页的「添加插件」中使用上面的 `github:` 地址。

### 方式三：Release 预构建包

从 [v1.0.1 Release](https://github.com/MorrisSun/dsh-ark-plan-usage/releases/tag/v1.0.1) 下载 `dsh-ark-plan-usage-1.0.1.tgz`，然后：

```sh
dsh plugin --profile <profile> add ./dsh-ark-plan-usage-1.0.1.tgz
```

安装后确认插件已启用。若底栏未立即出现，按一次 **F5** 刷新页面（DSH 热重载后的前端重绘时机）。

## 配置凭据

1. 切换到火山方舟模型，底栏会出现 `火山方舟助手 · 未配置 AK/SK`。
2. 点击 pill → 在设置区粘贴 `AK:SK`（或分两栏填写 AccessKey ID / Secret Access Key）→「保存」。
3. 可点「测试连接」核对两域权限：方舟权限、账单权限分别返回 200 / 401 / 403 的可读说明。
4. 「清除」会删除保存的 AK/SK（之后回退到环境变量）。

也可以启动 DSH 前设置环境变量（任一别名生效）：

| 用途 | 变量名 |
| --- | --- |
| AccessKey ID | `ARK_ACCESS_KEY_ID`、`VOLC_ACCESS_KEY`、`VOLC_ACCESSKEY`、`VOLC_ACCESS_KEY_ID`、`VOLCENGINE_ACCESS_KEY` |
| Secret Access Key | `ARK_ACCESS_KEY_SECRET`、`VOLC_SECRET_KEY`、`VOLC_SECRETKEY`、`VOLCENGINE_SECRET_KEY` |

> 请勿将 AK/SK 写入仓库、聊天记录、Issue 或截图；若怀疑泄露，立即在火山引擎控制台禁用/轮换该 AccessKey。

## 使用说明

- **L1 底栏 pill**：`[Agent Plan]` / `[Coding Plan]` / `[PayGo]` 为路由标签；后面是最紧窗口的余量与重置倒计时；最后是账户可用余额。预计在重置前耗尽时变黄，已耗尽或鉴权失效时变红。
- **L2 浮层**（点击 pill）：套餐三窗口进度条（AFP 显示「剩 X / 总量」，Coding Plan 仅显示百分比）、配速预警、余额明细与当前账号（`AKLT…后4位`）、「刷新」（15 秒防抖）、「设置」。
- 点击外部或按 **Esc** 关闭浮层；设置展开/收起时浮层会自动重新定位。
- 数据更新：成功结果缓存 60 秒；插件显示时每 5 分钟自动轮询一次。网络或上游失败时保留上次成功快照并提示「更新失败，显示 MM-DD HH:mm 的快照」；401/403 直接显示错误提示，不用旧数据掩盖。未配置凭据时不会显示假 ¥0。

## 配置（Config）

在插件管理器的插件配置中修改；默认值适用于大多数用户。

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `accessKeyIdEnv` / `accessKeySecretEnv` | `ARK_ACCESS_KEY_ID` / `ARK_ACCESS_KEY_SECRET` | AK/SK 的 DSH 凭据引用名 |
| `region` / `openApiHost` | `cn-beijing` / `open.volcengineapi.com` | 火山引擎控制面区域与主机（仅高级用户修改） |
| `products` | `[agent-plan, coding-plan]` | 路由无法判定时按顺序查询的套餐 |
| `includeBalance` | `true` | 是否查询账户余额 |
| `cacheSeconds` | `60` | 成功结果缓存秒数（10–3600） |
| `requestTimeoutMs` | `15000` | 单次控制面请求超时毫秒（1000–60000） |
| `snapshotFile` | 空（默认 `~/.dsh/ark-plan-usage/pace-snapshots.json`） | 配速快照文件路径 |

## 隐私与数据

- **不收集、不上传任何数据给本项目作者或第三方分析服务**；无遥测、无广告、无额外 Cookie。
- 唯一的对外网络请求由插件 Host 直接发往 `https://<openApiHost>`（默认 `open.volcengineapi.com`），使用你的 AK/SK 签名调用 `GetAFPUsage`、`GetCodingPlanUsage`、`QueryBalanceAcct` 三个只读接口，属于你与火山引擎之间的直接通信，受火山引擎服务条款与隐私政策约束。
- 本地存储：
  - **AK/SK**：保存在 DSH 凭据存储（默认引用 `ARK_ACCESS_KEY_ID` / `ARK_ACCESS_KEY_SECRET`），只由插件 Host 读取；不会下发到浏览器，不写入日志。
  - **配速快照**：`~/.dsh/ark-plan-usage/pace-snapshots.json`，仅保存各套餐窗口的用量采样（`at` 时间戳、`used`、`total`），不含 AK/SK、账号 ID 或余额。
- 删除数据：在插件设置里点「清除」可删除 AK/SK；删除上面的快照文件即可清除配速历史；禁用/卸载插件后不再有任何请求。
- 请仅使用你有权访问的火山引擎账号与凭据，并遵守适用的法律法规和火山引擎服务条款。

## 安全说明

- 插件的 HTTP 路由仅有两个只读 `GET`：`/api/ark-plan-usage`（+ `?refresh=1&provider=`）与 `/api/ark-plan-usage/test`；无修改类接口，未认证请求返回 401（由 DSH Web 层会话保护）。
- 仅使用只读的火山引擎权限；请求经 HTTPS 发送。
- 前端渲染全部使用 React 文本节点，无 `innerHTML`/`eval`；无安装脚本、无运行时第三方依赖。
- 漏洞报告与安全边界见 [SECURITY.md](SECURITY.md)（请使用 GitHub Security Advisories 私密报告，勿在公开 issue 中贴密钥）。

## 常见问题

| 现象 | 原因与处理 |
| --- | --- |
| 看不到 pill | 仅火山方舟模型显示；确认插件已启用、DSH 路由为火山方舟；启用后按 F5 刷新 |
| 显示「未配置 AK/SK」 | 点 pill → 设置里填写并保存，或设置环境变量 |
| pill 变红「鉴权失效」 | AK/SK 无效或被禁用；重填后点「测试连接」查看 401 原因 |
| 余额处灰字「缺少账单只读权限（BillingReadOnlyAccess）」 | 给该子账号授予 `BillingReadOnlyAccess` 后刷新 |
| 「更新失败，显示 … 的快照」 | 网络超时/限流/上游异常，保留上次成功数据；稍后手动刷新 |
| 找不到免费推理额度、Team 席位等 | v1.0 不包含这些待上游确认的能力 |

## 兼容性

- `engines.dsh`：`>=0.3.0-rc.4 <0.4.0-0`；只在 DSH 0.3.0-rc.4 上实测。升级 DSH 后请回归本插件。
- 上游 API 或 `dsh-volcengine-plugin` 变更可能导致数据不可用；本插件为非官方项目，不提供任何担保（见 MIT 许可）。

## 开发与测试

```sh
node --test test/   # 44 项：签名向量、403 降级、超时快照、路由识别、配速边界、解析 fixture、快照落盘、客户端装载、发布清单
```

纯 ESM JS（Node 内置测试），无构建步骤、无第三方运行时依赖。

## 许可与声明

- 代码与文档以 **MIT License** 发布，见 [LICENSE](LICENSE)。
- 第三方接口、参考实现、商标与非官方声明见 [NOTICE.md](NOTICE.md)。
