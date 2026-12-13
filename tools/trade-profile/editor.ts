import {
  createTradeProfile, isTradeUnlockEnabled, needsTradeUnlock, tradeCities, tradeCityMaster, tradeGoodPrestige, tradeGoods, tradeInvestment,
  tradeMasters, tradeRoleTier, tradeRoleTiers, tradeStationPrestige, visibleRoleLevels, wulinyuan, type TradeProfile,
  wulinyuanUpgrades, type WulinyuanUpgrade,
} from '../../src/interfaces/trade-profile'
import { encodeTradeCode, decodeTradeCode, splitTradeLink } from '../../src/utils/trade-code'
import { haggleCost, haggleRules, successRate } from '../../src/utils/trade-haggle'
import { readMaaAccount } from './maa'
import { readColumbaConfig } from './columba'
import { tradePresets } from './presets'

const el = (id: string) => document.getElementById(id)!
const input = (id: string) => el(id) as HTMLInputElement
const form = el('profile') as HTMLFormElement
const station = el('station') as HTMLSelectElement
const haggleStation = el('haggleStation') as HTMLSelectElement
const dialog = el('codeDialog') as HTMLDialogElement
const code = el('code') as HTMLTextAreaElement
const numbers = ['maxLot', 'maxRestock', 'defaultPrestige', 'globalBonus', 'tradeLevel', 'bargainPercent', 'raisePercent'] as const
const switches = ['maxRoles', 'allUnlocked', 'redTea'] as const
const upgradeKeys = Object.keys(wulinyuanUpgrades) as WulinyuanUpgrade[]
const fields = ['prestige', 'roles', 'unlocked', 'investments', 'buyLots'] as const
type Field = typeof fields[number]
let dirty = false
const presetButtons = document.querySelectorAll<HTMLButtonElement>('#presets button[data-preset]:enabled')
const undoPreset = el('undoPreset') as HTMLButtonElement
let stockSuggestions: Record<string, number> = {}
let loadedRoles: TradeProfile['roles'] = {}
let beforePreset: {
  profile: TradeProfile, message: string, suggestions: Record<string, number>, station: string, dirty: boolean
} | undefined

function control(field: Field, name: string, node: HTMLInputElement | HTMLSelectElement) {
  node.dataset.field = field
  node.dataset.name = name
  return node
}

function num(field: 'prestige' | 'investments' | 'buyLots', key: string, label: string) {
  const node = control(field, key, document.createElement('input')) as HTMLInputElement
  node.type = 'number'
  node.inputMode = 'numeric'
  node.min = field === 'buyLots' ? '1' : '0'
  node.max = field === 'buyLots' ? '9999' : field === 'investments' ? String(tradeInvestment.maxLevel) : '20'
  node.placeholder = field === 'buyLots' ? '自动计算' : field === 'investments' ? '0' : '默认'
  node.setAttribute('aria-label', label)
  return node
}

function choice(field: 'roles' | 'unlocked', key: string) {
  const node = control(field, key, document.createElement('select')) as HTMLSelectElement
  node.setAttribute('aria-label', key + (field === 'roles' ? '共振' : '解锁状态'))
  if (field === 'roles') {
    node.add(new Option('默认', ''))
    for (const n of tradeRoleTiers[key]) node.add(new Option(n + '振', String(n)))
  } else {
    node.add(new Option('未解锁', '0'))
    node.add(new Option('已解锁', '1'))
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
  for (const key of upgradeKeys) {
    const { label, max } = wulinyuanUpgrades[key]
    const wrapper = make('label', '', label)
    const node = document.createElement('input')
    node.id = 'wu-' + key
    node.type = 'number'
    node.inputMode = 'numeric'
    node.min = '0'
    node.max = String(max)
    node.placeholder = '0～' + max
    wrapper.append(node)
    el('wulinyuanUpgrades').append(wrapper)
  }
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
      label.append(box, name === wulinyuan ? name + '（活动期间）' : name)
      stations.append(label)
    }
    group.append(title, stations)
    el('cities').append(group)
  }
  for (const name of Object.keys(tradeRoleTiers)) {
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
      const required = tradeGoodPrestige[key]
      if (required) {
        const hint = make('div', 'requires-prestige', '声望 ' + required + ' 级')
        hint.dataset.prestige = String(required)
        name.append(hint)
      }
      row.append(name)
      if (needsTradeUnlock(city, good)) {
        const sale = make('label', '', city === wulinyuan ? '任务解锁' : '解锁')
        sale.append(choice('unlocked', key))
        row.append(sale)
      } else if (required) {
        row.append(make('div', 'by-prestige'))
      } else {
        row.append(make('div', 'always-open', '已解锁'))
      }
      const invest = make('label', '', '投资等级')
      const stock = make('label', '', '实际可购买量')
      const quantity = num('buyLots', key, key + '实际可购买量')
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
      row.append(invest, stock)
      group.append(row)
    }
    station.add(new Option(city + (hasSuggestion ? ' · 有参考量' : ''), city))
    el('items').append(group)
  }
  showStation()
}

