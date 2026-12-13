const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { scanHtml } = require('../tools/copy-editor/html.cjs')

const file = 'tools/trade-profile/page.html'
const page = fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8')

test('配置页涵盖页首、五个设置栏、导入导出、搜索反馈和弹窗', () => {
  const rows = scanHtml(file, page)
  assert.deepEqual(scanHtml('tools/trade-profile.html', page), [])
  assert.equal(rows.filter(row => row.title.endsWith('折叠栏标题')).length, 5)
  for (const title of [
    '快速预设 · 标题', '快速预设 · 刚入坑按钮', '快速预设 · 玩了一段时间按钮', '快速预设 · 毕业玩家按钮',
    '快速预设 · 刚入坑说明', '快速预设 · 玩了一段时间说明', '快速预设 · 毕业玩家说明', '快速预设 · 撤销按钮',
    '浏览器 · 标签页标题', '页首 · 副标题', '导入已有档案 · 重置按钮',
    '基础设置 · 货仓容量', '基础设置 · 往返用书上限', '基础设置 · 默认声望等级',
    '基础设置 · 货仓容量说明', '基础设置 · 往返用书上限说明', '基础设置 · 默认声望等级说明',
    '导入已有档案 · 读取Maa账号JSON按钮', '导入已有档案 · 档案码导入按钮',
    '导入已有档案 · 科伦巴导入按钮', '科伦巴导入 · 同步 ID', '科伦巴导入 · 本地配置', '科伦巴导入 · 离线提示',
    '乘员共振 · 输入框提示', '乘员共振 · 读屏提示', '乘员共振 · 没找到乘员时的提示',
    '商品与投资 · 全交易所进货量提升',
    '当前档案 · 统计项', '当前档案 · 生成指令按钮', '档案码弹窗 · 读屏提示', '档案码弹窗 · 关闭按钮',
  ]) assert.ok(rows.some(row => row.title === title), title)
  let previous = 0
  for (const row of rows) {
    assert.equal(row.section, '配置网页')
    assert.ok(row.start >= previous && row.start < row.end && row.end <= page.length)
    assert.doesNotMatch(row.text, /^\d+$|\/\* editor \*\/|<style>|<script>/)
    previous = row.end
  }
})

test('只开放正文和带引号的提示属性，保留缩进、注释、程序和 UTF-16 偏移', () => {
  const source = [
    '<!-- 🛤️ <button>注释</button> --><style>p{color:red}</style>',
    '<script>const t="<p>不要编辑</p>"</script><template><p>模板</p></template>',
    '<svg><title>图标</title></svg><p hidden>隐藏</p><p aria-hidden="true">装饰</p>',
    '<label>\r\n  🚂 &amp; {{文字}}<input id="x" placeholder="试试 &lt;输入&gt;" aria-label=\'中文\'></label>',
    '<button onclick="run()" title="提示">  确认   </button><input placeholder=无引号>',
  ].join('\r\n')
  const rows = scanHtml(file, source)
  assert.deepEqual(rows.map(row => row.text), ['🚂 & {{文字}}', '试试 <输入>', '中文', '提示', '确认'])
  assert.deepEqual(rows.map(row => source.slice(row.start, row.end)),
    ['🚂 &amp; {{文字}}', '试试 &lt;输入&gt;', '中文', '提示', '确认'])
})

test('新文案不会变成标签、属性或打包占位符，重新读取时与输入一致', () => {
  const source = page + '<input placeholder=\'单引号\'>'
  const rows = scanHtml(file, source)
  const value = ' 🚂 " autofocus onfocus="a\'></title><script>bad()</script> &lt; /* editor */\n'
  let next = source
  for (const row of [...rows].reverse()) {
    const encoded = row.encode(value)
    assert.doesNotMatch(encoded, /[<>"']|\/\* editor \*\//)
    next = next.slice(0, row.start) + encoded + next.slice(row.end)
  }
  assert.equal(next.split('/* editor */').length, 2)
  const reread = scanHtml(file, next)
  assert.deepEqual(reread.map(row => row.title), rows.map(row => row.title))
  for (const row of reread) assert.equal(row.text, value, row.title)
})
