// 只扫描以下文件的回复出口。命令分支、参数、字典和查询条件不作为文案。
const ts = require('typescript')

const paths = new Map([
  ['src/personal-trade.ts', '行情回复'], ['src/trade-access.ts', '跑商权限'],
  ['src/utils/trade-help.ts', '跑商配置帮助'], ['src/utils/trade-commands.ts', '指令提示'],
  ['src/utils/trade-code.ts', '档案码'], ['tools/trade-profile/editor.ts', '配置网页'],
  ['tools/trade-profile/maa.ts', '配置网页'], ['tools/trade-profile/columba.ts', '配置网页'],
])

const scenarios = {
  setupMessage: '首次建档与配置说明', summary: '档案摘要', profilePage: '查看档案与翻页',
  routeLine: '往返议价方式', formatEstimate: '保存档案后试算', query: '个人行情 · 查询结果',
  formatPlan: '我的行情', marketTitle: '我的详细行情 · 标题', marketHaggle: '个人行情 · 抬砍方式',
  shortDetailDenial: '极简群 · 详细行情和我的详细行情不可用',
  handle: '个人指令处理', registerPersonalTrade: '个人指令异常',
  tradeDenial: '玩家没有使用权限', instructions: '管理员指令帮助', listGrants: '群授权名单与翻页',
  registerTradeAccess: '管理群内授权', menu: '帮助目录', tradeHelp: '查找帮助主题',
  tokens: '消息过长', station: '交易站名称校验', formatTradeList: '查看商品和相关乘员',
  numberIn: '数值范围校验', parseTradeQuery: '查询起点与用书', editGoods: '商品设置有误',
  editSetting: '档案设置有误', parseTradeEdit: '指令无法识别',
  checkInteger: '导入数值超出范围', validateTradeProfile: '导入档案内容校验',
  readMaaAccount: '读取Maa账号JSON', renderGoods: '交易站商品与参考货量',
  chooseColumbaMode: '科伦巴导入方式', downloadColumba: '科伦巴下载', parseColumbaLocal: '科伦巴本地配置',
  importColumba: '科伦巴导入', readColumbaConfig: '科伦巴设置转换',
  renderCitiesAndRoles: '城市和乘员设置', choice: '共振和解锁选项', num: '数字输入框',
  summarize: '已填信息统计', bindPreset: '快速预设 · 仓容和站点', clearExceptions: '清空单独设置', openCode: '生成指令与档案码导入',
}

const labels = {
  city: '城市', product: '商品', name: '商品', group: '群号', uid: '玩家QQ', who: '群和玩家',
  target: '目标QQ', prefix: '代改前缀',
  command: '指令', action: '操作', example: '示例', label: '字段', field: '字段', state: '解锁状态',
  min: '最小值', max: '最大值', page: '页码', 'pages.length': '总页数', 'page+1': '下一页',
  'i+1': '编号', next: '翻页指令', 'topic.title': '主题', 'tradeCities.join("、")': '交易站列表',
  'p.maxLot': '仓容', 'profile.maxLot': '仓容', 'p.maxRestock': '用书上限',
  'preset.maxLot': '仓容', 'tradeCities.length-preset.excluded.length': '可去站数',
  'p.defaultPrestige': '默认声望', cities: '城市声望', roles: '乘员数', goods: '商品数',
  'p.globalBonus': '加购比例', 'p.bargainPercent': '砍价目标', 'p.raisePercent': '抬价目标',
  'p.tradeLevel': '贸易等级', 'p.excluded.length': '排除站数',
  'Math.round(best.fatigue*10)/10': '疲劳', buyAttempts: '砍价次数', sellAttempts: '抬价次数',
  'Object.keys(p.investments).length': '投资项数', 'Object.keys(p.buyLots).length': '实测项数',
  'Object.keys(profile.prestige).length': '主城数', 'Object.keys(profile.roles).length': '乘员数',
  'profile.tradeLevel': '贸易等级', 'profile.bargainPercent': '砍价目标', 'profile.raisePercent': '抬价目标',
  'best.fatigue': '疲劳', 'best.score': '综合指数', 'r.score': '综合指数',
  haggle: '议价设置', cityLabel: '声望设置', roleLabel: '共振设置',
  'command.length': '字符数', master: '主城', key: '交易站和商品', 'suggestions[key]': '参考量',
  missing: '缺失项数', form: '表单说明', menu: '帮助目录', 'p.investments[key]??"—"': '投资等级',
  'p.buyLots[key]??"—"': '实测货量', 'unlock?"":"和数值"': '数值提示',
  'p.excluded.join("、")||"无"': '排除站点', 'groupOnly?"在本群":""': '群内提示',
}