function showStation() {
  el('tatuInvestment').hidden = station.value !== '塔图站'
  for (const group of form.querySelectorAll<HTMLElement>('[data-station]')) {
    group.hidden = group.dataset.station !== station.value
  }
}

// 全选时暂存各站的选择，取消后恢复。投资和实际可购买量不随开关改变。
function toggleAllGoods(checked: boolean) {
  for (const node of form.querySelectorAll<HTMLSelectElement>('[data-field="unlocked"]')) {
    if (checked) {
      node.dataset.individual = node.value
      node.value = '1'
    } else {
      node.value = node.dataset.individual ?? node.dataset.saved ?? '0'
    }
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
  for (const key of upgradeKeys) {
    const value = input('wu-' + key).valueAsNumber
    if (value > 0) (profile.wulinyuan ??= {})[key] = value
  }
  // 页面按主城分组，档案码仍按站点字典顺序输出。
  const excluded = new Set(Array.from(form.querySelectorAll<HTMLInputElement>('[data-city]:not(:checked)'), n => n.dataset.city!))
  profile.excluded = tradeCities.filter(city => excluded.has(city))
  // 旧档和 Maa 可能带有当前不展示的乘员或等级。没改档位时保留原值。
  profile.roles = { ...loadedRoles }
  for (const node of form.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-field]')) {
    const key = node.dataset.field as Field
    const name = node.dataset.name!
    if (key === 'roles') {
      const original = loadedRoles[name]
      if (node.value === '') delete profile.roles[name]
      else if (original == null || tradeRoleTier(name, original) !== Number(node.value)) profile.roles[name] = Number(node.value)
    } else if (key === 'unlocked') {
      // 保留导入的显式记录，未设置的商品不占档案码，也不计入已填项数。
      const unlocked = node.value === '1'
      if (unlocked !== profile.allUnlocked || node.value === node.dataset.saved) profile.unlocked[name] = unlocked
    } else if (node.value !== '') profile[key][name] = Number(node.value)
  }
  return profile
}

function showHaggle(p: TradeProfile) {
  const { buy, sell } = haggleRules(p, haggleStation.value)
  const effect = (rule: typeof buy) => '成功一次 ' + rule.step / 10 + '% · 首次成功率 ' +
    successRate(rule, 0, true, false) + '% · 可试 ' + rule.attempts + ' 次'
  const valid = input('tradeLevel').validity.valid && input('defaultPrestige').validity.valid
  el('buyEffect').textContent = valid ? '砍价　' + effect(buy) : '请检查贸易等级和声望等级。'
  el('sellEffect').textContent = valid ? '抬价　' + effect(sell) : ''
  el('costEffect').textContent = '每次成功消耗 ' + haggleCost + ' 疲劳，失败消耗 ' + buy.failureCost + ' 疲劳。'
}

