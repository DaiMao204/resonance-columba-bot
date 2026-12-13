'use strict'

// 一条文案只存一份。命令页引用相同的 id，切换页面时沿用同一份草稿。
const help = '跑商配置帮助'
const setup = '跑商配置'
const access = '跑商权限'
const admin = [access, '跑商授权', '跑商撤销', '跑商名单']
const wulinyuan = ['武林源状态', '武林源开启', '武林源关闭', '武林源自动']
const personal = ['我的行情', '我的详细行情']
const mixedCurrent = ['我的交子', '我的修武']
const mixedDetailed = ['我的详细交子', '我的详细修武']
const mixed = [...mixedCurrent, ...mixedDetailed]
const mixedCargo = ['我的交子明细', '我的修武明细']
const cargo = ['我的行情明细', ...mixedCargo]
const singleQueries = [...personal, '我的行情明细']
const mixedQueries = [...mixed, ...mixedCargo]
const queries = [...singleQueries, ...mixedQueries]
const current = ['当前行情', '我的行情']
const detailed = ['详细行情', '我的详细行情', '无海行情']
const lists = ['跑商商品', '跑商乘员']
const edits = ['跑商设置', '跑商共振', '跑商排除']
const saved = [...edits, '跑商导入']
const requiresFile = ['跑商档案', '跑商导出', ...queries]
const readsFile = [...requiresFile, ...lists, ...edits]
const profile = [...readsFile, '跑商导入', '跑商重置']
const all = [setup, help, ...profile]
const emptyArgs = { 2: '跑商设置', 3: '跑商共振', 4: '跑商排除' }

function group(names, scene, order = 10) {
  return (Array.isArray(names) ? names : [names]).map(name => ({ name, scene, order }))
}

