'use strict'

const $ = id => document.getElementById(id)
const text = $('content')
const samples = {
  起点:'七号自由港', 城市:'七号自由港', 商品:'桦石发财树', 主城:'修格里城', 交易站和商品:'修格里城 / 红茶',
  仓容:600, 用书上限:6, 默认声望:0, 城市声望:'七号自由港20', 商品数:2, 乘员数:3, 加购比例:10, 投资项数:4,
  实测项数:1, 排除站数:2, 砍价目标:20, 砍价次数:2, 抬价目标:20, 抬价次数:3, 贸易等级:60, 疲劳:94, 综合指数:915,
  利润:'17.67万', 路线:'修格里城 ↔ 七号自由港　3+0书', 行情结果:'修格里城 ↔ 七号自由港', 档案摘要:'600仓 · 往返最多6书',
  表单说明:'发「跑商配置」填表。', 帮助目录:'跑商配置帮助', 编号:3, 主题:'调整乘员共振', 群号:'示例群',
  页码:1, 总页数:3, 下一页:2, 翻页指令:'跑商名单 2', 操作:'查询', 群和玩家:'示例群 · 玩家甲', 玩家QQ:'玩家甲',
  交易站列表:'修格里城、七号自由港', 指令:'跑商解锁', 解锁状态:'已开', 投资等级:3, 实测货量:120, 字段:'声望',
  最小值:1, 最大值:20, 示例:'7港 7 8 -9', 数值提示:'和数值', 货币:'交子', 基础货币:'铁盟币', 修武指令:'修武',
  去程议价:'去程议价', 回程议价:'回程不议价', 总用书数:3, 去程用书数:2, 回程用书数:1, 武林源:'武林源',
  总利润:6000, 交子利润:3000, 铁盟币利润:3000, 议价方式:'双程议价', 标题:'当前行情', 优先级:'利润优先',
  首选路线:'修格里城 ↔ 七号自由港', 详细行情:'去程 红茶×240', 幅度:104, 趋势:'↗', 时间:'14:20', 价格:985,
  商品列表:'红茶、发动机', 快照时间:'14:20', 原幅度:108, 原趋势:'↘', 当前售价:1250, 最高价城市:'曼德矿场',
  最高售价:1390, 原材料:'红茶', 原材料价格:580, 查询内容:'红茶', 买价幅度:92, 买价趋势:'↘', 买价:600,
  卖出城市:'海角城', 卖价幅度:112, 卖价趋势:'↗', 所需数量:200, 已有数量:180, 所需幅度:95, 参考量:120,
  主城数:6, 可去站数:12, 缺失项数:2, 字符数:78,
  排除站点:'曼德矿场、海角城', 群内提示:'在本群', 名单名称:'本群授权名单', 覆盖提示:'会替换你之前的档案。\n',
  路线列表:'1. 修格里城 ↔ 七号自由港\n2. 七号自由港 ↔ 海角城',
  议价设置:'贸易60级 目标砍20%抬20%', 声望设置:'声望10', 共振设置:'零共振',
  目标QQ:'123456789', 代改前缀:'@123456789 ', 代改对象:'QQ 123456789 · ',
}
const session = location.hash.slice(1)
const drafts = new Map()
let data, current, active, busy = false, undoing = false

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
function refreshStatus(message) {
  const n = drafts.size
  const issue = data.entries.find(r => drafts.has(r.id) && problem(r, getText(r)))
  $('status').textContent = message || (n ? (issue ? '有文案需要检查' : n + ' 条待保存') : '与本地一致')
  $('locate').hidden = !issue || issue === current
  $('locate').onclick = () => {
    $('search').value = ''
    $('section').value = ''
    $('changed').checked = true
    showList(issue.id)
    text.focus()
  }
  $('save').disabled = busy || !n || !!issue
  $('save').textContent = n ? '保存到本地 (' + n + ')' : '保存到本地'
  $('undo').disabled = busy || !!n || !data.previous
  $('undo').title = n ? '请先保存或还原当前草稿' : '恢复上次保存前的文件'
  $('revert').disabled = busy || !current || !drafts.has(current.id)
}
function renderPreview() {
  const value = getText(current)
  $('length').textContent = Array.from(value).length + ' 字符'
  const bubble = $('bubble')
  bubble.replaceChildren()
  let cursor = 0
  for (const match of value.matchAll(/\{([^{}\r\n]+)\}/g)) {
    const name = match[1], sample = Object.hasOwn(samples,name) ? samples[name] : match[0]
    bubble.append(value.slice(cursor,match.index), node('mark',sample))
    cursor = match.index + match[0].length
  }
  bubble.append(value.slice(cursor))
  const issue = problem(current, value)
  $('issue').textContent = issue
  $('issue').hidden = !issue
  text.setAttribute('aria-invalid', String(!!issue))
  for (const chip of $('locks').querySelectorAll('button')) chip.classList.toggle('missing',!value.includes(chip.textContent))
  refreshStatus()
}
function select(row) {
  current = row
  $('empty').hidden = !!row
  $('detail').hidden = !row
  active?.classList.remove('selected')
  active?.removeAttribute('aria-current')
  if (!row) return
  active = document.getElementById('item-' + row.id)
  active?.classList.add('selected')
  active?.setAttribute('aria-current','true')
  $('group').textContent = row.section
  $('title').textContent = row.title
  $('file').textContent = row.file + ' · 第 ' + row.line + ' 行'
  $('before').textContent = row.text
  text.value = getText(row)
  const web = row.section === '配置网页', config = row.section === '插件设置'
  $('detail').classList.toggle('nonchat',web || config)
  $('type').textContent = web ? '网页文字预览' : config ? '配置说明预览' : 'QQ 消息预览'
  $('sample').textContent = row.text.includes('{') ? '示例数据 · 当前片段' : '当前片段'
  $('speaker').textContent = web ? '列车长跑商档案' : config ? 'Koishi 插件设置' : '科伦巴商会'
  $('scope').textContent = web ? '保存时同步生成本地配置页，不会更新线上网站。' : '保存只改本地源文件。构建并更新插件后，机器人才能用上新文案。'
  const question = row.title === '保存档案后试算' ? '跑商设置 仓600' :
    /我的详细行情/.test(row.title) ? '我的详细行情' : /我的行情|个人行情/.test(row.title) ? '我的行情' :
    /首次建档/.test(row.title) ? '跑商配置' : row.section === '跑商配置帮助' ? '跑商配置帮助' :
    /群授权名单/.test(row.title) ? '跑商名单' : ''
  $('incoming').textContent = question
  $('incoming').hidden = !question || web || config
  const locks = $('locks')
  locks.replaceChildren()
  if (row.locks.length) {
    locks.append(node('small','保留以下内容和顺序'))
    for (const token of new Set(row.locks)) {
      const chip = node('button',token)
      chip.title = '定位这段文字，缺失时插回光标处'
      chip.onclick = () => {
        const offset = text.value.indexOf(token)
        text.focus()
        if (offset >= 0) text.setSelectionRange(offset,offset+token.length)
        else {
          text.setRangeText(token,text.selectionStart,text.selectionEnd,'end')
          text.dispatchEvent(new Event('input'))
        }
      }
      locks.append(chip)
    }
  }
  renderPreview()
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
function showList(preferred = current?.id) {
  const words = $('search').value.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const compact = words.join('')
  const filter = $('section').value
  const visible = data.entries.filter(row => (!filter || row.section === filter) &&
    (!$('changed').checked || drafts.has(row.id)) &&
    (words.every(w => [row.section,row.title,row.text,getText(row)].join(' ').toLowerCase().includes(w)) ||
      (compact.length >= 5 && (pastedReply(compact, row.text) || (drafts.has(row.id) && pastedReply(compact, getText(row)))))))
  const items = document.createDocumentFragment()
  for (const row of visible) {
    const b = node('button',null,'entry')
    b.id = 'item-' + row.id
    b.classList.toggle('edited',drafts.has(row.id))
    const label = node('small')
    label.append(node('span',row.section+' / '+row.title))
    b.append(label,node('strong',getText(row)))
    b.title = row.title + ' · ' + row.file + ' (' + row.line + ')'
    b.onclick = () => select(row)
    items.append(b)
  }
  $('list').replaceChildren(items)
  $('total').textContent = visible.length + ' 条文案'
  select(visible.find(row => row.id === preferred) || visible[0])
  if (!current) refreshStatus()
  if (active?.isConnected) {
    const list = $('list')
    const top = active.getBoundingClientRect().top - list.getBoundingClientRect().top
    if (top < 0 || top + active.offsetHeight > list.clientHeight) list.scrollTop += top
  }
}
function init(fresh, message) {
  data = fresh
  drafts.clear()
  const counts = new Map()
  for (const row of data.entries) counts.set(row.section,(counts.get(row.section) || 0)+1)
  const section = $('section'), previous = section.value
  section.replaceChildren(new Option('所有模块 · '+data.entries.length,''))
  for (const [key,n] of counts) section.add(new Option(key+' · '+n,key))
  section.value = previous
  $('changed').checked = false
  if (message) $('search').value = ''
  const first = data.entries.find(row => row.title === '保存档案后试算' && row.locks.includes('{路线}'))
  showList(current?.id ?? first?.id)
  refreshStatus(message)
}
text.addEventListener('input', () => {
  if (busy || !current) return
  if (text.value.trim() === current.text) drafts.delete(current.id)
  else drafts.set(current.id,text.value)
  if (active) {
    active.classList.toggle('edited',drafts.has(current.id))
    active.querySelector('strong').textContent = text.value || '（空）'
  }
  showError()
  renderPreview()
})
$('revert').onclick = () => {
  drafts.delete(current.id)
  showList()
  refreshStatus()
}
for (const key of ['search','section','changed']) $(key).oninput = () => { if(data) showList() }

function review(undo) {
  undoing = undo
  $('prompt').textContent = undo ? '撤销上次保存？' : '确认修改 · ' + drafts.size + ' 条'
  $('accept').textContent = undo ? '确认撤销' : '确认保存'
  $('note').textContent = undo ? '只恢复上次改过的文件。' : '将备份这次改动前的文件，替换上一份备份。'
  $('diff').replaceChildren()
  if (undo) $('diff').textContent = '如果文件有其他改动，会停止撤销以免覆盖。'
  else for (const row of data.entries.filter(r=>drafts.has(r.id))) {
    const article = node('article')
    article.append(node('small',row.section + ' / ' + row.title),node('p',row.text,'old'),node('p',getText(row).trim(),'new'))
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
  text.disabled = true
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
  } finally { text.disabled=false }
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
