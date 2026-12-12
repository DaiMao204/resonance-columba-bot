import {
  createTradeProfile, tradeCities, tradeCityMaster, tradeGoods, tradeMasters, tradeRoles, type TradeProfile,
} from '../../src/interfaces/trade-profile'
import { encodeTradeCode, decodeTradeCode } from '../../src/utils/trade-code'
import { readMaaAccount } from './maa'

const el = (id: string) => document.getElementById(id)!
const input = (id: string) => el(id) as HTMLInputElement
const form = el('profile') as HTMLFormElement
const station = el('station') as HTMLSelectElement
const dialog = el('codeDialog') as HTMLDialogElement
const code = el('code') as HTMLTextAreaElement
const numbers = ['maxLot', 'maxRestock', 'defaultPrestige', 'globalBonus', 'bargainPercent', 'raisePercent', 'bargainFatigue', 'raiseFatigue'] as const
const switches = ['maxRoles', 'allUnlocked', 'redTea'] as const
const fields = ['prestige', 'roles', 'unlocked', 'investments', 'buyLots'] as const
type Field = typeof fields[number]
let dirty = false

function control(field: Field, name: string, node: HTMLInputElement | HTMLSelectElement) {
  node.dataset.field = field
  node.dataset.name = name
  return node
}

function num(field: 'prestige' | 'investments' | 'buyLots', key: string, label: string) {
  const node = control(field, key, document.createElement('input')) as HTMLInputElement
  node.type = 'number'
  node.inputMode = 'numeric'
  node.min = field === 'investments' ? '0' : '1'
  node.max = field === 'buyLots' ? '9999' : '20'
  node.placeholder = field === 'buyLots' ? '估算' : '默认'
  node.setAttribute('aria-label', label)
  return node
}

function choice(field: 'roles' | 'unlocked', key: string) {
  const node = control(field, key, document.createElement('select')) as HTMLSelectElement
  node.setAttribute('aria-label', key + (field === 'roles' ? '共振' : '解锁状态'))
  node.add(new Option('默认', ''))
  if (field === 'roles') {
    for (let n = 0; n <= 5; n++) node.add(new Option(n + ' 级', String(n)))
  } else {
    node.add(new Option('已解锁', '1'))
    node.add(new Option('未解锁', '0'))
  }
  return node
}

function make(tag: 'div' | 'label' | 'strong', className = '', text = '') {
  const node = document.createElement(tag)
  node.className = className
  node.textContent = text
  return node
}

function renderCitiesAndRoles() {
  for (const master of tradeMasters) {
    const group = make('div', 'master')
    const title = make('label', 'row', master + '声望')
    title.append(num('prestige', master, master + '声望'))
    const stations = make('div', 'row')
    for (const name of tradeCities.filter(city => tradeCityMaster[city] === master)) {
      const label = make('label', 'check')
      const box = document.createElement('input')
      box.type = 'checkbox'
      box.dataset.city = name
      label.append(box, name)
      stations.append(label)
    }
    group.append(title, stations)
    el('cities').append(group)
  }
  for (const name of tradeRoles) {
    const label = make('label', 'role', name)
    label.append(choice('roles', name))
    el('roles').append(label)
  }
}

function renderGoods(suggestions: Record<string, number>) {
  el('items').replaceChildren()
  station.replaceChildren()
  for (const city of tradeCities) {
    const group = make('div')
    group.dataset.station = city
    group.hidden = true
    let hasSuggestion = false
    for (const good of tradeGoods[city]) {
      const key = city + '/' + good
      const row = make('div', 'item')
      const name = make('div')
      name.append(make('strong', '', good))
      const sale = make('label', '', '解锁')
      const invest = make('label', '', '投资等级')
      const stock = make('label', '', '实测量')
      const quantity = num('buyLots', key, key + '实测量')
      sale.append(choice('unlocked', key))
      invest.append(num('investments', key, key + '投资等级'))
      stock.append(quantity)
      if (suggestions[key] != null) {
        hasSuggestion = true
        const use = document.createElement('button')
        use.type = 'button'
        use.className = 'use'
        use.textContent = 'Maa 参考 ' + suggestions[key]
        use.onclick = () => {
          if (!confirm(key + ' 这批货还没买、也没用书时，能买 ' + suggestions[key] + ' 件吗？如果是买过后剩下的数量，点取消。')) return
          quantity.value = String(suggestions[key])
          quantity.dispatchEvent(new Event('input', { bubbles: true }))
        }
        name.append(use)
      }
      row.append(name, sale, invest, stock)
      group.append(row)
    }
    station.add(new Option(city + (hasSuggestion ? ' · 有参考量' : ''), city))
    el('items').append(group)
  }
  showStation()
}