function summarize() {
  const p = readProfile()
  showHaggle(p)
  const prestige = tradeStationPrestige(p, wulinyuan)
  for (const hint of form.querySelectorAll<HTMLElement>('[data-prestige]')) {
    const locked = prestige < Number(hint.dataset.prestige)
    hint.classList.toggle('locked', locked)
    const state = hint.closest('.item')!.querySelector('.by-prestige')
    if (state) state.textContent = locked ? '声望不足' : '已解锁'
  }
  const items = new Set([p.unlocked, p.investments, p.buyLots].flatMap(map => Object.keys(map)))
  el('countCities').textContent = (tradeCities.length - p.excluded.length) + ' / ' + tradeCities.length
  el('books').textContent = Number.isInteger(p.maxRestock) ? p.maxRestock + ' 本' : '待填写'
  el('countPrestige').textContent = Object.keys(p.prestige).length + ' 城'
  el('countRoles').textContent = Object.keys(visibleRoleLevels(p.roles)).length + ' 人'
  el('countItems').textContent = items.size + ' 项'
}

function showPreset(name = '') {
  for (const button of presetButtons) button.setAttribute('aria-pressed', String(button.dataset.preset === name))
  for (const note of document.querySelectorAll<HTMLElement>('#presets [data-for]')) note.hidden = note.dataset.for !== name
  undoPreset.hidden = !name
  if (!name) beforePreset = undefined
}

function load(profile: TradeProfile, message = '', suggestions: Record<string, number> = {}, preset = '') {
  showPreset(preset)
  stockSuggestions = suggestions
  loadedRoles = profile.roles
  renderGoods(suggestions)
  for (const key of numbers) input(key).value = String(profile[key])
  if (profile.globalBonus > tradeInvestment.maxGlobalPercent) {
    input('globalBonus').value = String(tradeInvestment.maxGlobalPercent)
    message += '\n旧档案里的全交易所进货量提升超过了铁盟币投资上限，已按 56% 填写。'
  }
  for (const key of switches) input(key).checked = profile[key]
  for (const key of upgradeKeys) input('wu-' + key).value = String(profile.wulinyuan?.[key] ?? '')
  for (const node of form.querySelectorAll<HTMLInputElement>('[data-city]')) {
    node.checked = !profile.excluded.includes(node.dataset.city!)
  }
  for (const node of form.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-field]')) {
    const key = node.dataset.field as Field
    const name = node.dataset.name!
    const value = profile[key][name]
    if (key === 'unlocked') {
      node.value = isTradeUnlockEnabled(profile, name) ? '1' : '0'
      if (value != null) node.dataset.saved = node.value
    } else {
      node.value = value == null ? '' : String(key === 'roles' ? tradeRoleTier(name, Number(value)) : Number(value))
    }
  }
  input('search').value = ''
  input('editedOnly').checked = false
  dirty = false
  el('notice').textContent = message
  filterRoles()
  summarize()
}

function bindPreset(button: HTMLButtonElement) {
  const name = button.dataset.preset as keyof typeof tradePresets
  const preset = tradePresets[name]
  const permanent = tradeCities.filter(city => city !== wulinyuan && !preset.excluded.includes(city))
  button.querySelector('small')!.textContent = preset.maxLot + ' 仓\n' + permanent.length + ' 个常驻站'
  button.onclick = () => {
    // 连续试选多档时，撤销始终回到试选前的表单，包括 Maa 读取的参考货量。
    beforePreset ??= {
      profile: readProfile(), message: el('notice').textContent!, suggestions: stockSuggestions,
      station: station.value, dirty,
    }
    load(preset, '', {}, name)
  }
}

undoPreset.onclick = () => {
  if (!beforePreset) return
  const previous = beforePreset
  load(previous.profile, previous.message, previous.suggestions)
  station.value = previous.station
  showStation()
  dirty = previous.dirty
}

function markEdited() {
  if (beforePreset) showPreset()
  dirty = true
}

function clearExceptions(field: 'roles' | 'prestige') {
  const nodes = Array.from(form.querySelectorAll<HTMLInputElement>('[data-field="' + field + '"]'))
  const question = field === 'roles'
    ? '清空所有单独填过的共振设置？筛选后看不到的乘员也会一起清空。'
    : '清空各城单独填过的等级，全部改用默认声望？'
  if (!nodes.some(node => node.value) && !(field === 'roles' && Object.keys(loadedRoles).length)) return
  if (!confirm(question)) return
  if (field === 'roles') loadedRoles = {}
  for (const node of nodes) node.value = ''
  markEdited()
  filterRoles()
  summarize()
}

