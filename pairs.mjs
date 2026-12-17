// 짝 바꾸기 리그: 모두가 모두와 한 번씩 짝이 되고 승점은 개인에게 쌓인다
// 승점은 저장하지 않고 경기 기록과 출석 기록에서 매번 다시 계산한다 (출석을 나중에 고쳐도 맞게)

export function pairPoints(own, other) {
  return own > other ? 3 : own < other ? 2 : 2.5
}

const finished = (g) => Number.isInteger(g.sa) && Number.isInteger(g.sb)

// 아이마다 짝별로 처음 점수를 받은 경기 하나만 센다
export function credits(cls) {
  const out = new Map()
  const give = (p, q, v) => {
    if (!out.has(p)) out.set(p, new Map())
    const m = out.get(p)
    if (!m.has(q)) m.set(q, v)
  }
  for (const g of cls.games) {
    if (!finished(g)) continue
    for (const [s, own, other] of [[g.a, g.sa, g.sb], [g.b, g.sb, g.sa]]) {
      if (!s.pair) continue
      for (const p of s.pair) {
        const q = s.pair[0] === p ? s.pair[1] : s.pair[0]
        if (s.players.includes(p)) give(p, q, { gameId: g.id, pts: pairPoints(own, other), played: true })
        else if (cls.days[g.date]?.[p] === 'unexcused') give(p, q, { gameId: g.id, pts: 0, played: false })
      }
    }
  }
  return out
}

export function classStandings(cls) {
  const cr = credits(cls)
  const ids = new Set(cls.students.map((s) => s.id))
  const rows = cls.students.map((s) => {
    const mine = cr.get(s.id) || new Map()
    let pts = 0, games = 0
    for (const v of mine.values()) { pts += v.pts; if (v.played) games++ }
    const left = [...ids].filter((q) => q !== s.id && !mine.has(q)).length
    return { id: s.id, name: s.name, pts, games, left }
  })
  rows.sort((x, y) => y.pts - x.pts || x.name.localeCompare(y.name, 'ko'))
  rows.forEach((r, i) => { r.rank = i > 0 && rows[i - 1].pts === r.pts ? rows[i - 1].rank : i + 1 })
  return rows
}

export function classProgress(cls) {
  const cr = credits(cls)
  const ids = cls.students.map((s) => s.id)
  let done = 0
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
    if (cr.get(ids[i])?.has(ids[j]) && cr.get(ids[j])?.has(ids[i])) done++
  }
  return { done, total: (ids.length * (ids.length - 1)) / 2 }
}

// ---------- 대진 고르기 ----------
// 코트가 빌 때마다 부른다. 남은 짝이 많은 아이를 먼저 잡고 빈자리는 실력이 비슷한 용병으로 채운다

function pickContext(cls, date, busy) {
  const cr = credits(cls)
  const day = cls.days[date] || {}
  const ids = cls.students.map((s) => s.id)
  const skill = Object.fromEntries(cls.students.map((s) => [s.id, s.skill]))
  const status = (p) => day[p] || 'present'
  const needs = (p, q) => p !== q && !cr.get(p)?.has(q)
  const left = Object.fromEntries(ids.map((p) => [p, ids.filter((q) => needs(p, q)).length]))
  const seqs = Object.values(cls.lastPlayed)
  const latest = seqs.length ? Math.max(...seqs) : null
  const recent = (p) => latest !== null && cls.lastPlayed[p] === latest
  const met = new Map()
  for (const g of cls.games) {
    if (!finished(g)) continue
    for (const x of g.a.players) for (const y of g.b.players) for (const k of [x + '|' + y, y + '|' + x]) met.set(k, (met.get(k) || 0) + 1)
  }
  const taken = new Set(busy)
  const free = (p) => status(p) === 'present' && !taken.has(p)
  return { ids, skill, status, needs, left, recent, met, taken, free, helperCount: cls.helperCount || {} }
}

