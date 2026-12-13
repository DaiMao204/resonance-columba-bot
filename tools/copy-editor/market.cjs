const ts = require('typescript')

const crossCurrency = {
  getSpecialCurrencyOutputTitle: '交子行情标题',
  getSpecialCurrencyDetailCommandHint: '查看交子排行的指令',
  getXiuwuDetailCommandHint: '查看修武排行的指令',
  formatWulinyuanPairBargainLabel: '武林源往返议价方式',
  getSpecialCurrencyShortcutOutput: '切换交子行情优先级',
  getSpecialCurrencySellPriceLine: '武林源商品售价',
  getSpecialCurrencyBuyPriceLine: '武林源商品买价',
  getSpecialCurrencyCityPriceOutput: '查询武林源商品',
}

// 只给排行提示提供可恢复的示例变量。删掉整个示例后，仍能从所属函数确定原表达式。
const hintExpressions = new Map([
  ['getSpecialCurrencyDetailCommandHint', 'market.currencyName'],
  ['getXiuwuDetailCommandHint', 'xiuwuCommandName'],
])

const variables = {
  price: '利润', output_str: '详细行情', detail: '详细行情', max_price_str: '首选路线', snapshotTime: '快照时间',
  result: '行情正文', buySection: '商品购入', craftSection: '原材料购入', buyLines: '购入列表',
  craftLines: '原材料列表', sellLines: '出售列表', cityLines: '商品列表', profitText: '各地利润',
  shortBuy: '购入报价', firstSell: '首个售价', specialBuy: '购入列表',
  goodsName: '商品', Item: '商品', item: '查询内容', craftGood: '原材料', craftGoodsPrice: '原材料价格',
  cityName: '城市', cityName2: '城市', sellCity: '卖出城市', time: '时间', time2: '时间',
  trend: '幅度', trend2: '幅度', trend_updown: '趋势', trend_updown2: '趋势', trendUpdown: '趋势',
  sellVariation: '卖价幅度', sellTrend_updown: '卖价趋势', buyPrice: '买价', buyVariation: '买价幅度',
  buyTrend_updown: '买价趋势', 'needNum.toString()': '所需数量', num: '已有数量', needVariation: '所需幅度',
  title: '标题', modeLabel: '优先级', xiuwuCommandName: '修武指令', wulinyuanCityName: '武林源',
  shortTitle: '首选标题', topLine: '首选路线', first: '首选路线', detailHint: '排行提示',
  restock: '总用书数', 'pair.totalGeneralProfitIndex': '总利润', 'pair.jiaoziGeneralProfitIndex': '交子利润',
  'pair.tiemengGeneralProfitIndex': '铁盟币利润', 'pair.jiaoziRoute.restock': '去程用书数',
  'pair.tiemengRoute.restock': '回程用书数', 'formatWulinyuanPairBargainLabel(pair)': '议价方式',
  label: '商品或站名', 'graduateProfile.tradeLevel': '贸易等级', 'graduateProfile.maxLot': '仓容',
  'quote.variation': '幅度', 'alertPrice(quote.price, station)': '当前售价',
  'alertPrice(ItemMaxPrice[Item].price, ItemMaxPrice[Item].city)': '最高售价',
}

