'use strict'

const $ = id => document.getElementById(id)
const samples = {
  起点:'七号自由港', 城市:'七号自由港', 商品:'桦石发财树', 主城:'修格里城', 交易站和商品:'修格里城 / 红茶',
  仓容:600, 用书上限:6, 默认声望:0, 城市声望:'七号自由港20', 商品数:2, 乘员数:3, 加购比例:10, 投资项数:4,
  实测项数:1, 排除站数:2, 砍价目标:20, 砍价次数:2, 抬价目标:20, 抬价次数:3, 贸易等级:60, 疲劳:94, 综合指数:915,
  利润:'17.67万', 路线:'修格里城 ↔ 七号自由港　3+0书', 行情结果:'修格里城 ↔ 七号自由港', 档案摘要:'600仓 · 往返最多6书',
  表单说明:'发「跑商配置」填表。', 帮助目录:'跑商配置帮助', 编号:3, 主题:'调整乘员共振', 群号:'示例群',
  页码:1, 总页数:3, 下一页:2, 翻页指令:'跑商名单 ', 操作:'查询', 群和玩家:'示例群 · 玩家甲', 玩家QQ:'玩家甲',
  交易站列表:'修格里城、七号自由港', 解锁状态:'已开', 投资等级:3, 实测货量:120, 字段:'声望',
  最小值:1, 最大值:20, 货币:'交子', 基础货币:'铁盟币', 修武指令:'修武',
  去程议价:'满抬砍', 回程议价:'砍1抬满', 总用书数:3, 去程用书数:2, 回程用书数:1, 武林源:'武林源',
  商品或站名:'杭白菊', 加成名称:'减税任务等级', 加成数值:8, 声望要求:7,
  武林源买价时间:'2026/12/13 14:10:00', 国服行情时间:'2026/12/13 14:20:00',
  交子净收益:'15600.0', 铁盟币净收益:312000, 交子折算指数:3000, 铁盟币指数:3000,
  议价方式:'去程满抬砍 回程砍1抬满', 标题:'当前行情', 优先级:'利润优先',
  首选路线:'修格里城 ↔ 七号自由港', 详细行情:'去程 红茶×240', 幅度:104, 趋势:'↗', 时间:'14:20', 价格:985,
  商品列表:'红茶、发动机', 快照时间:'14:20', 原幅度:108, 原趋势:'↘', 当前售价:1250, 最高价城市:'曼德矿场',
  最高售价:1390, 原材料:'红茶', 原材料价格:580, 查询内容:'红茶', 买价幅度:92, 买价趋势:'↘', 买价:600,
  卖出城市:'海角城', 卖价幅度:112, 卖价趋势:'↗', 所需数量:200, 已有数量:180, 所需幅度:95, 参考量:120,
  主城数:6, 可去站数:12, 缺失项数:2, 字符数:78,
  排除站点:'曼德矿场、海角城', 群内提示:'在本群', 名单名称:'本群授权名单', 覆盖提示:'会替换你之前的档案。\n',
  路线列表:'1. 修格里城 ↔ 七号自由港\n2. 七号自由港 ↔ 海角城',
  议价设置:'贸易60级 目标砍20%抬20%', 声望设置:'声望10', 共振设置:'零共振',
  配置链接:'https://www.rsnswiki-deck-builder.com/cn/trade-profile.html', 详细行情指令:'详细行情',
  终点:'岚心城', 综合参考利润:10974, 声望等级:20, 前缀:'', 乘员:'朱利安', 加购上限提示:'',
  目标QQ:'123456789', 代改前缀:'@123456789 ', 代改对象:'QQ 123456789 · ',
  单独授权名单:'123456789、234567890', 例外名单:'345678901', 乘员列表:'朱利安1 · 特产', 砍价幅度乘员:'乘员甲1', 抬价幅度乘员:'乘员乙3',
  砍价成功率乘员:'乘员甲1', 抬价成功率乘员:'乘员乙3', 砍价次数乘员:'乘员甲1', 抬价次数乘员:'乘员乙3',
  首次成功率乘员:'乘员甲1', 失败后成功率乘员:'乘员乙3', 失败减耗乘员:'乘员甲1、乘员乙3',
  商品购入:'\n商品购入：\n七号自由港 92%↗ 时间 14:20 600', 原材料购入:'\n原材料购入：\n红茶 修格里城 92%↗ 时间 14:20 600',
  购入列表:'七号自由港 92%↗ 时间 14:20 600', 原材料列表:'红茶 修格里城 92%↗ 时间 14:20 600',
  出售列表:'海角城 112%↗ 时间 14:20 售价 1200', 购入报价:'七号自由港 92%↗ 时间 14:20 600',
  首个售价:'海角城 112%↗ 时间 14:20 售价 1200', 各地利润:600,
  行情正文:'七号自由港 ↔ 海角城', 首选标题:'综合利润往返跑商行情第一名', 排行提示:'详细行情',
}
const mixedCommands = ['我的交子','我的详细交子','我的交子明细','我的修武','我的详细修武','我的修武明细']
const catalog = {
  '跑商档案': ['跑商配置','跑商配置帮助','跑商档案','跑商导入','跑商导出','跑商重置'],
  '个人跑商': ['我的行情','我的详细行情','我的行情明细',...mixedCommands,
    '跑商设置','跑商共振','跑商商品','跑商乘员','跑商排除'],
  '跑商权限': ['跑商权限','跑商授权','跑商撤销','跑商名单'],
  '公共行情': ['当前行情','详细行情','无海行情','有行情吗','steam行情','交子','修武','交子调试','数据更新'],
  '武林源管理': ['武林源状态','武林源开启','武林源关闭','武林源自动'],
  '查询与成就': ['时价','买价','详价','无往不利成就','点石成金成就计算'],
  '群通知': ['行情通报','商品通报','数据源提醒'],
  '配置网页': ['页首','快速预设','导入已有档案','基础设置','城市声望与站点','乘员共振','商品与投资','议价设置','当前档案','科伦巴导入','档案码弹窗','表单提示'],
  '插件设置': ['插件设置'],
}
const aliases = {
  跑商配置帮助:['跑商帮助','跑商档案帮助','跑商help'], 当前行情:['當前行情'], 详细行情:['詳細行情'],
  无海行情:['無海行情'], 有行情吗:['有行情嗎'], 交子调试:['交子测试'],
  时价:['時價'], 买价:['買價'], 详价:['詳價'],
}
for (const name of ['交子','修武',...mixedCommands]) {
  aliases[name] = ['0','1','2'].map(mode => name + mode)
}
// 带「全群」的完整指令直接定位到对应回复，仍和单人授权放在同一页。
const groupCommands = {
  '跑商授权 全群': '全群授权', '跑商撤销 全群': '全群撤销',
  '跑商权限 授权 全群': '全群授权', '跑商权限 撤销 全群': '全群撤销', '跑商权限 查询 全群': '全群查询',
}
const session = location.hash.slice(1)
const drafts = new Map()
const fields = new Map()
let data, groups, selected, current, busy = false, undoing = false

