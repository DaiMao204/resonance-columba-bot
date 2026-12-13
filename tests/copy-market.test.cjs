const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
const { scanMarket } = require('../tools/copy-editor/market.cjs')
const { marketGroups } = require('../tools/copy-editor/market-groups.cjs')

const file = 'src/index.ts'
const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8')
const rows = scanMarket(file, source)

test('原行情、通知、成就及全部插件配置说明都有对应编辑项', () => {
  const titles = section => rows.filter(row => row.section === section).map(row => row.title)
  assert.equal(titles('插件设置').length, source.match(/\.description\(/g).length)
  assert.ok(titles('插件设置').some(title => title.includes('TradeProfileUrl')))
  for (const [section, triggers] of Object.entries({
    '公共行情': ['当前行情', '详细行情', '无海行情', '有行情吗', 'Steam', '缓存'],
    '商品查询': ['时价', '买价', '详价'],
    '行情通报': ['@全体', '商品买价', '商品售价', '无海行情'],
    '跨币行情': ['交子', '修武', '武林源'],
    '成就计算': ['点石成金', '无往不利'],
  })) for (const word of triggers) assert.ok(titles(section).some(title => title.includes(word)), word)
  assert.ok(rows.some(r => r.section === '行情通报' && r.text.includes('{利润}')))
  assert.ok(rows.some(r => r.section === '商品查询' && r.text.includes('{商品}')))
})

test('成就、商品、城市和 Steam 的默认模板都是整条回复，同一场景的分支可区分', () => {
  const sections = new Map()
  for (const row of rows) {
    if (row.section === '插件设置') continue
    for (const { name, scene, order } of marketGroups(row)) {
      const key = name + '/' + scene
      if (!sections.has(key)) sections.set(key,[])
      const items = sections.get(key)
      assert.ok(!items.some(i => i.title === row.title), key + '/' + row.title)
      items.push({ ...row,order })
    }
  }
  const first = key => sections.get(key).sort((a,b) => a.order - b.order)[0].text
  for (const command of ['买价','时价','详价']) {
    const text = first(command + '/查询结果')
    assert.match(text, /查询到商品\{商品\}\n\{商品购入\}\{原材料购入\}/)
    if (command !== '买价') assert.match(text, /商品出售：\n\{出售列表\}/)
    assert.match(first(command + '/城市查询'), /查询到城市\{城市\}\n\n\{商品列表\}/)
    assert.match(first(command + '/武林源'), /查询到城市\{城市\}\n\n\{商品列表\}/)
  }
  assert.match(first('时价/极简群'), /\{商品\}\{购入报价\}出售\n\{首个售价\}/)
  assert.match(first('当前行情/Steam'), /第一名\n\n\{首选路线\}\n\n具体排行/)
  assert.match(first('详细行情/Steam'), /货仓\n\{路线列表\}/)
  assert.match(first('无海行情/Steam'), /货仓\n\{路线列表\}/)
  assert.match(first('无往不利成就/查询结果'), /^无往不利成就计算\n.*\n.*\n.*\n.*\{所需数量\}/)
  for (const scene of ['可直接完成','需要更低买价','等待涨价']) {
    const key = '点石成金成就计算/' + scene
    assert.equal(sections.get(key).length, 1)
    assert.match(first(key), /^点石成金成就计算\n.*\n\n.*\{买价\}\n.*\{利润\}\n/)
  }
  for (const name of ['查询结果','繁体指令']) {
    const variants = sections.get('有行情吗/' + name)
    assert.equal(variants.length,9)
    assert.ok(variants.every(v => !v.text.startsWith('和')))
  }
})

test('逐项写回保留原始代码，全部改写后按相同顺序完整读回', () => {
  let next = source
  const edits = rows.map(({ text }, i) => '🚂 ' + i + '“文案”\n"引用" \\ ` ' + text + '\n结束')
  for (let i = rows.length - 1; i >= 0; i--) {
    const { start, end, text, encode } = rows[i]
    assert.ok(start < end && end <= (rows[i + 1]?.start ?? source.length))
    assert.equal(encode(text), source.slice(start, end))
    next = next.slice(0, start) + encode(edits[i]) + next.slice(end)
  }
  assert.deepEqual(ts.createSourceFile(file, next, ts.ScriptTarget.Latest).parseDiagnostics, [])
  const reopened = scanMarket(file, next)
  assert.deepEqual(reopened.map(row => row.text), edits)
  const location = row => [row.title,marketGroups(row)]
  assert.deepEqual(reopened.map(location),rows.map(location))
})

test('交子、修武和当前行情可分别编辑普通、极简首选格式，极简格式不含排行提示', () => {
  const regular = rows.find(row => row.title === '武林源首选格式')
  const restricted = rows.find(row => row.title === '武林源极简首选格式')
  assert.equal(regular.text, '{首选标题}\n\n{首选路线}\n\n{排行提示}')
  assert.equal(restricted.text, '{首选标题}\n\n{首选路线}')
  assert.deepEqual(marketGroups(restricted), marketGroups(regular))
  assert.deepEqual(marketGroups(restricted).map(group => group.name), ['交子', '修武', '当前行情'])
  const switches = rows.filter(row => row.owner === 'getSpecialCurrencyShortcutOutput')
  assert.equal(switches.length, 3)
  for (const row of switches) assert.match(row.text, /^\{首选路线\}/)
})

test('交子和修武的六条排行提示可删除示例，重新扫描后能插回各自的变量', () => {
  const expected = new Map([
    ['getSpecialCurrencyDetailCommandHint', ['{货币}', 'market.currencyName']],
    ['getXiuwuDetailCommandHint', ['{修武指令}', 'xiuwuCommandName']],
  ])
  for (const owner of expected.keys()) assert.equal(rows.filter(r => r.owner === owner).length, 3)
  const metadata = row => [row.owner, row.title, marketGroups(row), row.optionalVariables]
  function change(code, entries, edit) {
    for (const row of [...entries].reverse()) {
      if (!expected.has(row.owner)) {
        assert.equal(row.optionalVariables, undefined)
        continue
      }
      const [token] = expected.get(row.owner)
      assert.deepEqual(row.optionalVariables, [token])
      for (const text of [token + token, '查看{未知变量}', '查看{', '查看{{货币}}']) {
        assert.throws(() => row.encode(text), /变量/)
      }
      code = code.slice(0, row.start) + row.encode(edit(token)) + code.slice(row.end)
    }
    assert.deepEqual(ts.createSourceFile(file, code, ts.ScriptTarget.Latest).parseDiagnostics, [])
    return code
  }
  const plain = change(source, rows, () => '暂不显示排行示例。')
  const reopened = scanMarket(file, plain)
  assert.deepEqual(reopened.map(metadata), rows.map(metadata))
  const restored = change(plain, reopened, token => '查看排行 ' + token)
  const final = scanMarket(file, restored)
  assert.deepEqual(final.map(metadata), rows.map(metadata))
  for (const [i, row] of final.entries()) {
    if (!expected.has(row.owner)) {
      assert.equal(row.text, rows[i].text)
      continue
    }
    const [token, code] = expected.get(row.owner)
    assert.equal(reopened[i].text, '暂不显示排行示例。')
    assert.equal(row.text, '查看排行 ' + token)
    assert.ok(restored.slice(row.start, row.end).includes(code))
  }
})

test('即使在排行提示函数中，额外的行情数据仍须保留', () => {
  const [row] = scanMarket(file, 'function getXiuwuDetailCommandHint() { return "利润" + price + "，查看 " + xiuwuCommandName }')
  assert.equal(row.optionalVariables, undefined)
  assert.throws(() => row.encode('查看排行'), /变量/)
})

test('指令名、放行列表、日志、数据索引及解析标记不能作为文案编辑', () => {
  const sample = [
    'function apply(ctx) {',
    '  ctx.command("有行情吗").action(() => {',
    '    console.log("不会展示给玩家")',
    '    if (session.content.includes("菜单")) return "玩家回复"',
    '    const price = GoodsData["纯金线材"].sell["海角城"].price',
    '    session.send(h("quote", { id: session.messageId }) + "利润" + price)',
    '  })',
    '  short_output_str = max_price_str.replace("路线 综合参考利润", "")',
    '}',
    'function marketOutput(output) { if (output.endsWith("行情已关闭")) return output }',
    'function getWulinyuanMarketCommandOutput() { return "交子行情已关闭" }',
  ].join('\n')
  const found = scanMarket(file, sample)
  assert.deepEqual(found.map(row => row.text), ['玩家回复', '利润{利润}'])
  assert.equal(sample.slice(found[1].start, found[1].end), '"利润" + price')
})

test('通报和模板变量必须原样保留，编辑后的文字不能变成可执行表达式', () => {
  const sample = [
    'function send_message(price) { bot.broadcast(ids, h("at", { type:"all" }) + "利润" + price + "\\n" + output_str) }',
    'function getSpecialCurrencyOutputTitle(market) { return `城市${market.cityName}用${market.currencyName}` }',
  ].join('\n')
  const [notice, title] = scanMarket(file, sample)
  assert.equal(notice.text, '利润{利润}\n{详细行情}')
  assert.equal(title.text, '城市{城市}用{货币}')
  assert.throws(() => notice.encode('利润提高了'), /变量/)
  assert.throws(() => notice.encode('{利润}{利润}{详细行情}'), /变量/)
  assert.throws(() => title.encode('{货币}、{城市}'), /变量/)
  assert.throws(() => title.encode('{名称}、{货币}'), /变量/)
  const value = '🚂 ` \\ ${\n1+2\n} {城市}\n{货币}'
  const encoded = title.encode(value)
  const tree = ts.createSourceFile(file, 'let title = ' + encoded, ts.ScriptTarget.Latest)
  assert.deepEqual(tree.parseDiagnostics, [])
  const template = tree.statements[0].declarationList.declarations[0].initializer
  assert.deepEqual(template.templateSpans.map(s => s.expression.getText(tree)), ['market.cityName', 'market.currencyName'])
  assert.equal(scanMarket(file, sample.slice(0, title.start) + encoded + sample.slice(title.end))[1].text, value)
})
