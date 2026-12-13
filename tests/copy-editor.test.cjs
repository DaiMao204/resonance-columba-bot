const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createStore, scanners, generated } = require('../tools/copy-editor/store.cjs')
const { start } = require('../tools/copy-editor/server.cjs')
const root = path.resolve(__dirname, '..')
const wulinyuanCommands = ['武林源状态','武林源开启','武林源关闭','武林源自动']

// Start from real files, including the browser bundler. Never save to the checkout.
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(root, '.copy-editor-test-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const local = file => path.join(dir, file)
  for (const file of ['src', 'tools/trade-profile', generated]) {
    fs.cpSync(path.join(root, file), local(file), { recursive: true })
  }
  const read = file => fs.readFileSync(local(file), 'utf8')
  const sources = () => [...Object.keys(scanners), generated].map(read)
  const store = createStore(dir, require(local('tools/trade-profile/build.cjs')).renderPage)
  return { dir, store, read, local, sources }
}

function estimate(entries) {
  return entries.find(row => row.title === '保存档案后试算' && row.locks.includes('{仓容}') && row.locks.includes('{路线}'))
}

test('每处文案都有归属，同一指令内不重复，共用分支跨文件集中展示', () => {
  const { entries } = createStore().list()
  for (const row of entries) {
    assert.ok(row.groups.length, row.id)
    assert.equal(row.groups.length, new Set(row.groups.map(g => g.name)).size, row.id)
    for (const g of row.groups) assert.ok(g.name && g.scene && Number.isFinite(g.order), row.id)
  }
  const page = name => entries.filter(r => r.groups.some(g => g.name === name))
  const check = (name, ...scenes) => {
    const rows = page(name)
    for (const scene of scenes) assert.ok(rows.some(r => r.groups.some(g => g.name === name && g.scene === scene)), name + scene)
  }
  check('跑商配置', '填写配置','管理员代改','无配置页','读取档案失败','权限与异常')
  check('跑商导入', '导入说明','导入预览','确认导入','档案摘要','保存后试算','档案码校验','无数据与缓存')
  check('跑商权限', '权限用法','查询结果','授权结果','撤销结果','全群授权','全群撤销','全群查询','名单与翻页')
  check('跑商授权', '授权结果','全群授权')
  check('跑商撤销', '撤销结果','全群撤销')
  check('跑商设置', '不带参数时的帮助','保存设置','参数有误','保存后试算')
  check('我的详细行情', '详细行情正文','路线格式','权限与异常','无数据与缓存','极简群提示')
  check('详细行情', '详细行情正文','路线格式','极简群提示','Steam')
  for (const name of ['当前行情', '详细行情', '无海行情', '我的行情', '我的详细行情']) check(name, '跨币利润')
  for (const name of ['交子', '修武']) check(name, '抬砍方式')
  const mixedLine = page('交子').find(r => r.title === '武林源路线明细')
  assert.ok(mixedLine)
  for (const name of ['我的交子', '我的修武', '我的详细交子', '我的详细修武']) {
    check(name, '路线明细', '抬砍方式', '未建档', '权限与异常', '无数据与缓存', '没有可用路线', '参数有误')
    if (name.includes('详细')) check(name, '详细行情正文', '极简群提示')
    else check(name, '首选路线')
    assert.ok(page(name).includes(mixedLine))
    assert.ok(!page(name).some(r => r.title === '普通路线'))
    assert.equal(page(name).some(r => r.title === '修格里城已排除'), name.endsWith('修武'))
  }
  for (const name of ['我的行情明细', '我的交子明细', '我的修武明细']) {
    check(name, '装货明细', '抬砍方式', '没有可用路线', '极简群提示', '未建档', '参数有误', '权限与异常', '无数据与缓存')
    const has = title => page(name).some(r => r.title === title)
    assert.ok(has('指定用书数没有路线') && has('抬砍均满'))
    assert.equal(has('修格里城已排除'), name === '我的修武明细')
    assert.equal(has('跨币优先级有误'), name !== '我的行情明细')
    assert.equal(has('重复起点'), name === '我的行情明细')
    assert.ok(!has('往返相同') && !has('往返不同') && !has('普通路线') && !has('武林源路线明细'))
  }
  for (const name of wulinyuanCommands) check(name, '开市状态', '权限与异常')
  for (const name of ['时价', '买价', '详价']) assert.ok(page(name).some(row => row.title === '武林源商品买价'))
  assert.ok(page('跑商导入').some(row => row.title === '武林源跨币试算'))
  assert.ok(page('跑商商品').some(row => row.text.includes('{声望要求}')))
  for (const name of ['跑商乘员', '跑商商品']) check(name, '极简群提示','未建档')
  assert.deepEqual([...new Set(page('跑商配置帮助').map(r => r.page).filter(Boolean))], [1,2,3,4,5,6])
  for (const name of ['跑商解锁','跑商投资','跑商货量']) assert.deepEqual(page(name), [])
  assert.ok(page('跑商排除').some(r => r.page === 4 && r.topic === '调整排除城市'))
  assert.ok(entries.filter(r => r.section !== '配置网页').every(r => !/跑商(?:解锁|投资|货量)/.test(r.text)))
  const common = page('我的行情').find(row => row.title === '普通路线')
  assert.ok(page('当前行情').includes(common))
  assert.ok(page('详细行情').includes(common))
  assert.ok(!page('跑商重置').includes(common))
})

