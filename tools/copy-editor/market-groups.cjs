// 一条回复可以出现在多个指令下，每处都编辑同一个来源。
const groups = (names, scene, order = 10) => [names].flat().map(name => ({ name, scene, order }))
const aliases = { 當前行情: '当前行情', 詳細行情: '详细行情', 無海行情: '无海行情', 有行情嗎: '有行情吗', 交子测试: '交子调试' }

// 这些指令直接调用 marketOutput，或在保存档案后试算行情。
const cachedCommands = [
  '当前行情', '详细行情', '无海行情', 'steam行情', '有行情吗', '交子', '修武',
  '时价', '买价', '详价', '点石成金成就计算', '无往不利成就',
  '我的行情', '我的详细行情', '我的交子', '我的详细交子', '我的修武', '我的详细修武',
  '我的行情明细', '我的交子明细', '我的修武明细',
  '跑商设置', '跑商共振', '跑商排除', '跑商导入',
]

function crossCurrency({ owner, baseTitle: title, target, variant, kind }) {
  if (owner === 'getSpecialCurrencySellPriceLine') return groups(['时价', '详价'], '武林源', 40)
  if (owner === 'getSpecialCurrencyBuyPriceLine' || owner === 'getSpecialCurrencyCityPriceOutput') {
    return groups(['时价', '买价', '详价'], '武林源', kind === '商品列表' ? 38 : kind === '暂无数据' ? 39 : 40)
  }
  if (owner === 'getSpecialCurrencyShortcutOutput') return groups('交子', '首选路线')

  const xiuwu = title.startsWith('修武') || owner === 'getXiuwuDetailCommandHint'
  const shared = title.startsWith('武林源') && title !== '武林源没有路线'
  const names = shared ? ['交子', '修武'] : [xiuwu ? '修武' : '交子']
  const first = target === 'shortOutput' || target === 'restrictedOutput'
  const short = target.includes('_short_') || first || target === 'shortTitle' ||
    variant === 'shortTitle' || owner === 'getSpecialCurrencyDetailCommandHint' || owner === 'getXiuwuDetailCommandHint'
  const detail = (!short && target.endsWith('_output_str')) || target === 'output' ||
    target === 'titlePrefix' || variant === 'titlePrefix'
  const missing = title.endsWith('缺少数据') || title.endsWith('没有路线')
  const whole = target === 'output' || first
  const result = groups(names, missing ? '无数据与缓存' : short ? '首选路线' : '路线明细', (missing ? 70 : short ? 10 : 20) - Number(whole))
  // 「当前行情 交子」读取交子首选。「详细行情」可分别附加交子或修武。
  const scene = shared ? '跨币行情' : names[0]
  if (!detail && !xiuwu) result.push(...groups('当前行情', scene, whole ? 39 : 40))
  if (!short) result.push(...groups('详细行情', scene, whole ? 39 : 40))
  return result
}

function marketGroups(row) {
  const { section, baseTitle: title, owner, variant, target } = row
  if (section === '插件设置') return groups('插件设置', '配置说明')
  if (section === '行情通报') {
    if (title.startsWith('商品')) return groups('商品通报', title.startsWith('商品买价') ? '买价提醒' : '售价变动')
    if (title.endsWith('数据源提醒')) return groups('数据源提醒', title.startsWith('Steam') ? 'Steam' : '官服')
    return groups('行情通报', title.startsWith('无海') ? '无海行情' : '当前行情')
  }
  if (owner === 'marketOutput') return groups(cachedCommands, '无数据与缓存', 70)
  if (section === '跨币行情') return crossCurrency(row)

  const [key, kind] = title.split(' · ')
  if (key === '官服') return groups(kind === '极简行情' ? '当前行情' : kind, '无数据与缓存', 70)
  if (key === 'Steam') {
    if (kind.startsWith('无海')) return groups('无海行情', 'Steam', kind === '无海行情' ? 39 : 40)
    const names = kind === '当前行情' ? ['当前行情'] : ['详细行情', 'steam行情']
    if (kind === '抬砍方式') names.push('当前行情')
    return groups(names, 'Steam', kind === '抬砍方式' ? 40 : 39)
  }

  const name = aliases[key] ?? key
  if (variant === 'short' || target === 'short_items_str' || target === 'shortBuy') {
    return groups(name, '极简群', target === 'short_items_str' && variant !== 'city' ? 39 : 40)
  }
  if (variant === 'city') return groups(name, '城市查询', target === 'items_str' ? 19 : 20)
  if (variant === 'ready') return groups(name, '可直接完成', 20)
  if (variant === 'lowerPrice') return groups(name, '需要更低买价', 30)
  if (variant === 'wait') return groups(name, '等待涨价', 40)
  if (kind === '查询提示' || (kind === '聊天回复' && name !== '数据更新')) return groups(name, '使用提示', 50)
  if (key === '有行情嗎') return groups(name, '繁体指令', 20)
  return groups(name, '查询结果', target === 'items_str' ? 9 : 10)
}

module.exports = { marketGroups }
