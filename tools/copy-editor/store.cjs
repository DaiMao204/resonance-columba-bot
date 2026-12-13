const fs = require('node:fs')
const path = require('node:path')
const { createHash, randomUUID } = require('node:crypto')
const ts = require('typescript')
const { scanTs } = require('./typescript.cjs')
const { scanMarket } = require('./market.cjs')
const { scanHtml } = require('./html.cjs')
const { locks, constraints, problem } = require('./rules.js')
const { tradeGroups } = require('./trade-groups.cjs')
const { marketGroups } = require('./market-groups.cjs')

const scanners = {
  'src/personal-trade.ts': scanTs,
  'src/utils/route-page-utils.ts': scanTs,
  'src/utils/trade-help.ts': scanTs,
  'src/trade-access.ts': scanTs,
  'src/wulinyuan-control.ts': scanTs,
  'src/utils/trade-commands.ts': scanTs,
  'src/utils/trade-code.ts': scanTs,
  'src/index.ts': scanMarket,
  'tools/trade-profile/page.html': scanHtml,
  'tools/trade-profile/editor.ts': scanTs,
  'tools/trade-profile/maa.ts': scanTs,
  'tools/trade-profile/columba.ts': scanTs,
}
const generated = 'tools/trade-profile.html'
const backup = '.copy-editor/last-save.json'
const hash = text => createHash('sha256').update(text).digest('hex')
const affectsPage = file => file.startsWith('tools/trade-profile/') || file === 'src/utils/trade-code.ts'

// 机器人按指令归类，网页按表单区域归类。只有同一个源位置才共享修改。
function groupsFor(row) {
  if (row.section !== '配置网页') {
    return row.file === 'src/index.ts' ? marketGroups(row) : tradeGroups(row)
  }
  const scene = row.title.split(' · ')[0]
  let name = scene
  if (scene === '浏览器') name = '页首'
  else if (scene.startsWith('科伦巴')) name = '科伦巴导入'
  else if (/导入|账号|Maa/.test(scene)) name = '导入已有档案'
  else if (/商品|交易站商品/.test(scene)) name = '商品与投资'
  else if (/共振|城市和乘员/.test(scene)) name = '乘员共振'
  else if (scene === '已填信息统计') name = '当前档案'
  else if (row.file !== 'tools/trade-profile/page.html' && scene !== '快速预设') name = '表单提示'
  return [{ name, scene, order: row.file.endsWith('.html') ? 10 : 20 }]
}

function scan(file, source) {
  const rows = scanners[file](file, source).sort((a, b) => a.start - b.start)
  let end = 0
  for (const row of rows) {
    if (row.start < end || row.end <= row.start || row.end > source.length || typeof row.text !== 'string') {
      throw new Error(file + ' 的文案位置有重叠，请检查提取规则。')
    }
    end = row.end
  }
  return rows
}

function rewrite(file, source, rows, updates) {
  let next = source
  const expected = rows.map(row => row.text)
  for (const [index, input] of [...updates].sort((a, b) => b[0] - a[0])) {
    const row = rows[index]
    const issue = problem(constraints(row), input)
    if (issue) throw new Error(row.title + ' · ' + issue)
    // 有些回复片段的首尾换行负责分隔相邻消息，编辑时自动保留。
    const value = row.text.match(/^\s*/)[0] + input.trim() + row.text.match(/\s*$/)[0]
    expected[index] = value
    next = next.slice(0, row.start) + row.encode(value) + next.slice(row.end)
  }
  if (file.endsWith('.ts') && ts.createSourceFile(file, next, ts.ScriptTarget.Latest).parseDiagnostics.length) {
    throw new Error(file + ' 没有通过语法检查。')
  }
  // 再读一次，避免替换时意外吞掉换行、表达式或相邻文案。
  const reread = scan(file, next)
  if (reread.length !== expected.length || reread.some((r, i) => r.text !== expected[i])) {
    throw new Error(file + ' 修改后无法完整读回。请检查中文内容和必填变量。')
  }
  return next
}

