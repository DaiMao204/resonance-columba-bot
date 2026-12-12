import type { h, Session } from 'koishi'
import { qqNumber } from '../trade-access'

// 只看原消息最前面的 @。机器人自身的呼叫不算目标，引用带出的 @ 也不能用来代改。
function leadingTargets(session: Session): string[] {
  const ids: string[] = []
  for (const element of session.elements ?? []) {
    if (element.type === 'at') {
      const { id, type } = element.attrs
      if (id !== session.selfId) ids.push(type || id === session.quote?.user?.id ? '' : String(id))
      continue
    }
    if (element.type === 'text') {
      const text = element.attrs.content.trimStart()
      if (!text) continue
      // 私聊无法从群成员列表选人，也可在开头输入 @ 加数字 QQ 号。
      const typed = /^@(\d+)/.exec(text)
      if (typed) ids.push(typed[1])
    }
    break
  }
  return ids
}

// Koishi 解析指令前会剥离开头的 @。只整理个人跑商指令，不替换真实发信人，
// 后续仍走 Koishi 的前缀、频道、权限和正常指令处理。
export function normalizeTradeTarget(session: Session, commands: readonly string[]) {
  if (session.platform !== 'onebot') return
  const stripped = session.stripped
  if (!stripped.content || !leadingTargets(session).length) return
  const content = stripped.content.trim().replace(/^@\d+\s*/, '')
  const configured = session.resolve(session.app.koishi.config.prefix)
  const prefixes = (Array.isArray(configured) ? [...configured] : [configured || '']).sort().reverse()
  const prefix = prefixes.find(p => content.startsWith(p)) || ''
  const command = content.slice(prefix.length).trimStart().split(/\s+/, 1)[0]
  if (!commands.includes(command)) return
  stripped.content = content
  stripped.hasAt = stripped.atSelf
}

export function tradeTarget(session: Session, elements: h[]) {
  const targets = leadingTargets(session)
  const args = elements.map(el => el.type === 'text' ? el.attrs.content : '@').join('').trim()
  // 拒绝旧写法，不能丢弃尾部目标后改到发信人自己的档案。仓容、货量等最多四位。
  if (targets.length > 1 || (targets.length && (!qqNumber.test(targets[0]) || targets[0] === session.selfId))
      || /@|(?:^|\s)\d{5,}(?:\s|$)/.test(args)) {
    return
  }
  return { uid: targets[0], args }
}