test('装货明细三条指令共用模板，单批购买量只归跑商商品，保存再打开不影响变量和分组', async t => {
  const { store, dir } = fixture(t)
  const original = store.list()
  const expected = {
    往返装货正文:['{起点}','{终点}','{去程明细}','{回程明细}'],
    单程装货格式:['{用书本数}','{议价方式}','{装货清单}','{装载量}','{仓容}'],
    装货单品格式:['{商品}','{装货件数}'],
    指定用书数没有路线:['{用书本数}'],
    单件商品格式:['{编号}','{商品}','{解锁状态}','{投资等级}','{货量说明}'],
    单批可购买量:['{单批可购买量}','{实测标记}'],
    实测标记:[],
    未解锁的实测记录:['{实测货量}'],
  }
  const changes = []
  for (const [title, locks] of Object.entries(expected)) {
    const rows = original.entries.filter(r => r.title === title)
    assert.equal(rows.length, 1, title)
    const [row] = rows
    assert.deepEqual(row.locks, locks)
    assert.deepEqual(row.groups.map(g => g.name), row.groups[0].scene === '商品列表'
      ? ['跑商商品'] : ['我的行情明细','我的交子明细','我的修武明细'])
    changes.push({ id:row.id, text:'新文案 ' + row.text })
  }
  const single = changes.find(row => row.text.includes('{装货件数}'))
  await assert.rejects(store.write({ version:original.version, changes:[{ id:single.id, text:'{商品}' }] }), /变量/)
  const saved = await store.write({ version:original.version, changes })
  const reopened = createStore(dir)
  assert.deepEqual(reopened.list().entries.map(r => r.groups), original.entries.map(r => r.groups))
  for (const { id, text } of changes) assert.equal(saved.entries.find(r => r.id === id).text, text)
  assert.equal((await reopened.write(saved, true)).version, original.version)
})

test('全群操作与单人授权分别编辑，改写后保留指令分组和查询入口', async t => {
  const { store, dir, read } = fixture(t)
  const file = 'src/trade-access.ts'
  const before = read(file)
  const { version, entries } = store.list()
  const byTitle = title => entries.find(row => row.file === file && row.title === title)
  const names = title => byTitle(title).groups.map(g => g.name)
  assert.deepEqual(names('群列表 · 全群标记'), ['跑商权限'])
  assert.deepEqual(names('已在例外名单'), ['跑商权限'])
  assert.deepEqual(names('单独授权与例外名单'), ['跑商权限','跑商名单'])
  assert.deepEqual(byTitle('单独授权与例外名单').locks, ['{单独授权名单}','{例外名单}'])
  assert.deepEqual(names('全群开启时单独禁用'), ['跑商权限','跑商撤销'])
  assert.deepEqual(names('全群开启时单独授权'), ['跑商权限','跑商授权'])
  const changes = []
  for (const op of ['授权', '撤销', '查询']) {
    const rows = entries.filter(row => row.groups.some(g => g.scene === '全群' + op))
    assert.ok(rows.length)
    for (const row of rows) {
      assert.deepEqual(row.groups.map(g => g.name), op === '查询' ? ['跑商权限'] : ['跑商权限', '跑商' + op])
      assert.equal(row.file, file)
      assert.doesNotMatch(row.text, /动态内容/)
      changes.push({ id:row.id, text:'OK ' + row.locks.join('、') })
    }
  }
  await store.write({ version, changes })
  const reopened = createStore(dir)
  const saved = reopened.list()
  const layout = row => [row.id, row.title, row.groups, row.locks]
  assert.deepEqual(saved.entries.map(layout), entries.map(layout))
  assert.deepEqual(saved.entries.map(r => r.text), entries.map(r => changes.find(c => c.id === r.id)?.text ?? r.text))
  assert.equal((await reopened.write(saved,true)).version, version)
  assert.equal(read(file), before)
})

test('武林源管理的四条指令共用回复，保存后重新打开仍能定位到原指令并撤销', async t => {
  const { store, dir, read } = fixture(t)
  const file = 'src/wulinyuan-control.ts'
  const before = read(file)
  const { version, entries } = store.list()
  const rows = entries.filter(row => row.file === file)
  const commands = title => rows.find(row => row.title === title).groups.map(g => g.name)
  assert.deepEqual(commands('开市状态正文'), wulinyuanCommands)
  assert.deepEqual(commands('非管理员操作'), wulinyuanCommands)
  assert.deepEqual(commands('保存开关失败'), wulinyuanCommands.slice(1))
  assert.deepEqual(commands('自动模式'), ['武林源状态', '武林源自动'])
  assert.deepEqual(commands('手动开启模式'), ['武林源状态', '武林源开启'])
  assert.deepEqual(commands('手动关闭模式'), ['武林源状态', '武林源关闭'])
  assert.deepEqual(commands('插件已停用交子行情'), ['武林源状态', '武林源自动'])
  assert.deepEqual(commands('手动关闭推荐'), ['武林源状态', '武林源关闭'])
  assert.deepEqual(commands('已参与跨币计算'), ['武林源状态', '武林源开启', '武林源自动'])
  const heading = rows.find(row => row.title === '开市状态正文')
  assert.deepEqual(heading.locks, ['{开市模式}','{跨币状态}','{买价说明}','{国服时间说明}','{行情提醒}','{临时设置提示}'])
  assert.ok(rows.every(r => r.groups.every(g => ['开市状态','权限与异常'].includes(g.scene))))
  await assert.rejects(store.write({ version, changes: [{ id: heading.id, text: '误删模式' }] }), /变量/)
  const changes = rows.map(row => ({ id: row.id, text: '改过的文案 ' + row.text }))
  await store.write({ version, changes })
  const reopened = createStore(dir)
  const saved = reopened.list()
  for (const [i, { id, text }] of changes.entries()) {
    const row = saved.entries.find(r => r.id === id)
    assert.equal(row.text, text)
    assert.deepEqual(row.groups, rows[i].groups)
    assert.ok(row.groups.every(g => wulinyuanCommands.includes(g.name)))
  }
  assert.equal((await reopened.write(saved, true)).version, version)
  assert.equal(read(file), before)
})

