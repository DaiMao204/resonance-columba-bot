import { toSimplified } from './chinese'

// 页码固定，目录、关键词检索和空参数提示共用同一份示例。
const topics = [
  {
    title: '新手建档',
    aliases: ['新手', '入门', '建档', '配置', '网页', '表单', '跑商配置'],
    lines: [
      (groupOnly: boolean) => groupOnly
        ? '把 600 换成你的货仓容量，直接在本群发这条就能试算。'
        : '把 600 换成你的货仓容量，发这条就能试算。',
      '跑商设置 仓600',
      '发「跑商配置」看怎么填。以后发「我的行情」查路线，发「跑商档案」看存好的设置。',
    ],
    formTip: (groupOnly: boolean) => groupOnly
      ? '可以不填表。网页生成的档案码发到群里，群友就能看到你的设置。要导入就把整条指令发到本群，核对后 5 分钟内回「跑商导入 确认」。'
      : '填完表，把生成的整条指令私聊发给我。预览没问题，5 分钟内在原聊天里回「跑商导入 确认」。',
    note: '只填仓的话，默认声望 10、往返最多 3 书、抬砍各 20%，乘员按零共振算，商品用公共设置。',
  },
  {
    title: '货仓、声望与议价',
    aliases: ['基础', '设置', '仓', '仓容', '货仓', '货舱', '声望', '城市声望', '议价', '抬价', '砍价', '疲劳', '书', '进货书', '跑商设置'],
    lines: [
      '跑商设置 仓600 全城10 7港20 3书',
      '全城10 会清掉之前单独填的声望。把 7港20 写在后面，七号自由港就按 20 级算。附属站的声望跟主城走。',
      '跑商设置 砍15 抬20 砍疲劳10 抬疲劳20',
      '砍15 就是砍价 15%。不抬不砍就发「跑商设置 议价0」。',
    ],
    note: '仓容 1～9999，声望 1～20，往返用书上限 0～10。只改仓容就发「跑商设置 仓850」。',
  },
  {
    title: '乘员共振',
    aliases: ['乘员', '角色', '共振', '满共振', '零共振', '跑商乘员', '跑商共振'],
    lines: [
      '先查哪些乘员能给七号自由港加成。共振填 0～5 级，没抽到的填 0。',
      '跑商乘员 7港',
      '跑商共振 朱利安3 露比0',
      '大部分都满了，就把没满的写在满共振后面。',
      '跑商共振 满共振 无露比 朱利安3',
      '满共振、零共振都会清掉之前单独填的等级。',
    ],
    note: '名单里也会列出还没生效的技能。',
    shortNote: (groupOnly: boolean) => groupOnly ? '在本群就能查名单。' : '极简群查名单，请私聊我。',
  },
  {
    title: '商品解锁',
    aliases: ['商品', '解锁', '开锁', '锁定', '编号', '补录', '追问', '跑商商品', '跑商解锁', '跑商1', '跑商2', '跑商3'],
    lines: [
      '先查本站的商品编号。下面这组数字表示前两件已开，第 3 件没开，编号之间留空格。',
      '跑商商品 7港',
      '跑商解锁 7港 1 2 -3',
      '只想撤销第 3 件的设置，发「跑商解锁 7港 3默认」。',
      '我问你商品开没开时，5 分钟内在原聊天里回。已开回「跑商1」，没开回「跑商2」，跳过回「跑商3」。',
    ],
    note: '各站分开记。发「跑商解锁 全商品解锁」或「跑商解锁 默认商品」会清掉各站单独填的解锁记录。',
    shortNote: (groupOnly: boolean) => groupOnly ? '在本群就能查编号。' : '极简群查编号，请私聊我。',
  },
  {
    title: '投资与实测货量',
    aliases: ['投资', '实测', '货量', '实测货量', '投资货量', '进货量', '加购', '加成', '红茶', '活动', '跑商投资', '跑商货量'],
    lines: [
      '跑商设置 加购10% 红茶开',
      '跑商投资 修格里 发动机3',
      '全局加购填 0～60%，投资填 0～20 级。投资暂按每级加 5%，和其他加购相加估算。',
      '跑商货量 修格里 红茶120',
      '没买货、没用书时，一批能买多少就填多少。填了就按这个数算，不再叠加加购。发「跑商货量 修格里 红茶默认」恢复估算。',
    ],
    note: '撤销投资设置发「跑商投资 修格里 发动机默认」。关掉红茶战争发「跑商设置 红茶关」。',
  },
  {
    title: '查行情与排除城市',
    aliases: ['查询', '路线', '行情', '详细行情', '排除', '城市', '排除城市', '行情排除', '起点', '我的行情', '我的详细行情', '跑商排除'],
    lines: [
      '发「我的行情」看推荐路线，想看每样买多少、还能跑哪条，发「我的详细行情」。',
      '我的行情 7港 0书',
      '这次从七号自由港出发，不用书，不改档案。想一直避开海角城和汇流塔，就发下面第一条。',
      '跑商排除 海角 汇流塔',
      '跑商排除 恢复海角',
      '第二条只把海角城加回来。想全部恢复就发「跑商排除 清空」。',
    ],
    note: '去回程都得有货能赚钱。查不到路线，先看看哪些站被排除了、哪些货还没开。',
  },
  {
    title: '档案、导入与重置',
    aliases: ['档案', '档案码', '配置码', '导入', '导出', '导入导出', '重置', '删除', 'maa', 'maaresonance', '跑商档案', '跑商导入', '跑商导出', '跑商重置'],
    lines: [
      (groupOnly: boolean) => groupOnly
        ? '发「跑商档案」看设置。档案码发到群里，群友能看到你的配置。备份先发「跑商导出」，愿意公开再发「跑商导出 确认」。'
        : '发「跑商档案」看设置。建议私聊发「跑商导出」备份，拿到码的人都能看到你的设置。',
      (groupOnly: boolean) => groupOnly
        ? '在本群发「跑商导入」开头的整条指令，核对后回「跑商导入 确认」覆盖旧档案。'
        : '把「跑商导入」开头的整条指令发给我。预览没问题，再发「跑商导入 确认」覆盖旧档案。',
      '想删档案，先发「跑商重置」，再发「跑商重置 确认」。',
      '导入和重置都要在 5 分钟内确认，记得在原聊天里发。',
    ],
    note: '别把 MaaResonance 的账号 JSON 发到群里。',
    formNote: '表单能在本机读取 MaaResonance 的账号 JSON，别把原文件发到群里。',
  },
]

