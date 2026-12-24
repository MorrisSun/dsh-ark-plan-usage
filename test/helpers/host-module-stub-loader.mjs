/**
 * 测试专用 ESM loader：把 @deepseek-ai/* 宿主包替换为最小桩，让 index.js 可以在纯 Node 测试环境装载。
 * 生产环境不受影响（宿主提供真实包）；本文件只被 test/host-plugin.test.mjs 通过 module.register() 加载。
 */
const STUBS = {
  '@deepseek-ai/dsh-credentials': 'export const credentialRef = name => ({ ref: String(name) })',
  '@deepseek-ai/dsh-launch-environment': 'export const launchEnvironmentOf = ctx => ({ get: name => ({ value: ctx && ctx.__env ? ctx.__env[name] : undefined }) })',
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
