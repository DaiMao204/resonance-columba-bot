const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { buildSync } = require('esbuild')

const source = buildSync({
  stdin: {
    contents: "export * from './utils/trade-help'; export * from './utils/trade-commands'; export * from './interfaces/trade-profile'",
    resolveDir: path.resolve(__dirname, '../src'), loader: 'ts',
  },
  bundle: true, platform: 'node', write: false, logLevel: 'silent',
}).outputFiles[0].text
const bundle = { exports: {} }
new Function('module', 'require', source)(bundle, require)
const { tradeHelp, tradeHelpFor, parseTradeEdit, parseTradeQuery, formatTradeList, createTradeProfile } = bundle.exports

const topics = [
  ['新手', '跑商配置'],
  ['声望', '议价', '跑商设置'],
  ['乘员', '跑商共振', '跑商乘员'],
  ['商品', '跑商商品', '跑商解锁', '跑商1', '跑商2', '跑商3'],
  ['投资', '跑商投资', '跑商货量'],
  ['行情', '我的行情', '我的详细行情', '跑商排除'],
  ['档案', '跑商档案', '跑商导入', '跑商导出', '跑商重置', 'MaaResonance'],
]

test('跑商帮助首页给出建档方式和分屏目录，陌生参数回到目录且不回显原文', () => {
  const menu = tradeHelp('')
  assert.match(menu, /跑商设置 仓600/)
  assert.match(menu, /跑商配置/)
  assert.match(menu, /我的行情/)
  assert.match(menu, /跑商帮助 4/)
  for (const word of ['0', '目录', '首页', 'HELP', '  ']) assert.equal(tradeHelp(word), menu)
  assert.equal(tradeHelp('未知参数 R1.sensitive').endsWith(menu), true)
  assert.doesNotMatch(tradeHelp('未知参数 R1.sensitive'), /sensitive/)
  assert.ok(tradeHelp('', true).length < menu.length)
})

test('按页码、主题或指令检索同一页，极简群也能查询每个主题', () => {
  for (const short of [false, true]) {
    const menu = tradeHelp('', short)
    topics.forEach((names, i) => {
      const id = String(i + 1)
      assert.ok(menu.includes(id + ' '))
      const page = tradeHelp(id, short)
      assert.ok(page.startsWith('跑商帮助 ' + id + ' · '))
      assert.ok(page.length < (short ? 200 : 260))
      assert.match(page, /返回目录/)
      for (const name of names) assert.equal(tradeHelpFor(name, short), page, name)
    })
  }
  assert.equal(tradeHelp(' ３ '), tradeHelp('乘員'))
  assert.equal(tradeHelp('跑商檔案'), tradeHelp('7'))
  assert.equal(tradeHelp('跑商投资 修格里 发动机3'), tradeHelp('5'))
})

test('示例能用当前指令解析器执行，覆盖单件撤销、附属站声望和补录回复', () => {
  const examples = new Set()
  for (let page = 0; page <= topics.length; page++) {
    const body = [false, true].map(groupOnly => tradeHelp(String(page), false, undefined, groupOnly)).join('\n')
    for (const line of body.split('\n')) {
      if (/^跑商(设置|乘员|共振|商品|解锁|货量|投资|排除) |^我的行情 /.test(line)) examples.add(line)
    }
    for (const match of body.matchAll(/「([^」]+)」/g)) examples.add(match[1])
  }
  const checked = new Set()
  for (const line of examples) {
    const [command, ...words] = line.split(' ')
    const args = words.join(' ')
    const p = createTradeProfile()
    if (['跑商设置', '跑商共振', '跑商解锁', '跑商投资', '跑商货量', '跑商排除'].includes(command)) {
      assert.doesNotThrow(() => parseTradeEdit(p, command, args), line)
    } else if (['跑商乘员', '跑商商品'].includes(command)) {
      assert.doesNotThrow(() => formatTradeList(p, command, args), line)
    } else if (['我的行情', '我的详细行情'].includes(command)) {
      assert.doesNotThrow(() => parseTradeQuery(args), line)
    } else continue
    checked.add(command)
  }
  assert.equal(checked.size, 10)
  assert.match(tradeHelp('声望'), /全城10 会清掉之前单独填的声望[\s\S]*附属站的声望跟主城走/)
  assert.match(tradeHelp('商品'), /1 2 -3[\s\S]*3默认[\s\S]*跑商1[\s\S]*跑商2[\s\S]*跑商3/)
  assert.match(tradeHelp('货量'), /没买货、没用书[\s\S]*不再叠加[\s\S]*红茶默认/)
  assert.match(tradeHelp('档案'), /跑商导入 确认[\s\S]*跑商重置 确认/)
})

test('表单、纯文字、极简群的说明与可用入口一致，保留确认时限和档案风险提示', () => {
  const url = 'https://example.invalid/trade-profile.html'
  for (const short of [false, true]) {
    for (const page of ['', '1', '7']) assert.doesNotMatch(tradeHelp(page, short, ''), /填表|表单|https?:/)
    const start = tradeHelp('1', short, url)
    assert.ok(start.split('\n').includes(url))
    assert.match(start, /私聊[\s\S]*5 分钟[\s\S]*跑商导入 确认/)
    assert.match(tradeHelp('4', short), /5 分钟内在原聊天里回/)
    assert.match(tradeHelp('7', short, url), /拿到码的人[\s\S]*覆盖旧档案[\s\S]*5 分钟内确认[\s\S]*原聊天/)
  }
  assert.match(tradeHelp('7', false, url), /本机读取 MaaResonance.*别把原文件发到群里/)
  assert.match(tradeHelp('3', true), /私聊/)
  assert.match(tradeHelp('4', true), /私聊/)
})

test('授权群优先文字建档，各主题、指令别名和出错后的目录都不引导私聊', () => {
  for (const short of [false, true]) {
    for (const editor of ['', 'https://example.invalid/trade-profile.html']) {
      const help = args => tradeHelp(args, short, editor, true)
      assert.match(help(''), /本群.*跑商设置 仓600/)
      assert.ok(help('未知参数').endsWith(help('')))
      for (const name of ['', ...topics.flat()]) {
        assert.doesNotMatch(help(name), /私聊/)
        assert.doesNotMatch(tradeHelpFor(name, short, true), /私聊/)
      }
      assert.match(help('新手'), /本群[\s\S]*跑商设置 仓600/)
      if (editor) {
        assert.match(help(''), /跳过填表.*档案码.*群友/)
        assert.match(help('新手'), /不填表.*档案码.*群友.*5 分钟内.*跑商导入 确认/)
        assert.ok(help('新手').split('\n').includes(editor))
      } else {
        for (const page of ['', '1', '7']) assert.doesNotMatch(help(page), /填表|表单|https?:/)
      }
      if (short) {
        assert.match(help('共振'), /本群.*名单/)
        assert.match(help('商品'), /本群.*编号/)
      }
    }
  }
})

test('授权群导出有公开风险与确认步骤，管理员沿用原来的私聊备份方式', () => {
  for (const short of [false, true]) {
    const page = tradeHelpFor('跑商导出', short, true)
    assert.match(page, /档案码.*群友.*配置.*跑商导出」.*跑商导出 确认/)
    assert.match(page, /本群.*跑商导入 确认[\s\S]*跑商重置 确认[\s\S]*导入和重置.*5 分钟/)
    const owner = tradeHelpFor('跑商导出', short)
    assert.equal(owner, tradeHelpFor('跑商导出', short, false))
    assert.match(owner, /私聊.*跑商导出/)
    assert.doesNotMatch(owner, /跑商导出 确认/)
  }
})
