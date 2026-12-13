const test = require('node:test')
const assert = require('node:assert/strict')
const { checkPackage, shouldPublish, checkFiles } = require('../.github/scripts/release.cjs')
const pkg = require('../package.json')
const lock = require('../package-lock.json')

test('发布前检查包名、仓库和锁文件中的两个版本号', () => {
  checkPackage(pkg, lock)
  assert.throws(() => checkPackage({ ...pkg, name: 'other' }, lock))
  assert.throws(() => checkPackage({ ...pkg, repository: { url: 'other' } }, lock))
  assert.throws(() => checkPackage(pkg, { ...lock, version: 'wrong' }))
  assert.throws(() => checkPackage(pkg, { ...lock, packages: { '': { name: pkg.name, version: 'wrong' } } }))
})

test('普通提交和留空的手动运行都只验证', () => {
  assert.equal(shouldPublish({ event: 'push', subject: 'ci: configure publishing' }), false)
  assert.equal(shouldPublish({ event: 'push', subject: 'fix: release: v5.1.4' }), false)
  assert.equal(shouldPublish({ event: 'workflow_dispatch', requested: '' }), false)
  assert.equal(shouldPublish({ event: 'pull_request', subject: 'release: v5.1.4' }), false)
})

test('自动发布需要版本号变更，且提交标题必须精确匹配', () => {
  const push = { event: 'push', subject: 'release: v5.1.4', version: '5.1.4', previous: '5.1.3' }
  assert.equal(shouldPublish(push), true)
  assert.throws(() => shouldPublish({ ...push, previous: push.version }))
  assert.throws(() => shouldPublish({ ...push, subject: 'release: v5.1.5' }))
  assert.throws(() => shouldPublish({ ...push, subject: 'release: v5.1.4 test' }))
})

test('手动发布需要填写当前完整版本号', () => {
  const run = { event: 'workflow_dispatch', version: '5.1.4' }
  assert.equal(shouldPublish({ ...run, requested: '5.1.4' }), true)
  assert.throws(() => shouldPublish({ ...run, requested: 'latest' }))
  assert.throws(() => shouldPublish({ ...run, requested: '5.1.3' }))
})

test('发布包必须含插件入口、类型、说明及独立网页，不能含本地文件', () => {
  const files = ['package.json', 'readme.md', 'lib/index.js', 'lib/index.d.ts', 'lib/trade.d.ts', 'tools/trade-profile.html']
  const validate = paths => checkFiles({ ...pkg, files: paths.map(path => ({ path })) }, pkg.version)
  validate(files)
  assert.throws(() => validate(files.slice(0, -1)))
  assert.throws(() => validate([...files, '.npmrc']))
  assert.throws(() => validate([...files, 'lib/cache.json']))
})