function menu(short: boolean, editor: string | undefined, groupOnly: boolean) {
  const entries = topics.map((topic, i) => (i + 1) + ' ' + topic.title)
  const form = editor === '' ? '' : groupOnly
    ? '可跳过填表。发「跑商配置」拿链接，档案码发到群里后群友能看到你的配置。'
    : '想填表就发「跑商配置」。'
  return [
    '跑商帮助 · 官服双城',
    (groupOnly ? '在本群' : '') + '发「跑商设置 仓600」建档。' + form + (short ? '' : '以后发「我的行情」查路线。'),
    ...(editor && !short ? [editor] : []),
    short ? '1 新手　2 设置　3 共振　4 解锁\n5 投资货量　6 行情排除　7 档案' : entries.join('\n'),
    short ? '发「跑商帮助 4」看商品解锁示例。' : '按编号或主题查用法，比如「跑商帮助 4」「跑商帮助 解锁」。',
  ].join('\n')
}

// 项目简繁表也会改写「档案」的「案」，关键词和输入需统一转换。
const pages = new Map<string, number>()
topics.forEach((topic, i) => {
  for (const name of [String(i + 1), topic.title, ...topic.aliases]) pages.set(toSimplified(name), i)
})

export function tradeHelp(args = '', short = false, editor?: string, groupOnly = false): string {
  const name = toSimplified(args.trim().slice(0, 80).normalize('NFKC').split(/\s+/, 1)[0]).toLowerCase()
  if (['', '0', '目录', '首页', '帮助', '跑商帮助', 'help'].includes(name)) return menu(short, editor, groupOnly)
  const i = pages.get(name)
  if (i === undefined) return '没找到这个主题，试试下面的编号。\n' + menu(short, editor, groupOnly)
  const topic = topics[i]
  const note = short ? topic.shortNote?.(groupOnly) : (editor && topic.formNote) || topic.note
  return [
    '跑商帮助 ' + (i + 1) + ' · ' + topic.title,
    ...(editor && (topic.formTip || topic.formNote) ? [editor] : []),
    ...topic.lines.map(line => typeof line === 'function' ? line(groupOnly) : line),
    ...(editor && topic.formTip ? [topic.formTip(groupOnly)] : []),
    ...(note ? [note] : []),
    '发「跑商帮助」返回目录。',
  ].join('\n')
}

export function tradeHelpFor(command: string, short = false, groupOnly = false): string {
  return tradeHelp(command, short, undefined, groupOnly)
}
