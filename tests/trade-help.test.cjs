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
  ['调整排除城市', '排除城市', '跑商排除'],
  ['查行情', '行情', '我的行情', '我的详细行情', '起点', '交子', '修武', '我的交子0', '我的详细修武2',
    '跑商商品', '可购量', '明细', '我的行情明细', '我的交子明细2', '我的修武明细0'],
  ['档案', '跑商档案', '跑商导入', '跑商导出', '跑商重置', 'MaaResonance'],
]

test('跑商配置帮助显示两步流程和六项目录，陌生参数回到目录且不回显原文', () => {
  const menu = tradeHelp('')
  const lines = menu.split('\n')
  assert.equal(lines[0], '跑商配置帮助')
  assert.match(lines[2], /第一步.*跑商配置/)
  assert.match(lines[3], /第二步.*我的行情/)
  assert.deepEqual(lines.slice(6, -1), [
    '1 新人建档', '2 调整货仓、声望与议价', '3 调整乘员共振',
    '4 调整排除城市', '5 查行情', '6 档案、导入与重置',
  ])
  assert.match(lines.at(-1), /「跑商帮助 4」「跑商帮助 排除城市」/)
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
  assert.equal(tradeHelp('跑商檔案'), tradeHelp('6'))
  assert.match(tradeHelp('4'), /跑商排除 海角 汇流塔[\s\S]*跑商排除 恢复海角/)
  assert.match(tradeHelp('5'), /我的详细行情[\s\S]*我的行情 7港 0书/)
  assert.equal(tradeHelp('武林源'), tradeHelp('5'))
  assert.equal(tradeHelp('跨币'), tradeHelp('5'))
  assert.match(tradeHelp('4'), /跑商排除 恢复武林源/)
  assert.match(tradeHelp('5', true), /发「我的行情」看第一名/)
  assert.match(tradeHelp('5'), /跑商商品 7港[\s\S]*我的行情明细 3书[\s\S]*我的交子明细.*我的修武明细/)
  assert.doesNotMatch(tradeHelp('5', true), /我的详细行情|明细/)
})

test('已移除的商品设置页、别名和示例在各身份、配置页及群模式下均不可见', () => {
  const removed = [
    '7', '8', '调整商品解锁', '商品解锁', '商品', '解锁', '开锁', '锁定', '编号', '跑商解锁',
    '调整投资与实测货量', '投资与实测货量', '投资', '交易品投资', '实测', '货量', '实测货量', '投资货量',
    '进货量', '加购', '全局加购', '全交易所进货量提升', '加成', '跑商投资', '跑商货量', '跑商投资 修格里 发动机3',
  ]
  for (const short of [false,true]) for (const groupOnly of [false,true]) {
    for (const editor of ['', 'https://example.invalid/profile']) {
      const help = name => tradeHelp(name, short, editor, groupOnly)
      for (const name of removed) assert.equal(help(name),help('未知参数'),name)
      for (let page = 0; page <= topics.length; page++) {
        assert.doesNotMatch(help(String(page)), /商品解锁|默认商品|投资|货量|跑商解锁|跑商设置\s*(?:全局)?加购|全交易所进货量提升/)
      }
    }
  }
})