test('多行回复可删改确认与权限示例，保留链接、代改目标和各指令的归属', async t => {
  const { store } = fixture(t)
  const { version, entries } = store.list()
  const scene = name => entries.find(r => r.groups.some(g => g.scene === name))
  const selected = ['填写配置','管理员代改','帮助目录','权限用法','行情首选'].map(scene)
  assert.deepEqual(selected[1].locks, ['{目标QQ}','{配置链接}'])
  assert.deepEqual(selected[1].optionalVariables, ['{目标QQ2}'])
  for (const [index, token] of [[0,'{配置链接}'],[1,'{目标QQ}'],[2,'{编号与主题}'],[4,'{首选路线}']]) {
    const row = selected[index]
    await assert.rejects(store.write({ version, changes: [{ id: row.id, text: row.text.replace(token,'') }] }), /变量|指令/)
  }
  const changes = selected.map(r => ({ id:r.id, text:'改过的标题\n' + r.text + '\n新增说明' }))
  changes[0].text = '请填写配置\n{配置链接}'
  changes[1].text = '请核对 QQ {目标QQ} 的配置\n{配置链接}'
  changes[3].text = '管理员可以在群里授权。'
  const saved = await store.write({ version, changes })
  assert.deepEqual(saved.entries.map(r => r.groups), entries.map(r => r.groups))
  for (const change of changes) assert.equal(saved.entries.find(r => r.id === change.id).text, change.text)
  assert.equal((await store.write(saved,true)).version, version)
})

test('六页帮助按整版回写，正文可自由增删行，标题、别名和不同身份的回复互不串改', async t => {
  const { store, dir, local } = fixture(t)
  const original = store.list()
  const help = original.entries.filter(r => r.page)
  const wrapper = original.entries.find(r => r.title === '通用页眉与返回提示')
  assert.deepEqual(wrapper.locks, ['{编号}','{主题}','{帮助正文}'])
  const readHelp = () => {
    const source = require('esbuild').buildSync({
      entryPoints:[local('src/utils/trade-help.ts')], bundle:true, platform:'node', write:false,
    }).outputFiles[0].text
    const mod = { exports:{} }
    new Function('module', 'require', source)(mod, require)
    return mod.exports
  }
  const url = 'https://example.invalid/config'
  const before = readHelp()
  const changes = help.map((r,i) => ({
    id:r.id, text:(r.locks.length ? '{配置链接}\n' : '') + (i === 0 ? 'A' : '新说明' + i + '\n修改后的指令示例'),
  }))
  const saved = await store.write({ version:original.version, changes })
  const after = readHelp()
  const visited = new Set()
  for (let page = 1; page <= 6; page++) for (const short of [false,true]) {
    for (const group of [false,true]) for (const link of ['',url]) {
      const matches = help.filter(r => r.page === page &&
        !r.title.includes(group ? '管理员' : '授权群') && !r.title.includes(short ? '普通群' : '极简群') &&
        !r.title.includes(link ? '无配置页' : '有配置页'))
      assert.equal(matches.length, 1)
      const [row] = matches
      visited.add(row.id)
      const render = text => wrapper.text.replace('{编号}',String(page)).replace('{主题}',row.topic)
        .replace('{帮助正文}',() => text.replace('{配置链接}',link))
      assert.equal(before.tradeHelp(String(page), short, link, group), render(row.text))
      assert.equal(after.tradeHelp(row.topic, short, link, group), render(changes.find(c => c.id === row.id).text))
      for (const g of row.groups.filter(g => g.scene === '不带参数时的帮助')) {
        assert.equal(after.tradeHelpFor(g.name, short, group), after.tradeHelp(String(page), short, '', group))
      }
    }
  }
  assert.equal(visited.size, help.length)
  assert.equal(after.tradeHelp(''), before.tradeHelp(''))
  assert.equal(after.tradeHelp('新手建档'), after.tradeHelp('1'))
  assert.equal((await createStore(dir).write(saved, true)).version, original.version)
})

test('无配置页按三种实际回复保存，未建档、填表和权限提示互不串改', async t => {
  const { store, dir } = fixture(t)
  const original = store.list()
  const scene = (command, name) => original.entries.filter(r => r.groups.some(g => g.name === command && g.scene === name))
  const offline = scene('跑商配置', '无配置页')
  assert.deepEqual(offline.map(r => r.title), ['普通玩家', '管理员本人', '管理员代操作'])
  assert.deepEqual(offline.map(r => r.locks), [[],[],[]])
  assert.deepEqual(offline[2].optionalVariables, ['{前缀}'])
  const firstUse = scene('跑商档案', '未建档').filter(r => r.title.includes('配置页'))
  assert.equal(firstUse.length, 4)
  assert.equal(firstUse.filter(r => r.locks.includes('{配置链接}')).length, 2)
  assert.ok(firstUse.every(r => r.text.includes('\n') && !r.groups.some(g => g.name === '跑商配置')))
  const errors = scene('跑商配置', '权限与异常')
  assert.equal(new Set(errors.map(r => r.title)).size, errors.length)
  const changes = [...offline, ...scene('跑商配置','读取档案失败'), errors[0]]
    .map(r => ({ id:r.id, text:r.title + '试改\n' + r.text + '\n新增说明' }))
  const saved = await store.write({ version:original.version, changes })
  const expected = original.entries.map(r => changes.find(c => c.id === r.id)?.text ?? r.text)
  assert.deepEqual(createStore(dir).list().entries.map(r => r.text), expected)
  assert.deepEqual(saved.entries.map(r => r.groups), original.entries.map(r => r.groups))
  assert.equal((await store.write(saved,true)).version, original.version)
})

