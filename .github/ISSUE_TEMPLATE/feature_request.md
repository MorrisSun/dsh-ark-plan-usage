---
name: Feature request
about: 为火山方舟助手提出轻量、只读的改进建议
title: '[feature] '
labels: enhancement
assignees: ''
---

<!-- 本插件定位为「轻量伴生插件」：只读查询、零第三方运行时依赖、纯 ESM 无构建脚本，不改模型路由、不注入 LLM 工具、不做多账号 / 路由级独立 AK/SK。 -->

**使用场景 / Use case**

（你在什么工作流里遇到了什么不便？现在是如何绕过或手动完成的？）

**期望行为 / Proposed behavior**

（希望 pill / 浮层 / 设置里看到或做到什么？请尽量具体。）

**是否仍符合只读与轻量原则 / Does it stay read-only and lightweight?**

- [ ] 仅涉及只读查询：不写云端资源、不注册模型路由、不注入 LLM 工具、不读取 `~/.arkcli`
- [ ] 保持零第三方运行时依赖、纯 ESM、无构建 / 安装脚本
- [ ] 保持「闲置极简、展开渐进」的信息密度，不与官方 `dsh-volcengine-plugin` 功能重叠
- [ ] 不涉及多账号管理或路由级独立 AK/SK

**替代方案 / Alternatives considered**

**补充 / Additional context**

（可选：脱敏后的 pill 文本、浮层截图或「复制诊断 / Copy diagnostics」输出；请勿粘贴 AK/SK 或含密钥的日志。）
