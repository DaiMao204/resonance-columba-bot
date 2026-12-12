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

const variables = {
  price: '利润', output_str: '详细行情', max_price_str: '首选路线', snapshotTime: '快照时间',
  goodsName: '商品', Item: '商品', item: '查询内容', craftGood: '原材料', craftGoodsPrice: '原材料价格',
  cityName: '城市', cityName2: '城市', sellCity: '卖出城市', time: '时间', time2: '时间',
  trend: '幅度', trend2: '幅度', trend_updown: '趋势', trend_updown2: '趋势', trendUpdown: '趋势',
  sellVariation: '卖价幅度', sellTrend_updown: '卖价趋势', buyPrice: '买价', buyVariation: '买价幅度',
  buyTrend_updown: '买价趋势', 'needNum.toString()': '所需数量', num: '已有数量', needVariation: '所需幅度',
  title: '标题', modeLabel: '优先级', xiuwuCommandName: '修武指令', wulinyuanCityName: '武林源',
  restock: '总用书数', 'pair.totalGeneralProfitIndex': '总利润', 'pair.jiaoziGeneralProfitIndex': '交子利润',
  'pair.tiemengGeneralProfitIndex': '铁盟币利润', 'pair.jiaoziRoute.restock': '去程用书数',
  'pair.tiemengRoute.restock': '回程用书数', 'formatWulinyuanPairBargainLabel(pair)': '议价方式',
  'pair.jiaoziRoute.bargainLabel': '去程议价', 'pair.returnBargainLabel': '回程议价',
  'jiaoziRoute.generalProfitIndex': '利润', 'jiaoziRoute.restock': '去程用书数', 'jiaoziRoute.fromCity': '起点',
}

function label(code, index) {
  if (Object.hasOwn(variables, code)) return variables[code]
  if (code.endsWith('.currencyName')) return '货币'
  if (code.endsWith('.baseCurrencyName')) return '基础货币'
  if (code.endsWith('.cityName')) return '城市'
  if (code.endsWith('_short_output_str')) return '首选路线'
  if (code.startsWith('goodsLines.')) return '商品列表'
  if (code.startsWith('lines.join(')) return '路线列表'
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
function message(root, target, source, section, title) {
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
  if (!/[\p{L}\p{N}]/u.test(strings.join(''))) return
  const start = parts[0].getStart(), end = parts.at(-1).end
  const text = strings.map((s, i) => s + (marks[i] || '')).join('')
  function encode(value) {
    if (value === text) return source.slice(start, end)
    const tokens = value.match(/\{[^{}\r\n]+\}/g) || []
    if (tokens.length !== marks.length || marks.some((m, i) => tokens[i] !== m)) {
      throw new Error(title + ' 的变量名称和顺序不能改。')
    }
    if (!marks.length) return JSON.stringify(value)
    const chunks = value.split(/\{[^{}\r\n]+\}/g)
    if (parts.length === 1 && ts.isTemplateExpression(parts[0])) {
      const escape = s => JSON.stringify(s).slice(1, -1).replace(/\x60|\$\{/g, '\\$&')
      return '`' + chunks.map((s, i) => escape(s) + (i < codes.length ? '${' + codes[i] + '}' : '')).join('') + '`'
    }
    const terms = [JSON.stringify(chunks[0])]
    for (const [i, code] of codes.entries()) {
      terms.push(code)
      if (chunks[i + 1]) terms.push(JSON.stringify(chunks[i + 1]))
    }
    return terms.join(' + ')
  }
  return { start, end, text, section, title, encode }
}

function scanMarket(file, source) {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
  const rows = []
  function add(node, section, title, target = '') {
    if (!node) return
    if (ts.isConditionalExpression(node)) {
      add(node.whenTrue, section, title)
      add(node.whenFalse, section, title)
    } else if (binary(node, ts.SyntaxKind.QuestionQuestionToken)) {
      add(node.right, section, title)
    } else {
      const row = message(node, target, source, section, title)
      if (row) rows.push(row)
    }
  }

  function walk(node, fn = '', command = '') {
    if (ts.isFunctionDeclaration(node)) fn = node.name?.text
    const call = method(node)
    if (call === 'action' && method(node.expression.expression) === 'command') {
      const name = node.expression.expression.arguments[0]
      if (name && ts.isStringLiteralLike(name)) command = name.text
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
      else if (fn === 'marketOutput') add(node.expression, '公共行情', '行情尚未就绪')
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
      else if (command && /^(?:items_str|short_items_str|item_str|item_list\[cityName\]|out_str|outputStr)$/.test(name)) {
        add(value, section, command + ' · ' + (name === 'short_items_str' ? '极简回复' : '查询结果'), name)
      } else if (fn === 'marketOutput' && name === 'notice') add(value, '公共行情', '使用缓存行情')
      else if (fn === 'getWulinyuanRouteOutput' && ['output', 'emptyText'].includes(name)) {
        add(value, '跨币行情', name === 'output' ? '武林源行情标题' : '武林源没有路线')
      } else if (fn === 'getXiuwuRouteOutput' && ['modeLabel', 'titlePrefix', 'shortTitle', 'emptyText'].includes(name)) {
        add(value, '跨币行情', '修武行情' + (name === 'emptyText' ? '没有路线' : '标题'))
      }
    }
    ts.forEachChild(node, child => walk(child, fn, command))
  }
  walk(tree)
  return rows.sort((a, b) => a.start - b.start)
}

module.exports = { scanMarket }
