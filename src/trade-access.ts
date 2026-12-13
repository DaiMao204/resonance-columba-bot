import type { Context, Session, h } from 'koishi'

// 只有 OneBot 的数字 ID 是这里要核对的 QQ 号。
export const TRADE_OWNER_QQ = '1443197830'
export const accessCommands = ['跑商权限', '跑商授权', '跑商撤销', '跑商名单']
const table = 'resonance_trade_grant'
export const qqNumber = /^[1-9]\d{4,11}$/
const pageSize = 20
// 旧表的纯数字 uid 仍表示单独授权。内部标记不会与有效 QQ 号重叠。
const allMembers = '*'
const exception = (uid: string) => '!' + uid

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

async function groupEnabled(db: Context['database'], groupId: string) {
  return (await db.get(table, { groupId, uid: allMembers })).length > 0
}

async function playerAccess(db: Context['database'], groupId: string, uid: string) {
  const rows = await db.get(table, { groupId, uid: [allMembers, uid, exception(uid)] })
  const keys = new Set(rows.map(row => row.uid))
  return { all: keys.has(allMembers), individual: keys.has(uid), blocked: keys.has(exception(uid)) }
}

export async function tradeDenial(session: Session, db?: Context['database']) {
  if (isTradeOwner(session)) return
  if (session.platform !== 'onebot' || !qqNumber.test(session.userId)) return '个性化跑商只对获授权的QQ账号开放。'
  if (session.isDirect) return '个性化跑商的私聊目前仅对管理员开放'
  const group = tradeGroup(session)
  if (!group) return '未能确认群号，请联系管理员'
  if (!db) return '授权数据库连接失败，请联系管理员'
  const { all, individual, blocked } = await playerAccess(db, group, session.userId)
  if (blocked || (!all && !individual)) return '你在这个群还没开通个性化跑商，请联系管理员'
}

function instructions(direct: boolean) {
  if (direct) return `跑商权限设置（仅管理员可设置）
私聊除群列表外需填群号，实时生效
跑商授权 群号 全群
跑商撤销 群号 全群
跑商权限 查询 群号 全群
跑商授权 群号 QQ号
跑商撤销 群号 QQ号
跑商权限 查询 群号 QQ号
跑商名单 群号
跑商权限 群列表
关闭全群授权后，单独授权仍有效。全群开放期间单独撤销的玩家，需重新授权才能用。`
  return `跑商权限设置（仅管理员可设置）
群内不用填群号，QQ号可换成@玩家，实时生效
跑商授权 全群
跑商撤销 全群
跑商权限 查询 全群
跑商授权 QQ号
跑商撤销 QQ号
跑商权限 查询 QQ号
跑商名单
（仅私聊）跑商权限 群列表
关闭全群授权后，单独授权仍有效。全群开放期间单独撤销的玩家，需重新授权才能用。`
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
    ? (await db.select(table).where({ groupId: group, uid: { $ne: allMembers } }).orderBy('uid').limit(offset, pageSize + 1).execute()).map(x => x.uid)
    : (await db.select(table).where({ $or: [{ uid: allMembers }, { uid: qqNumber }] })
      .groupBy('groupId').orderBy('groupId').limit(offset, pageSize + 1).execute()).map(x => x.groupId)
  if (!ids.length && page > 1) return '这一页没有记录。'
  if (!ids.length && !group) return '目前没有给任何群的玩家授权。'
  const next = group ? '跑商名单 ' + (direct ? group + ' ' : '') : '跑商权限 群列表 '
  const visible = ids.slice(0, pageSize)
  const enabled = new Set((await db.get(table, { groupId: group ? [group] : visible, uid: allMembers })).map(x => x.groupId))
  const listName = group ? '群 ' + group + (enabled.has(group) ? ' · 全群已授权' : ' · 未开启全群授权') : '有授权玩家的群'
  const allowed = visible.filter(id => qqNumber.test(id)).join('、')
  const blocked = visible.filter(id => id.startsWith('!')).map(id => id.slice(1)).join('、')
  const grantList = group
    ? '单独授权：' + (allowed || '无') + '\n例外（已禁用）：' + (blocked || '无')
    : visible.map(id => enabled.has(id) ? id + '（全群）' : id).join('、')
  if (ids.length > pageSize) return listName + ' · 第 ' + page + ' 页\n' + grantList + '\n下一页发「' + next + (page + 1) + '」。'
  return listName + ' · 第 ' + page + ' 页\n' + grantList
}

type CancelPending = (group: string, lostAccess: (uid: string) => boolean) => void

