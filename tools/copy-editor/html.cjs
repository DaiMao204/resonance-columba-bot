const { parse, NodeTypes } = require('@vue/compiler-dom')

const areas = {
  head: '浏览器', header: '页首', section: '导入已有档案', aside: '当前档案', dialog: '档案码弹窗',
}
const panels = ['基础设置', '城市声望与站点', '乘员共振', '商品与投资', '议价设置']
const presets = { beginner: '刚入坑', regular: '玩了一段时间', graduate: '毕业玩家' }
const scenes = {
  title: '标签页标题', h1: '主标题', h2: '标题', summary: '折叠栏标题', label: '设置项',
  p: '说明', button: '按钮', dt: '统计项', noscript: '未启用 JavaScript 时的提示',
}
const controls = {
  undoPreset: '撤销按钮',
  reset: '重置按钮', choose: '读取Maa账号JSON按钮', paste: '档案码导入按钮',
  columba: '科伦巴导入按钮', byId: '同步 ID 选项', byLocal: '本地配置选项', columbaClose: '取消按钮',
  columbaId: '同步 ID', columbaLocal: '本地配置', columbaImport: '下载按钮', offlineNote: '离线提示',
  maxLot: '货仓容量', maxRestock: '往返用书上限', defaultPrestige: '默认声望等级', globalBonus: '全交易所进货量提升',
  maxLotHint: '货仓容量说明', maxRestockHint: '往返用书上限说明', defaultPrestigeHint: '默认声望等级说明',
  redTea: '红茶战争开关', uniform: '统一声望按钮', maxRoles: '满共振开关',
  editedOnly: '乘员筛选开关', clearRoles: '清空共振按钮', noRoles: '没找到乘员时的提示',
  allUnlocked: '商品解锁开关', station: '交易站选择框',
  tradeLevel: '贸易等级', bargainPercent: '砍价目标', raisePercent: '抬价目标', haggleStation: '查看本站议价效果',
  generate: '生成指令按钮', close: '关闭按钮',
}
const hints = { placeholder: '输入框提示', 'aria-label': '读屏提示', title: '悬停提示' }

// 同时适用于正文和两种引号的属性。保留有意输入的首尾空白，避开构建脚本的 /* editor */ 占位符。
function encode(value) {
  return value.replace(/[&<>"']|\/(?=\*)|^\s+|\s+$/gu, part =>
    Array.from(part, char => '&#' + char.codePointAt(0) + ';').join(''))
}

function scanHtml(file, source) {
  if (file !== 'tools/trade-profile/page.html') return []
  // 只读取节点和源码位置。页面是普通 HTML，双花括号也属于正文。
  const root = parse(source, { whitespace: 'preserve', delimiters: ['\0{', '}\0'] })
  const rows = [], counts = new Map()
  let panel = 0

  function add(node, area, scene, quoted = false) {
    const { loc, content } = node
    if (!content.trim()) return
    const left = quoted ? 1 : loc.source.length - loc.source.trimStart().length
    const right = quoted ? 1 : loc.source.length - loc.source.trimEnd().length
    const start = loc.start.offset + left, end = loc.end.offset - right
    const text = quoted ? content : content.slice(left, content.length - right)
    const label = area + ' · ' + scene
    const index = (counts.get(label) || 0) + 1
    counts.set(label, index)
    const title = index === 1 ? label : label + ' ' + index
    rows.push({ start, end, text, section: '配置网页', title, encode })
  }

  function visit(node, area) {
    if (node.type !== NodeTypes.ELEMENT) return
    const tag = node.tag.toLowerCase()
    if (['script', 'style', 'svg', 'template', 'iframe', 'object'].includes(tag)) return
    const attrs = node.props.filter(prop => prop.type === NodeTypes.ATTRIBUTE)
    const attr = name => attrs.find(prop => prop.name === name)?.value?.content
    // 搜索结果和预设说明在用户操作后才显示。
    const conditional = ['noRoles', 'undoPreset', 'fromLocal', 'offlineNote'].includes(attr('id')) || (area === '快速预设' && attr('data-for'))
    if (attr('aria-hidden') === 'true' || (!conditional && attrs.some(prop => prop.name === 'hidden'))) return
    area = attr('id') === 'presets' ? '快速预设' : tag === 'details' ? panels[panel++] || '设置' : areas[tag] || area
    if (attr('id') === 'columbaDialog') area = '科伦巴导入'
    for (const { name, value } of attrs) {
      if (Object.hasOwn(hints, name) && value && /^["']/.test(value.loc.source)) {
        add(value, area, hints[name], true)
      }
    }
    const field = tag === 'label' && node.children.find(child => ['input', 'select', 'textarea'].includes(child.tag))
    const id = field ? field.props.find(prop => prop.name === 'id')?.value?.content : attr('for') || attr('id')
    const preset = presets[attr('data-preset') || attr('data-for')]
    const scene = preset ? preset + scenes[tag] : controls[id] || (attr('class') === 'kicker' ? '副标题' : scenes[tag])
    for (const child of node.children) {
      if (scene && child.type === NodeTypes.TEXT) add(child, area, scene)
      else visit(child, area)
    }
  }
  for (const node of root.children) visit(node, '页面')
  return rows
}

module.exports = { scanHtml }