function pairCandidates(cx, absentTaken) {
  const { ids, status, needs, left, recent, free } = cx
  const out = []
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
    const p = ids[i], q = ids[j], sp = status(p), sq = status(q)
    if (sp === 'excused' || sq === 'excused' || (sp === 'unexcused' && sq === 'unexcused')) continue
    const ok = (x, s) => (s === 'unexcused' ? !absentTaken.has(x) && !cx.taken.has(x) : free(x))
    if (!ok(p, sp) || !ok(q, sq)) continue
    const needers = [[p, q], [q, p]].filter(([x, y]) => status(x) === 'present' && needs(x, y)).map(([x]) => x)
    if (!needers.length) continue
    const present = [p, q].filter((x) => status(x) === 'present')
    // 미인정결석생도 출석한 것처럼 우선순위에 넣는다 (그날 다른 아이들만큼 짝 경기가 열리게)
    const counted = [[p, q], [q, p]].filter(([x, y]) => status(x) !== 'excused' && needs(x, y)).map(([x]) => x)
    const score = counted.reduce((a, x) => a + left[x], 0) - (present.some(recent) ? 1000 : 0)
    out.push({ pair: [p, q], present, absent: [p, q].filter((x) => status(x) === 'unexcused'), score, gain: needers.length })
  }
  return out.sort((x, y) => y.score - x.score || (x.pair.join() < y.pair.join() ? -1 : 1))
}

// 용병 우선순위: 다 끝낸 아이 → 남은 짝이 적은 아이 → 용병을 적게 뛴 아이 → 방금 안 뛴 아이
function helperOrder(cx) {
  return (x, y) => (cx.left[x] === 0 ? 0 : 1) - (cx.left[y] === 0 ? 0 : 1) || cx.left[x] - cx.left[y] ||
    (cx.helperCount[x] || 0) - (cx.helperCount[y] || 0) || (cx.recent(x) ? 1 : 0) - (cx.recent(y) ? 1 : 0) || (x < y ? -1 : 1)
}

function pickOne(cls, cx, absentTaken) {
  const cands = pairCandidates(cx, absentTaken)
  if (!cands.length) return null
  const freeCount = cx.ids.filter(cx.free).length
  // 점수 받을 아이가 가장 많은 조합을 고른다. 같으면 우선순위 점수 합 → 상대로 덜 만난 쪽
  // (첫 짝만 먼저 정하면 남은 짝과 겹쳐서 용병 셋에 한 명만 점수 받는 경기가 생긴다)
  let first = null, second = null, best = null
  for (const f of cands) {
    const metSum = (c) => c.present.reduce((a, x) => a + f.present.reduce((b, y) => b + (cx.met.get(x + '|' + y) || 0), 0), 0)
    const sec = freeCount >= 4
      ? cands.filter((c) => !c.pair.some((x) => f.pair.includes(x))).sort((x, y) => y.score - x.score || metSum(x) - metSum(y))[0] || null
      : null
    const key = [f.gain + (sec ? sec.gain : 0), f.score + (sec ? sec.score : -1e6)]
    if (!best || key[0] > best[0] || (key[0] === best[0] && key[1] > best[1])) { best = key; first = f; second = sec }
  }
  const order = helperOrder(cx)
  const inGame = new Set([...first.present, ...(second ? second.present : [])])
  const pool = () => cx.ids.filter((x) => cx.free(x) && !inGame.has(x)).sort(order)
  const standIn = (absentId) => {
    const h = pool().sort((x, y) => Math.abs(cx.skill[x] - cx.skill[absentId]) - Math.abs(cx.skill[y] - cx.skill[absentId]) || order(x, y))[0]
    if (h) inGame.add(h)
    return h
  }
  const helpers = []
  const sideOf = (c) => {
    const players = c.pair.map((x) => {
      if (!c.absent.includes(x)) return x
      const h = standIn(x)
      if (h) helpers.push(h)
      return h
    })
    return players.every(Boolean) ? { pair: [...c.pair], players } : null
  }
  const a = sideOf(first)
  if (!a) return null
  let b
  if (second) b = sideOf(second)
  else {
    // 남은 짝으로 상대를 못 만들면 용병 둘이 실력 합을 맞춰 상대가 된다
    const target = first.pair.reduce((s, x) => s + cx.skill[x], 0)
    const p = pool()
    let best = null
    for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) {
      const d = Math.abs(cx.skill[p[i]] + cx.skill[p[j]] - target)
      if (!best || d < best.d) best = { d, players: [p[i], p[j]] }
    }
    if (best) { b = { pair: null, players: best.players }; helpers.push(...best.players) }
  }
  if (!b) return null
  for (const x of [...a.players, ...b.players]) cx.taken.add(x)
  for (const c of [first, second]) if (c) c.absent.forEach((x) => absentTaken.add(x))
  return { a, b, helpers }
}

