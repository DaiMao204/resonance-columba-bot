// 只扫描以下文件的回复出口。命令分支、参数、字典和查询条件不作为文案。
const ts = require('typescript')
const { constraints, variableProblem } = require('./rules.js')

const paths = new Map([
  ['src/personal-trade.ts', '行情回复'], ['src/trade-access.ts', '跑商权限'],
  ['src/wulinyuan-control.ts', '武林源管理'],
  ['src/utils/route-page-utils.ts', '行情回复'],
  ['src/utils/trade-help.ts', '跑商配置帮助'], ['src/utils/trade-commands.ts', '指令提示'],
  ['src/utils/trade-code.ts', '档案码'], ['tools/trade-profile/editor.ts', '配置网页'],
  ['tools/trade-profile/maa.ts', '配置网页'], ['tools/trade-profile/columba.ts', '配置网页'],
])

const scenarios = {
  setupMessage: '填写配置', missingProfileMessage: '未建档', summary: '档案摘要', profilePage: '查看档案与翻页',
  routeLine: '往返议价方式', formatEstimate: '保存档案后试算', formatCargoPlan: '装货明细', query: '个人行情 · 查询结果',
  formatPlan: '公共与个人行情', marketDetails: '详细行情正文', marketHaggle: '抬砍方式', legHaggle: '单程议价',
  formatRoundTripLine: '路线格式', formatMixedLine: '武林源路线明细', formatMixedPlan: '个人跨币行情',
  shortDetailDenial: '极简群 · 详细行情和装货明细不可用',
  handle: '个人指令处理', registerPersonalTrade: '个人指令异常',
  savedEstimate: '保存后试算失败', tradeGuide: 'Steam 群操作说明',
  tradeDenial: '玩家没有使用权限', instructions: '管理员指令帮助', listGrants: '群授权名单与翻页',
  wulinyuanStatus: '武林源开市状态', registerWulinyuanControl: '武林源管理权限',
  setGroupAccess: '全群授权', registerTradeAccess: '管理群内授权', menu: '帮助目录', tradeHelp: '查找帮助主题',
  tokens: '消息过长', station: '交易站名称校验', formatTradeList: '查看商品和相关乘员',
  roleName: '乘员共振校验', relatedRoles: '乘员加成说明',
  numberIn: '数值范围校验', parseTradeQuery: '查询起点与用书',
  editSetting: '档案设置有误', parseTradeEdit: '指令无法识别',
  checkInteger: '导入数值超出范围', validateTradeProfile: '导入档案内容校验',
  readMaaAccount: '读取Maa账号JSON', renderGoods: '交易站商品与参考货量',
  chooseColumbaMode: '科伦巴导入方式', downloadColumba: '科伦巴下载', parseColumbaLocal: '科伦巴本地配置',
  importColumba: '科伦巴导入', readColumbaConfig: '科伦巴设置转换',
  renderCitiesAndRoles: '城市和乘员设置', choice: '共振和解锁选项', num: '数字输入框',
  summarize: '已填信息统计', bindPreset: '快速预设 · 仓容和站点', clearExceptions: '清空单独设置', openCode: '生成指令与档案码导入',
}

