// Firebase Realtime Database + 구글 로그인 저장소. store-fake.mjs와 같은 모양이다
// 쓰기 권한은 database.rules.json이 정한다: 리그는 선생님만, 방의 점수·경기 끝은 코드를 아는 심판도
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js'
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js'
import { getDatabase, ref, get, set, update, remove, onValue, runTransaction } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js'
import { firebaseConfig } from './firebase-config.mjs'
import { sanitizeRoom, sanitizeLeague } from './logic.mjs'

export function createFirebaseStore() {
  const app = initializeApp(firebaseConfig)
  const auth = getAuth(app)
  const db = getDatabase(app)
  const r = (path) => ref(db, path)
  const toUser = (u) => (u ? { uid: u.uid, name: u.displayName || u.email || '선생님' } : null)

  // 방 전체를 트랜잭션으로 고친다(선생님 계정만 규칙상 가능). fn이 false면 쓰지 않는다
  const changeRoom = async (code, fn) => {
    let ok = false
    await runTransaction(r('rooms/' + code), (room) => {
      if (!room) return undefined
      room.courts = room.courts || {}
      room.results = room.results || {}
      if (fn(room) === false) { ok = false; return undefined }
      ok = true
      return room
    })
    return ok
  }

  return {
    async signIn() { await signInWithPopup(auth, new GoogleAuthProvider()) },
    async signOut() { await signOut(auth) },
    onUser(cb) { return onAuthStateChanged(auth, (u) => cb(toUser(u))) },
    onConnection(cb) {
      let first = true
      // 처음 붙기 전 잠깐의 false는 끊김이 아니다
      return onValue(r('.info/connected'), (s) => { if (s.val() || !first) cb(!!s.val()); first = false })
    },

    async listLeagues(uid) {
      const s = await get(r(`teachers/${uid}/leagues`))
      return Object.values(s.val() || {}).map(sanitizeLeague).sort((a, b) => b.updatedAt - a.updatedAt)
    },
    async saveLeague(uid, league) { await set(r(`teachers/${uid}/leagues/${league.id}`), { ...league, updatedAt: Date.now() }) },
    // 리그를 트랜잭션으로 고친다. 전광판과 선생님 화면이 동시에 써도 서로의 변경을 덮어쓰지 않게. fn이 false면 쓰지 않는다
    async changeLeague(uid, leagueId, fn) {
      let ok = false
      await runTransaction(r(`teachers/${uid}/leagues/${leagueId}`), (raw) => {
        if (!raw) { ok = false; return raw } // 캐시가 비어 null이 먼저 오면 null을 돌려줘야 서버 값으로 다시 부른다
        const next = fn(sanitizeLeague(raw))
        if (next === false) { ok = false; return undefined }
        ok = true
        return JSON.parse(JSON.stringify({ ...next, updatedAt: Date.now() }))
      })
      return ok
    },
    async deleteLeague(uid, leagueId) { await remove(r(`teachers/${uid}/leagues/${leagueId}`)) },
    watchLeague(uid, leagueId, cb) {
      return onValue(r(`teachers/${uid}/leagues/${leagueId}`), (s) => cb(s.exists() ? sanitizeLeague(s.val()) : null))
    },

    async createRoom(uid, init) {
      let code
      do code = String(Math.floor(Math.random() * 1e6)).padStart(6, '0')
      while ((await get(r('rooms/' + code))).exists())
      const createdAt = Date.now()
      await set(r('rooms/' + code), { ...init, owner: uid, createdAt })
      await set(r(`teachers/${uid}/rooms/${code}`), createdAt)
      return code
    },
    async myRooms(uid) {
      const s = await get(r(`teachers/${uid}/rooms`))
      return Object.entries(s.val() || {}).map(([code, createdAt]) => ({ code, createdAt: Number(createdAt) || 0 }))
    },
    watchRoom(code, cb) {
      return onValue(r('rooms/' + code), (s) => cb(s.exists() ? sanitizeRoom(s.val()) : null), () => cb(null))
    },

    // 심판: 코트 한 칸만 트랜잭션으로 고친다. 끊겨 있어도 SDK가 들고 있다가 다시 붙으면 보낸다
    async tap(code, court, side, delta) {
      await runTransaction(r(`rooms/${code}/courts/${court}`), (c) => {
        if (!c || c.ended) return undefined
        const key = side === 'a' ? 'sa' : 'sb'
        c[side] = c[side] || {}
        c[side][key] = Math.min(999, Math.max(0, (c[side][key] || 0) + delta))
        c.lastTap = { side, delta, at: Date.now() }
        return c
      })
    },
    async endMatch(code, court) {
      let done = null
      await runTransaction(r(`rooms/${code}/courts/${court}`), (c) => {
        if (!c || c.ended) return undefined
        c.ended = true
        done = { matchId: c.matchId, sa: c.a?.sa || 0, sb: c.b?.sb || 0 }
        return c
      })
      if (done) await set(r(`rooms/${code}/results/${done.matchId}`), { sa: done.sa, sb: done.sb, endedAt: Date.now(), synced: false })
    },
    async setScore(code, court, sa, sb) {
      return changeRoom(code, (room) => {
        const c = room.courts[court]
        if (!c) return false
        c.a.sa = sa; c.b.sb = sb
        if (room.results[c.matchId]) Object.assign(room.results[c.matchId], { sa, sb })
      })
    },
    assign: (code, { court, matchId }, labels) => changeRoom(code, (room) => {
      if (room.closing) return false
      if (room.courts[court] || room.results[matchId] || Object.values(room.courts).some((c) => c?.matchId === matchId)) return false
      room.courts[court] = { matchId, a: { label: labels.a, sa: 0 }, b: { label: labels.b, sb: 0 }, ref: labels.ref ?? null, startedAt: Date.now(), lastTap: null, ended: false }
    }),
    // 전광판이 살아 있다는 표시. 방이 없으면 규칙이 막으니 닫힌 방을 되살리지 않는다
    async boardSeen(code, at = Date.now()) {
      try { await set(r(`rooms/${code}/boardSeen`), at); return true } catch { return false }
    },
    // 닫는 중: 전광판이 더 배정하지 않는다
    setClosing: (code) => changeRoom(code, (room) => { room.closing = true }),
    // matchId를 주면 그 경기가 아직 뛰는 중일 때만 비운다
    clearCourt: (code, court, matchId = null) => changeRoom(code, (room) => {
      const m = room.courts[court]
      if (matchId && (m?.matchId !== matchId || m.ended)) return false
      room.courts[court] = null
    }),
    markSynced: (code, matchId) => changeRoom(code, (room) => {
      if (!room.results[matchId]) return false
      room.results[matchId].synced = true
      for (const k of Object.keys(room.courts)) if (room.courts[k]?.matchId === matchId) room.courts[k] = null
    }),
    async publish(code, { queue, held = [], standings, ranks = [], progress = null, bracket = [], champion = null }) { await update(r('rooms/' + code), { queue, held, standings, ranks, progress, bracket, champion }) },
    async closeRoom(code) {
      const owner = auth.currentUser?.uid
      await remove(r('rooms/' + code))
      if (owner) await remove(r(`teachers/${owner}/rooms/${code}`))
    },
  }
}