function showStation() {
  for (const group of form.querySelectorAll<HTMLElement>('[data-station]')) {
    group.hidden = group.dataset.station !== station.value
  }
}

function filterRoles() {
  const query = input('search').value.trim().replace(/·/g, '')
  let visible = 0
  for (const select of form.querySelectorAll<HTMLSelectElement>('[data-field="roles"]')) {
    const show = select.dataset.name!.replace(/·/g, '').includes(query) && (!input('editedOnly').checked || !!select.value)
    select.parentElement!.hidden = !show
    if (show) visible++
  }
  el('noRoles').hidden = !!visible
}

function readProfile(): TradeProfile {
  const profile = createTradeProfile()
  for (const key of numbers) profile[key] = input(key).valueAsNumber
  for (const key of switches) profile[key] = input(key).checked
  for (const node of form.querySelectorAll<HTMLInputElement>('[data-city]')) {
    if (!node.checked) profile.excluded.push(node.dataset.city!)
  }
  for (const node of form.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-field]')) {
    if (node.value === '') continue
    const key = node.dataset.field as Field
    const name = node.dataset.name!
    if (key === 'unlocked') profile.unlocked[name] = node.value === '1'
    else profile[key][name] = Number(node.value)
  }
  return profile
}

function summarize() {
  const p = readProfile()
  const items = new Set([p.unlocked, p.investments, p.buyLots].flatMap(map => Object.keys(map)))
  el('countCities').textContent = (tradeCities.length - p.excluded.length) + ' / ' + tradeCities.length
  el('books').textContent = Number.isInteger(p.maxRestock) ? p.maxRestock + ' 本' : '待填写'
  el('countPrestige').textContent = Object.keys(p.prestige).length + ' 城'
  el('countRoles').textContent = Object.keys(p.roles).length + ' 人'
  el('countItems').textContent = items.size + ' 项'
}

function load(profile: TradeProfile, message = '', suggestions: Record<string, number> = {}) {
  renderGoods(suggestions)
  for (const key of numbers) input(key).value = String(profile[key])
  for (const key of switches) input(key).checked = profile[key]
  for (const node of form.querySelectorAll<HTMLInputElement>('[data-city]')) {
    node.checked = !profile.excluded.includes(node.dataset.city!)
  }
  for (const node of form.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-field]')) {
    const value = profile[node.dataset.field as Field][node.dataset.name!]
    node.value = value == null ? '' : String(Number(value))
  }
  input('search').value = ''
  input('editedOnly').checked = false
  dirty = false
  el('notice').textContent = message
  filterRoles()
  summarize()
}

function clearExceptions(field: 'roles' | 'prestige') {
  const nodes = Array.from(form.querySelectorAll<HTMLInputElement>('[data-field="' + field + '"]'))
  const question = field === 'roles'
    ? '清空所有单独填过的共振等级？筛选后看不到的乘员也会一起清空。'
    : '清空各城单独填过的等级，全部改用默认声望？'
  if (!nodes.some(node => node.value) || !confirm(question)) return
  for (const node of nodes) node.value = ''
  dirty = true
  filterRoles()
  summarize()
}

const canReplace = () => !dirty || confirm('载入档案会覆盖你刚才在这页填的内容，继续吗？')
const errorMessage = (e: unknown) => e instanceof Error ? e.message : '没能读出档案，检查一下文件或档案码。'