const labels = {
  reply: '配置或帮助',
  city: '城市', product: '商品', name: '商品', group: '群号', uid: '玩家QQ', who: '群和玩家',
  url: '配置链接', editor: '配置链接', topicList: '编号与主题', body: '帮助正文', 'line(best)': '首选路线',
  'go+back': '总用书数', go: '去程用书数', back: '回程用书数', generalProfitIndex: '综合参考利润',
  Bargain: '议价方式', fromCity: '起点', toCity: '终点', 'r.from': '起点', 'r.to': '终点',
  'r.go.restock': '去程用书数', 'r.back.restock': '回程用书数', 'marketHaggle(r)': '议价方式',
  '[...prestige][0]': '声望等级', role: '乘员', limit: '最大值',
  target: '目标QQ', prefix: '前缀', detailCommand: '详细行情指令',
  command: '指令', action: '操作', label: '字段', field: '字段', state: '解锁状态',
  min: '最小值', max: '最大值', page: '页码', 'pages.length': '总页数', 'page+1': '下一页',
  'i+1': '编号', next: '翻页指令', 'topic.title': '主题', 'tradeCities.join("、")': '交易站列表',
  'p.maxLot': '仓容', 'profile.maxLot': '仓容', 'p.maxRestock': '用书上限',
  'preset.maxLot': '仓容', 'tradeCities.length-preset.excluded.length': '可去站数',
  'p.defaultPrestige': '默认声望', cities: '城市声望', roles: '乘员数', goods: '商品数',
  cityOverrides: '单独声望', roleDefault: '默认共振', roleOverrides: '单独共振', goodsDefault: '默认解锁',
  goodsOverrides: '单独解锁', bonusLimit: '加购上限提示', teaState: '红茶状态', details: '档案明细',
  detailValue: '明细数值', estimate: '行情结果',
  roleList: '乘员列表', goodsList: '商品列表', routeList: '路线列表', listName: '名单名称', grantList: '授权名单',
  'haggleNames("buyStep")': '砍价幅度乘员', 'haggleNames("sellStep")': '抬价幅度乘员',
  'haggleNames("buyRate")': '砍价成功率乘员', 'haggleNames("sellRate")': '抬价成功率乘员',
  'haggleNames("buyCount")': '砍价次数乘员', 'haggleNames("sellCount")': '抬价次数乘员',
  'haggleNames("firstRate")': '首次成功率乘员', 'haggleNames("afterFailRate")': '失败后成功率乘员',
  'haggleNames("failDiscount")': '失败减耗乘员',
  buyTime: '买价说明', refresh: '国服时间说明', reminder: '行情提醒', temporary: '临时设置提示',
  'p.globalBonus': '加购比例', 'p.bargainPercent': '砍价目标', 'p.raisePercent': '抬价目标',
  'p.tradeLevel': '贸易等级', 'p.excluded.length': '排除站数',
  'Math.round(best.fatigue*10)/10': '疲劳', buyAttempts: '砍价次数', sellAttempts: '抬价次数',
  'Object.keys(p.investments).length': '投资项数', 'Object.keys(p.buyLots).length': '实测项数',
  'Object.keys(profile.prestige).length': '主城数', 'Object.keys(profile.roles).length': '乘员数',
  'profile.tradeLevel': '贸易等级', 'profile.bargainPercent': '砍价目标', 'profile.raisePercent': '抬价目标',
  'best.fatigue': '疲劳', 'best.score': '综合指数', 'r.score': '综合指数',
  money: '利润', 'best.mixed.jiaozi.toFixed(1)': '交子净收益', 'Math.round(best.mixed.tiemeng)': '铁盟币净收益',
  'route.mixed.jiaoziScore': '交子折算指数', 'route.mixed.tiemengScore': '铁盟币指数',
  restock: '总用书数', 'r.mixed.jiaoziScore': '交子折算指数', 'r.mixed.tiemengScore': '铁盟币指数',
  mixedTitle: '标题', priority: '优先级', topLine: '首选路线',
  'info.label': '加成名称', 'p.wulinyuan[key]': '加成数值', required: '声望要求',
  mode: '开市模式', 'formatTime(status.lastBuy)': '武林源买价时间', 'formatTime(status.refreshTime)': '国服行情时间',
  haggle: '议价设置', cityLabel: '声望设置', roleLabel: '共振设置',
  'command.length': '字符数', master: '主城', key: '交易站和商品', 'suggestions[key]': '参考量',
  missing: '缺失项数', form: '表单说明', menu: '帮助目录',
  investment: '投资等级', measured: '实测货量', measuredLabel: '实测标记', 'lot(name)': '单批可购买量', amount: '货量说明',
  'p.excluded.join("、")||"无"': '排除站点', 'groupOnly?"在本群":""': '群内提示',
}

const cargoLabels = {
  'route.from': '起点', 'route.to': '终点', go: '去程明细', back: '回程明细', 'profile.maxRestock': '用书本数',
  'leg.restock': '用书本数', haggle: '议价方式', items: '装货清单', 'leg.usedLot': '装载量',
  'item.name': '商品', 'item.buyLot': '装货件数',
}

function variable(expression, sf) {
  const key = expression.getText(sf).replace(/\s/g, '').replace(/'/g, '"').replace(/^\((.*)\)$/, '$1')
  if (Object.hasOwn(cargoLabels, key) && ts.findAncestor(expression, ts.isFunctionDeclaration)?.name?.text === 'formatCargoPlan') {
    return cargoLabels[key]
  }
  if (key === 'state' && ts.findAncestor(expression, ts.isFunctionDeclaration)?.name?.text === 'wulinyuanStatus') return '跨币状态'
  if (ts.findAncestor(expression, ts.isFunctionDeclaration)?.name?.text === 'listGrants') {
    if (key === 'id') return '群号'
    if (key === 'allowed||"无"') return '单独授权名单'
    if (key === 'blocked||"无"') return '例外名单'
  }
  if (key === 'name' && ts.findAncestor(expression, ts.isFunctionDeclaration)?.name?.text === 'formatMixedPlan') return '行情名称'
  if ((key === 'label' || key === 'name') && ts.findAncestor(expression, ts.isFunctionDeclaration)?.name?.text === 'profilePage') {
    return key === 'label' ? '明细类别' : '明细名称'
  }
  if ((key === 'go' || key === 'back') && ts.findAncestor(expression, ts.isFunctionDeclaration)?.name?.text === 'marketHaggle') {
    return key === 'go' ? '去程议价' : '回程议价'
  }
  if (Object.hasOwn(labels, key)) return labels[key]
  if (key.startsWith('routeLine(')) return '路线'
  if (key.startsWith('money(')) return '利润'
  if (key.startsWith('query(')) return '行情结果'
  if (key.startsWith('summary(')) return '档案摘要'
  if (key.startsWith('menu(')) return '帮助目录'
  if (key.startsWith('row?')) return '覆盖提示'
  if (key.startsWith('target?')) return '代改对象'
  if (key.startsWith('command===')) return '解锁状态'
  if (key.startsWith('group?')) return '名单名称'
  return '动态内容'
}

function quoted(value, quote) {
  const body = JSON.stringify(value).slice(1, -1).replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
  if (quote === '"') return '"' + body + '"'
  return "'" + body.replace(/\\"/g, '"').replace(/'/g, "\\'") + "'"
}

const plus = n => ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.PlusToken
const string = n => ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)
const unwrap = n => ts.isParenthesizedExpression(n) ? unwrap(n.expression) : n

