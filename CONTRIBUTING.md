# Contributing / 参与贡献

Thanks for helping keep 火山方舟助手 small, safe, and useful. / 感谢参与改进，请先读完下面的红线。

## 项目红线 / Project red lines

1. **零第三方运行时依赖 / Zero third-party runtime dependencies**
   不引入运行时依赖、构建工具链或安装脚本；`node --test` 开箱即跑。
2. **纯 ESM、无构建 / Plain ESM, no build or install scripts**
   代码是纯 ESM JavaScript；`package.json` 不得出现 `install` / `postinstall` / `prepare` 等生命周期脚本。
3. **严格只读、最小权限 / Strictly read-only, least privilege**
   只做只读查询（仅 GET，非 GET 返回 405）；只调用额度 / 余额只读 OpenAPI；不注册模型路由、不注入 LLM 工具、不读取 `~/.arkcli`、不写云端资源、不落明文 AK、`openApiHost` 仅接受纯主机名、凭据同源成对匹配。
4. **改动必须附测试 / Tests required**
   任何行为修复、增强或新增配置都必须补 `node --test` 单元 / 集成测试，中英文案（`zh` / `en`）保持同步，确保 100% 通过。

## 本地检查 / Local checks

```sh
node --test
```

- Node ≥ 20（CI 覆盖 Node 20 / 22 / 24 矩阵）。
- 测试全部使用 fixture / mock fetch，不需要真实 AK，也不联网。
- 改 UI 文案时请同时更新 `client.js` 里的 `zh` 与 `en` 字典条目。

## 发版检查清单 / Release checklist

1. 更新 `package.json` 的 `version` 与 `market/index.json` 的 `versions[0].version`，保持两者一致；`source.commit` 指向本次发布提交。
2. 更新 `CHANGELOG.md`（新增版本段落与日期）与 `README.md` / `README.en.md`（中英同步）。
3. 新增或重命名配置项时：同步 `index.js` 的 `Config` 声明、`readConfig` 与 `cordis.patch.yml`（`test/release.test.mjs` 会校验键集合）。
4. 运行 `node --test` 全部通过；`npm pack --dry-run` 的清单不含 `.github/`、`CONTRIBUTING.md`、`test/`。
5. 提交并推送 `main`；再推送与版本一致的 tag（如 `v1.3.0`）。`.github/workflows/release.yml` 会自动校验 tag 与 `package.json` 版本一致、运行测试、`npm pack` 并创建或更新 GitHub Release（上传 `dsh-ark-plan-usage-<version>.tgz`，已存在则覆盖资产）。
6. 发布后核对：Release 资产可下载、`market/index.json` 的 `version` / `source.commit` 指向新提交、CI 为绿。

## 反馈与安全 / Reporting & security

- 缺陷请使用 Bug Report 模板；需求请用 Feature Request 模板，并说明使用场景以及对只读 / 轻量原则的影响。
- 安全漏洞请按 [SECURITY.md](SECURITY.md) 私密报告；**请勿**在公开 issue / PR 中粘贴 AK、Secret Access Key 或含密钥的日志。可优先粘贴设置面板「复制诊断 / Copy diagnostics」生成的脱敏文本。