function node(tag, value, className) {
  const item = document.createElement(tag)
  if (value != null) item.textContent = value
  if (className) item.className = className
  return item
}
async function request(endpoint, body) {
  const response = await fetch('/api/' + endpoint, {
    headers: { 'X-Copy-Session': session, 'Content-Type': 'application/json' },
    method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined,
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error)
  return result
}
function showError(error) {
  $('alert').hidden = !error
  $('alert').textContent = error?.message === 'Failed to fetch' ? '编辑器没连上。请确认本地启动窗口还开着。' : error?.message || ''
  if (error) $('alert').scrollIntoView({ block:'nearest' })
}
function getText(row) {
  return drafts.get(row.id) ?? row.text
}

function collectGroups(entries) {
  const map = new Map()
  for (const [category, names] of Object.entries(catalog)) {
    for (const name of names) map.set(name, { name, category, aliases: aliases[name] || [], items: [] })
  }
  for (const row of entries) {
    for (const { name, scene, order } of row.groups) {
      if (!map.has(name)) map.set(name, { name, category: row.section, aliases: [], items: [] })
      map.get(name).items.push({ row, scene, order })
    }
  }
  const result = [...map.values()].filter(g => g.items.length)
  for (const group of result) {
    // 帮助页优先显示普通群的完整版，列表计数和跳转只计算可见的编辑框。
    const short = row => row.page && row.title.includes('极简群') ? 1 : 0
    group.items.sort((a,b) => a.order - b.order || short(a.row) - short(b.row))
    group.count = usePicker(group) ? new Set(group.items.map(item => item.scene)).size : group.items.length
  }
  return result
}

// 机器人每个场景只放一个编辑框。表单标签和插件设置是独立字段。
function usePicker(group) {
  return !['配置网页','插件设置'].includes(group.category)
}

function fieldTitle(row) {
  if (!row.page) return row.title
  const conditions = row.title.split(' · 正文 · ')[1]
  return conditions ? conditions.replace('授权群','普通玩家') : '通用正文'
}

function refreshStatus(message) {
  const n = drafts.size
  const issue = data.entries.find(r => drafts.has(r.id) && problem(r, getText(r)))
  $('status').textContent = message || (n ? (issue ? '有文案需要检查' : n + ' 条待保存') : '与本地一致')
  $('locate').hidden = !issue
  $('locate').onclick = () => {
    if (!fields.has(issue.id)) {
      clearFilters()
      showList(issue.groups[0].name, issue.id)
    }
    goTo(issue.id)
  }
  $('save').disabled = busy || !n || !!issue
  $('save').textContent = n ? '保存到本地 (' + n + ')' : '保存到本地'
  $('undo').disabled = busy || !!n || !data.previous
  $('undo').title = n ? '请先保存或还原当前草稿' : '恢复上次保存前的文件'
  $('revertGroup').disabled = busy || !selected?.items.some(i => drafts.has(i.row.id))
  for (const group of groups) {
    if (!group.button?.isConnected) continue
    const edits = group.items.filter(i => drafts.has(i.row.id)).length
    group.button.classList.toggle('edited', !!edits)
    group.button.lastChild.textContent = edits ? edits + ' 改动' : group.count
  }
}

function fill(text, slots) {
  return text.replace(/\{([^{}\r\n]+)\}/g, (token, name) => Object.hasOwn(slots,name) ? slots[name] : token)
}

// 把单件商品、单站报价和条件提示的草稿插回示例消息。
function pricePreview(row, scene, template) {
  const name = selected.name
  const part = row.title.split(' · ').at(-1)
  const get = key => template(name + ' · 查询结果 · ' + key)
  const short = key => template(name + ' · 极简回复 · ' + key)
  if (scene === '城市查询' && part !== '未找到') {
    return fill(get('城市正文'), { 商品列表:get('单件商品') })
  }
  if (scene === '武林源' && ['武林源商品买价','查询武林源商品 · 商品列表'].includes(row.title)) {
    return fill(template('查询武林源商品 · 商品列表'), { 商品列表:template('武林源商品买价') })
  }
  if (scene === '极简群' && ['商品正文','武林源购入'].includes(part)) {
    const buy = fill(short('武林源购入'), { 购入列表:template('武林源商品买价') })
    return fill(short('商品正文'), { 购入报价:buy + '\n', 首个售价:get('按售价显示') })
  }
  if (scene !== '查询结果' || !get('商品正文')) return getText(row)
  const lead = name === '买价' ? '' : '\n'
  const material = get(part === '缺少材料报价' ? part : '材料报价')
  const cost = ['单种制造成本','多种制造成本','制造物售价'].includes(part)
  const sale = cost ? get('制造物售价') + ' ' + get(part === '制造物售价' ? '单种制造成本' : part)
    : get(part === '按利润显示' ? part : '按售价显示')
  return fill(get('商品正文'), {
    商品购入:lead + fill(get('购入格式'), { 购入列表:get('单站买价') }) + '\n',
    原材料购入:lead + fill(get('原材料格式'), { 原材料列表:material }) + '\n',
    出售列表:sale,
  })
}

const priorities = ['总和优先', '交子优先', '铁盟币优先']

function detailPreview(row, template, details, line) {
  return fill(details, {
    声望设置:template(['各城声望不同','统一声望'].includes(row.title) ? row.title : '满声望'),
    共振设置:template(['全员零共振','自定义共振'].includes(row.title) ? row.title : '全员满共振'),
    议价设置:template(row.title === '不议价' ? row.title : '已设置议价'),
    路线列表:'\n' + line,
  })
}

function currencyPreview(row, scene, template, values) {
  const xiuwu = selected.name.endsWith('修武') || scene === '修武'
  values.起点 = xiuwu ? '修格里城' : '七号自由港'
  values.终点 = '武林源'
  values.综合指数 = values.交子折算指数 + values.铁盟币指数
  const line = template('武林源路线明细')
  if (values.行情名称) {
    // 搜索带数字的别名时，标题、推荐路线和后续查询示例使用同一种排序。
    const query = $('search').value.trim()
    const mode = scene === '排序方式' ? priorities.indexOf(row.title)
      : selected.aliases.includes(query) ? Number(query.at(-1)) : 1
    if (scene === '排序方式' || selected.aliases.includes(query)) $('incoming').textContent = selected.name + mode
    values.优先级 = template(priorities[mode])
    values.详细行情指令 = '我的详细' + values.行情名称 + mode
    if (selected.name.startsWith('我的详细')) {
      const details = fill(template('个人跨币详情'), { 标题:template('个人跨币详情标题') })
      return detailPreview(row,template,details,line)
    }
    return fill(template(row.title === '个人跨币极简首选' ? row.title : '个人跨币首选'), { 首选路线:line })
  }
  const restricted = row.title === '武林源极简首选格式'
  const short = restricted || scene === '首选路线' || selected.name === '当前行情'
  const priority = row.title.match(/(总和|交子|铁盟币)优先$/)?.[0] || '总和优先'
  const title = xiuwu
    ? fill(template('修武行情标题 · ' + (short ? '首选' : '排行')), { 优先级:template('修武行情标题 · ' + priority) || priority })
    : template('交子行情标题 · ' + (short ? '首选 · ' : '') + priority)
  if (!short) return fill(template('武林源行情标题'), { 标题:title, 路线列表:line })
  const first = fill(template(restricted ? '武林源极简首选格式' : '武林源首选格式'), {
    首选标题:title, 首选路线:line, 排行提示:template((xiuwu ? '查看修武排行的指令 · ' : '查看交子排行的指令 · ') + priority),
  })
  return row.title.startsWith('切换交子行情优先级') ? fill(getText(row), { 首选路线:first }) : first
}

// 和机器人一样，用同一套单品、单程模板拼成去回程两段。切换版本时保留其他段落的草稿。
function cargoPreview(row, scene, template, values) {
  const mixed = !!values.行情名称
  values.起点 = values.行情名称 === '修武' ? '修格里城' : '七号自由港'
  values.终点 = mixed ? '武林源' : '修格里城'
  const leg = (books, haggle, goods) => fill(template('单程装货格式'), {
    用书本数:books, 议价方式:haggle,
    装货清单:goods.map(([商品,装货件数]) => fill(template('装货单品格式'), { 商品, 装货件数 })).join('\n'),
    装载量:goods.reduce((sum, [,count]) => sum + count, 0),
  })
  const go = values.起点 === '修格里城' ? [['红茶',180],['沃德烤鸡',120]] : [['啤酒',168],['坚果',126]]
  const back = mixed ? [['杭白菊',80]] : [['红茶',60]]
  return fill(template('往返装货正文'), {
    去程明细:leg(2, scene === '抬砍方式' ? getText(row) : template('抬砍均满'), go),
    回程明细:leg(1, fill(template('按次数砍价，抬满'), { 砍价次数:1 }), back),
  })
}

function productPreview(row, template, values) {
  const archived = row.title === '未解锁的实测记录'
  const state = archived ? '商品未解锁' : ['商品未解锁','声望不足','常驻商品'].includes(row.title) ? row.title : '商品已解锁'
  if (state === '声望不足') Object.assign(values, { 城市:'武林源', 编号:1, 商品:'龙井茶' })
  else if (state === '常驻商品') Object.assign(values, { 编号:2, 商品:'坚果', 投资等级:0 })
  else values.编号 = 7
  $('incoming').textContent = '跑商商品 ' + values.城市
  let amount = archived ? template(row.title) : ''
  if (state === '商品已解锁' || state === '常驻商品') {
    const measured = row.title === '实测标记'
    amount = fill(template('单批可购买量'), {
      单批可购买量:measured ? values.实测货量 : 42, 实测标记:measured ? template('实测标记') : '',
    })
  }
  const product = fill(template('单件商品格式'), { 解锁状态:template(state), 货量说明:amount && ' ' + amount })
  return fill(template('商品列表正文'), { 商品列表:product })
}

function preview(row) {
  const scene = fields.get(row.id).scene
  const personal = selected.name.startsWith('我的')
  const template = title => {
    const found = selected.items.find(item => item.row.title === title)
    return found ? getText(found.row) : ''
  }
  const values = { ...samples, 详细行情指令:personal ? '我的详细行情' : '详细行情',
    前缀: template('行情标题前缀'), 指令:selected.name }
  const personalMixed = mixedCommands.includes(selected.name)
  if (personalMixed) values.行情名称 = selected.name.includes('修武') ? '修武' : '交子'
  const cargo = selected.name.endsWith('明细')
  if (cargo) {
    const query = $('search').value.trim()
    const name = selected.aliases.includes(query) ? query : selected.name
    values.用书本数 = 3
    $('incoming').textContent = name + (row.title === '指定用书数没有路线' ? ' 3书' : '')
  }
  if (template('往返不同')) {
    values.去程议价 = row.title === '往返相同'
      ? fill(template('抬价和砍价'), { 砍价次数:3, 抬价次数:4 }) : template('抬砍均满')
    values.回程议价 = fill(template('按次数砍价，抬满'), { 砍价次数:1 })
    values.议价方式 = fill(template('往返不同'), values)
  }
  if (row.optionalVariables?.includes('{前缀}')) values.前缀 = samples.代改前缀
  if (['当前行情','详细行情','无海行情'].includes(selected.name)) {
    Object.assign(values,{ 仓容:1136, 议价设置:'贸易80级 目标砍20%抬20%', 声望设置:'满声望', 共振设置:'满共振' })
  }
  // 多段组成一条回复时，用同页的实时草稿填入标题、路线和前缀。
  let value = ['时价','买价','详价'].includes(selected.name) ? pricePreview(row,scene,template) : getText(row)
  if (cargo && (scene === '装货明细' || scene === '抬砍方式' || value.includes('{行情正文}'))) {
    const body = cargoPreview(row,scene,template,values)
    value = scene === '无数据与缓存' ? fill(value, { 行情正文:body }) : body
  }
  if (['首选路线','路线明细','跨币行情','排序方式'].includes(scene) || (personalMixed && scene === '详细行情正文') ||
      (['交子','修武'].includes(scene) && /行情标题|排行的指令/.test(row.title))) {
    value = currencyPreview(row,scene,template,values)
  }
  const help = row.page ? row : selected.items.find(item => item.row.page)?.row
  if (row.page || scene === '帮助页标题与返回') {
    values.编号 = help.page
    values.主题 = help.topic
    value = fill(template('通用页眉与返回提示'), { 帮助正文:getText(help) })
  } else if (scene === '找不到主题') {
    value = fill(value, { 帮助目录:template('帮助目录') })
  } else if (row.title === 'Steam 群操作说明') {
    value = fill(value, { 配置或帮助:template(selected.name === '跑商配置' ? '填写配置' : '帮助目录') })
  }
  if (scene === '档案摘要' || scene === '查看档案' || value.includes('{档案摘要}')) {
    const limit = row.title === '加购上限提示'
    if (limit) values.加购比例 = 60
    const summary = fill(template('摘要正文'), {
      单独声望:template('单独声望'), 单独共振:template('单独共振'), 单独解锁:template('单独解锁'),
      默认共振:template(row.title === '默认共振 · 满共振' ? row.title : '默认共振 · 零共振'),
      默认解锁:template(row.title === '默认解锁 · 商品全开' ? row.title : '默认解锁 · 仅常驻'),
      加购上限提示:limit ? template('加购上限提示') : '',
    })
    if (scene === '档案摘要') value = summary
    else if (scene === '查看档案' && row.title !== '页码无效') {
      const detail = (category,name,amount) => fill(template('单项明细格式'), { 明细类别:category, 明细名称:name, 明细数值:amount })
      const lines = [
        template('武林源加成'), detail('跑商共振','朱利安',1),
        detail('解锁','七号自由港/桦石发财树',template(row.title === '商品 · 未解锁' ? row.title : '商品 · 已解锁')),
      ]
      value = fill(template('档案正文'), {
        档案摘要:summary, 红茶状态:template(row.title === '红茶战争 · 关闭' ? row.title : '红茶战争 · 开启'),
        档案明细:'\n' + lines.join('\n'),
      }) + '\n' + template(row.title === '还有下一页' ? row.title : '最后一页')
    } else value = fill(value, { 档案摘要:summary })
  }
  if (scene === '名单与翻页' && !['页码超出范围','所有群均无授权'].includes(row.title)) {
    const groups = ['授权群列表标题','群列表 · 全群标记'].includes(row.title)
    const status = row.title === '名单 · 全群未开启' ? row.title : '名单 · 全群已开启'
    const title = groups ? template('授权群列表标题') : template('群内名单标题') + ' ' + template(status)
    const list = groups ? template('群列表 · 全群标记') + '、234567890' : template('单独授权与例外名单')
    const body = template(row.title === '名单 · 最后一页' ? row.title : '名单 · 还有下一页')
    if (groups) values.翻页指令 = '跑商权限 群列表 '
    $('incoming').textContent = groups ? '跑商权限 群列表' : selected.name === '跑商权限' ? '跑商权限 名单' : '跑商名单'
    value = fill(body, { 名单名称:title, 授权名单:list })
  }
  if (scene === '乘员列表') {
    if (row.title !== '乘员列表正文') values.乘员列表 = '乘员甲1 · ' + value
    value = template('乘员列表正文')
  } else if (scene === '商品列表') {
    value = productPreview(row,template,values)
  }
  const normal = template('普通路线')
  const first = template('公共与个人行情')
  const details = template('详细行情正文')
  if (row.title === '极简路线') value = values.前缀 + value
  else if (scene === '详细行情正文' || ['行情标题前缀','普通路线','公共与个人行情'].includes(row.title)) {
    if (first) value = fill(first, { 首选路线:normal })
    else if (details) {
      if (!personal) values.贸易等级 = 80
      value = values.前缀 + detailPreview(row,template,details,normal)
    }
  } else if (scene === '保存后试算' || value.includes('{行情结果}')) {
    const estimate = fill(template('保存档案后试算'), {
      路线:template('往返议价方式'), 利润:row.title === '武林源跨币试算' ? getText(row) : '{利润}',
    })
    value = scene === '保存后试算' ? estimate : fill(value, { 行情结果:estimate })
  } else if (scene === '开市状态') {
    const mode = row.title.endsWith('模式') ? row.title
      : selected.name === '武林源关闭' || row.title === '手动关闭推荐' ? '手动关闭模式'
      : selected.name === '武林源开启' ? '手动开启模式' : '自动模式'
    const state = ['插件已停用交子行情','手动关闭推荐','等待首次更新','已参与跨币计算','没有有效买价'].includes(row.title)
      ? row.title : mode === '手动关闭模式' ? '手动关闭推荐'
      : row.title === '没有武林源买价' ? '没有有效买价' : '已参与跨币计算'
    const pending = state === '等待首次更新'
    const noPrice = pending || state === '没有有效买价' || row.title === '没有武林源买价'
    value = fill(template('开市状态正文'), {
      开市模式:template(mode), 跨币状态:template(state), 买价说明:template(noPrice ? '没有武林源买价' : '已有武林源买价'),
      国服时间说明:pending ? '' : '\n' + template('国服行情时间'),
      行情提醒:['使用缓存','获取失败'].includes(row.title) ? '\n' + value : '',
      临时设置提示:row.title === '临时设置' ? '\n' + value : '',
    })
  }
  const bubble = $('bubble')
  bubble.replaceChildren()
  let cursor = 0
  for (const match of value.matchAll(/\{([^{}\r\n]+)\}/g)) {
    const key = match[1].replace(/\d+$/, '')
    const sample = Object.hasOwn(values,key) ? values[key] : match[0]
    bubble.append(value.slice(cursor,match.index))
    if (sample !== '') bubble.append(node('mark',sample))
    cursor = match.index + match[0].length
  }
  bubble.append(value.slice(cursor))
  for (const chip of $('locks').querySelectorAll('button')) {
    chip.classList.toggle('missing', row.locks.includes(chip.textContent) && !getText(row).includes(chip.textContent))
  }
}

function activate(row) {
  if (current && fields.has(current.id)) {
    const old = fields.get(current.id)
    old.card.classList.remove('active')
    old.input.removeAttribute('id')
    old.issue.removeAttribute('id')
  }
  current = row
  const { card, input, issue, scene } = fields.get(row.id)
  card.classList.add('active')
  input.id = 'content'
  issue.id = 'issue'
  $('file').textContent = row.file + ' · 第 ' + row.line + ' 行'
  $('before').textContent = row.text
  const web = row.section === '配置网页', config = row.section === '插件设置'
  $('detail').classList.toggle('nonchat',web || config)
  $('type').textContent = web ? '网页文字预览' : config ? '配置说明预览' : 'QQ 消息预览'
  $('sample').textContent = fields.get(row.id).multiple ? scene + ' · ' + fieldTitle(row) : scene
  $('speaker').textContent = web ? '列车长跑商档案' : config ? 'Koishi 插件设置' : '科伦巴商会'
  $('scope').textContent = web ? '保存时同步生成本地配置页，不会更新线上网站。' : '保存只改本地文件。构建并更新插件后，机器人才能用上新文案。'
  const groupCommand = Object.keys(groupCommands).find(cmd => cmd.startsWith(selected.name + ' ') && groupCommands[cmd] === scene)
  $('incoming').textContent = groupCommand || (row.page ? selected.name + (selected.name === '跑商配置帮助' ? ' ' + row.page : '')
    : selected.name === '跑商设置' ? '跑商设置 仓600' : selected.name)
  if (['管理员代改','管理员代操作','管理员代操作失败'].includes(row.title)) {
    $('incoming').textContent = samples.代改前缀 + $('incoming').textContent
  }
  $('incoming').hidden = web || config || selected.category === '群通知'
  const shared = row.groups.filter(g => g.name !== selected.name).map(g => g.name)
  $('shared').hidden = !shared.length
  $('shared').textContent = shared.length ? '修改这里也会影响「' + shared.join('」「') + '」' : ''
  const locks = $('locks')
  locks.replaceChildren()
  for (const [tokens,label] of [[row.locks,'必填变量，保留原有数量和顺序'],[row.optionalVariables,'可选变量，删掉后可点击插回']]) {
    if (!tokens?.length) continue
    locks.append(node('small',label))
    for (const token of new Set(tokens)) {
      const chip = node('button',token)
      chip.title = '定位这段文字，缺失时插回光标处'
      chip.onclick = () => {
        const offset = input.value.indexOf(token)
        input.focus()
        if (offset >= 0) input.setSelectionRange(offset,offset+token.length)
        else {
          input.setRangeText(token,input.selectionStart,input.selectionEnd,'end')
          input.dispatchEvent(new Event('input'))
        }
      }
      locks.append(chip)
    }
  }
  preview(row)
}

// QQ has already replaced the variables. Look for the remaining phrases in reading order.
function pastedReply(query, template) {
  const parts = template.toLowerCase().replace(/\s/g,'').split(/\{[^{}]+\}/).filter(Boolean)
  if (parts.join('').length < 5) return false
  let cursor = 0
  for (const phrase of parts) {
    const found = query.indexOf(phrase, cursor)
    if (found === -1) return false
    cursor = found + phrase.length
  }
  return true
}

function goTo(id, focus = true) {
  const field = fields.get(id)
  if (!field) return
  field.show(id)
  activate(field.row)
  if (focus) field.input.focus({ preventScroll: true })
  const box = $('fields')
  box.scrollTop += field.card.getBoundingClientRect().top - box.getBoundingClientRect().top - 48
}

function makeField(items, number) {
  const { scene } = items[0]
  const rows = items.map(item => item.row)
  let row
  const card = node('article',null,'field')
  const head = node('div',null,'field-head')
  const input = node('textarea')
  input.spellcheck = false
  input.maxLength = 4096
  input.rows = 1
  const issue = node('div',null,'issue')
  issue.setAttribute('role','alert')
  const revert = node('button','还原本条','reset')
  const length = node('small')
  const tag = node('span',null,'shared-tag')
  const multiple = rows.length > 1
  const picker = node('select',null,'variants')
  if (multiple) {
    picker.setAttribute('aria-label',scene + ' · 选择回复')
    picker.onchange = () => {
      show(picker.value)
      activate(row)
    }
    head.append(picker)
  } else {
    head.append(node('span',rows[0].title === scene ? '回复文案' : fieldTitle(rows[0])))
  }
  head.append(tag, length, revert)
  card.append(head,input,issue)
  // 同一场景只占一个编辑框。搜索、变量、草稿和保存仍按原始文案 ID 区分。
  const field = { card,input,issue,scene,multiple,show }
  for (const entry of rows) {
    fields.set(entry.id,field)
    if (multiple) picker.add(new Option(fieldTitle(entry),entry.id))
  }
  function show(id) {
    if (row?.id === id) return
    field.row = row = rows.find(entry => entry.id === id)
    card.dataset.id = id
    input.setAttribute('aria-label', scene + ' · ' + fieldTitle(row) + ' ' + number)
    input.value = getText(row)
    tag.hidden = row.groups.length < 2
    tag.textContent = '共用 ' + row.groups.length
    tag.title = row.groups.map(g => g.name).join('、')
    picker.value = id
    update()
    if (input.isConnected) resizeField(input)
  }
  function update() {
    const edited = drafts.has(row.id)
    card.classList.toggle('dirty', rows.some(entry => drafts.has(entry.id)))
    if (multiple) rows.forEach((entry,i) => {
      const changed = drafts.has(entry.id)
      const mark = changed ? (problem(entry,getText(entry)) ? '需检查 · ' : '已改 · ') : ''
      picker.options[i].text = mark + fieldTitle(entry)
    })
    length.textContent = Array.from(input.value).length + ' 字'
    revert.hidden = !edited
    issue.textContent = problem(row, input.value)
    issue.hidden = !issue.textContent
    input.setAttribute('aria-invalid',String(!!issue.textContent))
  }
  input.onfocus = () => { if (current !== row) activate(row) }
  card.onclick = e => { if (!e.target.closest('select,textarea,button')) input.focus() }
  input.oninput = () => {
    if (busy) return
    if (input.value.trim() === row.text) drafts.delete(row.id)
    else drafts.set(row.id,input.value)
    update()
    resizeField(input)
    if (current !== row) activate(row)
    else preview(row)
    showError()
    refreshStatus()
  }
  revert.onclick = () => {
    input.value = row.text
    input.oninput()
    if ($('changed').checked) showList(selected.name)
    else input.focus()
  }
  show((rows.find(entry => drafts.has(entry.id)) || rows[0]).id)
  return card
}

function resizeField(input) {
  input.style.height = 'auto'
  input.style.height = input.scrollHeight + 2 + 'px'
}

function select(group, target) {
  selected = group
  current = null
  fields.clear()
  $('fields').replaceChildren()
  $('empty').hidden = !!group
  $('detail').hidden = !group
  for (const g of groups) {
    if (!g.button) continue
    g.button.classList.toggle('selected',g === group)
    if (g === group) g.button.setAttribute('aria-current','true')
    else g.button.removeAttribute('aria-current')
  }
  if (!group) return
  const sections = new Map()
  for (const item of group.items) {
    if ($('changed').checked && !drafts.has(item.row.id)) continue
    if (!sections.has(item.scene)) sections.set(item.scene,[])
    sections.get(item.scene).push(item)
  }
  $('title').textContent = group.name
  document.querySelector('.read').scrollTop = 0
  $('aliases').hidden = !group.aliases.length
  $('aliases').textContent = '也可用 ' + group.aliases.join('、')
  const jump = $('jump')
  jump.replaceChildren(new Option('跳到场景 · ' + sections.size,''))
  jump.hidden = sections.size < 2
  let n = 0
  for (const [scene,items] of sections) {
    const block = node('section',null,'scene')
    const h = node('h3', scene)
    const count = usePicker(group) ? 1 : items.length
    if (count > 1) h.append(node('small',count + ' 条'))
    block.append(h)
    jump.add(new Option(count === 1 ? scene : scene + ' · ' + count, items[0].row.id))
    if (count === 1) {
      block.append(makeField(items,n + 1))
    } else {
      items.forEach((item,i) => block.append(makeField([item],n + i + 1)))
    }
    n += count
    $('fields').append(block)
  }
  $('group').textContent = group.category + '  /  ' + n + ' 个编辑框'
  $('fields').scrollTop = 0
  // 先测量再统一写入，避免逐个输入框触发布局。
  const inputs = Array.from(new Set(fields.values()), f => f.input)
  const heights = inputs.map(input => input.scrollHeight)
  inputs.forEach((input, i) => input.style.height = heights[i] + 2 + 'px')
  goTo(fields.has(target) ? target : fields.keys().next().value, false)
  refreshStatus()
}

function showList(preferred, target) {
  const query = $('search').value.trim().toLowerCase()
  const words = query.split(/\s+/).filter(Boolean)
  const compact = words.join('')
  const filter = $('section').value
  const visible = []
  for (const group of groups) {
    group.button = null
    if (filter && group.category !== filter) continue
    const names = [group.name,...group.aliases].map(name => name.toLowerCase())
    const labels = [...names,group.category].join(' ')
    const groupScene = words[0] === group.name && groupCommands[words.join(' ')]
    const matches = group.items.filter(({ row,scene }) => {
      if ($('changed').checked && !drafts.has(row.id)) return false
      if (groupScene) return scene === groupScene
      const haystack = [labels,scene,row.section,row.title,row.text,getText(row)].join(' ').toLowerCase()
      return words.every(w => haystack.includes(w)) ||
        (compact.length >= 5 && (pastedReply(compact,row.text) || (drafts.has(row.id) && pastedReply(compact,getText(row)))))
    })
    if (!matches.length) continue
    const priority = !query ? 0 : groupScene || names.includes(query) ? 3 : names.some(name=>name.includes(query)) ? 2 :
      group.category === query ? 1 : 0
    visible.push({ group, matches, priority })
  }
  // 精确命令优先。按回复查找时保留整条指令的上下文，只定位到匹配项。
  visible.sort((a,b) => b.priority - a.priority)
  if (visible[0]?.priority === 3) visible.splice(1)
  const list = $('list')
  const items = document.createDocumentFragment()
  let category
  for (const { group,matches } of visible) {
    if (category !== group.category) {
      category = group.category
      items.append(node('h3',category))
    }
    const b = node('button',null,'entry')
    b.dataset.name = group.name
    b.append(node('strong',group.name),node('small',group.count))
    b.onclick = () => select(group,matches[0].row.id)
    group.button = b
    items.append(b)
  }
  list.replaceChildren(items)
  $('total').textContent = visible.length + ' 个分组'
  const hit = visible.find(v => v.group.name === preferred) ?? visible[0]
  select(hit?.group, target || hit?.matches[0].row.id)
  if (!selected) return refreshStatus()
  const b = selected.button
  const top = b.getBoundingClientRect().top - list.getBoundingClientRect().top
  if (top < 0 || top + b.offsetHeight > list.clientHeight) list.scrollTop += top - 36
}

function clearFilters() {
  $('search').value = ''
  $('section').value = ''
  $('changed').checked = false
}
function init(fresh, message) {
  data = fresh
  const topics = new Map(data.entries.filter(r => r.page).map(r => [r.page, r.topic]))
  samples.编号与主题 = Array.from(topics, ([page, title]) => page + ' ' + title).join('\n')
  drafts.clear()
  groups = collectGroups(data.entries)
  const section = $('section')
  section.replaceChildren(new Option('全部指令和页面',''))
  for (const name of new Set(groups.map(g=>g.category))) section.add(new Option(name,name))
  clearFilters()
  showList(selected?.name, current?.id)
  refreshStatus(message)
}
$('jump').onchange = () => {
  if ($('jump').value) goTo($('jump').value)
  $('jump').value = ''
}
$('revertGroup').onclick = () => {
  if (busy) return
  if (selected.items.some(({row}) => drafts.has(row.id) && row.groups.length > 1) &&
      !confirm('本页包含共用文案，其他指令中的同一份草稿也会还原。确定还原本页吗？')) return
  for (const { row } of selected.items) drafts.delete(row.id)
  showList(selected.name, current?.id)
}
for (const key of ['search','section','changed']) $(key).oninput = () => {
  if (data) showList(key === 'changed' ? selected?.name : undefined)
}

function review(undo) {
  undoing = undo
  $('prompt').textContent = undo ? '撤销上次保存？' : '确认修改 · ' + drafts.size + ' 条'
  $('accept').textContent = undo ? '确认撤销' : '确认保存'
  $('note').textContent = undo ? '只恢复上次改过的文件。' : '将备份这次改动前的文件，替换上一份备份。'
  $('diff').replaceChildren()
  if (undo) $('diff').textContent = '如果文件有其他改动，会停止撤销以免覆盖。'
  else for (const row of data.entries.filter(r=>drafts.has(r.id))) {
    const article = node('article')
    article.append(node('small',row.groups.map(g => g.name).join('、') + ' / ' + row.title),node('p',row.text,'old'),node('p',getText(row).trim(),'new'))
    $('diff').append(article)
  }
  $('confirm').returnValue = ''
  $('confirm').showModal()
}
$('save').onclick = () => review(false)
$('undo').onclick = () => review(true)
$('confirm').onclose = async () => {
  if ($('confirm').returnValue !== 'yes' || busy) return
  busy = true
  showError()
  $('detail').inert = true
  document.querySelector('aside').inert = true
  refreshStatus('正在写入…')
  try {
    const changes = Array.from(drafts,([id,text])=>({id,text}))
    const fresh = await request(undoing ? 'undo' : 'save', {version:data.version, previous:data.previous,changes})
    busy=false
    init(fresh, undoing ? '已撤销上次保存' : '已保存到本地')
  } catch(error) {
    busy=false
    showError(error)
    refreshStatus('未保存')
  } finally { $('detail').inert = false; document.querySelector('aside').inert = false }
}
window.addEventListener('beforeunload', e => {
  if (drafts.size) { e.preventDefault(); e.returnValue='' }
})
window.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault()
    if (!$('confirm').open && !$('save').disabled) review(false)
  }
})
request('entries').then(fresh => init(fresh)).catch(error=>{showError(error);$('status').textContent='读取失败'})
