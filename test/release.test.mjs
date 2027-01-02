import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8')
const pkg = JSON.parse(read('package.json'))

test('发布清单：正式版语义化版本号、无安装脚本、engines.dsh 区间声明', () => {
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/)
  assert.equal(pkg.name, 'dsh-ark-plan-usage')
  assert.equal(pkg.type, 'module')
  for (const key of Object.keys(pkg.scripts ?? {})) {
    assert.ok(!/^(pre|post)?install$/i.test(key), `不应声明 ${key} 脚本`)
  }
  assert.equal(typeof pkg.engines?.dsh, 'string')
  const segments = pkg.engines.dsh.split('||').map(part => part.trim()).filter(Boolean)
  assert.ok(segments.length >= 1)
  for (const segment of segments) assert.match(segment, /^>=.*<.*$/)
  assert.equal(pkg.dsh?.bundle?.patch, './cordis.patch.yml')
  assert.equal(pkg.dsh?.client?.platform, 'web')
})

test('发布清单：exports / files 中所有运行时文件真实存在，根目录 JS 全部在 files 中', () => {
  for (const [key, target] of Object.entries(pkg.exports ?? {})) {
    if (key.includes('*')) continue
    assert.ok(fs.existsSync(path.join(root, target)), `exports ${key} → ${target} 不存在`)
  }
  assert.ok(fs.existsSync(path.join(root, 'locale', 'zh.json')))
  assert.ok(fs.existsSync(path.join(root, 'locale', 'en.json')))
  for (const entry of pkg.files ?? []) {
    if (entry.includes('*')) {
      const dir = path.join(root, path.dirname(entry))
      const suffix = path.extname(entry)
      assert.ok(fs.readdirSync(dir).some(name => name.endsWith(suffix)), `${entry} 无匹配文件`)
    } else {
      assert.ok(fs.existsSync(path.join(root, entry)), `files 里的 ${entry} 不存在`)
    }
  }
  const listed = new Set(pkg.files ?? [])
  for (const name of fs.readdirSync(root).filter(n => n.endsWith('.js'))) {
    assert.ok(listed.has(name), `根目录模块 ${name} 未列入 package.json files`)
  }
  for (const name of ['index.js', 'client.js', 'cordis.patch.yml', 'icon.svg', 'README.md']) {
    assert.ok(listed.has(name) || name === 'README.md', `${name} 应在 files 中`)
  }
})

test('本地化元数据：中文名「火山方舟助手」、英文名与描述齐全', () => {
  const zh = JSON.parse(read('locale/zh.json'))
  const en = JSON.parse(read('locale/en.json'))
  assert.equal(zh.meta.title, '火山方舟助手')
  assert.ok(zh.meta.description.length > 0 && en.meta.description.length > 0)
  assert.ok(/helper|assistant/i.test(en.meta.title))
})

test('图标：36×36 自包含 SVG，无脚本/外链，体积在限制内', () => {
  const icon = read('icon.svg')
  assert.ok(icon.startsWith('<svg'))
  assert.ok(icon.includes('viewBox="0 0 36 36"'))
  assert.ok(Buffer.byteLength(icon, 'utf8') <= 256 * 1024)
  assert.ok(!/<script|<foreignObject|<image|href=/i.test(icon))
})

test('客户端与宿主身份一致：module id / slot id 对齐包名，cordis.patch.yml 插入行 id 为 ark-plan-usage', () => {
  const client = read('client.js')
  assert.ok(client.includes("id: 'dsh-ark-plan-usage'"))
  assert.ok(client.includes("id: 'ark-plan-usage'"))
  assert.ok(client.includes("label: '火山方舟助手'"))
  const host = read('index.js')
  assert.ok(host.includes("export const name = 'ark-plan-usage'"))
  const patch = read('cordis.patch.yml')
  assert.match(patch, /-\s*insert:/)
  assert.match(patch, /id:\s*ark-plan-usage/)
  assert.match(patch, /name:\s*'dsh-ark-plan-usage'/)
  assert.ok(!patch.includes('alwaysVisible'), '不应再有 alwaysVisible 选项')
  assert.ok(!patch.includes('useArkcli') && !patch.includes('showTeamSeat'))
})