// 仅允许恢复当前分支里用于展示指令示例的表达式。即使删光示例并重开，
// 仍可按程序上下文恢复，绝不将编辑框内的变量名直接当成代码。
function exampleBindings({ fn, guards = [], caught, binding }, names) {
  const has = key => guards.includes(key)
  const prefix = { '{前缀}': 'prefix' }
  const next = { '{下一页}': '(page + 1)' }
  switch (fn) {
    case 'setupMessage':
      if (has('target&&url') && names.includes('{目标QQ}')) return { '{目标QQ2}': 'target' }
      break
    case 'registerPersonalTrade':
      if (caught && has('uid!==session.userId')) return { '{玩家QQ}': 'uid' }
      break
    case 'handle':
      if (has('!editor') && has("command==='跑商配置'")) return prefix
      if (has("command==='跑商重置'") && (has('target') && has('!args') || has("args!=='确认'||task?.kind!=='reset'"))) return prefix
      if (has("command==='跑商导入'") && (has('!args&&target') || names.includes('{档案摘要}'))) return prefix
      if (caught && !guards.length) return prefix
      break
    case 'profilePage':
      if (has('page<pages.length')) return { ...prefix, ...next }
      if (names.includes('{总页数}')) return prefix
      break
    case 'formatPlan':
      // 这里的 prefix 是行情标题的一部分，和代操作的 @ 前缀不同。
      if (has("mode==='current'")) return { '{详细行情指令}': 'detailCommand' }
      break
    case 'formatMixedPlan':
      if (!binding && !guards.length) return { '{详细行情指令}': 'detailCommand' }
      break
    case 'listGrants':
      if (has('ids.length>pageSize')) return { '{翻页指令}': 'next', ...next }
      break
    case 'registerTradeAccess':
      if (has('direct') && has('parts.length!==1||!qqNumber.test(uid)')) return { '{操作}': 'action' }
      break
    case 'formatTradeList':
      if (has('!words.length') || has('words.length!==1')) return { '{指令}': 'command' }
      break
  }
  return {}
}

