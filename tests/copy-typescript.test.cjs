const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const { scanTs } = require('../tools/copy-editor/typescript.cjs')

const files = [
  'src/personal-trade.ts', 'src/trade-access.ts', 'src/utils/trade-help.ts',
  'src/utils/trade-commands.ts', 'src/utils/trade-code.ts',
  'tools/trade-profile/editor.ts', 'tools/trade-profile/maa.ts', 'tools/trade-profile/columba.ts',
  'src/wulinyuan-control.ts',
]
const source = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8')
const rows = files.map(file => scanTs(file, source(file)))

test('抬砍简写可按情况单独编辑，只有指定次数时才展示次数变量', () => {
  const entries = rows[0].filter(row => ['marketHaggle', 'legHaggle'].includes(row.fn))
  assert.equal(new Set(entries.map(row => row.title)).size, entries.length)
  const lookup = title => entries.find(row => row.title === title)?.text
  assert.equal(lookup('抬砍均满'), '满抬砍')
  assert.equal(lookup('按次数砍价，抬满'), '砍{砍价次数}抬满')
  assert.equal(lookup('砍满，按次数抬价'), '砍满抬{抬价次数}')
  assert.equal(lookup('抬价和砍价'), '砍{砍价次数}抬{抬价次数}')
  assert.equal(lookup('仅砍价'), '砍{砍价次数}')
  assert.equal(lookup('仅抬价'), '抬{抬价次数}')
})

test('TypeScript copy covers the six help topics, account errors, permissions and runtime replies', () => {
  const [replies, permissions, help, commands, code, form, maa] = rows
  for (let i = 1; i <= 6; i++) assert.ok(help.some(row => row.title.startsWith('第' + i + '页')))
  assert.ok(help.some(row => row.title.includes('极简群') && row.title.includes('授权群')))
  assert.ok(help.some(row => row.title === '帮助目录' && row.text.includes('{编号与主题}')))
  assert.ok(replies.some(row => row.title === '保存档案后试算' && /{仓容}.*{路线}/.test(row.text)))
  assert.ok(replies.some(row => row.text.includes('{利润}') && row.text.includes('{综合指数}')))
  assert.ok(replies.some(row => row.title === '极简群 · 详细行情和装货明细不可用' && row.text.includes('不支持本指令')))
  assert.ok(permissions.some(row => row.text.includes('{群号}')))
  assert.ok(commands.some(row => row.text.includes('{投资等级}') && row.text.includes('{货量说明}')))
  assert.ok(commands.some(row => row.title === '单批可购买量' && row.text.includes('{单批可购买量}件{实测标记}')))
  assert.ok(commands.some(row => row.title === '未解锁的实测记录' && row.text.includes('{实测货量}')))
  assert.ok(code.some(row => row.text.includes('{最小值}') && row.text.includes('{最大值}')))
  assert.ok(form.some(row => row.text.includes('{主城数}') && row.text.includes('{乘员数}')))
  assert.ok(maa.some(row => row.text.includes('MaaResonance')))
  assert.ok(form.some(row => row.title === '科伦巴导入' && row.text.includes('{贸易等级}')))
  assert.ok(rows[7].some(row => row.title === '科伦巴设置转换' && row.text.includes('往返')))
  const control = rows[files.indexOf('src/wulinyuan-control.ts')]
  assert.ok(control.some(row => row.text.includes('{武林源买价时间}')))
  assert.ok(control.some(row => row.text.includes('{国服行情时间}')))
  assert.ok(control.every(row => ['wulinyuanStatus', 'registerWulinyuanControl'].includes(row.fn)))
})