const canReplace = () => !dirty || confirm('载入档案会覆盖你刚才在这页填的内容，继续吗？')
const errorMessage = (e: unknown) => e instanceof Error ? e.message : '没能读出档案，检查一下文件或档案码。'

const columbaDialog = el('columbaDialog') as HTMLDialogElement
const byId = el('byId') as HTMLButtonElement
const columbaId = input('columbaId')
const columbaLocal = el('columbaLocal') as HTMLTextAreaElement
const columbaImport = el('columbaImport') as HTMLButtonElement
const columbaStatus = el('columbaStatus')
const online = location.protocol === 'https:' ||
  (location.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname))
let downloading: AbortController | undefined

function chooseColumbaMode(local: boolean) {
  downloading?.abort()
  downloading = undefined
  byId.disabled = !online
  byId.setAttribute('aria-pressed', String(!local))
  el('byLocal').setAttribute('aria-pressed', String(local))
  el('fromId').hidden = local
  el('fromLocal').hidden = !local
  el('offlineNote').hidden = online
  columbaStatus.textContent = ''
  columbaImport.disabled = false
  columbaId.readOnly = false
  columbaImport.textContent = local ? '填入本页' : '下载并填入'
  if (local) columbaLocal.focus()
  else columbaId.focus()
}

async function downloadColumba(id: string, signal: AbortSignal) {
  if (!online || !/^[A-Za-z0-9_-]{21}$/.test(id)) throw new Error('请粘贴完整的 21 位科伦巴同步 ID。')
  const response = await fetch('/api/columba-profile', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }),
    cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', signal,
  }).catch(() => null)
  if (response?.status === 429) throw new Error('下载太频繁，请稍后再试。')
  if (response?.status === 504 || signal.aborted) throw new Error('下载超时，请重试或改用「本地配置」。')
  const result = await response?.json().catch(() => null)
  if (response?.status === 404 && result?.error === 'not_found') {
    throw new Error('没找到这个 ID。请确认已在科伦巴上传设置，再复制一次 ID。')
  }
  if (!response?.ok || !result?.data) throw new Error('暂时连不上科伦巴，请稍后再试或改用「本地配置」。')
  return result
}

function parseColumbaLocal() {
  try {
    return JSON.parse(columbaLocal.value.trim())
  } catch {
    throw new Error('请复制 playerConfig 的完整内容，开头和结尾的花括号也要保留。')
  }
}

async function importColumba() {
  if (downloading || !columbaDialog.open) return
  const local = !el('fromLocal').hidden
  const request = new AbortController()
  downloading = request
  const timer = setTimeout(() => request.abort(), 15000)
  columbaImport.disabled = true
  columbaId.readOnly = true
  columbaStatus.textContent = local ? '' : '正在下载科伦巴设置…'
  try {
    const config = local ? parseColumbaLocal() : await downloadColumba(columbaId.value.trim(), request.signal)
    if (downloading !== request || !columbaDialog.open || request.signal.aborted) return
    const { profile, notes } = readColumbaConfig(config)
    if (!canReplace()) {
      columbaStatus.textContent = ''
      return
    }
    const summary = '已导入科伦巴设置。仓容 ' + profile.maxLot + '，贸易 ' + profile.tradeLevel + ' 级，砍价目标 ' +
      profile.bargainPercent + '%，抬价目标 ' + profile.raisePercent + '%。'
    load(profile, [summary, ...notes].join('\n'))
    columbaDialog.close()
  } catch (error) {
    if (downloading === request && columbaDialog.open) columbaStatus.textContent = errorMessage(error)
  } finally {
    clearTimeout(timer)
    if (downloading === request) {
      downloading = undefined
      columbaImport.disabled = false
      columbaId.readOnly = false
    }
  }
}