test('无配置页的设置、行情和帮助示例可改写、调序或整段删除，不改真实指令', async t => {
  const { dir, store, read } = fixture(t)
  const original = store.list()
  const row = original.entries.find(r => r.title === '普通玩家' && r.groups.some(g => g.scene === '无配置页'))
  const commands = () => read(row.file).split('function editorAddress')[0]
  const before = commands()
  const edit = async text => {
    const current = createStore(dir)
    const saved = await current.write({ version:current.list().version, changes:[{ id:row.id, text }] })
    const next = saved.entries.find(r => r.id === row.id)
    assert.equal(next.text, text)
    assert.deepEqual(next.locks, [])
    assert.deepEqual(next.groups, row.groups)
    assert.equal(commands(), before)
    return saved
  }
  await edit('跑商配置\n先看「跑商帮助」，再发「跑商设置 仓850」。\n查排行发「我的详细行情」。')
  const reduced = await edit('跑商配置')
  await assert.rejects(edit('请发「跑商设置 {未知变量}」。'), /变量/)
  const saved = await edit('请在本群设置自己的仓容。')
  assert.equal((await store.write(saved,true)).version, reduced.version)
})

test('操作失败的查询示例可删改，重开后仍能插回代改玩家的 QQ', async t => {
  const { dir, store, read } = fixture(t)
  const { version, entries } = store.list()
  const target = entries.find(r => r.title === '管理员代操作失败')
  const self = entries.find(r => r.title === '本人操作失败')
  assert.deepEqual(target.locks, [])
  assert.deepEqual(self.locks, [])
  const edit = (row, text) => store.write({ version, changes: [{ id: row.id, text }] })
  await assert.rejects(edit(target, '查询 {其他QQ} 的档案。'), /玩家QQ/)
  await assert.rejects(edit(target, '查询 {玩家QQ} 和 {玩家QQ}。'), /玩家QQ/)
  await assert.rejects(edit(self, '查询 {玩家QQ} 的档案。'), /变量/)
  await assert.rejects(edit(target, '查询 <script>。'), /标签/)
  const message = '刚才没处理完。过会儿再看看设置有没有保存。'
  const saved = await store.write({ version, changes: [
    { id: target.id, text: message }, { id: self.id, text: '请稍后查看自己的档案。' },
  ] })
  assert.ok(read(target.file).includes("if (uid !== session.userId) return '" + message + "'"))
  assert.deepEqual(saved.entries.map(r => r.groups), entries.map(r => r.groups))
  const reopened = createStore(dir)
  const row = reopened.list().entries.find(r => r.id === target.id)
  assert.equal(row.text, message)
  assert.deepEqual(row.optionalVariables, ['{玩家QQ}'])
  const text = '请稍后发「@{玩家QQ} 跑商档案」核对。'
  const restored = await reopened.write({ version: saved.version, changes: [{ id: row.id, text }] })
  assert.equal(restored.entries.find(r => r.id === row.id).text, text)
  assert.ok(read(row.file).includes("return '请稍后发「@' + uid + ' 跑商档案」核对。'"))
  assert.equal((await reopened.write(restored, true)).version, saved.version)
})

test('多条修改同步到本地网页，关闭重开后可撤销，逐字恢复原文件', async t => {
  const { dir, store, read, sources } = fixture(t)
  const original = sources()
  const { version, entries } = store.list()
  const reply = estimate(entries)
  const changes = [reply, entries.find(row => row.title === '页首 · 副标题'), entries.find(row => row.section === '跑商配置帮助' && row.text.length > 12)]
    .map(row => ({ id: row.id, text: row.text + '\n试改 & "引号" ' + "'" }))
  const saved = await store.write({ version, changes })
  for (const change of changes) assert.equal(saved.entries.find(row => row.id === change.id).text, change.text)
  assert.notEqual(saved.version, version)
  assert.ok(read(generated).includes('试改 &#38; &#34;引号&#34; &#39;'))
  assert.match(read(reply.file), /试改/)
  assert.ok(saved.previous)
  const reopened = createStore(dir)
  const restored = await reopened.write(reopened.list(), true)
  assert.equal(restored.previous, '')
  assert.equal(restored.version, version)
  sources().forEach((source, i) => assert.equal(source === original[i], true))
  await assert.rejects(reopened.write(restored, true), /备份/)
})

test('逐项删除并恢复全部动态指令示例，重开后变量、其他数据和分组不变', async t => {
  const { dir, store } = fixture(t)
  const original = store.list()
  const rows = original.entries.filter(row => row.optionalVariables.length)
  assert.ok(original.entries.every(r => r.locks.every(v => /^\{[^{}]+\}$/.test(v))))
  assert.deepEqual(new Set(rows.flatMap(r => r.optionalVariables)), new Set([
    '{前缀}','{玩家QQ}','{目标QQ2}','{下一页}','{翻页指令}','{操作}','{指令}',
    '{详细行情指令}','{货币}','{修武指令}',
  ]))
  const changes = rows.map(r => ({ id:r.id, text:'修改后的回复。' + r.locks.join('、') }))
  const reduced = await store.write({ version:original.version, changes })
  const reopened = createStore(dir)
  const fresh = reopened.list()
  assert.equal(fresh.version, reduced.version)
  const structure = ({ id, groups, locks, optionalVariables }) => ({ id, groups, locks, optionalVariables })
  assert.deepEqual(fresh.entries.map(structure), original.entries.map(structure))
  const restored = await reopened.write({ version:fresh.version, changes:rows.map(r => ({ id:r.id,
    text:r.text + r.optionalVariables.filter(v => !r.text.includes(v)).join('、') })) })
  for (const row of rows) {
    const saved = restored.entries.find(r => r.id === row.id)
    for (const token of row.optionalVariables) assert.ok(saved.text.includes(token), row.id + token)
  }
  assert.equal((await reopened.write(restored,true)).version,reduced.version)
})

