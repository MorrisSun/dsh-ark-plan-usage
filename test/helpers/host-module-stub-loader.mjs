/**
 * 测试专用 ESM loader：把 @deepseek-ai/* 宿主包替换为最小桩，让 index.js 可以在纯 Node 测试环境装载。
 * 生产环境不受影响（宿主提供真实包）；本文件只被 test/host-plugin.test.mjs 通过 module.register() 加载。
 * 桩契约已对照 DSH 0.4.0-rc.1 安装包源码：credentialRef(value) 仍是值校验/品牌化函数（此处桩为 {ref} 对象，
 * 调用方只透传）；launchEnvironmentOf(ctx).get(name) 返回 { value, source } | undefined（此处补 source: 'process'）。
 * 0.4.0-rc.1 新提供的 configEditor 服务（读取其它插件有效配置）由测试 harness 的 ctx.get('configEditor') 提供。
 */
const STUBS = {
  '@deepseek-ai/dsh-credentials': 'export const credentialRef = name => ({ ref: String(name) })',
  '@deepseek-ai/dsh-launch-environment': 'export const launchEnvironmentOf = ctx => ({ get: name => { const value = ctx && ctx.__env ? ctx.__env[name] : undefined; return value === undefined ? undefined : { value, source: \'process\' } } })',
  '@deepseek-ai/schemastery': 'const chain = new Proxy(function () { return chain }, { get: () => chain }); export default chain',
}

export async function resolve(specifier, context, nextResolve) {
  if (Object.hasOwn(STUBS, specifier)) return { url: `arku-stub:${specifier}`, shortCircuit: true }
  return nextResolve(specifier, context)
}

export async function load(url, context, nextLoad) {
  if (url.startsWith('arku-stub:')) {
    return { format: 'module', source: STUBS[url.slice('arku-stub:'.length)], shortCircuit: true }
  }
  return nextLoad(url, context)
}
