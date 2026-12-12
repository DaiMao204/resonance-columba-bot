const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
const { scanMarket } = require('../tools/copy-editor/market.cjs')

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
  assert.deepEqual(scanMarket(file, next).map(row => row.text), edits)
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