// 静态片段和动态表达式交替排列，表达式只从原文件取，不能从编辑框提供。
function template(node, sf, context) {
  const fixed = [''], names = [], segments = []
  const expressions = new Map()
  const source = sf.text
  function hole(expression) {
    const label = variable(expression, sf)
    let unique = '{' + label + '}'
    for (let i = 2; names.includes(unique); i++) unique = '{' + label + i + '}'
    names.push(unique)
    expressions.set(unique, expression.getText(sf))
    fixed.push('')
  }
  if (ts.isTemplateExpression(node)) {
    fixed[0] = node.head.text
    let start = node.head.end - 2
    for (const span of node.templateSpans) {
      hole(span.expression)
      segments.push(source.slice(start, span.literal.getStart(sf) + 1))
      fixed[names.length] = span.literal.text
      start = span.literal.end - 2
    }
  } else {
    // 仅展开左结合的字符串拼接。保留括号、函数调用及数值计算的原始代码。
    const items = []
    function flatten(n) {
      if (plus(n)) { flatten(n.left); items.push(n.right) }
      else items.push(n)
    }
    flatten(node)
    if (!items.some(string)) return
    for (const item of items) {
      if (string(item)) fixed[names.length] += item.text
      else hole(item)
    }
    if (items.length > 1 && !string(items[0]) && !string(items[1])) return
    for (let i = 1; i < items.length; i++) {
      if (!/^\s*\+\s*$/.test(source.slice(items[i - 1].end, items[i].getStart(sf)))) return
    }
    segments.push(...items)
  }
  const examples = exampleBindings(context, names)
  const optionalVariables = Object.keys(examples)
  if (!context.whole && !optionalVariables.length && !/[\u3400-\u9fff]/.test(fixed.join(''))) return
  if (fixed.some(part => /[{}]/.test(part))) return
  const text = fixed.map((part, i) => part + (names[i] ?? '')).join('')
  const start = node.getStart(sf), end = node.end
  function encode(value) {
    if (typeof value !== 'string') throw new TypeError('文案必须是文本。')
    if (text === value) return source.slice(start, end)
    const parts = value.split(/(\{[^{}]*\})/)
    if (optionalVariables.length) {
      const issue = variableProblem(constraints({ text, optionalVariables }), value)
      if (issue) throw new Error(issue)
      // 未增删或移动变量时沿用下方的原格式编码。
      if (parts.length !== names.length * 2 + 1 || names.some((name,i) => parts[2*i + 1] !== name)) {
        const code = token => expressions.get(token) ?? examples[token]
        if (ts.isTemplateExpression(node)) {
          return '`' + parts.map((part,i) => i % 2 ? '${' + code(part) + '}' : escapeTemplate(part)).join('') + '`'
        }
        // 首尾保留字符串，避免相邻的数值相加或条件表达式被重新拆开。
        return parts.map((part,i) => i % 2 ? code(part) : quoted(part)).join(' + ')
      }
    }
    if (parts.length !== names.length * 2 + 1 ||
        parts.some((part, i) => i % 2 ? part !== names[(i - 1) / 2] : /[{}]/.test(part))) {
      throw new Error('请保留所有占位符及原来的顺序。')
    }
    const chunks = parts.filter((_, i) => i % 2 === 0)
    function escapeTemplate(chunk) {
      return JSON.stringify(chunk).slice(1, -1)
        .replace(/</g, '\\u003c').replace(/`/g, '\\`').replace(/\$/g, '\\$')
    }
    if (ts.isTemplateExpression(node)) {
      return '`' + chunks.map((chunk, i) => escapeTemplate(chunk) + (segments[i] ?? '')).join('') + '`'
    }
    let result = '', slot = 0
    for (let i = 0; i < segments.length; i++) {
      const item = segments[i]
      if (i) result += source.slice(segments[i - 1].end, item.getStart(sf))
      if (string(item)) {
        result += quoted(chunks[slot], source[item.getStart(sf)])
        chunks[slot] = ''
      } else {
        if (chunks[slot]) result += quoted(chunks[slot]) + ' + '
        result += item.getText(sf)
        slot++
      }
    }
    if (chunks[slot]) result += ' + ' + quoted(chunks[slot])
    return result
  }
  return { start, end, text, encode, optionalVariables }
}

const replyFunctions = {
  '行情回复': ['setupMessage', 'missingProfileMessage', 'summary', 'profilePage', 'routeLine', 'formatEstimate', 'formatCargoPlan', 'formatPlan',
    'formatRoundTripLine', 'formatMixedLine', 'formatMixedPlan', 'marketDetails', 'marketHaggle', 'legHaggle', 'shortDetailDenial', 'query', 'handle', 'registerPersonalTrade',
    'savedEstimate', 'tradeGuide'],
  '跑商权限': ['tradeDenial', 'instructions', 'listGrants', 'setGroupAccess', 'registerTradeAccess'],
  '武林源管理': ['wulinyuanStatus', 'registerWulinyuanControl'],
  '跑商配置帮助': ['menu', 'tradeHelp'],
  '指令提示': ['formatTradeList'],
}

// 只记录所在函数和分支。分组不能依赖玩家看到的文案、行号或扫描顺序。
function replyContext(node, sf) {
  const guards = []
  const context = { guards }
  for (let child = node, parent = node.parent; parent; child = parent, parent = parent.parent) {
    if (ts.isFunctionDeclaration(parent)) {
      context.fn = parent.name?.text
      break
    }
    if (ts.isVariableDeclaration(parent) && !context.binding) context.binding = parent.name.getText(sf)
    if (ts.isCatchClause(parent)) context.caught = true
    if (ts.isIfStatement(parent) || ts.isConditionalExpression(parent)) {
      const condition = ts.isIfStatement(parent) ? parent.expression : parent.condition
      if (child === condition) continue
      const guard = condition.getText(sf).replace(/\s/g, '').replace(/"/g, "'")
      guards.push(child === (ts.isIfStatement(parent) ? parent.thenStatement : parent.whenTrue) ? guard : '!(' + guard + ')')
    }
  }
  return context
}

// 同一场景下用触发条件标识不同回复，改完文字后仍可按条件查找。
function replyTitle({ fn, guards, caught, binding }, title) {
  const has = key => guards.includes(key)
  const starts = key => guards.some(g => g.startsWith(key))
  if (fn === 'marketDetails') {
    if (has('mixedTitle')) return '个人跨币详情'
    if (binding === 'cityLabel') return has('prestige.size>1') ? '各城声望不同' : has('prestige.has(20)') ? '满声望' : '统一声望'
    if (binding === 'roleLabel') return has('levels.every(r=>r.full)') ? '全员满共振' : starts('levels.every(') ? '全员零共振' : '自定义共振'
    if (binding === 'haggle') return has('!p.bargainPercent&&!p.raisePercent') ? '不议价' : '已设置议价'
  }
  if (fn === 'formatCargoPlan') {
    if (has('!route')) return '指定用书数没有路线'
    if (binding === 'items') return '装货单品格式'
    if (binding === 'legText') return '单程装货格式'
    return '往返装货正文'
  }
  if (fn === 'legHaggle') {
    if (has('!buyAttempts&&!sellAttempts')) return '不抬砍'
    if (has('buyFull&&sellFull')) return '抬砍均满'
    if (has('!sellAttempts')) return has('buyFull') ? '仅砍价 · 砍满' : '仅砍价'
    if (has('!buyAttempts')) return has('sellFull') ? '仅抬价 · 抬满' : '仅抬价'
    if (has('buyFull')) return '砍满，按次数抬价'
    if (has('sellFull')) return '按次数砍价，抬满'
    return '抬价和砍价'
  }
  if (fn === 'marketHaggle') return has('go===back') ? '往返相同' : '往返不同'
  if (fn === 'formatMixedPlan') {
    if (has('!best')) return '个人跨币无可用路线'
    if (binding === 'priority') return has("digit==='0'") ? '总和优先' : has("digit==='2'") ? '铁盟币优先' : '交子优先'
    if (binding === 'mixedTitle') return '个人跨币详情标题'
    return has("mode==='short'") ? '个人跨币极简首选' : '个人跨币首选'
  }
  if (fn === 'query') {
    if (starts("q.mixed?.name==='修武'")) return '修格里城已排除'
    if (has('p.excluded.includes(wulinyuan)')) return '武林源已排除'
    if (has('!crossPrices')) return '武林源缺报价'
    return '没有双程盈利路线'
  }
  if (fn === 'listGrants') {
    if (has('!ids.length&&page>1')) return '页码超出范围'
    if (has('!ids.length&&!group')) return '所有群均无授权'
    if (binding === 'grantList') return has('group') ? '单独授权与例外名单' : '群列表 · 全群标记'
    if (has('enabled.has(group)')) return '名单 · 全群已开启'
    if (has('!(enabled.has(group))')) return '名单 · 全群未开启'
    if (binding === 'listName') return has('group') ? '群内名单标题' : '授权群列表标题'
    return has('ids.length>pageSize') ? '名单 · 还有下一页' : '名单 · 最后一页'
  }
  if (fn === 'formatTradeList') {
    if (binding === 'measuredLabel') return '实测标记'
    if (binding === 'amount') return has('missing.length') ? '未解锁的实测记录' : '单批可购买量'
    if (starts('command!==')) return '无法识别查询'
    if (has('words.length!==1')) return '交易站数量有误'
    if (has('!words.length')) return '未指定交易站'
    if (starts("command==='跑商乘员'")) return guards.some(g => g.includes("words[0]==='议价'")) ? '议价乘员正文' : '乘员列表正文'
    if (binding === 'state') return has('manual||required') ? '商品已解锁' : '常驻商品'
    if (has('required>prestige.level')) return '声望不足'
    if (starts('!isTradeUnlockEnabled(')) return '商品未解锁'
    if (binding === 'goodsList') return '单件商品格式'
    return '商品列表正文'
  }
  if (fn === 'validateTradeProfile') return has('!names.includes(name)') ? '城市、商品或乘员已失效' : '议价数值无效'
  if (fn === 'parseTradeQuery') return has('mixed') ? '跨币优先级有误' : has('result.from') ? '重复起点' : '重复用书上限'
  if (fn === 'relatedRoles') {
    if (has("role==='波克士'")) return '行车疲劳'
    if (has('skill.buyMore?.all')) return '通用加购'
    return starts('special&&') ? '特产加购' : '当地减税'
  }
  if (fn === 'editSetting') {
    if (has('rolesOnly')) return '共振填写有误'
    if (has('match')) return starts('!/') ? '议价目标超出范围' : '不支持设置议价疲劳'
    return '无法识别设置'
  }
  if (fn === 'tradeHelp') return has('i===undefined') ? '未匹配主题' : '通用页眉与返回提示'
  if (fn === 'summary') {
    if (binding === 'roleDefault') return has('p.maxRoles') ? '默认共振 · 满共振' : '默认共振 · 零共振'
    if (binding === 'goodsDefault') return has('p.allUnlocked') ? '默认解锁 · 商品全开' : '默认解锁 · 仅常驻'
    return binding ? labels[binding] : '摘要正文'
  }
  if (fn === 'profilePage') {
    if (binding === 'body') return '档案正文'
    if (binding === 'teaState') return has('p.redTea') ? '红茶战争 · 开启' : '红茶战争 · 关闭'
    if (binding === 'detailValue') return has('value') ? '商品 · 已解锁' : '商品 · 未解锁'
    if (has('p.wulinyuan?.[key]')) return '武林源加成'
    if (has('page<pages.length')) return '还有下一页'
    if (has('!(page<pages.length)')) return '最后一页'
    if (guards.some(g => g.startsWith('!Number.isInteger(page)'))) return '页码无效'
    return '单项明细格式'
  }
  if (fn === 'wulinyuanStatus') {
    const auto = has("status.mode==='auto'")
    if (binding === 'mode') return auto ? '自动模式' : has("status.mode==='open'") ? '手动开启模式' : '手动关闭模式'
    if (binding === 'state') {
      if (has('!status.enabled')) return auto ? '插件已停用交子行情' : '手动关闭推荐'
      if (has('!status.refreshTime')) return '等待首次更新'
      return has('status.available') ? '已参与跨币计算' : '没有有效买价'
    }
    if (has('status.lastBuy')) return '已有武林源买价'
    if (has('!(status.lastBuy)')) return '没有武林源买价'
    if (has('status.refreshTime')) return '国服行情时间'
    if (has('status.failed')) return '获取失败'
    if (has('status.stale')) return '使用缓存'
    if (has('!persistent')) return '临时设置'
    return '开市状态正文'
  }
  if (fn === 'registerWulinyuanControl') return caught ? '保存开关失败' : '非管理员操作'
  if (fn === 'menu') return has('!editor') ? '无配置页目录' : '帮助目录'
  if (fn === 'instructions') return has('direct') ? '管理员私聊' : '群内管理'
  if (fn === 'setupMessage') {
    if (has('target&&url')) return '管理员代改'
    if (has('url')) return '填写配置'
    return has('groupOnly') ? '普通玩家' : '管理员本人'
  }
  if (fn === 'missingProfileMessage') {
    return (has('groupOnly') ? '普通玩家' : '管理员本人') + (has('url') ? ' · 有配置页' : ' · 无配置页')
  }
  if (fn === 'handle') {
    if (has("command==='跑商配置'")) return caught ? '无法生成预填链接' : '管理员代操作'
    if (has("command==='跑商导出'")) return '导出参数有误'
    if (has("command==='跑商重置'") && !has('!row')) {
      if (has("args!=='确认'||task?.kind!=='reset'")) return '没有待确认的重置'
      return (has('!args') ? '请求确认' : '重置成功') + (has('target') ? ' · 代操作' : ' · 本人')
    }
    if (has("command==='跑商导入'")) {
      if (has("args==='确认'")) {
        if (has("task?.kind!=='import'&&target")) return '没有待确认的档案 · 代操作'
        if (has("task?.kind!=='import'")) return '没有待确认的档案 · 本人'
        return has('target') ? '导入成功 · 代操作' : '导入成功 · 本人'
      }
      if (has('!args&&target')) return '管理员代操作'
      if (has('!args')) return has('groupOnly') ? '普通玩家' : '管理员本人'
      return '确认前的档案预览'
    }
    if (binding === 'saved') return has('short') ? '极简群' : '普通群'
    if (binding === 'notice') return has('target') ? '代查时未建档' : '本人查询时未建档'
    if (has('!db')) return '档案数据库未连接'
    if (has('!row') && has('target')) return '代操作的玩家未建档'
    if (starts('steam&&')) return 'Steam 服暂不支持'
    if (caught) return '旧档案读取失败'
  }
  if (fn === 'registerPersonalTrade') {
    if (caught) return has('uid!==session.userId') ? '管理员代操作失败' : '本人操作失败'
    if (has('!parsed')) return '指定玩家的格式有误'
    if (has('parsed.uid&&!isTradeOwner(session)')) return '非管理员指定玩家'
    if (has('!session?.platform||!session.userId')) return '未识别发送账号'
  }
  if (fn === 'tradeDenial') {
    if (has('session.isDirect')) return '普通玩家私聊'
    if (has('!group')) return '无法确认群号'
    if (has('!db')) return '授权数据库未连接'
    if (starts('blocked||')) return '本群未授权'
    return '平台或 QQ 号不符合要求'
  }
  if (fn === 'setGroupAccess') {
    if (has("action==='查询'")) return has('enabled') ? '全群已开启' : '全群未开启'
    if (has("action==='授权'")) return '开启全群授权'
    return has('!enabled') ? '全群无需撤销' : '撤销全群授权'
  }
  if (fn === 'registerTradeAccess') {
    if (has('!isTradeOwner(session)')) return '非管理员管理授权'
    if (has('!db')) return '授权数据库未连接'
    if (caught) return '核对权限失败'
    if (has("action==='查询'")) {
      if (has('blocked')) return '已在例外名单'
      if (has('individual')) return '已单独授权'
      return has('all') ? '通过全群授权' : '未授权'
    }
    if (has("action==='授权'")) return has('all') ? '全群开启时单独授权' : '单独授权成功'
    if (has('blocked')) return '已单独禁用'
    if (has('!(individual)')) return '无需撤销'
    if (has('all')) return '全群开启时单独禁用'
    if (!guards.length) return '撤销个人授权'
    if (has('!parts')) return '玩家格式错误'
    if (starts("direct&&(action==='名单'")) return '私聊名单缺少群号'
    if (starts("action!=='群列表'")) return has('direct') ? '私聊缺少群号' : '无法确认当前群号'
    if (starts('parts.length>1')) return '名单页码有误'
    if (starts('parts.length!==1')) return has('direct') ? '私聊缺少玩家' : '群聊玩家格式错误'
    if (has('uid===TRADE_OWNER_QQ')) return '管理员无需授权'
  }
  return title
}

function scanTs(file, source) {
  const section = paths.get(file)
  if (!section) return []
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  if (sf.parseDiagnostics.length) throw new Error(file + ' 存在语法错误，不能提取文案。')
  const entries = []
  let topicPage

  function collect(node, title) {
    if (!node) return
    const n = unwrap(node)
    if (ts.isArrayLiteralExpression(n)) {
      for (const element of n.elements) collect(element, title)
    } else if (ts.isSpreadElement(n)) collect(n.expression, title)
    else if (ts.isArrowFunction(n)) collect(n.body, title)
    else if (ts.isConditionalExpression(n)) {
      const variants = { groupOnly: ['授权群', '管理员'], short: ['极简群', '普通群'], editor: ['有配置页', '无配置页'], firstUse: ['首次使用', '已有档案'] }
      const condition = n.condition.getText(sf)
      const labels = Object.hasOwn(variants, condition) && variants[condition]
      collect(n.whenTrue, labels ? title + ' · ' + labels[0] : title)
      collect(n.whenFalse, labels ? title + ' · ' + labels[1] : title)
    } else if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'join') {
      collect(n.expression.expression, title)
    } else if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
      collect(n.right, title)
    } else if (plus(n) && (ts.isConditionalExpression(unwrap(n.left)) || ts.isConditionalExpression(unwrap(n.right)))) {
      collect(n.left, title)
      collect(n.right, title)
    } else if (string(n) || ts.isTemplateExpression(n) || plus(n)) {
      if (n.getText(sf).includes('encodeTradeCode(')) return
      const context = section === '配置网页' ? {} : replyContext(n, sf)
      // 已明确用途的模板允许改为英文、单字或只保留变量。条件不成立的空串仍由程序控制。
      context.whole = !!topicPage || ['summary','profilePage','tradeHelp','marketDetails','marketHaggle','legHaggle','formatMixedLine','formatMixedPlan','formatCargoPlan',
        'listGrants','setGroupAccess','registerTradeAccess','wulinyuanStatus','formatTradeList'].includes(context.fn)
      if (context.whole && string(n) && !n.text) return
      const entry = template(n, sf, context)
      if (!entry) return
      // 是否可编辑取决于输出位置。帮助页里单独占一行的指令示例同样属于文案。
      if (!context.whole && !entry.optionalVariables.length && context.fn !== 'routeLine' &&
          !/[\u3400-\u9fff].*[\u3400-\u9fff]/s.test(entry.text.replace(/\{[^{}]*\}/g, ''))) return
      if (context.fn === 'formatRoundTripLine') title = context.guards.includes('short') ? '极简路线' : '普通路线'
      if (context.fn) title = replyTitle(context, title)
      entries.push({ ...entry, section, title, ...context, ...topicPage })
    }
  }

  function topicPages(array) {
    const kinds = { body: '正文', lines: '用法', note: '补充说明', shortNote: '极简群说明', formTip: '网页导入', formNote: '网页说明' }
    array.elements.forEach((topic, i) => {
      if (!ts.isObjectLiteralExpression(topic)) return
      const name = topic.properties.find(p => p.name?.getText(sf) === 'title')?.initializer
      if (!name || !string(name)) return
      topicPage = { page: i + 1, topic: name.text }
      // title 和 aliases 同时用于关键词检索，不是纯展示文字。
      for (const p of topic.properties) {
        if (!ts.isPropertyAssignment(p) || !Object.hasOwn(kinds, p.name.getText(sf))) continue
        collect(p.initializer, '第' + (i + 1) + '页 · ' + name.text + ' · ' + kinds[p.name.getText(sf)])
      }
      topicPage = undefined
    })
  }

  function visit(n, fn = '', title = '') {
    if (ts.isFunctionDeclaration(n)) {
      fn = n.name?.text
      if (file === 'src/utils/route-page-utils.ts' && fn !== 'formatRoundTripLine') return
      title = scenarios[fn] || ''
    }
    if (ts.isIfStatement(n)) {
      const condition = n.expression.getText(sf)
      const names = [...condition.matchAll(/\b(?:command|action)\s*===\s*['"]([\u3400-\u9fff\d]+)['"]/g)].map(m => m[1])
      const context = names.length ? names.join('、') + ' · ' + title : condition === 'groupOnly' ? title + ' · 授权群' : title
      visit(n.expression, fn, title)
      visit(n.thenStatement, fn, context)
      if (n.elseStatement) visit(n.elseStatement, fn, title)
      return
    }
    const reply = replyFunctions[section]?.includes(fn)
    const web = file === 'tools/trade-profile/editor.ts'
    const columba = file === 'tools/trade-profile/columba.ts'
    if (ts.isReturnStatement(n) && reply) collect(n.expression, title)
    if (ts.isNewExpression(n) && n.arguments) {
      if (n.expression.getText(sf) === 'Error' && (title || web || columba)) collect(n.arguments[0], title || (columba ? '科伦巴配置无效' : '读取账号文件'))
      if (web && n.expression.getText(sf) === 'Option') collect(n.arguments[0], title || '下拉选项')
    }
    if (ts.isVariableDeclaration(n) && n.initializer) {
      const id = n.name.getText(sf)
      if (section === '跑商配置帮助' && id === 'topics' && ts.isArrayLiteralExpression(n.initializer)) topicPages(n.initializer)
      if (section === '行情回复' && reply && ['lines', 'saved', 'notice'].includes(id)) collect(n.initializer, id === 'saved' ? '保存设置' : title)
      if (fn === 'summary' && ['cityOverrides','roleDefault','roleOverrides','goodsDefault','goodsOverrides','bonusLimit'].includes(id)) collect(n.initializer, title)
      if (fn === 'profilePage' && ['teaState','detailValue','body'].includes(id)) collect(n.initializer, title)
      if (fn === 'listGrants' && ['listName', 'grantList'].includes(id)) collect(n.initializer, title)
      if (fn === 'wulinyuanStatus' && ['mode', 'state', 'buyTime', 'refresh', 'reminder', 'temporary'].includes(id)) collect(n.initializer, title)
      if (fn === 'marketDetails' && ['cityLabel', 'roleLabel', 'haggle'].includes(id)) collect(n.initializer, title)
      if (fn === 'formatMixedPlan' && ['mixedTitle', 'priority'].includes(id)) collect(n.initializer, title)
      if (fn === 'formatPlan' && id === 'prefix') collect(n.initializer, '行情标题前缀')
      if (fn === 'formatPlan' && id === 'line' && ts.isArrowFunction(n.initializer)) collect(n.initializer.body, '武林源跨币利润')
      if (fn === 'formatEstimate' && id === 'money') collect(n.initializer, '武林源跨币试算')
      if (fn === 'formatTradeList' && id === 'state') collect(n.initializer, '商品解锁状态')
      if (fn === 'formatTradeList' && ['measuredLabel','amount'].includes(id)) collect(n.initializer, title)
      if (section === '档案码' && id === 'invalid' && ts.isArrowFunction(n.initializer)) {
        const body = n.initializer.body
        if (ts.isNewExpression(body)) collect(body.arguments?.[0], '档案码无效')
      }
      if (web && ['question', 'notes', 'errorMessage'].includes(id)) collect(n.initializer, title || '导入文件的提示')
      if (web && fn === 'importColumba' && id === 'summary') collect(n.initializer, title)
    }
    if (ts.isBinaryExpression(n)) {
      if (fn === 'formatTradeList' && n.operatorToken.kind === ts.SyntaxKind.EqualsToken && n.left.getText(sf) === 'state') {
        collect(n.right, '商品解锁状态')
      }
      if (web && n.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isPropertyAccessExpression(n.left)
          && ['textContent', 'placeholder'].includes(n.left.name.text)) collect(n.right, title || '复制指令或档案码导入')
    }
    if (ts.isCallExpression(n)) {
      const call = n.expression.getText(sf)
      if (fn === 'formatCargoPlan' && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'map'
          && replyContext(n, sf).binding === 'items') collect(n.arguments[0], title)
      if (fn === 'listGrants' && call === 'visible.map') collect(n.arguments[0], title)
      if (fn === 'query' && (call === 'market.output' || call === 'examples')) collect(n.arguments[0], title)
      if (fn === 'relatedRoles' && call === 'links.add') collect(n.arguments[0], title)
      if (fn === 'formatTradeList' && call === 'missing.push') collect(n.arguments[0], '商品解锁条件')
      if (columba && call === 'notes.add') collect(n.arguments[0], '科伦巴设置转换')
      if (reply && call === 'lines.push') for (const arg of n.arguments) collect(arg, title)
      if (web) {
        if (call === 'confirm' || call === 'alert') collect(n.arguments[0], title || '修改前确认与表单校验')
        if (call === 'load') collect(n.arguments[1], '导入已有档案')
        if (call === 'make' || call === 'num') collect(n.arguments[2], title || '表单标签')
        if (call.endsWith('.setAttribute') && n.arguments[0]?.text === 'aria-label') collect(n.arguments[1], title || '无障碍标签')
      }
    }
    ts.forEachChild(n, child => visit(child, fn, title))
  }
  visit(sf)
  return entries.sort((a, b) => a.start - b.start)
}

module.exports = { scanTs }