export function pickGames(cls, { date, count, busy }) {
  const cx = pickContext(cls, date, busy)
  const absentTaken = new Set()
  const out = []
  for (let k = 0; k < count; k++) {
    const g = pickOne(cls, cx, absentTaken)
    if (!g) break
    out.push(g)
  }
  return out
}

export function pickRef(cls, { date, busy, used, fixedRefs }) {
  const day = cls.days[date] || {}
  const ids = new Set(cls.students.map((s) => s.id))
  const ok = (p) => ids.has(p) && !day[p] && !busy.has(p) && !used.has('student:' + p)
  const fixed = fixedRefs.find(ok)
  if (fixed) return { kind: 'student', id: fixed }
  const rc = (p) => cls.refCount['student:' + p] || 0
  const pick = [...ids].filter(ok).sort((x, y) => rc(x) - rc(y) || (x < y ? -1 : 1))[0]
  return pick ? { kind: 'student', id: pick } : null
}

// ---------- 전광판(호스트) 흐름 ----------
// logic.mjs의 syncResults planAssignments applyAssignment boardSummary가 짝 리그일 때 부른다

const SHOW_END_MS = 4000
const ORPHAN_MS = 10000 // 방금 넣은 경기는 방 소식이 늦게 와도 지우지 않는다
const LOST_MS = 60000

export const todayClass = (league) => league.classes.find((c) => c.id === league.today?.classId) || null

function liveGameIds(room) {
  return new Set(Object.values(room.courts).filter(Boolean).map((c) => c.matchId))
}

// 코트에서 뛰는 아이 + 그 경기에 짝으로 걸린 미인정결석생 + 지금 심판 보는 아이
function busyOf(cls, room, courtRefs = {}) {
  const live = liveGameIds(room)
  const out = new Set(cls.games.filter((g) => live.has(g.id)).flatMap((g) => [...g.a.players, ...g.b.players, ...(g.a.pair || []), ...(g.b.pair || [])]))
  for (const [c, r] of Object.entries(courtRefs)) if (room.courts[c] && r) out.add(r.id)
  return out
}

function sideLabel(side, names) {
  return side.players.map((p) => (names[p] || '?') + (side.pair?.includes(p) ? '' : '(용병)')).join('·')
}

const nameMap = (cls) => Object.fromEntries(cls.students.map((s) => [s.id, s.name]))

export function pairsSync(league, room, now) {
  const L = structuredClone(league)
  const syncs = []
  let dirty = false
  for (const [matchId, r] of Object.entries(room.results)) {
    if (r.synced || now - r.endedAt < SHOW_END_MS) continue
    const cls = L.classes.find((c) => c.games.some((x) => x.id === matchId))
    // 리그 소식이 방보다 늦게 올 수 있으니 1분은 기다린다. 그래도 없으면 버린다
    if (!cls && now - r.endedAt < LOST_MS) continue
    const g = cls?.games.find((x) => x.id === matchId)
    if (g && g.sa === null) {
      g.sa = r.sa; g.sb = r.sb
      const seq = Math.max(0, ...Object.values(cls.lastPlayed)) + 1
      for (const p of [...g.a.players, ...g.b.players, ...(g.a.pair || []), ...(g.b.pair || [])]) cls.lastPlayed[p] = seq
    }
    for (const [c, court] of Object.entries(room.courts)) if (court?.matchId === matchId) delete L.courtRefs[c]
    syncs.push(matchId)
  }
  const live = liveGameIds(room)
  for (const cls of L.classes) {
    const keep = cls.games.filter((g) => g.sa !== null || live.has(g.id) || room.results[g.id] || now - (g.at || 0) < ORPHAN_MS)
    if (keep.length !== cls.games.length) { cls.games = keep; dirty = true }
  }
  return { league: L, syncs, dirty }
}

function nextGameNo(league) {
  let max = 0
  for (const c of league.classes) for (const g of c.games) { const m = /^p(\d+)$/.exec(g.id); if (m) max = Math.max(max, Number(m[1])) }
  return max + 1
}