function tradeGroups({ fn, guards = [], binding, caught, page, topic, section }) {
  const has = key => guards.includes(key)
  const starts = key => guards.some(test => test.startsWith(key))
  const command = name => starts("command==='" + name + "'")
  const action = name => starts("action==='" + name + "'")
  const errors = names => group(names, '参数有误', 40)
  const denied = names => group(names, '权限与异常', 90)

  // 改档指令不带参数时直接返回对应的帮助页。
  if (page) {
    const scene = '第' + page + '页 · ' + topic
    return [...group(help, scene, 10 + page), ...group(emptyArgs[page] || [], '不带参数时的帮助', 40)]
  }
  if (section === '档案码') return group('跑商导入', '档案码校验', 40)
  switch (fn) {
    case 'wulinyuanStatus': {
      // 查询可看到任意模式，切换指令只返回切换后的状态。
      const auto = has("status.mode==='auto'")
      const modes = name => ['武林源状态', name]
      if (binding === 'mode') {
        const name = auto ? '武林源自动' : has("status.mode==='open'") ? '武林源开启' : '武林源关闭'
        return group(modes(name), '开市状态', 15)
      }
      if (binding === 'state') {
        const names = has('!status.enabled') ? modes(auto ? '武林源自动' : '武林源关闭') : wulinyuan.filter(name => name !== '武林源关闭')
        return group(names, '开市状态', 20)
      }
      return group(wulinyuan, '开市状态', binding ? 30 : 10)
    }
    case 'registerWulinyuanControl': return denied(caught ? wulinyuan.slice(1) : wulinyuan)
    case 'menu': return group(help, '帮助目录', has('!editor') ? 11 : 10)
    case 'tradeGuide': return denied([setup, help])
    case 'tradeHelp':
      if (has('i===undefined')) return group(help, '找不到主题', 40)
      return group([help, ...edits], '帮助页标题与返回', 70)
    case 'setupMessage':
      if (has('target&&url')) return group(setup, '管理员代改', 20)
      return has('url') ? group(setup, '填写配置') : group(setup, '无配置页', 30)
    case 'missingProfileMessage':
      return group([...requiresFile, '跑商重置'], '未建档', 70)
    case 'handle':
      if (command(setup)) return caught ? group(setup, '读取档案失败', 40) : group(setup, '无配置页', 30)
      if (command('跑商导入')) {
        if (has("args==='确认'")) return group('跑商导入', '确认导入', 20)
        if (starts('!args')) return group('跑商导入', '导入说明', 40)
        return group('跑商导入', '导入预览')
      }
      if (command('跑商重置')) {
        if (has('!row')) return group('跑商重置', '未建档', 70)
        return group('跑商重置', '确认重置')
      }
      if (command('跑商导出')) return errors('跑商导出')
      if (command('跑商商品') || command('跑商乘员')) {
        return binding === 'notice' ? group(lists, '未建档', 70) : group(lists, '极简群提示', 40)
      }
      if (has('edits.includes(command)')) return group(edits, '保存设置')
      if (has('!row')) return group(requiresFile, '未建档', 70)
      if (starts('steam&&')) return denied(profile)
      if (has('!db')) return denied([setup, ...profile])
      if (caught) return group(readsFile, '读取档案失败', 70)
      return denied(all)
    case 'summary':
      return [...group('跑商档案', '档案摘要', binding ? 11 : 10), ...group(saved, '档案摘要', binding ? 31 : 30)]
    case 'profilePage': return group('跑商档案', '查看档案', binding === 'body' ? 20 : 21)
    case 'savedEstimate': return group(saved, '试算失败', 37)
    case 'formatEstimate':
    case 'routeLine': return group(saved, '保存后试算', fn === 'formatEstimate' && !binding ? 35 : 36)
    case 'query': {
      const names = starts("q.mixed?.name==='修武'") ? mixedQueries.filter(name => name.includes('修武'))
        : starts('q.from===wulinyuan') ? queries : [...saved, ...singleQueries]
      return group(names, '没有可用路线', 70)
    }
    case 'registerPersonalTrade':
    case 'tradeDenial': return denied(all)

    // 国服公共榜与个人榜共用行程，Steam 只共用普通路线的文本格式。
    case 'formatRoundTripLine':
      return group(has('short') ? current : [...current, ...detailed, 'steam行情'], '路线格式', 30)
    case 'formatMixedLine':
      return [...group(['交子', '修武', ...mixed], '路线明细', 20), ...group(['当前行情', '详细行情'], '跨币行情', 40)]
    case 'formatMixedPlan':
      if (has('!best')) return group(mixedQueries, '没有可用路线', 70)
      if (binding === 'priority') return group(mixed, '排序方式', 30)
      if (binding === 'mixedTitle') return group(mixedDetailed, '详细行情正文', 11)
      return group(mixedCurrent, '首选路线', has("mode==='short'") ? 11 : 10)
    case 'marketDetails': {
      if (has('mixedTitle')) return group(mixedDetailed, '详细行情正文')
      if (!binding) return group(detailed, '详细行情正文')
      // 公共行情的毕业档只会显示满声望、满共振和已启用的议价目标。
      const shared = has('prestige.has(20)') || has('levels.every(r=>r.full)') || has('!(!p.bargainPercent&&!p.raisePercent)')
      return group([...(shared ? detailed : ['我的详细行情']), ...mixedDetailed], '详细行情正文', 40)
    }
    case 'formatCargoPlan':
      if (has('!route')) return group(cargo, '没有可用路线', 65)
      return group(cargo, '装货明细', !binding ? 10 : binding === 'legText' ? 11 : 12)
    case 'legHaggle':
    case 'marketHaggle': {
      const ranking = [...current, ...detailed, ...saved, '交子', '修武', ...mixed]
      return group(fn === 'legHaggle' ? [...ranking, ...cargo] : ranking, '抬砍方式', 70)
    }
    case 'shortDetailDenial': return group(['详细行情', '我的详细行情', ...mixedDetailed, ...cargo], '极简群提示', 40)
    case 'formatPlan':
      if (binding === 'line') return group([...current, ...detailed], '跨币利润', 35)
      if (binding === 'prefix') {
        return group(has("audience==='personal'") ? personal : '无海行情', '行情标题前缀', 20)
      }
      return group(current, '行情首选')

    // 跑商权限可直接分发到授权、撤销和名单，查询和群列表只能从总入口进入。
    case 'instructions': return group(access, '权限用法', has('direct') ? 11 : 10)
    case 'listGrants': {
      const groupsOnly = has('!(group)') || has('!ids.length&&!group')
      return group(groupsOnly ? access : [access, '跑商名单'], '名单与翻页', has('ids.length>pageSize') ? 20 : 21)
    }
    case 'setGroupAccess':
      if (action('查询')) return group(access, '全群查询', 15)
      if (action('授权')) return group([access, '跑商授权'], '全群授权', 15)
      return group([access, '跑商撤销'], '全群撤销', has('!enabled') ? 16 : 15)
    case 'registerTradeAccess':
      if (action('查询')) return group(access, '查询结果', 20)
      if (action('授权')) return group([access, '跑商授权'], '授权结果')
      if (!caught && (!guards.length || has('blocked') || has('all') || has('!(individual)'))) {
        return group([access, '跑商撤销'], '撤销结果')
      }
      if (guards.some(test => test.includes("action==='名单'"))) return errors([access, '跑商名单'])
      if (action('群列表')) return group(access, '群列表', 40)
      if (starts('parts.length!==1') || has('uid===TRADE_OWNER_QQ')) return errors([access, '跑商授权', '跑商撤销'])
      if (has('!parts') || starts("action!=='群列表'")) return errors(admin)
      return denied(admin)

    case 'tokens': return errors([...edits, ...queries, ...lists])
    case 'station': return errors([...singleQueries, ...lists, '跑商排除', '跑商设置'])
    case 'numberIn': return errors([...queries, '跑商设置', '跑商共振'])
    case 'parseTradeQuery': return errors(has('mixed') ? mixedQueries : has('result.from') ? singleQueries : queries)
    case 'parseTradeEdit': return errors(edits)
    case 'roleName': return errors(['跑商设置', '跑商共振'])
    case 'editSetting': return errors(has('rolesOnly') ? '跑商共振' : '跑商设置')
    case 'relatedRoles': return group('跑商乘员', '乘员列表', 11)
    case 'formatTradeList':
      if (command('跑商乘员')) {
        return group('跑商乘员', guards.some(test => test.includes("words[0]==='议价'")) ? '议价乘员' : '乘员列表')
      }
      if (has('!words.length')) return group(lists, '选择交易站', 20)
      if (has('words.length!==1') || starts('command!==')) return errors(lists)
      return group('跑商商品', '商品列表', binding ? 12 : 10)
    default: return []
  }
}

module.exports = { tradeGroups }
