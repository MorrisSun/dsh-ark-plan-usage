## 变更摘要 / Summary

<!-- 这个 PR 解决了什么问题、做了什么改动？涉及界面请说明 pill / 浮层 / 设置的变化。 -->

-

## 验证方式 / Verification

<!-- 列出实际执行的命令与结果；截图请脱敏。请勿粘贴 AK/SK、真实账号或含密钥的日志。 -->

- `node --test` 结果：
- 手动验证 / 其他说明：

## 项目红线自查 / Red-line checklist

- [ ] 零第三方运行时依赖、纯 ESM、无构建 / 安装脚本
- [ ] 严格只读最小权限、不包含任何 AK/SK 或真实账号数据
- [ ] 已补充或更新对应测试且 `node --test` 全部通过
- [ ] 若涉及配置项或界面文案变更，已同步 `cordis.patch.yml`、双语文案及 `README.md` / `README.en.md`

## 关联 Issue / Related

<!-- Fixes #… / 关联讨论链接；新需求建议先走 Feature Request 模板确认是否契合轻量、只读定位。 -->
