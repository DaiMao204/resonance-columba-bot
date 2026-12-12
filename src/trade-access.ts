import type { Context, Session, h } from 'koishi'

// 只有 OneBot 的数字 ID 是这里要核对的 QQ 号。
export const TRADE_OWNER_QQ = '1443197830'
export const accessCommands = ['跑商权限', '跑商授权', '跑商撤销', '跑商名单']
const table = 'resonance_trade_grant'
const qqNumber = /^[1-9]\d{4,11}$/
const pageSize = 20

declare module 'koishi' {
  interface Tables {
    resonance_trade_grant: { groupId: string; uid: string }
  }
}

export function extendTradeAccess(ctx: Context) {
  ctx.model.extend(table, {
    groupId: 'string(16)', uid: 'string(16)',
  }, { primary: ['groupId', 'uid'] })
}

export function isTradeOwner(session: Session) {
  return session?.platform === 'onebot' && session.userId === TRADE_OWNER_QQ
}

export function tradeGroup(session: Session): string | undefined {
  if (session.platform !== 'onebot' || session.isDirect) return
  // 私聊的 channelId 也可能是数字，不能只靠它推断群聊。
  if (!session.guildId && session.isDirect !== false) return
  const group = session.guildId || session.channelId
  if (typeof group === 'string' && qqNumber.test(group)) return group
}

async function hasGrant(db: Context['database'], groupId: string, uid: string) {
  return (await db.get(table, { groupId, uid })).length > 0
}

export async function tradeDenial(session: Session, db?: Context['database']) {
  if (isTradeOwner(session)) return
  if (session.platform !== 'onebot' || !qqNumber.test(session.userId)) return '个人跑商只对获授权的 QQ 账号开放。'
  if (session.isDirect) return '个人跑商的私聊仅对管理员开放。请到给你开通权限的群里用。'
  const group = tradeGroup(session)
  if (!group) return '没能确认群号，暂时无法使用个人跑商。'
  if (!db) return '数据库还没连上，暂时没法核对跑商权限。'
  if (!await hasGrant(db, group, session.userId)) return '你在这个群还没开通个人跑商。发「当前行情」可以查公共路线。'
}

function instructions(session: Session) {
  const group = tradeGroup(session)
  return [
    '跑商权限 · 仅管理员可操作',
    ...(group ? ['当前群 ' + group] : []),
    '在群里，QQ 号也能换成 @玩家。',
    '跑商授权 QQ号',
    '跑商撤销 QQ号',
    '跑商权限 查询 QQ号',
    '跑商名单',
    '私聊时加上群号，比如「跑商授权 群号 QQ号」「跑商名单 群号」。',
    '私聊发「跑商权限 群列表」看哪些群有授权玩家。名单后加页码可以翻页。',
    '授权和撤销立即生效，只影响指定群。撤销不删档。',
  ].join('\n')
}

function tokens(elements: h[]) {
  const words: string[] = []
  for (const el of elements) {
    if (el.type === 'text') {
      words.push(...String(el.attrs.content).split(/\s+/).filter(Boolean))
    } else if (el.type === 'at' && !el.attrs.type && qqNumber.test(el.attrs.id)) {
      words.push('@' + el.attrs.id)
    } else return
  }
  return words
}

async function listGrants(db: Context['database'], group: string | undefined, page: number, direct: boolean) {
  const offset = (page - 1) * pageSize
  const ids = group
    ? (await db.select(table).where({ groupId: group }).orderBy('uid').limit(offset, pageSize + 1).execute()).map(x => x.uid)
    : (await db.select(table).groupBy('groupId').orderBy('groupId').limit(offset, pageSize + 1).execute()).map(x => x.groupId)
  if (!ids.length) return page > 1 ? '这一页没有记录。' : group ? '群 ' + group + ' 还没有授权玩家。' : '目前没有给任何群的玩家授权。'
  const next = group ? '跑商名单 ' + (direct ? group + ' ' : '') : '跑商权限 群列表 '
  return [
    (group ? '群 ' + group + ' 已授权的 QQ' : '有授权玩家的群') + ' · 第 ' + page + ' 页',
    ids.slice(0, pageSize).join('、'),
    ...(ids.length > pageSize ? ['下一页发「' + next + (page + 1) + '」。'] : []),
  ].join('\n')
}

type WithPlayer = (uid: string, run: () => Promise<string>) => Promise<string>

export function registerTradeAccess(
  ctx: Context, database: () => Context['database'], withPlayer: WithPlayer,
  cancelPending: (uid: string, group: string) => void,
) {
  for (const name of accessCommands) {
    ctx.command(`${name} [args:elements]`).action(async ({ session }, args = []) => {
      if (!isTradeOwner(session)) return '只有跑商管理员能查看或修改授权。'
      const parts = tokens(args)
      if (!parts) return '请填数字 QQ 号或 @一位玩家。'
      const action = name === '跑商权限' ? parts.shift() : name.slice(2)
      if (!action || action === '帮助') return instructions(session)
      const direct = session.isDirect === true
      if (action === '群列表' && !direct) return '群列表只在私聊里显示。'
      const group = action === '群列表' ? undefined : direct ? parts.shift() : tradeGroup(session)
      if (action !== '群列表' && (!group || !qqNumber.test(group))) {
        return direct ? '私聊时先写群号，再写 QQ 号。发「跑商权限」看用法。' : '没能确认当前群号。'
      }

      const db = database()
      if (!db) return '数据库还没连上，暂时没法管理跑商权限。'
      try {
        if (action === '群列表' || action === '名单' || action === '列表') {
          if (parts.length > 1 || (parts.length && !/^[1-9]\d{0,3}$/.test(parts[0]))) return '页码从 1 开始。在群里只能看本群名单。'
          return await listGrants(db, group, Number(parts[0] || 1), direct)
        }
        if (!['授权', '撤销', '查询'].includes(action)) return instructions(session)
        const uid = parts[0]?.replace(/^@/, '')
        if (parts.length !== 1 || !qqNumber.test(uid)) {
          return direct ? '私聊格式是「跑商权限 ' + action + ' 群号 QQ号」。' : '一次只填一个 QQ 号或 @一位玩家。要管理其他群，请私聊我。'
        }
        if (uid === TRADE_OWNER_QQ) return '管理员群聊、私聊都能用，无需授权，也不能撤销。'
        return await withPlayer(uid, async () => {
          const exists = await hasGrant(db, group, uid)
          const who = '群 ' + group + ' · QQ ' + uid
          if (action === '查询') return who + (exists ? ' 已授权。' : ' 未授权。')
          if (action === '授权') {
            if (!exists) await db.create(table, { groupId: group, uid })
            return who + ' 已授权。玩家在这个群发「跑商帮助」就能开始。'
          }
          if (exists) await db.remove(table, { groupId: group, uid })
          cancelPending(uid, group)
          return who + (exists ? ' 已撤销，原档案保留。' : ' 未授权，无需撤销。')
        })
      } catch (err) {
        ctx.logger('resonance-trade').warn('跑商权限操作失败 (%s)', err?.name ?? 'Error')
        return '没能核对跑商权限。稍后再查一下授权名单。'
      }
    })
  }
}