export function pairsPlan(league, room) {
  const cls = todayClass(league)
  if (!cls) return []
  const date = league.today.date
  const freeCourts = []
  for (let c = 1; c <= room.settings.courts; c++) if (!room.courts[c]) freeCourts.push(c)
  const busy = busyOf(cls, room, league.courtRefs)
  const picks = pickGames(cls, { date, count: freeCourts.length, busy })
  const refBusy = new Set([...busy, ...picks.flatMap((p) => [...p.a.players, ...p.b.players])])
  const used = new Set(Object.entries(league.courtRefs).filter(([c]) => room.courts[c]).map(([, r]) => r.kind + ':' + r.id))
  const names = nameMap(cls)
  const no = nextGameNo(league)
  return picks.map((p, i) => {
    const ref = pickRef(cls, { date, busy: refBusy, used, fixedRefs: league.fixedRefs })
    if (ref) used.add('student:' + ref.id)
    return {
      court: freeCourts[i], matchId: 'p' + (no + i), ref, game: { a: p.a, b: p.b }, helpers: p.helpers,
      labels: { a: sideLabel(p.a, names), b: sideLabel(p.b, names), ref: ref ? names[ref.id] ?? null : null },
    }
  })
}

// 다른 전광판이 그사이 같은 경기를 넣었거나 같은 짝을 이미 끝냈으면 이 배정은 낡았다
function staleAssignment(cls, a) {
  if (cls.games.some((g) => g.id === a.matchId)) return true
  const kids = [...a.game.a.players, ...a.game.b.players, ...(a.game.a.pair || []), ...(a.game.b.pair || [])]
  if (cls.games.some((g) => !finished(g) && [...g.a.players, ...g.b.players].some((p) => kids.includes(p)))) return true
  const cr = credits(cls)
  return [a.game.a, a.game.b].some((s) => s.pair && cr.get(s.pair[0])?.has(s.pair[1]) && cr.get(s.pair[1])?.has(s.pair[0]))
}

// 낡은 배정이면 false (전광판은 방에 넣지 않는다)
export function pairsApply(league, a, now) {
  const L = structuredClone(league)
  const cls = todayClass(L)
  if (!cls) return L
  if (staleAssignment(cls, a)) return false
  cls.games.push({ id: a.matchId, date: L.today.date, a: a.game.a, b: a.game.b, sa: null, sb: null, at: now })
  for (const h of a.helpers || []) cls.helperCount[h] = (cls.helperCount[h] || 0) + 1
  if (a.ref) {
    const key = 'student:' + a.ref.id
    cls.refCount[key] = (cls.refCount[key] || 0) + 1
    L.courtRefs[a.court] = a.ref
  }
  return L
}

export function pairsSummary(league, room) {
  const cls = todayClass(league)
  const ordered = cls ? [cls, ...league.classes.filter((c) => c !== cls)] : league.classes
  const ranks = ordered.map((c) => ({ name: c.name, rows: classStandings(c).map((r) => ({ label: r.name, pts: r.pts, games: r.games })) }))
  if (!cls) return { queue: [], standings: [], ranks, progress: null }
  const names = nameMap(cls)
  // 다음 순서는 지금 코트의 경기가 끝났다고 치고 고른다. 지금 쉬는 아이로만 고르면 모두 뛰는 중일 때 비어 버린다
  const live = liveGameIds(room)
  const onCourt = cls.games.filter((g) => live.has(g.id) && !finished(g))
  const seq = Math.max(0, ...Object.values(cls.lastPlayed)) + 1
  const after = {
    ...cls,
    games: cls.games.map((g) => (onCourt.includes(g) ? { ...g, sa: 1, sb: 0 } : g)),
    lastPlayed: { ...cls.lastPlayed, ...Object.fromEntries(onCourt.flatMap((g) => [...g.a.players, ...g.b.players]).map((p) => [p, seq])) },
  }
  const queue = pickGames(after, { date: league.today.date, count: 3, busy: new Set() })
    .map((p, i) => ({ matchId: 'q' + (i + 1), aLabel: sideLabel(p.a, names), bLabel: sideLabel(p.b, names) }))
  return { queue, standings: [], ranks, progress: classProgress(cls) }
}