input('file').onchange = async () => {
  const picker = input('file')
  const file = picker.files?.[0]
  picker.value = ''
  if (!file) return
  try {
    if (file.size > 2 * 1024 * 1024) throw new Error('文件超过了 2 MB，检查一下选的是不是 MaaResonance 的账号 JSON。')
    const { profile, suggestions, hasCapacity, missing } = readMaaAccount(await file.text())
    if (!canReplace()) return
    const notes = [
      '读到了 ' + Object.keys(profile.prestige).length + ' 座主城的声望和 ' + Object.keys(profile.roles).length + ' 名乘员的共振。',
      '没读到的声望按 1 级算，共振按 0 级算。没扫过的商品沿用公共设置。记得再看一眼可去站点和议价设置。',
      !hasCapacity && '没读到仓容，记得在「基础设置」里填上。',
      missing > 0 && 'Maa 把 ' + missing + ' 项商品标成了缺失，先按未解锁算。看看有没有已经能买的。',
      Object.keys(suggestions).length && '只有税率和可购数量都读全的交易站才会显示 Maa 参考量。确认是整批数量后，点对应的参考量填入。',
    ]
    load(profile, notes.filter(Boolean).join('\n'), suggestions)
  } catch (error) {
    el('notice').textContent = errorMessage(error)
  }
}

function openCode(command = '') {
  code.readOnly = !!command
  code.value = command
  el('codeTitle').textContent = command ? 'QQ 跑商导入指令' : '载入已有档案'
  el('hint').textContent = command
    ? '整条指令发到授权群后，群友能看到你的跑商设置。只有跑商管理员能私聊导入。预览没问题，5 分钟内在原聊天里回「跑商导入 确认」。确认后会覆盖旧档案，再发「我的行情」查路线。'
    : '粘贴整条「跑商导入」指令，或只粘贴 R1. 开头的档案码。这里只会替换本页的设置。'
  el('status').textContent = command ? '共 ' + command.length + ' 个字符。' + (command.length > 1000 ? '如果 QQ 发不出去，试试少填几项，导入后再用指令补上。' : '') : ''
  el('act').textContent = command ? '复制指令' : '载入本页'
  dialog.showModal()
}

el('act').onclick = async () => {
  if (code.readOnly) {
    code.focus()
    code.select()
    try {
      await navigator.clipboard.writeText(code.value)
      el('status').textContent = '已复制。回到 QQ，在有权限的聊天里发送。'
    } catch {
      el('status').textContent = '指令已选中。长按复制，或在电脑上按 Ctrl+C。'
    }
    return
  }
  try {
    const profile = decodeTradeCode(code.value.trim().replace(/^跑商导入\s*/, ''))
    if (!canReplace()) return
    load(profile, '档案已填进表单。改好后重新生成指令，发给机器人确认保存。')
    dialog.close()
  } catch (error) {
    el('status').textContent = errorMessage(error)
  }
}

form.oninput = event => {
  const node = event.target as HTMLInputElement
  if (node.id === 'search' || node.id === 'editedOnly') return filterRoles()
  if (node.id === 'station') return
  dirty = true
  summarize()
}

form.onsubmit = event => {
  event.preventDefault()
  const invalid = form.querySelector<HTMLInputElement>(':invalid')
  if (invalid) {
    invalid.closest('details')!.open = true
    const city = invalid.closest<HTMLElement>('[data-station]')?.dataset.station
    if (city) { station.value = city; showStation() }
    invalid.reportValidity()
    return
  }
  const profile = readProfile()
  if (tradeCities.length - profile.excluded.length < 2) return alert('双城跑商至少要选两个站点。到「城市声望与可去站点」里勾选一下。')
  try {
    openCode('跑商导入 ' + encodeTradeCode(profile))
  } catch (error) {
    alert(errorMessage(error))
  }
}

el('choose').onclick = () => input('file').click()
el('reset').onclick = () => { if (confirm('把这页恢复成初始设置？机器人里保存的档案不会变。')) load(createTradeProfile()) }
el('uniform').onclick = () => clearExceptions('prestige')
el('clearRoles').onclick = () => clearExceptions('roles')
el('paste').onclick = () => openCode()
el('close').onclick = () => dialog.close()
dialog.onclose = () => { code.value = '' }
station.onchange = showStation
renderCitiesAndRoles()
load(createTradeProfile())