el('columba').onclick = () => {
  columbaDialog.showModal()
  chooseColumbaMode(!online)
}
el('columbaClose').onclick = () => columbaDialog.close()
columbaDialog.onclose = () => {
  downloading?.abort()
  downloading = undefined
  columbaLocal.value = columbaId.value = ''
  columbaStatus.textContent = ''
}
byId.onclick = () => chooseColumbaMode(false)
el('byLocal').onclick = () => chooseColumbaMode(true)
columbaId.onkeydown = event => { if (event.key === 'Enter' && !event.isComposing) void importColumba() }
columbaImport.onclick = importColumba

input('file').onchange = async () => {
  const picker = input('file')
  const file = picker.files?.[0]
  picker.value = ''
  if (!file) return
  try {
    if (file.size > 2 * 1024 * 1024) throw new Error('文件超过了 2 MB，检查一下选的是不是 MaaResonance 的账号 JSON。')
    const { profile, suggestions, hasCapacity, missing } = readMaaAccount(await file.text())
    if (!canReplace()) return
    const roles = Object.keys(visibleRoleLevels(profile.roles)).length
    const notes = [
      '读到了 ' + Object.keys(profile.prestige).length + ' 座主城的声望和 ' + roles + ' 名跑商乘员的共振。',
      '没读到的声望按 0 级算，乘员按0振算。需要解锁的商品没扫到就按未解锁算。请到「议价设置」填贸易等级。',
      !hasCapacity && '没读到仓容，记得在「基础设置」里填上。',
      missing > 0 && '扫描结果里有 ' + missing + ' 项商品标为缺失，已经能买的可以手动改。',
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
  el('codeTitle').textContent = command ? 'QQ 跑商导入指令' : '导入已有档案'
  el('hint').textContent = command
    ? '整条指令发到授权群后，群友能看到你的设置。仅跑商管理员可私聊导入。核对预览后，5 分钟内在原聊天回「跑商导入 确认」覆盖旧档。代改时两次都要先 @ 同一玩家。发「我的行情」查路线。'
    : '发「跑商导出」后，粘贴回复的整条指令。也可粘贴完整配置链接或 R1. 开头的档案码。群内导出会公开设置。'
  el('status').textContent = command ? '共 ' + command.length + ' 个字符。' + (command.length > 1000 ? '如果 QQ 发不出去，可把部分城市声望、乘员共振留到导入后用指令补上。' : '') : ''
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
    const text = code.value.trim()
    const raw = /^https:/i.test(text) ? splitTradeLink(text).code : text.replace(/^跑商导入\s*/, '')
    if (raw === undefined) throw new Error('这条链接里没有档案。请复制「跑商配置」回复里的完整链接。')
    const profile = decodeTradeCode(raw)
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
  if (node.id === 'station' || node.id === 'haggleStation') return
  if (node.id === 'allUnlocked') toggleAllGoods(node.checked)
  markEdited()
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
for (const city of tradeCities) haggleStation.add(new Option(city, city))
haggleStation.onchange = () => showHaggle(readProfile())

function loadLinkedProfile(initial = false) {
  const { url, code: linkedCode } = splitTradeLink(location.href)
  if (linkedCode === undefined) {
    if (initial) load(createTradeProfile())
    return
  }
  // 先移除地址栏和当前历史记录里的档案码。部分内置浏览器不允许改写地址。
  try { history.replaceState(history.state, '', url.href) } catch { /* 仍可在本地解码 */ }
  let profile: TradeProfile
  try { profile = decodeTradeCode(linkedCode) } catch {
    if (initial) load(createTradeProfile())
    el('notice').textContent = '没能载入链接里的档案。请重新发「跑商配置」，复制完整链接或点「档案码导入」。'
    return
  }
  if (!canReplace()) return
  if (columbaDialog.open) columbaDialog.close()
  if (dialog.open) dialog.close()
  load(profile, '已载入链接里的跑商档案。改好后生成指令，回到 QQ 确认保存。')
}

presetButtons.forEach(bindPreset)
renderCitiesAndRoles()
loadLinkedProfile(true)
window.addEventListener('hashchange', () => loadLinkedProfile())
