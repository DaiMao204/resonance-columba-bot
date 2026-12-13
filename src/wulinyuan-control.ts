import type { Context } from 'koishi'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { isTradeOwner } from './trade-access'

export type WulinyuanMode = 'auto' | 'open' | 'closed'

interface Status {
  mode: WulinyuanMode
  enabled: boolean
  available: boolean
  lastBuy: number
  refreshTime: number
  stale: boolean
  failed: boolean
}

const commands = {
  武林源状态: undefined,
  武林源开启: 'open',
  武林源关闭: 'closed',
  武林源自动: 'auto',
} as const

export function isWulinyuanControlMessage(content: string) {
  return Object.hasOwn(commands, content.trim().split(/\s+/, 1)[0])
}

// 这是一项国服公共设置。未启用 Koishi 数据库时也应能在重启后恢复。
export function wulinyuanSettings(ctx: Context) {
  const baseDir = (ctx as Context & { baseDir?: string }).baseDir
  const directory = baseDir && join(baseDir, 'data', 'resonance-columba-bot')
  const file = directory && join(directory, 'wulinyuan.json')
  function load(): WulinyuanMode {
    if (!file) return 'auto'
    try {
      const { mode } = JSON.parse(readFileSync(file, 'utf8'))
      if (mode === 'open' || mode === 'closed' || mode === 'auto') return mode
      throw new Error('开关值无效')
    } catch (error) {
      if (error.code === 'ENOENT') return 'auto'
      console.warn('武林源设置读取失败，暂时关闭跨币行情', error)
      return 'closed'
    }
  }
  function save(mode: WulinyuanMode) {
    if (!file) return
    mkdirSync(directory, { recursive: true })
    const temp = file + '.' + randomUUID() + '.tmp'
    try {
      writeFileSync(temp, JSON.stringify({ mode }) + '\n', { flag: 'wx' })
      renameSync(temp, file)
    } catch (error) {
      rmSync(temp, { force: true })
      throw error
    }
  }
  return { load, save, persistent: !!file }
}

function formatTime(seconds: number) {
  return new Date(seconds * 1000).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })
}

function wulinyuanStatus(status: Status, persistent: boolean) {
  const mode = status.mode === 'auto' ? '自动' : status.mode === 'open' ? '手动开启' : '手动关闭'
  const state = !status.enabled
    ? status.mode === 'auto' ? '插件设置已关闭交子行情' : '已停止推荐跨币路线'
    : !status.refreshTime ? '等待国服行情更新'
      : status.available ? '已参与跨币路线计算' : '暂无有效买价，等待更新'
  const buyTime = status.lastBuy ? '本站最新买价时间 ' + formatTime(status.lastBuy) : '尚未收到武林源买价'
  const refresh = status.refreshTime ? '\n国服行情时间 ' + formatTime(status.refreshTime) : ''
  const reminder = status.failed ? '\n国服行情获取失败，正在重试。' : status.stale ? '\n国服行情尚未刷新，以上为缓存数据。' : ''
  const temporary = !persistent ? '\n未找到 Koishi 数据目录，本次设置只在重启前有效。' : ''
  return '武林源 · ' + mode + '\n' + state + '\n' + buyTime + refresh + reminder + temporary
}

export function registerWulinyuanControl(
  ctx: Context, status: () => Status, change: (mode: WulinyuanMode) => void, persistent: boolean,
) {
  for (const [name, mode] of Object.entries(commands)) {
    ctx.command(name).action(({ session }) => {
      if (!isTradeOwner(session)) return '只有跑商管理员能查看或调整武林源开关。'
      if (mode) {
        try { change(mode) }
        catch (error) {
          console.warn('武林源模式切换失败', error)
          return '武林源设置没能保存，仍按原来的模式计算。'
        }
      }
      return wulinyuanStatus(status(), persistent)
    })
  }
}
