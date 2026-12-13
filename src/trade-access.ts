import type { Context, Session, h } from 'koishi'

// 只有 OneBot 的数字 ID 是这里要核对的 QQ 号。
export const TRADE_OWNER_QQ = '1443197830'
export const accessCommands = ['跑商权限', '跑商授权', '跑商撤销', '跑商名单']
const table = 'resonance_trade_grant'
export const qqNumber = /^[1-9]\d{4,11}$/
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
  if (session.platform !== 'onebot' || !qqNumber.test(session.userId)) return '个性化跑商只对获授权的QQ账号开放。'
  if (session.isDirect) return '个性化跑商的私聊目前仅对管理员开放'
  const group = tradeGroup(session)
  if (!group) return '未能确认群号，请联系管理员'
  if (!db) return '授权数据库连接失败，请联系管理员'
  if (!await hasGrant(db, group, session.userId)) return '你在这个群还没开通个性化跑商，请联系管理员'
}

function instructions(direct: boolean) {
  if (direct) return `跑商权限设置（仅管理员可设置）
私聊除群列表外需填群号，实时生效
跑商授权 群号 QQ号
跑商撤销 群号 QQ号
跑商权限 查询 群号 QQ号
跑商名单 群号
跑商权限 群列表`
  return `跑商权限设置（仅管理员可设置）
群内不用填群号，QQ号可换成@玩家，实时生效
跑商授权 QQ号
跑商撤销 QQ号
跑商权限 查询 QQ号
跑商名单
（仅私聊）跑商权限 群列表`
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
  const listName = group ? '群 ' + group + ' 已授权的 QQ' : '有授权玩家的群'
  const grantList = ids.slice(0, pageSize).join('、')
  if (ids.length > pageSize) return listName + ' · 第 ' + page + ' 页\n' + grantList + '\n下一页发「' + next + (page + 1) + '」。'
  return listName + ' · 第 ' + page + ' 页\n' + grantList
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
      const direct = session.isDirect === true
      if (!action || action === '帮助') return instructions(direct)
      if (action === '群列表' && !direct) return '群列表只在私聊里显示。'
      const group = action === '群列表' ? undefined : direct ? parts.shift() : tradeGroup(session)
      if (action !== '群列表' && (!group || !qqNumber.test(group))) {
        if (direct && (action === '名单' || action === '列表')) return '私聊格式是「跑商名单 群号」。'
        return direct ? '私聊时先写群号，再写 QQ 号。发「跑商权限」看用法。' : '没能确认当前群号。'
      }

      const db = database()
      if (!db) return '数据库还没连上，暂时没法管理跑商权限。'
      try {
        if (action === '群列表' || action === '名单' || action === '列表') {
          if (parts.length > 1 || (parts.length && !/^[1-9]\d{0,3}$/.test(parts[0]))) return '页码从 1 开始。在群里只能看本群名单。'
          return await listGrants(db, group, Number(parts[0] || 1), direct)
        }
        if (!['授权', '撤销', '查询'].includes(action)) return instructions(direct)
        const uid = parts[0]?.replace(/^@/, '')
        if (parts.length !== 1 || !qqNumber.test(uid)) {
          return direct ? '私聊格式是「跑商权限 ' + action + ' 群号 QQ号」。' : '一次只填一个 QQ 号或 @一位玩家。要管理其他群，请私聊我。'
        }
        if (uid === TRADE_OWNER_QQ) return '管理员群聊、私聊都能用，无需授权，也不能撤销。'
        return await withPlayer(uid, async () => {
          const exists = await hasGrant(db, group, uid)
          const who = '群 ' + group + ' · QQ ' + uid
          if (action === '查询') return exists ? who + ' 已授权。' : who + ' 未授权。'
          if (action === '授权') {
            if (!exists) await db.create(table, { groupId: group, uid })
            return who + ' 已授权。玩家在这个群发「跑商配置帮助」就能开始。'
          }
          if (exists) await db.remove(table, { groupId: group, uid })
          cancelPending(uid, group)
          return exists ? who + ' 已撤销，原档案保留。' : who + ' 未授权，无需撤销。'
        })
      } catch (err) {
        ctx.logger('resonance-trade').warn('跑商权限操作失败 (%s)', err?.name ?? 'Error')
        return '没能核对跑商权限。稍后再查一下授权名单。'
      }
    })
  }
}
