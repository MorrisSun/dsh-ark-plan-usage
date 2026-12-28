import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const clientCode = fs.readFileSync(fileURLToPath(new URL('../client.js', import.meta.url)), 'utf8')

/** 在无 DOM 的沙箱里执行客户端模块外壳（只触发 __ModuleLoader__.load 注册，不执行组件渲染）。 */
function loadDefinition() {
  let definition
  vm.runInNewContext(clientCode, {
    window: { __ModuleLoader__: { load(value) { definition = value } } },
  }, { filename: 'client.js' })
  return definition
}

test('client 模块可装载：id 正确，只 require react / react-dom，导出 inject 与 apply', () => {
  const def = loadDefinition()
  assert.equal(def.id, 'dsh-ark-plan-usage')
  assert.equal(typeof def.factory, 'function')
  const seen = []
  const ReactStub = {
    createElement: (...args) => args,
    useCallback: fn => fn,
    useEffect() {},
    useId: () => ':r0:',
    useRef: value => ({ current: value }),
    useState: value => [value, () => {}],
    Fragment: Symbol('Fragment'),
  }
  const mod = def.factory(name => {
    seen.push(name)
    if (name === 'react') return ReactStub
    if (name === 'react-dom') return { createPortal: node => node }
    throw new Error(`unexpected require: ${name}`)
  })
  assert.deepEqual(seen.sort(), ['react', 'react-dom'])
  // vm 沙箱里创建的数组原型来自另一 realm，展开后按值比较。
  // 0.4.0-rc.1 起 Cordis 关联服务键为 remote:<namespace>（0.3.x 为 remote.<namespace>）；
  // 两代拼写不可互通，因此 inject 只保留两代都稳定的顶层服务，凭据子服务在点击保存 / 清除时惰性探测（见 client-render 测试）。
  assert.deepEqual([...mod.inject], ['slots', 'remote'])
  assert.ok(!mod.inject.some(key => key.includes('credentials')), '不应把带代际差异的关联服务键写进 inject')
  assert.equal(typeof mod.apply, 'function')
})

test('client apply：向 conversation.composer.dock 注册 ark-plan-usage 入口（order 10 / label 火山方舟助手）', () => {
  const def = loadDefinition()
  const ReactStub = {
    createElement: (...args) => args,
    useCallback: fn => fn,
    useEffect() {},
    useId: () => ':r0:',
    useRef: value => ({ current: value }),
    useState: value => [value, () => {}],
    Fragment: Symbol('Fragment'),
  }
  const mod = def.factory(name => name === 'react' ? ReactStub : { createPortal: node => node })
  let injectedName
  let registration
  let component
  const ctx = {
    slots: {
      inject(name, factory) { injectedName = name; factory() },
      register(reg, value) { registration = reg; component = value; return () => {} },
    },
  }
  mod.apply(ctx)
  assert.equal(injectedName, 'conversation.composer.dock')
  assert.equal(registration.name, 'conversation.composer.dock')
  assert.equal(registration.id, 'ark-plan-usage')
  assert.equal(registration.order, 10)
  assert.equal(registration.label, '火山方舟助手')
  assert.equal(typeof component, 'function')
})