function label(code, index) {
  if (Object.hasOwn(variables, code)) return variables[code]
  if (code.endsWith('.currencyName')) return '货币'
  if (code.endsWith('.baseCurrencyName')) return '基础货币'
  if (code.endsWith('.cityName')) return '城市'
  if (code.endsWith('_short_output_str')) return '首选路线'
  if (code.startsWith('goodsLines.')) return '商品列表'
  if (code.startsWith('lines.join(') || code.startsWith('rankings.map(')) return '路线列表'
  if (code.startsWith('formatSpecialCurrencyPrice(')) return '价格'
  if (code.startsWith('ItemMaxPrice')) return code.includes('city') ? '最高价城市' : '最高售价'
  if (code.startsWith('ItemSendList')) return code.includes('city') ? '城市' : code.includes('trend') ? '原趋势' : '原幅度'
  if (code.startsWith('cityItemList')) return '商品'
  if (/^(GoodsData|responseData)\[/.test(code)) return code.includes('variation') ? '幅度' : '价格'
  if (code.startsWith('Math.round(')) return code.includes('responseData') ? '当前售价' : '利润'
  return '内容' + index
}

const binary = (node, op) => ts.isBinaryExpression(node) && node.operatorToken.kind === op
const method = node => ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text
const atAll = node => /^\(*h\(["']at["']/.test(node?.getText()) ? ' · @全体' : ''

function outputTitle(name, server) {
  if (name.startsWith('jiaozi_') || name.startsWith('mixed_') || name.startsWith('xiuwu_')) {
    const type = name.startsWith('xiuwu_') ? '修武' : '交子'
    const priority = name.includes('total') ? '总和优先' : name.includes('tiemeng') ? '铁盟币优先' :
      name.startsWith('jiaozi_') ? '仅交子' : '交子优先'
    return type + ' · ' + priority + (name.includes('short') ? '首选' : '排行') + '缺少数据'
  }
  const scene = { low: '无海行情', small: '当前行情', short: '极简行情' }[name.split('_')[0]]
  return server + ' · ' + (scene || '详细行情')
}

// 只拆消息本身的字符串拼接。变量、商品索引及计算式整体保留，绝不从输入中生成表达式。
function message(root, target, source, section, title, owner) {
  const hint = ts.isReturnStatement(root.parent) && hintExpressions.get(owner)
  const parts = []
  while (binary(root, ts.SyntaxKind.PlusToken)) {
    parts.unshift(root.right)
    root = root.left
  }
  if (root.getText() !== target && !/^\(*h\(/.test(root.getText())) parts.unshift(root)
  const strings = [''], codes = [], marks = []
  function variable(node) {
    codes.push(node.getText())
    marks.push('{' + label(node.getText(), codes.length) + '}')
    strings.push('')
  }
  for (const part of parts) {
    if (ts.isStringLiteralLike(part)) strings[strings.length - 1] += part.text
    else if (ts.isTemplateExpression(part)) {
      strings[strings.length - 1] += part.head.text
      for (const span of part.templateSpans) {
        variable(span.expression)
        strings[strings.length - 1] += span.literal.text
      }
    } else variable(part)
  }
  const optionalVariables = hint && (!codes.length || (codes.length === 1 && codes[0] === hint))
    ? ['{' + label(hint, 1) + '}'] : undefined
  // 完整模板也可以只留变量。纯函数转发、空串初始化与运算式都不是独立文案。
  const standalone = parts.some(part => ts.isTemplateExpression(part) || ts.isStringLiteralLike(part)) &&
    codes.length && !marks.some(mark => mark.startsWith('{内容'))
  if (!parts.length || (!optionalVariables && !/[\p{L}\p{N}]/u.test(strings.join('')) && !standalone)) return
  const start = parts[0].getStart(), end = parts.at(-1).end
  const text = strings.map((s, i) => s + (marks[i] || '')).join('')
  function encode(value) {
    if (value === text) return source.slice(start, end)
    const tokens = value.match(/\{[^{}\r\n]+\}/g) || []
    const chunks = value.split(/\{[^{}\r\n]+\}/g)
    if (optionalVariables) {
      if (tokens.length > 1 || (tokens.length && tokens[0] !== optionalVariables[0]) || chunks.some(s => /[{}]/.test(s))) {
        throw new Error(title + ' 只能使用一次可选变量 ' + optionalVariables[0] + '。')
      }
    } else if (tokens.length !== marks.length || marks.some((m, i) => tokens[i] !== m)) {
      throw new Error(title + ' 的变量名称和顺序不能改。')
    }
    if (!tokens.length) return JSON.stringify(value)
    const expressions = optionalVariables ? [hint] : codes
    if (parts.length === 1 && ts.isTemplateExpression(parts[0])) {
      const escape = s => JSON.stringify(s).slice(1, -1).replace(/\x60|\$\{/g, '\\$&')
      return '`' + chunks.map((s, i) => escape(s) + (i < expressions.length ? '${' + expressions[i] + '}' : '')).join('') + '`'
    }
    const terms = [JSON.stringify(chunks[0])]
    for (const [i, code] of expressions.entries()) {
      terms.push(code)
      if (chunks[i + 1]) terms.push(JSON.stringify(chunks[i + 1]))
    }
    return terms.join(' + ')
  }
  return { start, end, text, section, title, encode, optionalVariables }
}

// 根据程序分支区分同名模板。只看条件与变量，不依赖玩家看到的文字或源文件行号。
function branch(node) {
  let title
  for (let child = node; child.parent; child = child.parent) {
    const parent = child.parent
    if (ts.isFunctionDeclaration(parent)) break
    if (ts.isConditionalExpression(parent) && parent.condition.getText() === 'firstOnly') {
      title = child === parent.whenTrue ? 'shortTitle' : 'titlePrefix'
    }
    if (!ts.isIfStatement(parent)) continue
    const condition = parent.expression.getText()
    if (/^needVariation\s*>=/.test(condition)) return child === parent.thenStatement ? 'lowerPrice' : 'wait'
    if (/^needNum\s*<=/.test(condition) && child === parent.thenStatement) return 'ready'
    if (/^items_str\s*===?\s*["']{2}/.test(condition)) return 'city'
    if (/^!?isShortTeamRestricted\(/.test(condition)) return 'short'
  }
  return title
}

// 同一选择框里用触发条件区分版本，标题不随文案编辑变化。
function replyKind(node, { owner, target, variant, title }) {
  const guards = new Set()
  for (let child = node; child.parent; child = child.parent) {
    const parent = child.parent
    if (ts.isFunctionDeclaration(parent)) break
    if (ts.isCaseClause(parent)) return { big:'达到大行情', small:'达到小行情', downgrade:'大行情降级', end:'小行情结束' }[parent.expression.text]
    if (ts.isIfStatement(parent) && child === parent.thenStatement) guards.add(parent.expression.getText().replace(/\s/g,''))
    if (ts.isConditionalExpression(parent) && child === parent.whenTrue) guards.add(parent.condition.getText().replace(/\s/g,''))
  }
  const has = name => guards.has(name)
  const starts = prefix => [...guards].some(test => test.startsWith(prefix))
  if (owner === 'marketOutput') {
    if (title === '没有可用路线') return
    if (title === '使用缓存行情') return has('state.failed') ? '获取失败' : '上游过期'
    return has('state.failed') ? '获取失败' : '首次加载'
  }
  if (title.endsWith('数据源提醒')) {
    if (has('updataNum==0')) return '尝试更新'
    if (has('updataNum==5')) return '切换旧版'
    if (has('updataNum==11')) return '严重错误'
    return has('errorNum>0') ? '旧版可用' : '更新成功'
  }
  if (target === 'sendStr') {
    if (title.includes('@全体')) return '涨价'
    if (!starts('quote.variation>=')) return '跌破提醒线'
    if (!starts('quote.variation>ItemSendList')) return '降价'
    return has('ItemSendList[qqTeam][Item]["send"]==true') ? '涨价未达全体提醒条件' : '普通涨价'
  }
  if (title.endsWith('缺少数据')) return owner ? '数据源错误' : '首次加载'
  if (title.endsWith('抬砍方式')) {
    const binding = ts.findAncestor(node, n => ts.isVariableDeclaration(n) || binary(n, ts.SyntaxKind.EqualsToken))
    const name = (binding?.name || binding?.left)?.getText() || ''
    const mode = name.includes('NoReturn') ? '回程不抬砍' : '满抬砍'
    return name.startsWith('low_') && ts.isVariableDeclaration(binding) ? mode + '兜底' : mode
  }
  if (owner === 'getSpecialCurrencyOutputTitle' || owner === 'getSpecialCurrencyDetailCommandHint' ||
      owner === 'getXiuwuDetailCommandHint' || owner === 'getSpecialCurrencyShortcutOutput' || target === 'modeLabel') {
    const mode = has('mode==="mixed-total-first"') || has('mode==="0"') ? '总和优先'
      : has('mode==="mixed-tiemeng-first"') || has('mode==="2"') ? '铁盟币优先'
      : has('mode==="mixed-jiaozi-first"') || owner === 'getXiuwuDetailCommandHint' ||
        owner === 'getSpecialCurrencyShortcutOutput' || target === 'modeLabel' ? '交子优先' : '铁盟币优先'
    return variant === 'shortTitle' ? '首选 · ' + mode : mode
  }
  if (title === '武林源没有路线') return starts('!goodsData') ? '暂无数据' : '无可用路线'
  if (title === '查询武林源商品') return starts('!goodsLines') || has('goodsLines.length===0') ? '暂无数据' : '商品列表'
  if (title === '修武行情标题') return target === 'shortTitle' ? '首选' : '排行'
  if (variant === 'short') {
    if (has('xiuwuMarketOutput')) return '修武'
    if (has('wulinyuanMarketOutput')) return '交子'
  }
  if (title.startsWith('数据更新')) return has('isAdminSession(session)') ? '正在更新' : '无权限'
  if (title.endsWith('查询提示')) {
    if (has('updataNum>5')) return '数据源错误'
    if (has('item==""')) return '未输入商品'
  }
  if (target === 'out_str') {
    const standard = has('big') ? '大行情' : has('small') ? '小行情' : ''
    const low = starts('low_min>=lowBigPrice') ? '无海大行情' : starts('low_min>=lowSmallPrice') ? '无海小行情' : ''
    return [standard,low].filter(Boolean).join('和') || '没有行情'
  }
  if (target === 'outputStr') return { ready:'可直接完成', lowerPrice:'需要更低买价', wait:'等待涨价' }[variant]
  if (target === 'items_str') return variant !== 'city' ? '商品正文' : has('nameFlag') ? '城市正文' : '未找到'
  if (target === 'short_items_str') return variant === 'city' ? '不支持城市查询' : '商品正文'
  if (target === 'item_str') return '按售价显示'
  if (target === 'craftLines') return starts('craftGoodin') ? '材料报价' : '缺少材料报价'
  if (target === 'item_list[cityName]') {
    if (starts('!(cityNamein')) return '制造物售价'
    if (starts('base_price_list.length>')) return '多种制造成本'
    if (has('buyCity.length!=0')) return '按利润显示'
    return '单种制造成本'
  }
  return { buyLines:'单站买价', buySection:'购入格式', craftSection:'原材料格式', shortBuy:'武林源购入', cityLines:'单件商品' }[target]
}

function scanMarket(file, source) {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
  const rows = []
  function add(node, section, title, target = '') {
    if (!node) return
    if (ts.isConditionalExpression(node)) {
      add(node.whenTrue, section, title, target)
      add(node.whenFalse, section, title, target)
    } else if (binary(node, ts.SyntaxKind.QuestionQuestionToken)) {
      add(node.right, section, title, target)
    } else {
      const owner = ts.findAncestor(node, ts.isFunctionDeclaration)?.name?.text
      const row = message(node, target, source, section, title, owner)
      if (row) {
        const variant = branch(node)
        const kind = replyKind(node, { owner, target, variant, title })
        rows.push({ ...row, owner, target, variant, kind, baseTitle:title, title:kind ? title + ' · ' + kind : title })
      }
    }
  }

  function walk(node, fn = '', command = '') {
    if (ts.isFunctionDeclaration(node)) fn = node.name?.text
    const call = method(node)
    if (call === 'action' && method(node.expression.expression) === 'command') {
      const name = node.expression.expression.arguments[0]
      if (name && ts.isStringLiteralLike(name)) command = name.text
      if (fn === 'registerSpecialCurrencyCommands' && name && ts.isTemplateExpression(name)) {
        const suffix = name.templateSpans.at(-1).literal.text
        if (suffix === '调试' || suffix === '测试') command = '交子' + suffix
      }
    }
    if (fn === 'apply' && !command && ts.isIfStatement(node)) {
      command = node.expression.getText().match(/session\.content\.includes\(['"](时价|买价|详价|点石成金成就计算)['"]\)/)?.[1] || ''
    }
    const section = command.includes('成就') ? '成就计算' : ['时价', '买价', '详价'].includes(command) ? '商品查询' : '公共行情'
    const server = fn === 'refreshSteamMarket' ? 'Steam' : '官服'
    if (call === 'description') {
      const key = ts.findAncestor(node, ts.isPropertyAssignment)?.name.getText()
      add(node.arguments[0], '插件设置', key ? '配置说明 · ' + key : '配置说明')
    } else if (call === 'broadcast') {
      const title = fn === 'send_message' ? '当前行情通报' : fn === 'send_low_message' ? '无海行情通报' : server + '数据源提醒'
      add(node.arguments[1], '行情通报', title + atAll(node.arguments[1]))
    } else if (call === 'sendMessage') {
      add(node.arguments[1], '行情通报', '商品买价提醒' + atAll(node.arguments[1]))
    } else if (call === 'send' && node.expression.expression.getText() === 'session') {
      add(node.arguments[0], section, (command || '行情查询') + ' · 聊天回复')
    } else if (call === 'push' && fn === 'getWulinyuanRouteOutput') {
      add(node.arguments[0], '跨币行情', '武林源路线明细')
    }

    // 仅在已知输出位置取文案，避开指令注册、筛选条件、调试分段和极简行情的 replace 标记。
    if (ts.isReturnStatement(node)) {
      if (command) add(node.expression, section, command + ' · 查询提示')
      else if (fn === 'marketOutput') add(node.expression, '公共行情', ts.isTemplateExpression(node.expression) ? '使用缓存行情' : '行情尚未就绪')
      else if (Object.hasOwn(crossCurrency, fn)) add(node.expression, '跨币行情', crossCurrency[fn])
    }
    if (fn === 'marketOutput' && binary(node, ts.SyntaxKind.BarBarToken)) add(node.right, '公共行情', '没有可用路线')
    if (ts.isVariableDeclaration(node) || binary(node, ts.SyntaxKind.EqualsToken) || ts.isPropertyAssignment(node)) {
      const name = (node.name || node.left).getText()
      const value = node.initializer || node.right
      if (/^(?:\w+_)?output_str(?:_steam)?$/.test(name)) {
        const cross = /^(jiaozi|mixed|xiuwu)/.test(name)
        add(value, cross ? '跨币行情' : '公共行情', outputTitle(name, server), name)
      } else if (name === 'sendStr') add(value, '行情通报', '商品售价变动' + atAll(value), name)
      else if (command && /^(?:items_str|short_items_str|item_str|item_list\[cityName\]|out_str|outputStr|buySection|craftSection|buyLines|craftLines|cityLines|shortBuy)$/.test(name)) {
        add(value, section, command + ' · ' + (name === 'short_items_str' || name === 'shortBuy' ? '极简回复' : '查询结果'), name)
      } else if (fn === 'marketOutput' && name === 'notice') add(value, '公共行情', '使用缓存行情')
      else if (fn === 'get_generalProfitIndex' && node.name?.text === 'Bargain') {
        const target = ts.findAncestor(node, n => ts.isVariableDeclaration(n) || binary(n, ts.SyntaxKind.EqualsToken))
        const low = (target?.name || target?.left)?.getText().startsWith('low_')
          add(value, '公共行情', low ? 'Steam · 无海抬砍方式' : 'Steam · 抬砍方式')
      } else if (fn === 'getWulinyuanRouteOutput') {
        const titles = { output: '武林源行情标题', shortOutput: '武林源首选格式', restrictedOutput: '武林源极简首选格式', emptyText: '武林源没有路线' }
        if (Object.hasOwn(titles, name)) add(value, '跨币行情', titles[name], name)
      } else if (fn === 'getXiuwuRouteOutput' && ['modeLabel', 'titlePrefix', 'shortTitle', 'emptyText'].includes(name)) {
        add(value, '跨币行情', '修武行情' + (name === 'emptyText' ? '没有路线' : '标题'), name)
      }
    }
    ts.forEachChild(node, child => walk(child, fn, command))
  }
  walk(tree)
  return rows.sort((a, b) => a.start - b.start)
}

module.exports = { scanMarket }
