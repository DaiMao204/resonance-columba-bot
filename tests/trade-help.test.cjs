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
  ['新人建档', '新手建档', '新手', '跑商配置'],
  ['调整货仓、声望与议价', '货仓、声望与议价', '声望', '议价', '跑商设置'],
  ['调整乘员共振', '乘员共振', '乘员', '跑商共振', '跑商乘员'],
  ['调整商品解锁', '商品解锁', '商品', '跑商商品', '跑商解锁'],
  ['调整投资与实测货量', '投资与实测货量', '投资', '跑商投资', '跑商货量', '全交易所进货量提升', '全局加购'],
  ['调整排除城市', '排除城市', '跑商排除'],
  ['查行情', '行情', '我的行情', '我的详细行情', '起点'],
  ['档案', '跑商档案', '跑商导入', '跑商导出', '跑商重置', 'MaaResonance'],
]

test('跑商配置帮助显示两步流程和八项目录，陌生参数回到目录且不回显原文', () => {
  const menu = tradeHelp('')
  const lines = menu.split('\n')
  assert.equal(lines[0], '跑商配置帮助')
  assert.match(lines[2], /第一步.*跑商配置/)
  assert.match(lines[3], /第二步.*我的行情/)
  assert.deepEqual(lines.slice(6, -1), [
    '1 新人建档', '2 调整货仓、声望与议价', '3 调整乘员共振', '4 调整商品解锁',
    '5 调整投资与实测货量', '6 调整排除城市', '7 查行情', '8 档案、导入与重置',
  ])
  assert.match(lines.at(-1), /「跑商帮助 4」「跑商帮助 商品解锁」/)
  for (const word of ['0', '目录', '首页', '跑商配置帮助', '跑商帮助', 'HELP', '  ']) assert.equal(tradeHelp(word), menu)
  assert.equal(tradeHelp('未知参数 R1.sensitive').endsWith(menu), true)
  assert.doesNotMatch(tradeHelp('未知参数 R1.sensitive'), /sensitive/)
  assert.equal(tradeHelp('', true), menu)
})

test('按页码、主题或指令检索同一页，极简群也能查询每个主题', () => {
  for (const short of [false, true]) {
    const menu = tradeHelp('', short)
    topics.forEach((names, i) => {
      const id = String(i + 1)
      assert.ok(menu.includes(id + ' '))
      const page = tradeHelp(id, short)
      assert.ok(page.startsWith('跑商配置帮助 ' + id + ' · '))
      assert.ok(page.length < (short ? 200 : 260))
      assert.match(page, /返回目录/)
      for (const name of names) assert.equal(tradeHelpFor(name, short), page, name)
    })
  }
  assert.equal(tradeHelp(' ３ '), tradeHelp('乘員'))
  assert.equal(tradeHelp('跑商檔案'), tradeHelp('8'))
  assert.match(tradeHelp('6'), /跑商排除 海角 汇流塔[\s\S]*跑商排除 恢复海角/)
  assert.match(tradeHelp('7'), /我的详细行情[\s\S]*我的行情 7港 0书/)
  assert.match(tradeHelp('7', true), /本群不支持「我的详细行情」，发「我的行情」看第一名/)
  assert.doesNotMatch(tradeHelp('7', true), /发「我的详细行情」/)
  assert.equal(tradeHelp('跑商投资 修格里 发动机3'), tradeHelp('5'))
})

test('示例能用当前指令解析器执行，覆盖手动解锁、单件撤销和附属站声望', () => {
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
  assert.match(tradeHelp('商品'), /常驻[\s\S]*7 8 -9[\s\S]*9默认/)
  for (const topic of ['跑商1', '跑商2', '跑商3', '补录', '追问']) {
    assert.equal(tradeHelp(topic), tradeHelp('未知参数'))
  }
  assert.match(tradeHelp('货量'), /没买货、没用书[\s\S]*不再叠加[\s\S]*红茶默认/)
  assert.match(tradeHelp('档案'), /跑商导入 确认[\s\S]*跑商重置 确认/)
})

test('表单、纯文字、极简群的说明与可用入口一致，保留确认时限和档案风险提示', () => {
  const url = 'https://example.invalid/trade-profile.html'
  for (const short of [false, true]) {
    for (const page of ['', '1', '8']) assert.doesNotMatch(tradeHelp(page, short, ''), /填表|表单|https?:/)
    const start = tradeHelp('1', short, url)
    assert.ok(start.split('\n').includes(url))
    assert.match(start, /群里或私聊[\s\S]*5 分钟[\s\S]*跑商导入 确认/)
    assert.doesNotMatch(tradeHelp('4', short), /跑商[123]|5 分钟|开没开/)
    assert.match(tradeHelp('8', short, url), /拿到码的人[\s\S]*覆盖旧档案[\s\S]*5 分钟内确认[\s\S]*原聊天/)
  }
  assert.match(tradeHelp('8', false, url), /本机读取 MaaResonance.*别把原文件发到群里/)
  assert.match(tradeHelp('3', true), /私聊/)
  assert.match(tradeHelp('4', true), /私聊/)
})

test('授权群可从新人建档页选择文字或表单，各主题、指令别名和目录都不引导私聊', () => {
  for (const short of [false, true]) {
    for (const editor of ['', 'https://example.invalid/trade-profile.html']) {
      const help = args => tradeHelp(args, short, editor, true)
      assert.equal(help(''), tradeHelp(''))
      assert.ok(help('未知参数').endsWith(help('')))
      for (const name of ['', ...topics.flat()]) {
        assert.doesNotMatch(help(name), /私聊/)
        assert.doesNotMatch(tradeHelpFor(name, short, true), /私聊/)
      }
      assert.match(help('新手'), /本群[\s\S]*跑商设置 仓600/)
      if (editor) {
        assert.match(help('新手'), /不填表.*档案码.*群友.*5 分钟内.*跑商导入 确认/)
        assert.ok(help('新手').split('\n').includes(editor))
      } else {
        for (const page of ['', '1', '8']) assert.doesNotMatch(help(page), /填表|表单|https?:/)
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