test('safe sinks do not include routing keys, identity, aliases, CSS, logs, or output protocols', () => {
  // 配置回复和帮助页允许单行示例，实际命令数组和分支条件仍不可编辑。
  const visible = rows.flat().filter(row => !row.page && !['setupMessage','missingProfileMessage'].includes(row.fn)).map(row => row.text)
  for (const key of ['7港', '七号自由港', '全城', '跑商配置', '跑商名单', '跑商设置 仓600', '新手建档',
    '授权', '撤销', '查询', '全群', '群列表', '确认', '跑商导入 ', 'R1.', '跑商档案字典标识冲突', '个人行情操作失败 (%s)',
    '武林源状态', '武林源开启', '武林源关闭', '武林源自动', '武林源模式切换失败', '开关值无效']) {
    assert.ok(!visible.includes(key), key)
  }
  const fake = [
    "const commands = ['普通查询', '新建档案']",
    "function handle(command) {",
    "  if (command === '不能修改的指令') return '请重新输入正确的交易站。'",
    "  log.warn('内部日志。')",
    "  return '跑商导入 ' + encodeTradeCode(profile)",
    "}",
    "const aliases = { '测试别名': '测试主城' }",
  ].join('\n')
  assert.deepEqual(scanTs(files[0], fake).map(row => row.text), ['请重新输入正确的交易站。'])
  const topics = "const topics = [{ title:'调整货仓', aliases:['跑商设置'], lines:['跑商设置 仓600'] }]"
  const [example] = scanTs(files[2], topics)
  assert.deepEqual(scanTs(files[2], topics).map(r => r.text), ['跑商设置 仓600'])
  const changed = topics.slice(0,example.start) + example.encode('跑商设置 仓850') + topics.slice(example.end)
  assert.equal(changed, topics.replace('仓600','仓850'))
  assert.deepEqual(scanTs('src/index.ts', fake), [])
  const web = "el('控件编号').className = '样式名称'; make('元素名', '样式名称', '帮助文字')"
  assert.deepEqual(scanTs(files[5], web).map(row => row.text), ['帮助文字'])
  assert.throws(() => scanTs(files[0], 'function handle( {'), /语法/)
})

test('every extracted range is non-overlapping and survives a batch edit with quotes and real newlines', () => {
  for (const [i, file] of files.entries()) {
    let result = source(file)
    const suffix = '。新增文案😀\n反斜线\\、单引号\\\'、双引号"、反引号`、美元$'
    let limit = result.length
    for (const row of [...rows[i]].reverse()) {
      const { start, end, title, section, encode, text } = row
      assert.ok(title && section && start >= 0 && end > start && end <= limit, file + ' ' + title)
      assert.equal(encode(text), result.slice(start, end))
      result = result.slice(0, start) + encode(text + suffix) + result.slice(end)
      limit = start
    }
    const parsed = ts.createSourceFile(file, result, ts.ScriptTarget.Latest, true)
    assert.deepEqual(parsed.parseDiagnostics, [], file)
    assert.deepEqual(scanTs(file, result).map(entry => entry.text), rows[i].map(row => row.text + suffix), file)
  }
})

test('both expression styles preserve placeholders, expression order, UTF-16 positions and text boundaries', () => {
  const inputs = [
    "city + '的商品' + product + '，请检查。'",
    '`${city}的商品${product}，请检查。`',
  ]
  for (const original of inputs) {
    const script = '// 😀\r\nfunction handle() { return ' + original + ' }'
    const [entry] = scanTs(files[0], script)
    assert.equal(entry.text, '{城市}的商品{商品}，请检查。')
    assert.equal(script.slice(entry.start, entry.end), original)
    for (const invalid of ['没有变量', '{商品}和{城市}', '{城市}与{商品}{商品}', '{城市}{数量}', '{城市}{商品}${other()}', '{城市}{商品}{']) {
      assert.throws(() => entry.encode(invalid), /占位符/)
    }
    const update = "加入' + bad() + '\\\n`$ {城市}最新出售「{商品}」。</script>"
    const encoded = entry.encode(update)
    assert.ok(!encoded.includes('</script>'))
    const rendered = vm.runInNewContext(encoded, { city: '修格里城', product: '红茶' })
    assert.equal(rendered, update.replace('{城市}', '修格里城').replace('{商品}', '红茶'))
  }
})
