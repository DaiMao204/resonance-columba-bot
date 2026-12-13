const assert = require('node:assert/strict')
const { execFileSync, execSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const fs = require('node:fs')

const name = 'koishi-plugin-resonance-columba-bot'
const repository = 'git+https://github.com/DaiMao204/resonance-columba-bot.git'

function checkPackage(pkg, lock) {
  assert.equal(pkg.name, name)
  assert.equal(pkg.repository.url, repository)
  assert.match(pkg.version, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/)
  for (const entry of [lock, lock.packages['']]) {
    assert.equal(entry.name, name)
    assert.equal(entry.version, pkg.version, 'package-lock.json 版本与 package.json 不一致')
  }
}

function shouldPublish({ event, version, requested, subject, previous }) {
  if (event === 'workflow_dispatch') {
    if (!requested) return false
    assert.equal(requested, version, '手动发布时请填写 main 上 package.json 中的版本号')
    return true
  }
  if (event !== 'push' || !subject.startsWith('release: v')) return false
  assert.equal(subject, 'release: v' + version, '发布标题与 package.json 版本不一致')
  assert.ok(previous && previous !== version, '发布提交必须更新版本号')
  return true
}

function checkFiles(info, version) {
  assert.equal(info.name, name)
  assert.equal(info.version, version)
  const files = info.files.map(file => file.path)
  const required = ['package.json', 'readme.md', 'lib/index.js', 'lib/index.d.ts', 'tools/trade-profile.html']
  for (const file of required) assert.ok(files.includes(file), '缺少 ' + file)
  for (const file of files) {
    assert.ok(required.includes(file) || /^lib\/[\w/-]+\.d\.ts$/.test(file), '意外打包了 ' + file)
  }
}

function output(key, value) {
  fs.appendFileSync(process.env.GITHUB_OUTPUT, key + '=' + value + '\n')
}

function main(command) {
  const pkg = require('../../package.json')
  checkPackage(pkg, require('../../package-lock.json'))
  if (command === 'plan') {
    const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
    const event = process.env.GITHUB_EVENT_NAME
    const subject = event === 'push' ? git('log', '-1', '--format=%s') : ''
    const previous = subject.startsWith('release: v') ? JSON.parse(git('show', 'HEAD^:package.json')).version : null
    const publish = shouldPublish({ event, version: pkg.version, requested: process.env.REQUESTED_VERSION, subject, previous })
    console.log(name, pkg.version, publish ? '正式发布' : '仅验证')
    output('publish', publish)
    output('version', pkg.version)
  } else if (command === 'pack') {
    const [info] = JSON.parse(execSync('npm pack --ignore-scripts --workspaces=false --json', { encoding: 'utf8' }))
    checkFiles(info, pkg.version)
    const digest = createHash('sha512').update(fs.readFileSync(info.filename)).digest()
    assert.equal(info.integrity, 'sha512-' + digest.toString('base64'))
    fs.renameSync(info.filename, 'plugin.tgz')
    console.log(info.filename, info.files.length + ' 个文件', info.integrity)
    output('checksum', digest.toString('hex'))
  } else {
    throw Error('请指定 plan 或 pack')
  }
}

if (require.main === module) main(process.argv[2])
module.exports = { checkPackage, shouldPublish, checkFiles }
