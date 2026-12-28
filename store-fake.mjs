// Firebase 없이 같은 브라우저의 탭끼리 주고받는 가짜 저장소 (?fake). 화면 개발과 시연용
// shortcut: localStorage 읽고-고치고-쓰기는 탭 사이에서 진짜 트랜잭션이 아니다, 실제 운영은 store-firebase.mjs
import { sanitizeRoom, sanitizeLeague } from './logic.mjs'

const ROOM = 'pesb:room:'
const LEAGUES = 'pesb:leagues:'

export function createFakeStore({ storage = globalThis.localStorage, channel = new BroadcastChannel('pesb') } = {}) {
  const watchers = new Map() // code -> Set(cb)
  const leagueWatchers = new Map() // uid/leagueId -> Set(cb)
  const userCbs = new Set()
  let user = null

  const read = (k) => { try { return JSON.parse(storage.getItem(k)) } catch { return null } }
  const emit = (code) => {
    const room = read(ROOM + code)
    for (const cb of watchers.get(code) || []) cb(room ? sanitizeRoom(room) : null)
  }
  const emitLeague = (key) => {
    const [uid, lid] = key.split('/')
    const l = (read(LEAGUES + uid) || {})[lid]
    for (const cb of leagueWatchers.get(key) || []) cb(l ? sanitizeLeague(l) : null)
  }
  const write = (code, room) => {
    if (room === null) storage.removeItem(ROOM + code)
    else storage.setItem(ROOM + code, JSON.stringify(room))
    emit(code)
    channel.postMessage({ room: code })
  }
  const writeLeagues = (uid, all, lid) => {
    storage.setItem(LEAGUES + uid, JSON.stringify(all))
    emitLeague(uid + '/' + lid)
    channel.postMessage({ league: uid + '/' + lid })
  }
  channel.onmessage = (e) => (e.data?.room ? emit(e.data.room) : e.data?.league && emitLeague(e.data.league))
  // 한 방을 읽고 고쳐 쓴다. fn이 false를 돌려주면 쓰지 않는다
  const change = async (code, fn) => {
    const room = read(ROOM + code)
    if (!room) return false
    if (fn(room) === false) return false
    write(code, room)
    return true
  }
  const leagues = (uid) => read(LEAGUES + uid) || {}

  return {
    async signIn() { user = { uid: 'demo', name: '시연' }; userCbs.forEach((cb) => cb(user)) },
    async signOut() { user = null; userCbs.forEach((cb) => cb(null)) },
    onUser(cb) { userCbs.add(cb); cb(user); return () => userCbs.delete(cb) },
    onConnection(cb) { cb(true); return () => {} },

    async listLeagues(uid) { return Object.values(leagues(uid)).map(sanitizeLeague).sort((a, b) => b.updatedAt - a.updatedAt) },
    async saveLeague(uid, league) {
      const all = leagues(uid)
      all[league.id] = { ...league, updatedAt: Date.now() }
      writeLeagues(uid, all, league.id)
    },
    async changeLeague(uid, leagueId, fn) {
      const all = leagues(uid)
      if (!all[leagueId]) return false
      const next = fn(sanitizeLeague(all[leagueId]))
      if (next === false) return false
      all[leagueId] = { ...next, updatedAt: Date.now() }
      writeLeagues(uid, all, leagueId)
      return true
    },
    async deleteLeague(uid, leagueId) {
      const all = leagues(uid)
      delete all[leagueId]
      writeLeagues(uid, all, leagueId)
    },

    watchLeague(uid, leagueId, cb) {
      const key = uid + '/' + leagueId
      if (!leagueWatchers.has(key)) leagueWatchers.set(key, new Set())
      leagueWatchers.get(key).add(cb)
      queueMicrotask(() => { if (leagueWatchers.get(key)?.has(cb)) emitLeague(key) })
      return () => leagueWatchers.get(key)?.delete(cb)
    },

    async createRoom(uid, init) {
      let code
      do code = String(Math.floor(Math.random() * 1e6)).padStart(6, '0')
      while (read(ROOM + code))
      write(code, { ...init, owner: uid, createdAt: Date.now(), courts: {}, queue: [], standings: [], results: {} })
      return code
    },
    async myRooms(uid) {
      const out = []
      for (let i = 0; i < storage.length; i++) {
        const k = storage.key(i)
        if (!k?.startsWith(ROOM)) continue
        const r = read(k)
        if (r?.owner === uid) out.push({ code: k.slice(ROOM.length), createdAt: r.createdAt || 0 })
      }
      return out
    },
    watchRoom(code, cb) {
      if (!watchers.has(code)) watchers.set(code, new Set())
      watchers.get(code).add(cb)
      queueMicrotask(() => { const r = read(ROOM + code); if (watchers.get(code)?.has(cb)) cb(r ? sanitizeRoom(r) : null) })
      return () => watchers.get(code)?.delete(cb)
    },

    tap: (code, court, side, delta) => change(code, (room) => {
      const c = room.courts?.[court]
      if (!c || c.ended) return false
      const key = side === 'a' ? 'sa' : 'sb'
      c[side][key] = Math.min(999, Math.max(0, (c[side][key] || 0) + delta))
      c.lastTap = { side, delta, at: Date.now() }
    }),
    setScore: (code, court, sa, sb) => change(code, (room) => {
      const c = room.courts?.[court]
      if (!c) return false
      c.a.sa = sa; c.b.sb = sb
      if (room.results?.[c.matchId]) Object.assign(room.results[c.matchId], { sa, sb })
    }),
    endMatch: (code, court) => change(code, (room) => {
      const c = room.courts?.[court]
      if (!c || c.ended) return false
      c.ended = true
      room.results = room.results || {}
      room.results[c.matchId] = { sa: c.a.sa, sb: c.b.sb, endedAt: Date.now(), synced: false }
    }),
    assign: (code, { court, matchId }, labels) => change(code, (room) => {
      room.courts = room.courts || {}
      if (room.closing) return false
      // 전광판 탭이 둘이어도 같은 경기가 두 코트에 들어가지 않게 방 전체를 본다
      if (room.courts[court] || room.results?.[matchId] || Object.values(room.courts).some((c) => c?.matchId === matchId)) return false
      room.courts[court] = { matchId, a: { label: labels.a, sa: 0 }, b: { label: labels.b, sb: 0 }, ref: labels.ref ?? null, startedAt: Date.now(), lastTap: null, ended: false }
    }),
    boardSeen: (code, at = Date.now()) => change(code, (room) => { room.boardSeen = at }),
    setClosing: (code) => change(code, (room) => { room.closing = true }),
    // matchId를 주면 그 경기가 아직 뛰는 중일 때만 비운다
    clearCourt: (code, court, matchId = null) => change(code, (room) => {
      const m = room.courts?.[court]
      if (matchId && (m?.matchId !== matchId || m.ended)) return false
      if (room.courts) room.courts[court] = null
    }),
    markSynced: (code, matchId) => change(code, (room) => {
      if (!room.results?.[matchId]) return false
      room.results[matchId].synced = true
      for (const k of Object.keys(room.courts || {})) if (room.courts[k]?.matchId === matchId) room.courts[k] = null
    }),
    publish: (code, { queue, held = [], standings, ranks = [], progress = null, bracket = [], champion = null }) => change(code, (room) => { room.queue = queue; room.held = held; room.standings = standings; room.ranks = ranks; room.progress = progress; room.bracket = bracket; room.champion = champion }),
    async closeRoom(code) { write(code, null) },
  }
}