test('拒绝误删必填变量、伪造可选变量、插入标签、指定文件路径和覆盖其他改动', async t => {
  const { store, local, read } = fixture(t)
  const { version, entries } = store.list()
  const reply = estimate(entries)
  const command = entries.find(row => row.title === '管理员代操作')
  const edit = (row, text) => store.write({ version, changes: [{ id: row.id, text }] })
  await assert.rejects(edit(reply, reply.text.replace('{仓容}', '600')), /变量/)
  await assert.rejects(edit(command, '代改 {前缀}{前缀}。'), /变量/)
  await assert.rejects(edit(command, '代改 {玩家QQ}。'), /变量/)
  await assert.rejects(edit(command, '代改 {前缀。'), /变量/)
  const linked = entries.find(row => row.title === '管理员代改')
  await assert.rejects(edit(linked, '代改 {目标QQ2} {目标QQ} {配置链接}。'), /之后/)
  await assert.rejects(edit(reply, reply.text + '<script>'), /标签/)
  await assert.rejects(edit({ id: '../other' }, '无效修改'), /找不到/)
  assert.equal(store.list().version, version)
  await edit(reply, reply.text + '试改')
  await assert.rejects(edit(reply, reply.text + '旧草稿'), /文件已变化/)
  fs.appendFileSync(local(reply.file), '\n// 外部改动')
  await assert.rejects(store.write(store.list(), true), /停止撤销/)
  assert.match(read(reply.file), /外部改动$/)
})

test('配置页打包失败时回滚本次保存，不影响原有备份', async t => {
  const { dir, store, read } = fixture(t)
  const { version, entries } = store.list()
  const reply = estimate(entries)
  const saved = await store.write({ version, changes: [{ id: reply.id, text: reply.text + '第一次' }] })
  const html = entries.find(row => row.title === '页首 · 副标题')
  let first = true
  const failing = createStore(dir, async () => {
    if (!first) throw Error('模拟构建失败')
    first = false
    return read(generated)
  })
  const changes = [reply, html].map(row => ({ id: row.id, text: row.text + '第二次' }))
  await assert.rejects(failing.write({ version: saved.version, changes }), /模拟构建失败/)
  assert.equal(store.list().version, saved.version)
  assert.equal(store.list().previous, saved.previous)
  assert.equal((await store.write(saved, true)).version, version)
})

async function serve(t, store) {
  const { server, url } = await start(store)
  t.after(() => { server.closeAllConnections(); server.close() })
  assert.equal(server.address().address, '127.0.0.1')
  return new URL(url)
}

test('本地接口需要本次启动的凭据，拒绝外站与无来源写入', async t => {
  const url = await serve(t, createStore())
  const headers = { 'X-Copy-Session': url.hash.slice(1), 'Content-Type': 'application/json' }
  const entries = new URL('/api/entries', url)
  assert.equal((await fetch(entries)).status, 403)
  assert.equal((await fetch(entries, { headers: { ...headers, Origin: 'https://example.org' } })).status, 403)
  assert.equal((await fetch(new URL('/api/save', url), { headers, method: 'POST', body: '{}' })).status, 403)
  assert.ok((await (await fetch(entries, { headers })).json()).entries.length > 100)
})