function createStore(root = path.resolve(__dirname, '../..'), render = () => require('../trade-profile/build.cjs').renderPage()) {
  const resolve = file => path.join(root, file)
  const read = file => fs.readFileSync(resolve(file), 'utf8')
  const cache = new Map()
  let writing = false

  function snapshot() {
    const files = new Map(), entries = new Map()
    for (const file of [...Object.keys(scanners), generated]) {
      const source = read(file)
      files.set(file, source)
      if (file === generated) continue
      if (cache.get(file)?.source !== source) cache.set(file, { source, rows: scan(file, source) })
      const rows = cache.get(file).rows
      let at = 0, line = 1
      rows.forEach((row, index) => {
        const { start, text, section, title } = row
        for (; at < start; at++) if (source.charCodeAt(at) === 10) line++
        const id = file + '#' + index
        const groups = groupsFor({ ...row, file, index })
        const help = row.page ? { page: row.page, topic: row.topic } : {}
        entries.set(id, { id, file, index, section, title, line, groups, ...help, text: text.trim(), ...constraints(row) })
      })
    }
    return { files, entries, version: hash([...files.values()].map(hash).join('.')) }
  }

  function list() {
    if (writing) throw new Error('有一次保存正在进行，稍后再读。')
    const { entries, version } = snapshot()
    const previous = fs.existsSync(resolve(backup)) ? hash(read(backup)) : ''
    return { version, entries: [...entries.values()], previous }
  }

  function replace(file, before, value) {
    const target = resolve(file)
    const tmp = target + '.' + randomUUID() + '.tmp'
    try {
      fs.writeFileSync(tmp, value, { flag: 'wx' })
      if (before !== undefined && read(file) !== before) throw new Error(file + ' 已在其他地方改动，请重新读取。')
      fs.renameSync(tmp, target)
    } finally {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp)
    }
  }

  async function write({ version, changes, previous }, undo = false) {
    if (writing) throw new Error('另一个窗口正在保存。')
    writing = true
    const written = []
    try {
      const current = snapshot()
      if (current.version !== version) throw new Error('项目文件已变化。为避免覆盖，请先复制你的草稿，再刷新页面。')
      const targets = new Map()
      if (undo) {
        if (!previous || !fs.existsSync(resolve(backup)) || hash(read(backup)) !== previous) {
          throw new Error('备份已变化，请刷新页面。')
        }
        for (const { file, before, after } of JSON.parse(read(backup))) {
          if (!current.files.has(file) || hash(current.files.get(file)) !== after || typeof before !== 'string') {
            throw new Error('上次保存后文件又有变化，已停止撤销。')
          }
          targets.set(file, before)
        }
      } else {
        if (!Array.isArray(changes) || !changes.length || changes.length > current.entries.size) throw new Error('没有可保存的修改。')
        const byFile = new Map()
        for (const { id, text } of changes) {
          const row = current.entries.get(id)
          if (!row) throw new Error('找不到对应文案，请刷新。')
          if (typeof text === 'string' && row.text === text.trim()) continue
          if (!byFile.has(row.file)) byFile.set(row.file, new Map())
          byFile.get(row.file).set(row.index, text)
        }
        for (const [file, updates] of byFile) {
          targets.set(file, rewrite(file, current.files.get(file), cache.get(file).rows, updates))
        }
      }
      if (!targets.size) throw new Error('没有可保存的修改。')
      fs.mkdirSync(path.dirname(resolve(backup)), { recursive: true })
      function commit(file, value) {
        const before = current.files.get(file)
        if (before === value) return
        replace(file, before, value)
        written.push({ file, before, after: hash(value) })
      }
      const rebuild = !undo && [...targets.keys()].some(affectsPage)
      if (rebuild && await render() !== current.files.get(generated)) {
        throw new Error('离线配置页和源码不同步，已停止保存。请先核对 tools/trade-profile.html。')
      }
      for (const [file, value] of targets) commit(file, value)
      if (rebuild) commit(generated, await render())
      for (const { file, after } of written) {
        if (hash(read(file)) !== after) throw new Error('另一个程序同时修改了文件，已停止保存。')
      }
      if (undo) fs.unlinkSync(resolve(backup))
      else replace(backup, undefined, JSON.stringify(written))
    } catch (err) {
      for (const { file, before, after } of written.reverse()) {
        const value = read(file)
        if (hash(value) === after) replace(file, value, before)
      }
      throw err
    } finally {
      writing = false
    }
    return list()
  }
  return { list, write }
}
module.exports = { createStore, locks, scanners, generated }