test('目录和六页帮助里的设置、共振、排除和行情示例能用当前指令解析器执行', () => {
  const examples = new Set()
  for (let page = 0; page <= topics.length; page++) {
    const body = [false, true].map(groupOnly => tradeHelp(String(page), false, undefined, groupOnly)).join('\n')
    for (const line of body.split('\n')) {
      if (/^跑商(设置|乘员|共振|商品|排除) |^我的行情 /.test(line)) examples.add(line)
    }
    for (const match of body.matchAll(/「([^」]+)」/g)) examples.add(match[1])
  }
  const checked = new Set()
  for (const line of examples) {
    const [command, ...words] = line.split(' ')
    const args = words.join(' ')
    const p = createTradeProfile()
    if (['跑商设置', '跑商共振', '跑商排除'].includes(command)) {
      assert.doesNotThrow(() => parseTradeEdit(p, command, args), line)
    } else if (['跑商乘员', '跑商商品'].includes(command)) {
      assert.doesNotThrow(() => formatTradeList(p, command, args), line)
    } else if (/^我的(?:详细)?(?:行情|交子|修武)(?:明细)?[012]?$/.test(command)) {
      const query = parseTradeQuery(args, command)
      if (!command.includes('行情')) assert.ok(query.mixed, line)
    } else continue
    checked.add(command)
  }
  for (const command of ['跑商设置','跑商共振','跑商排除','跑商商品','我的行情','我的详细行情','我的交子','我的修武','我的详细交子','我的详细修武',
    '我的行情明细', '我的交子明细', '我的修武明细']) assert.ok(checked.has(command), command)
  assert.match(tradeHelp('声望'), /仓600 全城10 7港20 3书/)
  for (const short of [false, true]) {
    assert.match(tradeHelp('2', short), /全城：统一声望，清空单城设置[\s\S]*累计砍价目标[\s\S]*累计抬价目标/)
  }
  for (const topic of ['跑商1', '跑商2', '跑商3', '补录', '追问']) {
    assert.equal(tradeHelp(topic), tradeHelp('未知参数'))
  }
  assert.match(tradeHelp('档案'), /跑商导入 确认[\s\S]*跑商重置 确认/)
})

test('第 1、6 页随配置页状态显示链接，手动设置仍指向第 2 页', () => {
  const url = 'https://example.invalid/trade-profile.html'
  for (const short of [false, true]) for (const groupOnly of [false,true]) {
    for (let i = 0; i <= topics.length; i++) {
      assert.doesNotMatch(tradeHelp(String(i), short, '', groupOnly), /https?:/)
      assert.equal(tradeHelp(String(i), short, url, groupOnly).includes(url), i === 1 || i === 6)
    }
    assert.match(tradeHelp('1', short, url, groupOnly), /跑商配置帮助 2/)
    assert.match(tradeHelp('1', short, '', groupOnly), /跑商配置帮助 2/)
  }
})

test('授权群可从新人建档页选择文字或表单，各主题、指令别名和目录都不引导私聊', () => {
  for (const short of [false, true]) {
    for (const editor of ['', 'https://example.invalid/trade-profile.html']) {
      const help = args => tradeHelp(args, short, editor, true)
      assert.equal(help(''), tradeHelp('', false, editor))
      assert.match(help(''), editor ? /第一步.*「跑商配置」.*确认/ : /第一步.*「跑商配置帮助 2」/)
      if (!editor) assert.doesNotMatch(help(''), /填表|「跑商配置」/)
      assert.ok(help('未知参数').endsWith(help('')))
      for (const name of ['', ...topics.flat()]) {
        assert.doesNotMatch(help(name), /私聊/)
        assert.doesNotMatch(tradeHelpFor(name, short, true), /私聊/)
      }
      assert.match(help('新手'), /跑商配置帮助 2/)
      assert.match(help('共振'), /跑商共振 朱利安4 露比0/)
    }
  }
})

test('授权群与管理员都能从第 6 页查看导出方式及导入和重置的确认时限', () => {
  for (const short of [false, true]) for (const groupOnly of [false,true]) {
    const page = tradeHelpFor('跑商导出', short, groupOnly)
    assert.equal(page,tradeHelp('6',short,undefined,groupOnly))
    assert.match(page, /跑商导出[\s\S]*跑商导入 确认.*覆盖旧档案[\s\S]*跑商重置 确认[\s\S]*导入和重置.*5 分钟/)
    assert.match(page, /群里导出会公开设置[\s\S]*原聊天确认/)
    assert.equal(page.includes('两次都要先 @ 同一玩家'), !groupOnly)
    assert.doesNotMatch(page, /跑商导出 确认|在本群发/)
  }
})