test('浏览器的帮助页、档案摘要和详情各用一个编辑框，切换版本保留草稿并联动预览', { skip: !process.env.TRADE_EDITOR_BROWSER }, async t => {
  const { store } = fixture(t)
  const original = store.list()
  const url = await serve(t, store)
  const browser = await require('puppeteer-core').launch({
    executablePath:process.env.TRADE_EDITOR_BROWSER, headless:true, args:['--disable-background-networking'],
  })
  t.after(() => browser.close())
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', err => errors.push(err.message))
  await page.goto(url.href)
  await page.waitForSelector('.entry')
  const fill = (selector, value) => page.$eval(selector, (el, text) => {
    el.value = text
    el.dispatchEvent(new Event('input', { bubbles:true }))
  }, value)
  const search = text => fill('#search',text)
  const content = () => page.$eval('#content', n => n.value)
  const preview = () => page.$eval('#bubble', n => n.textContent)
  const choose = (scene,row) => page.select('select[aria-label="' + scene + ' · 选择回复"]',row.id)
  const byTitle = title => original.entries.find(r => r.title === title)
  const fields = () => page.$$eval('#fields .scene', nodes => nodes.map(n =>
    [n.querySelector('h3').firstChild.textContent,n.querySelectorAll('textarea').length]))
  // 逐组检查实际渲染结果，防止以后新增指令又默认按源码行拆框。
  const issues = await page.$$eval('.entry', buttons => {
    const issues = []
    for (const button of buttons) {
      button.click()
      if (document.getElementById('detail').classList.contains('nonchat')) continue
      for (const scene of document.querySelectorAll('#fields .scene')) {
        const label = button.dataset.name + ' / ' + scene.querySelector('h3').textContent
        if (scene.querySelectorAll('textarea').length !== 1) issues.push(label + ' 未合并')
        const picker = scene.querySelector('select')
        const options = picker ? [...picker.options] : [null]
        if (new Set(options.map(o => o?.text)).size !== options.length) issues.push(label + ' 重名')
        for (const option of options) {
          if (picker) {
            picker.value = option.value
            picker.dispatchEvent(new Event('change'))
          } else scene.querySelector('textarea').focus()
          const text = document.getElementById('bubble').textContent
          if (!text.trim() || /[{}]/.test(text)) issues.push(label + ' 预览缺失 ' + option?.text)
        }
      }
    }
    return issues
  })
  assert.deepEqual(issues,[])
  await page.click('.entry[data-name="我的行情"]')
  await choose('抬砍方式',byTitle('往返不同'))
  assert.equal(await preview(), '去程满抬砍 回程砍1抬满')
  await choose('抬砍方式',byTitle('往返相同'))
  assert.equal(await preview(), '每程砍3抬4')
  for (const name of ['交子','修武','当前行情']) {
    await page.click('.entry[data-name="' + name + '"]')
    const scene = name === '当前行情' ? '跨币行情' : '首选路线'
    await choose(scene,byTitle('武林源首选格式'))
    assert.match(await preview(), /详细行情/)
    await choose(scene,byTitle('武林源极简首选格式'))
    assert.match(await preview(), /往返/)
    assert.doesNotMatch(await preview(), /详细行情/)
  }
  for (const name of ['交子', '修武']) {
    await search('我的' + name + '2')
    assert.equal(await page.$eval('#title', n => n.textContent), '我的' + name)
    assert.match(await preview(), /^自身.*铁盟币优先[\s\S]+往返 武林源/)
    assert.ok((await preview()).includes('我的详细' + name + '2'))
    await search('我的详细' + name + '0')
    assert.match(await preview(), /^自身.*总和优先.*600货仓[\s\S]+往返 武林源/)
    if (name === '修武') assert.match(await preview(), /修格里城 往返 武林源/)
  }
  await search('我的行情明细')
  assert.equal(await content(),byTitle('往返装货正文').text)
  assert.match(await preview(), /七号自由港 往返 修格里城.*去程 2书 满抬砍.*啤酒 ×168.*装载 294\/600.*回程 1书 砍1抬满.*红茶 ×60/s)
  await choose('装货明细',byTitle('装货单品格式'))
  await fill('#content','{商品} 买{装货件数}件')
  for (const name of ['我的交子明细','我的修武明细']) {
    for (const mode of ['0','1','2']) {
      await search(name + mode)
      assert.equal(await page.$eval('#title', n => n.textContent), name)
      assert.equal(await page.$eval('#incoming', n => n.textContent), name + mode)
      assert.match(await preview(), name.includes('修武') ? /修格里城 往返 武林源/ : /七号自由港 往返 武林源/)
      assert.match(await preview(), /回程.*杭白菊 买80件/s)
    }
  }
  await choose('装货明细',byTitle('装货单品格式'))
  await page.click('.field.active .reset')
  await search('跑商商品')
  await choose('商品列表',byTitle('常驻商品'))
  assert.match(await preview(), /七号自由港商品.*坚果 · 常驻 · 投资0 · 42件/s)
  await choose('商品列表',byTitle('实测标记'))
  assert.match(await preview(), /120件（实测）/)
  await choose('商品列表',byTitle('未解锁的实测记录'))
  assert.match(await preview(), /未解锁.*档案实测120件/)
  await choose('商品列表',byTitle('声望不足'))
  assert.match(await preview(), /武林源商品.*龙井茶 · 需声望7级/s)
  assert.doesNotMatch(await preview(), /\d+件/)
  for (const command of ['跑商授权 全群', '跑商撤销 全群', '跑商权限 查询 全群']) {
    await search(command)
    assert.equal(await page.$eval('#title', n => n.textContent), command.split(' ')[0])
    assert.equal(await page.$eval('#incoming', n => n.textContent), command)
    assert.match(await preview(), /全群/)
  }
  await search('跑商名单')
  await choose('名单与翻页',byTitle('名单 · 全群未开启'))
  assert.match(await preview(), /未开启全群授权[\s\S]+单独授权：123456789[\s\S]+例外（已禁用）：345678901/)
  await search('跑商权限')
  await choose('名单与翻页',byTitle('群列表 · 全群标记'))
  assert.match(await preview(), /（全群）[\s\S]+跑商权限 群列表 2/)
  await search('跑商帮助')
  await choose('帮助目录',byTitle('无配置页目录'))
  assert.doesNotMatch(await preview(), /填表/)
  await choose('权限与异常',byTitle('Steam 群操作说明'))
  assert.match(await preview(), /跑商配置帮助[\s\S]*请在官服群操作/)
  const pages = (await fields()).filter(([name]) => /^第\d页/.test(name))
  assert.equal(pages.length,6)
  assert.ok(pages.every(([,count]) => count === 1))
  const first = pages[0][0]
  const [player,admin] = ['授权群','管理员'].map(role => original.entries.find(r =>
    r.page === 1 && r.title.includes(role) && r.title.includes('有配置页') && r.title.includes('普通群')))
  await choose(first,player)
  assert.equal(await content(),player.text)
  assert.match(await preview(), /^跑商配置帮助 1 · 新人建档\n.*https:.*\n.*返回目录。$/s)
  const text = '新手引导\n{配置链接}\n已删掉指令示例。'
  await fill('#content',text)
  await choose(first,admin)
  assert.equal(await content(), admin.text)
  await choose(first,player)
  assert.equal(await content(),text)
  await search('跑商档案')
  assert.ok((await fields()).every(([,count]) => count === 1))
  const summary = await content()
  assert.equal(summary,byTitle('摘要正文').text)
  assert.equal(summary.split('\n').length,5)
  await fill('#content','新的摘要\n' + summary)
  await choose('档案摘要',byTitle('默认共振 · 满共振'))
  await fill('#content','全员满共振')
  assert.match(await preview(), /新的摘要.*全员满共振.*单品投资/s)
  await choose('查看档案',byTitle('档案正文'))
  assert.match(await content(), /\{档案摘要\}\n红茶战争.*\n排除 /)
  await fill('#content',(await content()).replace('红茶战争','红茶活动'))
  assert.match(await preview(), /新的摘要.*红茶活动开\n排除 .*武林源.*跑商共振.*想改设置/s)
  assert.doesNotMatch(await preview(), /[{}]/)
  await choose('查看档案',byTitle('还有下一页'))
  assert.match(await preview(), /红茶活动.*跑商档案 2/s)
  await choose('查看档案',byTitle('页码无效'))
  assert.doesNotMatch(await preview(), /红茶活动/)
  await search('跑商导入')
  await choose('档案摘要',byTitle('摘要正文'))
  assert.equal(await content(),'新的摘要\n' + summary)
  await page.click('#changed')
  assert.equal(await content(),'新的摘要\n' + summary)
  await page.click('#save')
  await page.click('#accept')
  await page.waitForSelector('#undo:enabled')
  await page.reload()
  await page.waitForSelector('#undo:enabled')
  await search('已删掉指令示例')
  assert.equal(await content(),text)
  await search('跑商档案')
  assert.equal(await content(),'新的摘要\n' + summary)
  await choose('查看档案',byTitle('档案正文'))
  assert.match(await preview(), /红茶活动开/)
  await page.click('#undo')
  await page.click('#accept')
  await page.waitForFunction(() => document.getElementById('status').textContent.includes('已撤销'))
  assert.equal(store.list().version,original.version)
  assert.deepEqual(errors,[])
})