test('市场索引：JSON 合法、结构与版本一致，内联图标与 icon.svg 内容一致', () => {
  const index = JSON.parse(read('market/index.json'))
  assert.equal(index.format, 1)
  assert.equal(index.plugins.length, 1)
  const plugin = index.plugins[0]
  assert.equal(plugin.name, pkg.name)
  assert.equal(plugin.author, 'Morris')
  assert.match(plugin.homepage, /^https:\/\/github\.com\/MorrisSun\/dsh-ark-plan-usage/)
  const [version] = plugin.versions
  assert.equal(version.version, pkg.version)
  assert.equal(version.source.type, 'git')
  assert.match(version.source.commit, /^[0-9a-f]{40}$/)
  assert.equal(version.engines?.dsh, pkg.engines.dsh)
  assert.match(plugin.icon, /^data:image\/svg\+xml;base64,/)
  const decoded = Buffer.from(plugin.icon.slice('data:image/svg+xml;base64,'.length), 'base64').toString('utf8')
  assert.equal(decoded, read('icon.svg'))
})

test('配置一致性：cordis.patch.yml 的 config 键集合与 index.js Config 声明同步（排除可选为空的 snapshotFile）', () => {
  const source = read('index.js')
  const block = source.match(/export const Config = z\.object\(\{([\s\S]*?)\n\}\)/)
  assert.ok(block, '应能定位 Config 声明')
  const declared = [...block[1].matchAll(/^ {2}([A-Za-z0-9_]+):/gm)].map(match => match[1])
  assert.ok(declared.length >= 8, 'Config 键解析失败：' + declared.join(','))
  const lines = read('cordis.patch.yml').split(/\r?\n/)
  const cfgIndex = lines.findIndex(line => /^\s+config:\s*$/.test(line))
  assert.ok(cfgIndex >= 0, 'cordis.patch.yml 应包含 config 块')
  const patchKeys = []
  for (let i = cfgIndex + 1; i < lines.length; i++) {
    const line = lines[i]
    if (!/^\s/.test(line)) break
    const match = line.match(/^ {8}([A-Za-z0-9_]+):/)
    if (match) patchKeys.push(match[1])
  }
  const expected = declared.filter(key => key !== 'snapshotFile').sort()
  assert.deepEqual([...patchKeys].sort(), expected, 'cordis.patch.yml 的 config 键应与 Config 声明同步')
  for (const key of patchKeys) assert.ok(declared.includes(key), `patch 含未声明键 ${key}`)
})

test('发版自动化与社区模板：release.yml 仅 tag 触发、最小权限、使用内置 gh release；贡献规范 / 需求模板存在且不进发包', () => {
  const wf = read('.github/workflows/release.yml')
  assert.match(wf, /push:\s*\n\s*tags:\s*\['v\*'\]/)
  assert.match(wf, /permissions:\s*\n\s*contents:\s*write/)
  assert.match(wf, /actions\/checkout@v4/)
  assert.match(wf, /actions\/setup-node@v4[\s\S]*?node-version:\s*24/)
  assert.match(wf, /GITHUB_REF_NAME/)
  assert.match(wf, /require\('\.\/package\.json'\)\.version/)
  assert.match(wf, /node --test/)
  assert.match(wf, /npm pack/)
  assert.match(wf, /gh release create/)
  assert.match(wf, /gh release upload/)
  assert.match(wf, /--clobber/)
  assert.match(wf, /GH_TOKEN:\s*\$\{\{\s*github\.token\s*\}\}/)
  // 仅使用官方 checkout / setup-node，发版走 runner 内置 gh CLI，不引入第三方 release Action
  const uses = [...wf.matchAll(/uses:\s*(\S+)/g)].map(match => match[1])
  assert.deepEqual(uses.sort(), ['actions/checkout@v4', 'actions/setup-node@v4'])
  // 贡献规范：四条红线 + 本地检查 + 发版清单（中英双语）
  const contrib = read('CONTRIBUTING.md')
  for (const needle of ['零第三方运行时依赖', '纯 ESM', '严格只读', 'node --test', '发版检查清单', 'Zero third-party runtime dependencies', 'Release checklist']) {
    assert.ok(contrib.includes(needle), `CONTRIBUTING 缺少 ${needle}`)
  }
  // 需求模板：场景 + 只读 / 轻量原则
  const feature = read('.github/ISSUE_TEMPLATE/feature_request.md')
  assert.match(feature, /name: Feature request/)
  assert.match(feature, /使用场景/)
  assert.match(feature, /只读与轻量原则/)
  assert.match(feature, /零第三方运行时依赖/)
  // 发包不包含社区文件（保持精简）
  for (const file of pkg.files) {
    assert.ok(!file.startsWith('.github') && !file.includes('CONTRIBUTING'), `files 不应包含 ${file}`)
  }
  assert.ok(!pkg.files.some(file => file === 'test' || file === 'test/' || file.startsWith('test/')))
})