async function setGroupAccess(db: Context['database'], group: string, action: string, cancelPending: CancelPending) {
  const enabled = await groupEnabled(db, group)
  if (action === '查询') return enabled ? '群 ' + group + ' 已开启全群授权。' : '群 ' + group + ' 未开启全群授权。'
  const marker = { groupId: group, uid: allMembers }
  if (action === '授权') {
    if (!enabled) await db.create(table, marker)
    return '群 ' + group + ' 已开启全群授权。新成员也能直接用，单独撤销的玩家除外。'
  }
  if (!enabled) return '群 ' + group + ' 未开启全群授权，无需撤销。'
  const keep = new Set((await db.get(table, { groupId: group, uid: qqNumber })).map(row => row.uid))
  await db.remove(table, marker)
  cancelPending(group, uid => !keep.has(uid))
  return '群 ' + group + ' 已撤销全群授权。单独授权、例外名单和跑商档案均保留。'
}

// 个人授权与例外互斥。替换已有记录时一起提交，避免切换过程中短暂放行。
async function replacePlayerAccess(db: Context['database'], groupId: string, add: string, remove?: string) {
  if (!remove) return db.create(table, { groupId, uid: add })
  await db.withTransaction(async tx => {
    await tx.create(table, { groupId, uid: add })
    await tx.remove(table, { groupId, uid: remove })
  })
}

export function registerTradeAccess(
  ctx: Context, database: () => Context['database'],
  withGroup: (group: string | undefined, run: () => Promise<string>) => Promise<string>,
  cancelPending: CancelPending,
) {
  for (const name of accessCommands) {
    ctx.command(`${name} [args:elements]`).action(async ({ session }, args = []) => {
      if (!isTradeOwner(session)) return '只有跑商管理员能查看或修改授权。'
      const parts = tokens(args)
      if (!parts) return '请填 QQ 号、@一位玩家，或直接写「全群」。'
      const action = name === '跑商权限' ? parts.shift() : name.slice(2)
      const direct = session.isDirect === true
      if (!action || action === '帮助') return instructions(direct)
      if (action === '群列表' && !direct) return '群列表只在私聊里显示。'
      const group = action === '群列表' ? undefined : direct ? parts.shift() : tradeGroup(session)
      if (action !== '群列表' && (!group || !qqNumber.test(group))) {
        if (direct && (action === '名单' || action === '列表')) return '私聊格式是「跑商名单 群号」。'
        return direct ? '私聊时先写群号，再写 QQ 号或「全群」。发「跑商权限」看用法。' : '没能确认当前群号。'
      }

      const db = database()
      if (!db) return '数据库还没连上，暂时没法管理跑商权限。'
      try {
        if (action === '群列表' || action === '名单' || action === '列表') {
          if (parts.length > 1 || (parts.length && !/^[1-9]\d{0,3}$/.test(parts[0]))) return '页码从 1 开始。在群里只能看本群名单。'
          return await withGroup(group, () => listGrants(db, group, Number(parts[0] || 1), direct))
        }
        if (!['授权', '撤销', '查询'].includes(action)) return instructions(direct)
        if (parts.length === 1 && parts[0] === '全群') {
          return await withGroup(group, () => setGroupAccess(db, group, action, cancelPending))
        }
        const uid = parts[0]?.replace(/^@/, '')
        if (parts.length !== 1 || !qqNumber.test(uid)) {
          return direct ? '私聊格式是「跑商权限 ' + action + ' 群号 QQ号」，QQ 号可换成「全群」。' : '一次只填一个 QQ 号、@一位玩家或写「全群」。要管理其他群，请私聊我。'
        }
        if (uid === TRADE_OWNER_QQ) return '管理员群聊、私聊都能用，无需授权，也不能撤销。'
        return await withGroup(group, async () => {
          const { all, individual, blocked } = await playerAccess(db, group, uid)
          const who = '群 ' + group + ' · QQ ' + uid
          if (action === '查询') {
            if (blocked) return who + ' 已单独撤销，在本群的例外名单里。'
            if (individual) return who + ' 已授权（单独授权）。'
            return all ? who + ' 已授权（全群授权）。' : who + ' 未授权。'
          }
          if (action === '授权') {
            if (!individual) await replacePlayerAccess(db, group, uid, blocked ? exception(uid) : undefined)
            if (all) return who + ' 已授权。关闭全群授权后仍可使用。'
            return who + ' 已授权。玩家在这个群发「跑商配置帮助」就能开始。'
          }
          if (blocked) return who + ' 已在例外名单里，无需重复撤销。'
          if (all) await replacePlayerAccess(db, group, exception(uid), individual ? uid : undefined)
          else if (individual) await db.remove(table, { groupId: group, uid })
          else return who + ' 未授权，无需撤销。'
          cancelPending(group, actor => actor === uid)
          if (all) return who + ' 已撤销。重新单独授权后才能在本群使用。'
          return who + ' 已撤销，原档案保留。'
        })
      } catch (err) {
        ctx.logger('resonance-trade').warn('跑商权限操作失败 (%s)', err?.name ?? 'Error')
        return '没能核对跑商权限。稍后再查一下授权名单。'
      }
    })
  }
}
