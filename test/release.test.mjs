import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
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