test('发版说明：release.yml 用内置 node 从 CHANGELOG.md 提取当前版本段落 → /tmp/release-notes.md，--notes-file 优先、--generate-notes 回退', () => {
  const wf = read('.github/workflows/release.yml')
  assert.match(wf, /node <<'NODE'/, '应使用内置 node 内联脚本提取 release notes')
  assert.match(wf, /readFileSync\('CHANGELOG\.md'/, '应从 CHANGELOG.md 读取')
  assert.match(wf, /NOTES_FILE="\/tmp\/release-notes\.md"/)
  assert.match(wf, /NOTES_FLAG=\(--notes-file "\$NOTES_FILE"\)/)
  assert.match(wf, /NOTES_FLAG=\(--generate-notes\)/)
  assert.match(wf, /gh release create[^\n]*"\$\{NOTES_FLAG\[@\]\}"/)
  // 仍保持仅 v* tag 触发、contents: write、无第三方 Action
  assert.match(wf, /push:\s*\n\s*tags:\s*\['v\*'\]/)
  assert.match(wf, /permissions:\s*\n\s*contents:\s*write/)
  const uses = [...wf.matchAll(/uses:\s*(\S+)/g)].map(match => match[1])
  assert.deepEqual(uses.sort(), ['actions/checkout@v4', 'actions/setup-node@v4'])

  // 真实执行从 workflow 中提取出的内联脚本：当前版本段落 → 临时文件；未知版本 → 不写文件（触发回退）
  const match = wf.match(/node <<'NODE'\n([\s\S]*?)\n\s*NODE\n/)
  assert.ok(match, '应能定位 node heredoc 脚本体')
  const lines = match[1].split('\n')
  const indent = Math.min(...lines.filter(line => line.trim()).map(line => line.match(/^ */)[0].length))
  const script = lines.map(line => line.slice(indent)).join('\n')
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'arku-notes-'))
  try {
    const scriptFile = path.join(tmp, 'extract-notes.cjs')
    fs.writeFileSync(scriptFile, script)
    fs.copyFileSync(path.join(root, 'CHANGELOG.md'), path.join(tmp, 'CHANGELOG.md'))
    const notesFile = path.join(tmp, 'release-notes.md')
    const run = version => execFileSync(process.execPath, [scriptFile], {
      cwd: tmp,
      env: { ...process.env, RELEASE_VERSION: version, RELEASE_NOTES: notesFile },
      encoding: 'utf8',
    })
    // 当前版本：提取到非空段落，内容截止到下一个 ## [ 标题之前
    const out = run(pkg.version)
    assert.ok(fs.existsSync(notesFile), '应写出临时 release notes 文件')
    const notes = fs.readFileSync(notesFile, 'utf8')
    assert.ok(notes.startsWith(`## [${pkg.version}]`), notes.slice(0, 60))
    assert.ok(notes.length > 40)
    assert.ok(notes.endsWith('\n'))
    const nextHeading = notes.indexOf('\n## [', 5)
    assert.equal(nextHeading, -1, '不应包含下一个版本的段落')
    assert.ok(out.includes('extracted from CHANGELOG.md'))
    // 未知版本：不写文件、提示回退
    fs.rmSync(notesFile, { force: true })
    const fallbackOut = run('99.99.99')
    assert.ok(fallbackOut.includes('falling back to --generate-notes'))
    assert.ok(!fs.existsSync(notesFile), '无匹配段落时不应写 notes 文件，让 workflow 走 --generate-notes')
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

test('社区健康文件：CODE_OF_CONDUCT.md 与 PR 模板内容齐全、不含私人邮箱、不进发包白名单', () => {
  const coc = read('CODE_OF_CONDUCT.md')
  for (const needle of ['Contributor Covenant', 'Our pledge', '我们的承诺', 'Expected behavior', '鼓励的行为', 'Unacceptable behavior', '不可接受的行为', 'Scope', '适用范围', 'Reporting & enforcement', '举报与执行', 'GitHub Issues', 'Security Advisories', 'contributor-covenant.org']) {
    assert.ok(coc.includes(needle), `CODE_OF_CONDUCT 缺少 ${needle}`)
  }
  assert.ok(!/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(coc), '不应包含个人隐私邮箱')
  assert.match(coc, /security\/advisories\/new/, '敏感事项应指向 Security Advisories')

  const pr = read('.github/pull_request_template.md')
  for (const needle of [
    '变更摘要', '验证方式',
    '零第三方运行时依赖、纯 ESM、无构建 / 安装脚本',
    '严格只读最小权限、不包含任何 AK/SK 或真实账号数据',
    '已补充或更新对应测试且 `node --test` 全部通过',
    '若涉及配置项或界面文案变更，已同步 `cordis.patch.yml`、双语文案及 `README.md` / `README.en.md`',
  ]) assert.ok(pr.includes(needle), `PR 模板缺少 ${needle}`)
  assert.equal((pr.match(/^- \[ \]/gm) ?? []).length, 4, 'PR 模板应恰有 4 条红线勾选项')

  // 发包体积守卫：社区文件与 .github 均不得进入 files 白名单
  for (const file of ['CODE_OF_CONDUCT.md', '.github/pull_request_template.md', '.github/workflows/release.yml', '.github/workflows/test.yml', 'CONTRIBUTING.md']) {
    assert.ok(!pkg.files.includes(file), `${file} 不应加入 package.json files`)
  }
  assert.ok(!pkg.files.some(file => file.startsWith('.github') || file.startsWith('CODE_OF_CONDUCT') || file.startsWith('CONTRIBUTING')), 'files 不应包含任何社区 / GitHub 文件')
})

test('DSH 兼容性清单：engines.dsh 覆盖 0.4.0-rc.x（保留 0.3.0-rc.4），市场索引 / README / CHANGELOG 同步', () => {
  // DSH 的兼容性检查（dsh-app-boot/src/plugin-compatibility.ts）使用 semver.satisfies(runtime, range, { includePrerelease: true })；
  // 该模式下 `>=0.3.0-rc.4 <0.5.0-0` 接受 0.4.0-rc.1 / 0.4.0-rc.2 / 0.4.x 稳定版，拒绝 <0.3.0-rc.4 与 0.5.0-*。
  assert.equal(pkg.engines.dsh, '>=0.3.0-rc.4 <0.5.0-0')
  assert.ok(!pkg.engines.dsh.includes('<0.4.0-0'), '旧上限 <0.4.0-0 会拒绝 0.4.0-rc.x')
  const market = JSON.parse(read('market/index.json'))
  const version = market.plugins[0].versions[0]
  assert.equal(version.version, pkg.version)
  assert.equal(version.engines.dsh, pkg.engines.dsh, 'market/index.json 的 engines.dsh 应与 package.json 一致')
  for (const file of ['README.md', 'README.en.md']) {
    const text = read(file)
    assert.ok(text.includes('0.4.0-rc.2'), `${file} 应说明已适配 0.4.0-rc.2`)
    assert.ok(text.includes('<0.5.0-0'), `${file} 应写明新的 engines.dsh 上限`)
    assert.ok(!text.includes('<0.4.0-0'), `${file} 不应残留旧的引擎上限`)
    assert.ok(!/仅在 DSH 0\.3\.0-rc\.4 上实测|仅在 0\.3\.0-rc\.4 实测|Tested on DSH 0\.3\.0-rc\.4 only|tested on 0\.3\.0-rc\.4 only/.test(text), `${file} 不应再声称仅 0.3.0-rc.4 实测`)
  }
  const changelog = read('CHANGELOG.md')
  assert.ok(changelog.includes('## [1.3.1] - 2026-12-28'))
  assert.ok(changelog.includes('configEditor.configuration()'))
  assert.ok(changelog.includes('remote:credentials'))
})

test('v1.4.0 文档与配置同步：CHANGELOG 无 BOM、v1.3.1 测试数修正、含 1.4.0 段；showOtherPlans 进入 Config / cordis.patch.yml / 中英 README', () => {
  const changelog = read('CHANGELOG.md')
  assert.ok(!changelog.includes('\uFEFF'), 'CHANGELOG 不应含 UTF-8 BOM')
  assert.ok(changelog.startsWith('# Changelog\n'))
  assert.ok(changelog.includes('## [1.4.0] - 2026-12-28'))
  assert.ok(changelog.includes('测试 101 → 105 项。'), 'v1.3.1 的测试数应修正为 105 项')
  assert.ok(!changelog.includes('测试 101 → 104 项'))
  assert.ok(changelog.includes('测试 105 → 117 项'))
  const source = read('index.js')
  assert.match(source, /showOtherPlans: z\.boolean\(\)\.default\(false\)\.volatile\(\)/)
  assert.match(source, /otherPlans/)
  const patch = read('cordis.patch.yml')
  assert.match(patch, /^\s+showOtherPlans: false$/m)
  for (const file of ['README.md', 'README.en.md']) {
    const text = read(file)
    assert.ok(text.includes('showOtherPlans'), `${file} 应记录 showOtherPlans 配置`)
    assert.ok(text.includes('console.volcengine.com/finance/overview'), `${file} 应记录费用中心链接`)
    assert.ok(text.includes('console.volcengine.com/ark'), `${file} 应记录方舟控制台链接`)
    assert.ok(text.includes('console.volcengine.com/iam/usermanagement/user'), `${file} 应记录 IAM 控制台链接`)
  }
})

test('v1.5.0 文档与配置同步：notifyOnReset 进入 Config / cordis.patch.yml / 中英 README / CHANGELOG；跨模型提醒与诊断说明齐全', () => {
  const market = JSON.parse(read('market/index.json'))
  assert.equal(market.plugins[0].versions[0].engines.dsh, pkg.engines.dsh)
  const source = read('index.js')
  assert.match(source, /notifyOnReset: z\.string\(\)\.default\('all'\)\.volatile\(\)/)
  assert.match(source, /notifyOnReset: \['off', 'low', 'all'\]\.includes/)
  // 非火山短路分支也在 config 透传最新配置（仍不读凭据、不发上游请求）
  assert.match(source, /if \(!route\.volcengine\) \{[\s\S]{0,400}config: publicConfig/)
  assert.match(read('cordis.patch.yml'), /^\s+notifyOnReset: all$/m)
  for (const file of ['README.md', 'README.en.md']) {
    const text = read(file)
    assert.ok(text.includes('notifyOnReset'), `${file} 应记录 notifyOnReset 配置`)
    assert.ok(text.includes('arku:reset-watch:v1'), `${file} 应说明本地持久化 key`)
    assert.ok(text.includes('Volcengine Ark quota refreshed') || text.includes('火山方舟额度已刷新'), `${file} 应说明浮窗标题`)
    assert.ok(text.includes('Notification'), `${file} 应说明后台系统通知边界`)
  }
  const changelog = read('CHANGELOG.md')
  assert.ok(changelog.includes('## [1.5.0] - 2026-12-28'))
  assert.ok(changelog.includes('测试 117 → 126 项'))
  assert.ok(!changelog.includes('\uFEFF'), 'CHANGELOG 不应含 BOM')
  const client = read('client.js')
  assert.match(client, /const RESET_WATCH_KEY = 'arku:reset-watch:v1'/)
  assert.ok(client.includes('arku-toast'))
  assert.ok(!client.includes('innerHTML'), '浮窗 DOM 渲染不得使用 innerHTML')
})

test('v1.5.1 文档与版本同步：pkg / market 版本一致、CHANGELOG 1.5.1 无 BOM；README 诊断字段补齐；client 修复点存在', () => {
  const market = JSON.parse(read('market/index.json'))
  assert.equal(market.plugins[0].versions[0].engines.dsh, pkg.engines.dsh)
  const changelog = read('CHANGELOG.md')
  assert.ok(changelog.includes('## [1.5.1] - 2026-12-28'))
  assert.ok(changelog.includes('测试 126 → 132 项'))
  assert.ok(!changelog.includes('\uFEFF'), 'CHANGELOG 不应含 BOM')
  for (const file of ['README.md', 'README.en.md']) {
    const text = read(file)
    assert.ok(text.includes('showOtherPlans/notifyOnReset'), `${file} 诊断字段应补齐 showOtherPlans / notifyOnReset`)
    assert.ok(text.includes('dshVersion=<version>|none'), `${file} 诊断字段应补齐 dshVersion`)
  }
  const client = read('client.js')
  assert.ok(client.includes('max-width: min(340px, calc(100vw - 32px))'), 'toast 应使用窄屏防溢出 max-width')
  assert.ok(client.includes("toastRoot.addEventListener('keydown'"), 'toastRoot 应绑定 keydown 监听')
  assert.ok(client.includes('item.stale === true'), '应跳过 stale 快照条目')
  assert.ok(client.includes('state.account'), '应保存脱敏账号标签用于隔离')
  assert.ok(!client.includes('innerHTML'))
})

test('v1.5.2 发布同步：CI 覆盖 Node 20/22/24、英文列宽修复、测试拆分零删减、README 顶部诊断字段与高保真预览图', () => {
  const market = JSON.parse(read('market/index.json'))
  assert.equal(market.plugins[0].versions[0].engines.dsh, pkg.engines.dsh)
  assert.equal(pkg.engines.node, '>=20.0.0')

  // CI 矩阵真实覆盖 engines.node 下限；节点 20 必须参与
  const workflow = read('.github/workflows/test.yml')
  assert.match(workflow, /strategy:\s*\n\s*fail-fast: false/)
  assert.match(workflow, /node-version:\s*\[20, 22, 24\]/)
  assert.match(workflow, /actions\/setup-node@v4[\s\S]*?node-version:\s*\$\{\{\s*matrix\.node-version\s*\}\}/)
  assert.match(workflow, /run:\s*node --test/)

  // 英文 Weekly / Monthly 标签列宽：首列 52px，不小于 48px
  const client = read('client.js')
  assert.ok(client.includes('grid-template-columns: 52px minmax(60px, 150px) 1fr'))
  assert.ok(!client.includes('grid-template-columns: 40px minmax(60px, 150px) 1fr'))

  // 客户端测试拆分文件与用例数；共享挂载/桩工具位于 helpers
  assert.ok(read('test/helpers/client-harness.mjs').includes('export {'))
  for (const [file, count] of [
    ['test/client-render.test.mjs', 26],
    ['test/client-interactions.test.mjs', 13],
    ['test/client-reset-monitor.test.mjs', 13],
  ]) {
    assert.equal((read(file).match(/^test\(/gm) ?? []).length, count, `${file} 应保留 ${count} 项用例`)
  }

  // README 顶部特性列表与正文一致
  const readmeZh = read('README.md')
  const readmeEn = read('README.en.md')
  assert.ok(readmeZh.includes('配置摘要 `lowBalanceWarn` / `locale` / `showOtherPlans` / `notifyOnReset`'))
  assert.ok(readmeZh.includes('宿主适配 `configSource` / `credService` / `dshVersion`'))
  assert.ok(readmeEn.includes('config summary `lowBalanceWarn` / `locale` / `showOtherPlans` / `notifyOnReset`'))
  assert.ok(readmeEn.includes('host adaptation `configSource` / `credService` / `dshVersion`'))

  // 高保真预览图已更新为 2x PNG，且 docs/ 不进入发包白名单
  const preview = fs.readFileSync(path.join(root, 'docs/preview.png'))
  assert.equal(preview.subarray(1, 4).toString('ascii'), 'PNG')
  assert.ok(preview.readUInt32BE(16) >= 2000 && preview.readUInt32BE(20) >= 1200, '预览图应为高分辨率 2x PNG')
  assert.ok(!pkg.files.some(file => file === 'docs' || file.startsWith('docs/')), 'docs/ 不应进入 npm pack 白名单')

  const changelog = read('CHANGELOG.md')
  assert.ok(changelog.includes('## [1.5.2] - 2026-12-28'))
  assert.ok(changelog.includes('## [1.5.1] - 2026-12-28'))
  assert.ok(changelog.includes('测试 132 → 135 项'))
  assert.ok(!changelog.includes('\uFEFF'), 'CHANGELOG 不应含 BOM')
})

test('v1.5.3 发布同步：DSH 0.4.0-rc.2 实测适配、订阅套餐 ¥0 红字修复、跨点补刷重试与监控器同步', () => {
  const market = JSON.parse(read('market/index.json'))
  assert.equal(market.plugins[0].versions[0].engines.dsh, pkg.engines.dsh)
  // 实测 rc.2 的宿主引擎校验为 semver.satisfies(..., { includePrerelease: true })，现区间已覆盖，保持不变
  assert.equal(pkg.engines.dsh, '>=0.3.0-rc.4 <0.5.0-0')

  const client = read('client.js')
  // 余额红字语义：欠费 / 负余额一律红；¥0 仅 paygo 或无已订阅窗口时红；黄态要求余额 > 0
  assert.ok(client.includes('zeroIsPaygoError'))
  assert.ok(client.includes("route?.mode === 'paygo' || !hasSubscribedWindows"))
  assert.ok(client.includes('availNum < 0'))
  assert.ok(!client.includes("availNum <= 0)) tone = 'error'"), '旧的「可用 ≤0 一律红」语义应已移除')
  assert.ok(client.includes('availNum > 0 && lowBalanceWarn > 0'))
  // 跨点补刷：{ resetAt, attempts } 记录、3 次上限、crossed 消失即解除
  assert.ok(client.includes('same.attempts < 3'))
  assert.ok(client.includes('{ resetAt: crossed, attempts: same.attempts + 1 }'))
  assert.ok(client.includes('if (!crossed) autoDoneResetRef.current = null'))
  // 监控器订阅同步：subscribe / notifySubscribers / provider 过滤
  assert.ok(client.includes('const subscribe = fn => {'))
  assert.ok(client.includes('notifySubscribers(payload)'))
  assert.ok(client.includes('return { observe, check, subscribe, dispose }'))
  assert.ok(client.includes('synced.route?.provider !== providerId'))

  // 回归用例计数：render 26 / interactions 13 / reset-monitor 13
  for (const [file, count] of [
    ['test/client-render.test.mjs', 26],
    ['test/client-interactions.test.mjs', 13],
    ['test/client-reset-monitor.test.mjs', 13],
  ]) {
    assert.equal((read(file).match(/^test\(/gm) ?? []).length, count, `${file} 应有 ${count} 项用例`)
  }

  const readmeZh = read('README.md')
  const readmeEn = read('README.en.md')
  assert.ok(readmeZh.includes('**0.4.0-rc.2**'))
  assert.ok(readmeZh.includes('订阅套餐 Agent / Coding Plan 下现金 ¥0.00 是常态，不标红'))
  assert.ok(readmeEn.includes('**0.4.0-rc.2**'))
  assert.ok(readmeEn.includes('a `¥0.00` cash balance is normal on subscription plans'))

  const changelog = read('CHANGELOG.md')
  assert.ok(changelog.includes('## [1.5.3] - 2026-12-31'))
  assert.ok(changelog.includes('测试 135 → 140 项'))
  assert.ok(changelog.includes('0.4.0-rc.2'))
})

test('v1.5.4 发布同步：testOutcome 覆盖 HTTP 400 鉴权业务错；未知路由模式 products 纳入 accountSig', () => {
  assert.equal(pkg.version, '1.5.4')
  const market = JSON.parse(read('market/index.json'))
  assert.equal(market.plugins[0].versions[0].version, '1.5.4')
  assert.equal(market.plugins[0].versions[0].engines.dsh, pkg.engines.dsh)
  // errors.js：INVALID_CREDENTIAL 覆盖 code === 'CREDENTIAL' 的非 403 状态（含 400）；403 仍先走缺权限
  const errors = read('errors.js')
  assert.ok(errors.includes("if (status === 401 || (error?.code === 'CREDENTIAL' && status !== 403))"))
  assert.ok(errors.includes('detail: `${status ?? 401}：AK/SK 无效或已禁用`'))
  assert.ok(errors.includes('if (status === 403) {'), '403 应先于鉴权失效分支')
  // index.js：mode == null 时 products 拼入 accountSig
  const host = read('index.js')
  assert.ok(host.includes("route.mode == null ? cfg.products.join(',') : ''"))
  // 回归用例计数：host-logic 10 / host-plugin 26
  for (const [file, count] of [['test/host-logic.test.mjs', 10], ['test/host-plugin.test.mjs', 26]]) {
    assert.equal((read(file).match(/^test\(/gm) ?? []).length, count, `${file} 应有 ${count} 项用例`)
  }
  const changelog = read('CHANGELOG.md')
  assert.ok(changelog.includes('## [1.5.4] - 2027-01-02'))
  assert.ok(changelog.includes('测试 140 → 143 项'))
  assert.ok(!changelog.includes('\uFEFF'), 'CHANGELOG 不应含 BOM')
})