function variable(expression, sf) {
  const key = expression.getText(sf).replace(/\s/g, '').replace(/'/g, '"').replace(/^\((.*)\)$/, '$1')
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

// 静态片段和动态表达式交替排列，表达式只从原文件取，不能从编辑框提供。
function template(node, sf) {
  const fixed = [''], names = [], segments = []
  const source = sf.text
  function hole(expression) {
    const label = variable(expression, sf)
    let unique = '{' + label + '}'
    for (let i = 2; names.includes(unique); i++) unique = '{' + label + i + '}'
    names.push(unique)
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
  if (!/[\u3400-\u9fff]/.test(fixed.join('')) || fixed.some(part => /[{}]/.test(part))) return
  const text = fixed.map((part, i) => part + (names[i] ?? '')).join('')
  const start = node.getStart(sf), end = node.end
  function encode(value) {
    if (typeof value !== 'string') throw new TypeError('文案必须是文本。')
    if (text === value) return source.slice(start, end)
    const parts = value.split(/(\{[^{}]*\})/)
    if (parts.length !== names.length * 2 + 1 ||
        parts.some((part, i) => i % 2 ? part !== names[(i - 1) / 2] : /[{}]/.test(part))) {
      throw new Error('请保留所有占位符及原来的顺序。')
    }
    const chunks = parts.filter((_, i) => i % 2 === 0)
    if (ts.isTemplateExpression(node)) {
      const escape = chunk => JSON.stringify(chunk).slice(1, -1)
        .replace(/</g, '\\u003c').replace(/`/g, '\\`').replace(/\$/g, '\\$')
      return '`' + chunks.map((chunk, i) => escape(chunk) + (segments[i] ?? '')).join('') + '`'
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
  return { start, end, text, encode }
}

const replyFunctions = {
  '行情回复': ['setupMessage', 'summary', 'profilePage', 'routeLine', 'formatEstimate', 'formatPlan',
    'marketTitle', 'marketHaggle', 'shortDetailDenial', 'query', 'handle', 'registerPersonalTrade'],
  '跑商权限': ['tradeDenial', 'instructions', 'listGrants', 'registerTradeAccess'],
  '跑商配置帮助': ['menu', 'tradeHelp'],
  '指令提示': ['formatTradeList'],
}

function scanTs(file, source) {
  const section = paths.get(file)
  if (!section) return []
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  if (sf.parseDiagnostics.length) throw new Error(file + ' 存在语法错误，不能提取文案。')
  const entries = []

  function collect(node, title) {
    if (!node) return
    const n = unwrap(node)
    if (ts.isArrayLiteralExpression(n)) {
      for (const element of n.elements) collect(element, title)
    } else if (ts.isSpreadElement(n)) collect(n.expression, title)
    else if (ts.isArrowFunction(n)) collect(n.body, title)
    else if (ts.isConditionalExpression(n)) {
      const variants = { groupOnly: ['授权群', '管理员'], short: ['极简群', '普通群'], firstUse: ['首次使用', '已有档案'] }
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
      const entry = template(n, sf)
      if (!entry || !/[\u3400-\u9fff].*[\u3400-\u9fff]/s.test(entry.text.replace(/\{[^{}]*\}/g, ''))) return
      // 单独占一行的可执行示例、分页命令前缀保留在源文件。
      if (/^(跑商[\u3400-\u9fff\d]+|我的(?:详细)?行情)(?:\s[^，。？！「」·]*)?$/.test(entry.text.trim())) return
      entries.push({ ...entry, section, title })
    }
  }

  function topicPages(array) {
    const kinds = { lines: '用法', note: '补充说明', shortNote: '极简群说明', formTip: '网页导入', formNote: '网页说明' }
    array.elements.forEach((topic, i) => {
      if (!ts.isObjectLiteralExpression(topic)) return
      const name = topic.properties.find(p => p.name?.getText(sf) === 'title')?.initializer
      if (!name || !string(name)) return
      // title 和 aliases 同时用于关键词检索，不是纯展示文字。
      for (const p of topic.properties) {
        if (!ts.isPropertyAssignment(p) || !Object.hasOwn(kinds, p.name.getText(sf))) continue
        collect(p.initializer, '第' + (i + 1) + '页 · ' + name.text + ' · ' + kinds[p.name.getText(sf)])
      }
    })
  }

  function visit(n, fn = '', title = '') {
    if (ts.isFunctionDeclaration(n)) {
      fn = n.name?.text
      title = scenarios[fn] || ''
    }
    if (ts.isIfStatement(n)) {
      const condition = n.expression.getText(sf)
      const match = /^(?:command|action) === ['"]([\u3400-\u9fff\d]+)['"]/.exec(condition)
      const context = match ? match[1] + ' · ' + title : condition === 'groupOnly' ? title + ' · 授权群' : title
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
      if (section === '档案码' && id === 'invalid' && ts.isArrowFunction(n.initializer)) {
        const body = n.initializer.body
        if (ts.isNewExpression(body)) collect(body.arguments?.[0], '档案码无效')
      }
      if (web && ['question', 'notes', 'errorMessage'].includes(id)) collect(n.initializer, title || '导入文件的提示')
      if (web && fn === 'importColumba' && id === 'summary') collect(n.initializer, title)
    }
    if (ts.isBinaryExpression(n)) {
      if (web && n.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isPropertyAccessExpression(n.left)
          && ['textContent', 'placeholder'].includes(n.left.name.text)) collect(n.right, title || '复制指令或档案码导入')
    }
    if (ts.isCallExpression(n)) {
      const call = n.expression.getText(sf)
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