test('浏览器搜索、检查变量、切换草稿、预览、保存及撤销', { skip: !process.env.TRADE_EDITOR_BROWSER }, async t => {
  const { store } = fixture(t)
  const original = store.list()
  const reply = estimate(original.entries)
  const url = await serve(t, store)
  const browser = await require('puppeteer-core').launch({
    executablePath: process.env.TRADE_EDITOR_BROWSER, headless: true, args: ['--disable-background-networking'],
  })
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror', err => errors.push(err.message))
  await page.goto(url.href)
  const fill = (selector, value) => page.$eval(selector, (node, value) => {
    node.value = value
    node.dispatchEvent(new Event('input', { bubbles: true }))
  }, value)
  await page.waitForSelector('.entry')
  const title = () => page.$eval('#title', n => n.textContent)
  assert.equal(await title(), '跑商配置')
  assert.deepEqual(await page.$$eval('#fields .scene', list => list.map(n =>
    [n.querySelector('h3').firstChild.textContent,n.querySelectorAll('textarea').length])),
    [['填写配置',1],['管理员代改',1],['无配置页',1],['读取档案失败',1],['权限与异常',1]])
  const config = await page.$eval('#content', n => n.value)
  assert.ok(config.includes('{配置链接}'))
  const offline = original.entries.filter(r => r.groups.some(g => g.name === '跑商配置' && g.scene === '无配置页'))
  const picker = 'select[aria-label="无配置页 · 选择回复"]'
  await page.select(picker, offline[0].id)
  assert.equal(await page.$('#locks button'), null)
  const example = '跑商配置\n本群可以发「跑商设置 仓850」，用法见「跑商帮助」。'
  await fill('#content', example)
  assert.equal(await page.$eval('#save', n => n.disabled), false)
  assert.equal(await page.$eval('#bubble', n => n.textContent), example)
  await page.select(picker, offline[1].id)
  assert.equal(await page.$eval('#content', n => n.value), offline[1].text)
  const admin = offline[1].text + '\n管理员本人的补充说明'
  await fill('#content', admin)
  await page.select(picker, offline[2].id)
  await fill('#content', '目前没有配置页。可以发「{前缀}跑商设置 仓600」直接设置货仓。')
  assert.match(await page.$eval('#bubble', n => n.textContent), /@123456789 跑商设置 仓600/)
  await fill('#content', '目前没有配置页。{前缀}{前缀}')
  await page.select(picker, offline[0].id)
  assert.equal(await page.$eval('#bubble', n => n.textContent), example)
  assert.ok(await page.$eval('#save', n => n.disabled))
  await page.click('#locate')
  assert.equal(await page.$eval(picker, n => n.value), offline[2].id)
  await fill('#content', '目前没有配置页。请直接设置货仓。')
  assert.equal(await page.$eval('#save', n => n.disabled), false)
  assert.equal(await page.$('#locks .missing'), null)
  await page.select(picker, offline[1].id)
  assert.equal(await page.$eval('#content', n => n.value), admin)
  await page.click('.field.active .reset')
  await fill('#search', '管理员代操作失败')
  assert.match(await page.$eval('#locks', n => n.textContent), /可选变量/)
  const shorter = '刚才没处理完。请稍后再试。'
  await fill('#content', shorter)
  const permission = 'select[aria-label="权限与异常 · 选择回复"]'
  const failure = await page.$eval(permission, n => n.value)
  await page.select(permission,original.entries.find(r => r.title === '本人操作失败').id)
  assert.notEqual(await page.$eval('#bubble', n => n.textContent), shorter)
  await page.select(permission,failure)
  assert.equal(await page.$eval('#bubble', n => n.textContent), shorter)
  assert.equal(await page.$eval('#save', n => n.disabled), false)
  assert.equal(await page.$('#locks .missing'), null)
  await page.click('#save')
  await page.click('#accept')
  await page.waitForSelector('#undo:enabled')
  await page.reload()
  await page.waitForSelector('#undo:enabled')
  await page.select(picker, offline[0].id)
  assert.equal(await page.$eval('#content', n => n.value), example)
  await page.select(picker, offline[2].id)
  assert.equal(await page.$eval('#content', n => n.value), '目前没有配置页。请直接设置货仓。')
  await page.click('#locks button')
  assert.match(await page.$eval('#bubble', n => n.textContent), /@123456789/)
  await page.click('.field.active .reset')
  await fill('#search', '管理员代操作失败')
  assert.equal(await page.$eval('#content', n => n.value), shorter)
  await page.click('#locks button')
  assert.match(await page.$eval('#bubble', n => n.textContent), /玩家甲/)
  await page.click('.field.active .reset')
  await page.click('#undo')
  await page.click('#accept')
  await page.waitForFunction(() => document.getElementById('status').textContent.includes('已撤销'))
  assert.equal(store.list().version, original.version)
  await fill('#search', '跑商配置')
  await fill('#content', config + '试改第一条')
  await page.click('#fields .scene:nth-child(2) textarea')
  assert.match(await page.$eval('#locks', n => n.textContent), /必填变量.*配置链接.*可选变量.*目标QQ2/)
  await fill('#content', (await page.$eval('#content', n => n.value)) + '试改第二条')
  assert.equal(await page.$$eval('.field.dirty', nodes => nodes.length), 2)
  await fill('#search', '跑商帮助')
  assert.equal(await title(), '跑商配置帮助')
  assert.match(await page.$eval('#bubble', n => n.textContent), /4 调整排除城市\n5 查行情\n6 档案、导入与重置/)
  assert.doesNotMatch(await page.$eval('#bubble', n => n.textContent), /调整商品解锁|调整投资与实测货量/)
  await fill('#search','跑商配置')
  assert.equal(await page.$eval('#content', n => n.value),config + '试改第一条')
  await page.click('#revertGroup')
  await fill('#search','我的行情')
  const shared = await page.$eval('#content', n => n.value)
  await fill('#content',shared + '共用试改')
  assert.match(await page.$eval('#shared', n => n.textContent), /当前行情/)
  await fill('#search','當前行情')
  assert.equal(await title(), '当前行情')
  assert.equal(await page.$eval('#content', n => n.value),shared + '共用试改')
  assert.doesNotMatch(await page.$eval('#bubble', n => n.textContent), /自身/)
  await page.click('.field.active .reset')
  await fill('#search','武林源状态')
  assert.equal(await title(), '武林源状态')
  const heading = await page.$eval('#content', n => n.value)
  assert.match(heading, /\{开市模式\}/)
  await fill('#content', '开市提示 ' + heading)
  const mode = original.entries.find(row => row.title === '手动关闭模式')
  await page.select('select[aria-label="开市状态 · 选择回复"]', mode.id)
  assert.match(await page.$eval('#bubble', n => n.textContent), /开市提示.*手动关闭.*停止推荐跨币路线/s)
  for (const name of wulinyuanCommands.slice(1)) {
    await fill('#search', name)
    assert.equal(await title(), name)
    assert.equal(await page.$eval('#content', n => n.value), '开市提示 ' + heading)
    assert.match(await page.$eval('#shared', n => n.textContent), /武林源状态/)
    assert.doesNotMatch(await page.$eval('#bubble', n => n.textContent), /[{}]/)
  }
  await page.click('.field.active .reset')
  await fill('#search', reply.text.replace('{仓容}', '850').replace('{路线}', '七号自由港 ↔ 岚心城 1+2书'))
  assert.equal(await page.$eval('.field.active', n => n.dataset.id), reply.id)
  await fill('#search', '跑商设置 ' + reply.title + ' {路线}')
  assert.equal(await page.$eval('#incoming', n => n.textContent), '跑商设置 仓600')
  assert.equal(await page.$eval('#content', n => n.value), reply.text)
  await fill('#content', reply.text.replace('{路线}', ''))
  assert.ok(await page.$eval('#save', n => n.disabled))
  assert.match(await page.$eval('#issue', n => n.textContent), /变量/)
  await fill('#search', '配置网页')
  await page.click('#locate')
  assert.match(await page.$eval('#issue', n => n.textContent), /变量/)
  await fill('#content', reply.text + '本地试改')
  assert.match(await page.$eval('#bubble', n => n.textContent), /七号自由港.*本地试改/s)
  await fill('#search', '配置网页')
  assert.equal(await page.$eval('#type', n => n.textContent), '网页文字预览')
  await fill('#search', '')
  await page.click('#changed')
  assert.equal(await page.$$eval('#fields textarea', nodes => nodes.length), 1)
  assert.equal(await page.$eval('#content', n => n.value), reply.text + '本地试改')
  await page.keyboard.down('Control')
  await page.keyboard.press('s')
  await page.keyboard.up('Control')
  await page.waitForSelector('#confirm[open]')
  assert.equal(await page.$$eval('#diff article', nodes => nodes.length), 1)
  assert.match(await page.$eval('#diff', n => n.textContent), /本地试改/)
  await page.click('#accept')
  await page.waitForFunction(() => !document.getElementById('undo').disabled)
  assert.equal(estimate(store.list().entries).text, reply.text + '本地试改')
  await page.reload()
  await page.waitForSelector('#undo:enabled')
  await page.click('#undo')
  await page.click('#accept')
  await page.waitForFunction(() => document.getElementById('status').textContent.includes('已撤销'))
  assert.equal(store.list().version, original.version)
  assert.deepEqual(errors, [])
})
