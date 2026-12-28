import { pairsSync, pairsPlan, pairsApply, pairsSummary, todayClass } from './pairs.mjs'

// 체육 수업 전광판의 순수 로직: DOM과 서버 없이 node 테스트와 브라우저에서 함께 쓴다

// ---------- 팀 짜기 ----------

function shuffle(list, rng) {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

// 실력 고르게일 때는 같은 실력끼리만 섞이도록 섞은 뒤 안정 정렬한다
function ordered(list, mode, rng) {
  const mixed = shuffle(list, rng)
  return mode === 'balanced' ? mixed.sort((a, b) => b.skill - a.skill) : mixed
}

// 지그재그(0,1,…,n-1,n-1,…,0) 순서로 팀을 돈다. 남녀를 이어서 한 줄로 돌리면 성비와 인원이 함께 고르게 맞는다
function snakeIndex(k, n) {
  const round = Math.floor(k / n)
  const pos = k % n
  return round % 2 === 0 ? pos : n - 1 - pos
}

export function makeTeams(students, { count, size, mode = 'random', mixGender = false }, rng = Math.random) {
  const n = students.length
  if (n === 0) return []
  const teamCount = Math.max(1, Math.min(n, count ? Math.floor(count) : Math.ceil(n / Math.max(1, size || 1))))
  const groups = mixGender
    ? [students.filter((s) => s.gender === 'm'), students.filter((s) => s.gender !== 'm')]
    : [students]
  const line = groups.flatMap((g) => ordered(g, mode, rng))
  const teams = Array.from({ length: teamCount }, (_, i) => ({ id: 't' + (i + 1), members: [] }))
  line.forEach((s, k) => teams[snakeIndex(k, teamCount)].members.push(s.id))
  return teams
}

export function teamStrength(team, studentsById) {
  return team.members.reduce((sum, id) => sum + (studentsById[id]?.skill || 0), 0)
}

// 선생님 화면에서 쓰는 팀 이름. 붙인 이름이 먼저고 세 명 이하면 팀원 이름 그대로 넘으면 순서대로 1팀 2팀
export function teamName(teams, id, studentsById) {
  const i = teams.findIndex((t) => t.id === id)
  if (i < 0) return ''
  const t = teams[i]
  if (t.name) return t.name
  return studentsById && t.members.length && t.members.length <= 3 ? teamLabel(t, studentsById) : `${i + 1}팀`
}

// 팀 리그 개인 승점: 팀이 이기면 3 비기면 2.5 지면 2를 그 팀 학생에게 준다.
// 미인정결석은 그날 경기 0점, 인정결석은 팀 결과를 그대로 받는다. 날짜 없는 예전 결과는 출석으로 친다
// shortcut: 지금 팀 소속으로 계산한다. 시즌 중 팀을 옮기면 옛 경기도 새 팀 결과로 바뀐다
export function personalStandings(league) {
  const days = league.days || {}
  const teamOf = new Map()
  for (const t of league.teams) for (const m of t.members) teamOf.set(m, t.id)
  const rows = league.students.map((s) => ({ id: s.id, name: s.name, team: teamOf.get(s.id) || null, pts: 0, games: 0, excused: 0, unexcused: 0 }))
  for (const r of rows) for (const d of Object.values(days)) { if (d[r.id] === 'excused') r.excused++; if (d[r.id] === 'unexcused') r.unexcused++ }
  for (const res of league.results) {
    for (const [side, mine, theirs] of [[res.a, res.sa, res.sb], [res.b, res.sb, res.sa]]) {
      const pts = mine > theirs ? 3 : mine < theirs ? 2 : 2.5
      for (const r of rows) {
        if (r.team !== side) continue
        const a = res.date ? days[res.date]?.[r.id] : undefined
        if (a === 'unexcused') continue
        r.pts += pts
        if (a !== 'excused') r.games++
      }
    }
  }
  rows.sort((x, y) => y.pts - x.pts || x.name.localeCompare(y.name, 'ko'))
  rows.forEach((r, i) => { r.rank = i > 0 && rows[i - 1].pts === r.pts ? rows[i - 1].rank : i + 1 })
  return rows
}

export function teamLabel(team, studentsById) {
  return team.members.map((id) => studentsById[id]?.name ?? '?').join(' · ')
}

// 명단 붙여넣기: 한 줄에 한 명 "이름 성별 실력". 성별·실력은 빠져도 된다
export function parseRoster(text) {
  return String(text).split(/\r?\n/).map((line) => line.trim().split(/[\s,]+/).filter(Boolean)).filter((p) => p.length).map(([name, ...rest]) => {
    const g = rest.find((x) => /^(남|여|m|f|M|F)$/.test(x))
    const n = rest.map(Number).find((x) => Number.isFinite(x))
    return { name: name.slice(0, 20), gender: g && /^(여|f|F)$/.test(g) ? 'f' : 'm', skill: n === undefined ? 3 : Math.min(5, Math.max(1, Math.round(n))) }
  })
}

// ---------- 대진과 순위 ----------

// 서클 방식: 첫 팀을 고정하고 나머지를 돌린다. 홀수면 빈자리(null)와 붙는 팀이 그 라운드에 쉰다
export function roundRobin(teamIds) {
  const list = teamIds.length % 2 ? [...teamIds, null] : [...teamIds]
  const n = list.length
  const matches = []
  for (let r = 0; r < n - 1; r++) {
    for (let i = 0; i < n / 2; i++) {
      const a = list[i], b = list[n - 1 - i]
      if (a && b) matches.push({ id: `L${r + 1}-${i + 1}`, a, b, round: r + 1, stage: 'league' })
    }
    list.splice(1, 0, list.pop())
  }
  return matches
}

// 단판 토너먼트. 2의 거듭제곱에 못 미치는 수만큼 상위 시드가 1라운드를 쉬고, 칸은 앞쪽과 뒤쪽을 짝짓는다
export function knockout(seeds) {
  if (seeds.length < 2) return []
  let size = 1
  while (size < seeds.length) size *= 2
  const byes = size - seeds.length
  const matches = []
  let round = 1
  const pair = (slots) => {
    const made = []
    for (let i = 0; i < slots.length / 2; i++) {
      const s1 = slots[i], s2 = slots[slots.length - 1 - i]
      const m = { id: `C${round}-${i + 1}`, a: s1.team ?? null, b: s2.team ?? null, round, stage: 'cup' }
      if (s1.from || s2.from) m.from = [s1.from ?? null, s2.from ?? null]
      made.push(m)
    }
    matches.push(...made)
    round++
    return made.map((m) => ({ from: m.id }))
  }
  let slots
  if (byes > 0) {
    const first = pair(seeds.slice(byes).map((team) => ({ team })))
    slots = [...seeds.slice(0, byes).map((team) => ({ team })), ...first]
  } else {
    slots = seeds.map((team) => ({ team }))
  }
  while (slots.length > 1) slots = pair(slots)
  return matches
}

function winnerOf(r) {
  if (!r || r.sa === r.sb) return null
  return r.sa > r.sb ? r.a : r.b
}

export function advanceKnockout(matches, results) {
  const byId = Object.fromEntries(results.map((r) => [r.matchId, r]))
  return matches.map((m) => {
    if (!m.from) return m
    const next = { ...m }
    if (m.from[0] && !next.a) next.a = winnerOf(byId[m.from[0]])
    if (m.from[1] && !next.b) next.b = winnerOf(byId[m.from[1]])
    return next
  })
}

export function standings(teamIds, results) {
  const rows = new Map(teamIds.map((team, order) => [team, { team, played: 0, win: 0, draw: 0, loss: 0, diff: 0, order }]))
  const h2h = new Map()
  for (const r of results) {
    const A = rows.get(r.a), B = rows.get(r.b)
    if (!A || !B) continue
    A.played++; B.played++
    A.diff += r.sa - r.sb; B.diff += r.sb - r.sa
    if (r.sa > r.sb) { A.win++; B.loss++ } else if (r.sa < r.sb) { B.win++; A.loss++ } else { A.draw++; B.draw++ }
    const w = winnerOf(r)
    if (w) {
      const key = w + '>' + (w === r.a ? r.b : r.a)
      h2h.set(key, (h2h.get(key) || 0) + 1)
    }
  }
  const sorted = [...rows.values()].sort((x, y) =>
    y.win - x.win || y.diff - x.diff ||
    (h2h.get(y.team + '>' + x.team) || 0) - (h2h.get(x.team + '>' + y.team) || 0) ||
    x.order - y.order)
  return sorted.map(({ order, ...r }, i) => ({ ...r, rank: i + 1 }))
}

// ---------- 코트 배정과 심판 배정 ----------

const refKey = (ref) => ref.kind + ':' + ref.id

// 미룬 경기의 두 팀
const awayTeams = (open, held = []) => new Set(open.filter((m) => held.includes(m.id)).flatMap((m) => [m.a, m.b]))

// 할 수 있는 경기를 먼저 할 순서로. front(돌아온 경기) → 나머지 → 미룬 팀이 낀 경기. 같은 줄에서는 방금 뛰지 않은 팀 먼저
// 미룬 경기(held)는 다른 경기가 다 떨어져야 나온다. 어느 팀 아이가 자리를 비웠는지는 모르니 두 팀 다 뒤로 보낸다
function openMatches({ matches, done, liveIds, held = [], front = [] }, recent = () => false) {
  const open = matches.filter((m) => m.a && m.b && !done.has(m.id) && !liveIds.has(m.id))
  const rest = open.filter((m) => !held.includes(m.id))
  if (!rest.length) return open.sort((x, y) => held.indexOf(x.id) - held.indexOf(y.id)) // 먼저 미룬 경기부터
  const away = awayTeams(open, held)
  const rank = (m) => (front.includes(m.id) ? front.indexOf(m.id) - front.length
    : (away.has(m.a) || away.has(m.b) ? 2 : 0) + (recent(m.a) || recent(m.b) ? 1 : 0))
  return rest.sort((x, y) => rank(x) - rank(y))
}

// 빈 코트마다 다음 경기와 심판을 고른다. 전광판(호스트)이 1초마다 부르고 결과를 트랜잭션으로 쓴다
export function nextAssignments(state) {
  const { courts, live = {}, refs = {}, matches, done, lastPlayed = {}, refCount = {}, fixedRefs = [], refUnit = 'team', teams, held, front } = state
  const byId = Object.fromEntries(matches.map((m) => [m.id, m]))
  const busy = new Set()
  const liveIds = new Set()
  for (const id of Object.values(live)) {
    if (!id || !byId[id]) continue
    liveIds.add(id)
    busy.add(byId[id].a); busy.add(byId[id].b)
  }
  // 지금 다른 코트 심판을 보는 팀도 뛸 수 없다 (학생 심판이면 그 학생의 팀)
  for (const [c, r] of Object.entries(refs)) {
    if (!r || !live[c]) continue
    const t = r.kind === 'team' ? r.id : teams.find((x) => x.members.includes(r.id))?.id
    if (t) busy.add(t)
  }
  const lastValues = Object.values(lastPlayed)
  const latest = lastValues.length ? Math.max(...lastValues) : null
  const recent = (t) => latest !== null && lastPlayed[t] === latest
  const picked = []
  const open = openMatches({ matches, done, liveIds, held, front }, recent)
  for (let court = 1; court <= courts; court++) {
    if (live[court]) continue
    const m = open.find((x) => !busy.has(x.a) && !busy.has(x.b)) // 고른 경기의 팀은 busy라 두 번 뽑히지 않는다
    if (!m) continue
    busy.add(m.a); busy.add(m.b)
    picked.push({ court, matchId: m.id, ref: null })
  }
  const away = awayTeams(matches.filter((m) => !done.has(m.id) && !liveIds.has(m.id)), held)
  const usedRefs = new Set(Object.values(refs).filter(Boolean).map(refKey))
  for (const p of picked) {
    const fixed = fixedRefs.find((id) => !usedRefs.has('student:' + id))
    let ref = fixed ? { kind: 'student', id: fixed } : null
    if (!ref) {
      // 자리를 비운 아이가 심판으로 불리지 않게 미룬 팀은 다른 팀이 없을 때만
      const resting = teams.filter((t) => !busy.has(t.id)), here = resting.filter((t) => !away.has(t.id))
      const restingTeams = here.length ? here : resting
      const pool = refUnit === 'student'
        ? restingTeams.flatMap((t) => t.members.map((id) => ({ kind: 'student', id })))
        : restingTeams.map((t) => ({ kind: 'team', id: t.id }))
      const free = pool.filter((r) => !usedRefs.has(refKey(r)))
      ref = free.reduce((best, r) => (!best || (refCount[refKey(r)] || 0) < (refCount[refKey(best)] || 0) ? r : best), null)
    }
    if (ref) usedRefs.add(refKey(ref))
    p.ref = ref
  }
  return picked
}

// ---------- 데이터 검사 (신뢰 경계) ----------
// 방은 코드만 알면 누구나 쓸 수 있으므로 읽을 때마다 모양을 다시 맞춘다

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '')
const score = (v) => (Number.isInteger(v) && v >= 0 && v <= 999 ? v : 0)
const intIn = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : null)
const clampInt = (v, lo, hi, dflt) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : dflt)
const time = (v) => (Number.isFinite(v) && v >= 0 ? v : 0)
const ID = /^[A-Za-z0-9_-]{1,24}$/
const id = (v) => (typeof v === 'string' && ID.test(v) ? v : null)
const list = (v) => (Array.isArray(v) ? v : isObj(v) ? Object.values(v) : [])

export const MODES = ['league', 'cup', 'leagueCup', 'free', 'pairs']

export function sanitizeSettings(raw) {
  const s = isObj(raw) ? raw : {}
  const buttons = [1, 2, 3].filter((b) => b === 1 || list(s.buttons).includes(b))
  return {
    target: intIn(s.target, 1, 999),
    minutes: intIn(s.minutes, 1, 120),
    buttons,
    courts: clampInt(s.courts, 1, 6, 1),
    mode: MODES.includes(s.mode) ? s.mode : 'league',
    refUnit: s.refUnit === 'student' ? 'student' : 'team',
    // 스위치가 생기기 전 리그도 켜진 채로 읽히게 false일 때만 끈다
    personal: s.personal !== false,
  }
}

// 짝 리그는 개인 승점이 곧 순위라 끌 수 없다
export const personalOn = (league) => league.settings.mode === 'pairs' || league.settings.personal

// 팀으로 하는 리그의 엑셀 행. 개인 승점을 꺼 두면 개인 승점과 출석은 빠진다
export function teamLeagueCsv(l) {
  const sById = Object.fromEntries(l.students.map((s) => [s.id, s]))
  const tById = Object.fromEntries(l.teams.map((t) => [t.id, t]))
  const name = (t) => teamName(l.teams, t, sById)
  const members = (t) => teamLabel(tById[t] || { members: [] }, sById)
  const rows = [['팀 순위'], ['순위', '팀', '팀원', '경기', '승', '무', '패', '득실']]
  standings(l.teams.map((t) => t.id), l.results).forEach((r, i) => rows.push([i + 1, name(r.team), members(r.team), r.played, r.win, r.draw, r.loss, r.diff]))
  if (personalOn(l)) {
    rows.push([], ['개인 승점 (이기면 3 비기면 2.5 지면 2 미인정결석한 날 0)'], ['순위', '이름', '팀', '승점', '출석 경기', '인정결석', '미인정결석'])
    for (const r of personalStandings(l)) rows.push([r.rank, r.name, name(r.team), r.pts, r.games, r.excused, r.unexcused])
  }
  rows.push([], ['경기 결과'], ['날짜', '청', '점수', '홍', '점수'])
  for (const r of l.results) rows.push([r.date || '', name(r.a), r.sa, name(r.b), r.sb])
  return rows
}

function sanitizeCourt(raw) {
  if (!isObj(raw) || !id(raw.matchId)) return null
  const a = isObj(raw.a) ? raw.a : {}, b = isObj(raw.b) ? raw.b : {}
  const t = isObj(raw.lastTap) ? raw.lastTap : null
  const lastTap = t && (t.side === 'a' || t.side === 'b') && [1, 2, 3, -1].includes(t.delta)
    ? { side: t.side, delta: t.delta, at: time(t.at) } : null
  return {
    matchId: raw.matchId,
    a: { label: str(a.label, 60), sa: score(a.sa) },
    b: { label: str(b.label, 60), sb: score(b.sb) },
    ref: typeof raw.ref === 'string' ? raw.ref.slice(0, 60) : null,
    startedAt: time(raw.startedAt),
    lastTap,
    ended: raw.ended === true,
  }
}

function bracketSide(raw) {
  const o = isObj(raw) ? raw : {}
  return { label: str(o.label, 60), score: Number.isInteger(o.score) ? score(o.score) : null, win: o.win === true, bye: o.bye === true, wait: o.wait === true }
}

export function sanitizeRoom(raw) {
  const r = isObj(raw) ? raw : {}
  const courtsIn = isObj(r.courts) || Array.isArray(r.courts) ? r.courts : {}
  const courts = {}
  for (let c = 1; c <= 6; c++) courts[c] = sanitizeCourt(courtsIn[c])
  const results = {}
  if (isObj(r.results)) {
    for (const [k, v] of Object.entries(r.results)) {
      if (!id(k) || !isObj(v)) continue
      results[k] = { sa: score(v.sa), sb: score(v.sb), endedAt: time(v.endedAt), synced: v.synced === true }
    }
  }
  return {
    owner: str(r.owner, 128),
    title: str(r.title, 30),
    leagueId: id(r.leagueId),
    createdAt: time(r.createdAt),
    closing: r.closing === true,
    boardSeen: time(r.boardSeen),
    settings: sanitizeSettings(r.settings),
    courts,
    queue: list(r.queue).filter((q) => isObj(q) && id(q.matchId)).slice(0, 50)
      .map((q) => ({ matchId: q.matchId, aLabel: str(q.aLabel, 60), bLabel: str(q.bLabel, 60), ...(['a', 'b', 'ab'].includes(q.wait) ? { wait: q.wait } : {}) })),
    held: list(r.held).filter((q) => isObj(q) && id(q.matchId)).slice(0, 12)
      .map((q) => ({ matchId: q.matchId, aLabel: str(q.aLabel, 60), bLabel: str(q.bLabel, 60) })),
    bracket: list(r.bracket).filter(isObj).slice(0, 8).map((rd) => ({
      name: str(rd.name, 10),
      matches: list(rd.matches).filter((m) => isObj(m) && id(m.id)).slice(0, 64).map((m) => ({
        id: m.id,
        // Firebase는 null이 낀 배열을 객체로 돌려준다
        from: isObj(m.from) || Array.isArray(m.from) ? [id(m.from[0] ?? null), id(m.from[1] ?? null)] : null,
        a: bracketSide(m.a), b: bracketSide(m.b), court: intIn(m.court, 1, 6), done: m.done === true,
      })),
    })),
    champion: typeof r.champion === 'string' && r.champion ? str(r.champion, 60) : null,
    standings: list(r.standings).filter(isObj).slice(0, 40)
      .map((s) => ({ label: str(s.label, 60), win: score(s.win), draw: score(s.draw), loss: score(s.loss), diff: Number.isInteger(s.diff) && Math.abs(s.diff) <= 9999 ? s.diff : 0 })),
    results,
    ranks: list(r.ranks).filter(isObj).slice(0, 12).map((c) => ({
      name: str(c.name, 20),
      rows: list(c.rows).filter(isObj).slice(0, 60).map((x) => ({ label: str(x.label, 60), pts: halfPts(x.pts), games: score(x.games) })),
    })),
    progress: isObj(r.progress) && intIn(r.progress.done, 0, 9999) !== null && intIn(r.progress.total, 0, 9999) !== null
      ? { done: r.progress.done, total: r.progress.total } : null,
  }
}

const halfPts = (v) => (Number.isFinite(v) && v >= 0 && v <= 999 && Number.isInteger(v * 2) ? v : 0)
const DATE = /^\d{4}-\d{2}-\d{2}$/
const date = (v) => (typeof v === 'string' && DATE.test(v) ? v : null)
const scoreOrNull = (v) => (Number.isInteger(v) && v >= 0 && v <= 999 ? v : null)
const counts = (v, key) => {
  const out = {}
  if (isObj(v)) for (const [k, n] of Object.entries(v)) if (key(k) && Number.isInteger(n) && n >= 0) out[k] = n
  return out
}

function sanitizeStudents(v) {
  return list(v).filter((s) => isObj(s) && id(s.id)).slice(0, 60).map((s) => ({
    id: s.id,
    name: str(s.name, 20),
    gender: s.gender === 'f' ? 'f' : 'm',
    skill: clampInt(s.skill, 1, 5, 3),
  }))
}

// 경기 기록은 명단에서 빠진 아이가 있어도 남긴다 (전학 간 아이와 치른 다른 아이 점수를 지키려고)
function sanitizePairSide(v) {
  const o = isObj(v) ? v : {}
  const two = (x) => { const a = list(x).map(id); return a.length === 2 && a.every(Boolean) && a[0] !== a[1] ? a : null }
  return { pair: two(o.pair), players: two(o.players) }
}

function sanitizeDays(v) {
  const days = {}
  if (isObj(v)) for (const [d, m] of Object.entries(v)) {
    if (!date(d) || !isObj(m)) continue
    const day = {}
    for (const [k, x] of Object.entries(m)) if (id(k) && (x === 'excused' || x === 'unexcused')) day[k] = x
    days[d] = day
  }
  return days
}

function sanitizeClass(c) {
  const days = sanitizeDays(c.days)
  const games = list(c.games).filter((g) => isObj(g) && id(g.id)).map((g) => {
    const out = { id: g.id, date: date(g.date), a: sanitizePairSide(g.a), b: sanitizePairSide(g.b), sa: scoreOrNull(g.sa), sb: scoreOrNull(g.sb) }
    if (Number.isFinite(g.at)) out.at = time(g.at)
    return out
  }).filter((g) => g.date && g.a.players && g.b.players)
  return {
    id: c.id,
    name: str(c.name, 20),
    students: sanitizeStudents(c.students),
    games,
    days,
    helperCount: counts(c.helperCount, id),
    refCount: counts(c.refCount, (k) => /^student:/.test(k)),
    lastPlayed: counts(c.lastPlayed, id),
  }
}

export function sanitizeLeague(raw) {
  const r = isObj(raw) ? raw : {}
  const students = sanitizeStudents(r.students)
  const known = new Set(students.map((s) => s.id))
  const teams = list(r.teams).filter((t) => isObj(t) && id(t.id)).map((t) => ({
    id: t.id, members: list(t.members).filter((m) => known.has(m)), ...(str(t.name, 12) ? { name: str(t.name, 12) } : {}),
  }))
  const teamIds = new Set(teams.map((t) => t.id))
  const team = (v) => (teamIds.has(v) ? v : null)
  const matches = list(r.matches).filter((m) => isObj(m) && id(m.id)).map((m) => {
    const out = { id: m.id, a: team(m.a), b: team(m.b), round: clampInt(m.round, 1, 99, 1), stage: m.stage === 'cup' ? 'cup' : 'league' }
    // Firebase는 null이 낀 배열을 객체로 돌려준다
    if (isObj(m.from) || Array.isArray(m.from)) out.from = [id(m.from[0] ?? null), id(m.from[1] ?? null)]
    return out
  })
  const matchIds = (v) => [...new Set(list(v))].filter((x) => matches.some((m) => m.id === x))
  const results = list(r.results).filter((x) => isObj(x) && id(x.matchId) && team(x.a) && team(x.b))
    .map((x) => ({ matchId: x.matchId, a: x.a, b: x.b, sa: score(x.sa), sb: score(x.sb), ...(date(x.date) ? { date: x.date } : {}) }))
  const refCount = {}
  if (isObj(r.refCount)) for (const [k, v] of Object.entries(r.refCount)) if (/^(team|student):/.test(k) && Number.isInteger(v) && v >= 0) refCount[k] = v
  const lastPlayed = {}
  if (isObj(r.lastPlayed)) for (const [k, v] of Object.entries(r.lastPlayed)) if (teamIds.has(k) && Number.isInteger(v) && v >= 0) lastPlayed[k] = v
  const courtRefs = {}
  if (isObj(r.courtRefs)) for (const [k, v] of Object.entries(r.courtRefs)) {
    const c = Number(k)
    if (c >= 1 && c <= 6 && isObj(v) && (v.kind === 'team' || v.kind === 'student') && id(v.id)) courtRefs[c] = { kind: v.kind, id: v.id }
  }
  const classes = list(r.classes).filter((c) => isObj(c) && id(c.id)).slice(0, 12).map(sanitizeClass)
  // 짝 리그는 명단이 반 안에 있다
  const refOk = new Set([...known, ...classes.flatMap((c) => c.students.map((s) => s.id))])
  return {
    id: id(r.id) || 'g' + Date.now().toString(36),
    title: str(r.title, 30),
    students,
    teams,
    settings: sanitizeSettings(r.settings),
    fixedRefs: list(r.fixedRefs).filter((x) => refOk.has(x)),
    matches,
    held: matchIds(r.held),
    front: matchIds(r.front),
    results,
    refCount,
    lastPlayed,
    courtRefs,
    days: sanitizeDays(r.days),
    classes,
    today: isObj(r.today) && id(r.today.classId) && date(r.today.date) ? { classId: r.today.classId, date: r.today.date } : null,
    room: typeof r.room === 'string' && /^\d{6}$/.test(r.room) ? r.room : null,
    updatedAt: time(r.updatedAt),
  }
}

// ---------- 전광판(호스트)이 1초마다 하는 일 ----------
// 순서: syncResults → 리그 저장 → markSynced → planAssignments → assign 성공한 것만 applyAssignment → 저장 → publish

const SHOW_END_MS = 4000 // 끝난 점수를 전광판에 잠깐 보여 준 뒤 옮긴다

const localDate = (t) => { const d = new Date(t); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10) }

export function syncResults(league, room, now) {
  if (league.settings.mode === 'pairs') return pairsSync(league, room, now)
  const L = structuredClone(league)
  const syncs = []
  for (const [matchId, r] of Object.entries(room.results)) {
    if (r.synced || now - r.endedAt < SHOW_END_MS) continue
    const m = L.matches.find((x) => x.id === matchId)
    if (m && !L.results.some((x) => x.matchId === matchId)) {
      L.results.push({ matchId, a: m.a, b: m.b, sa: r.sa, sb: r.sb, date: localDate(r.endedAt) })
      const seq = Math.max(0, ...Object.values(L.lastPlayed)) + 1
      L.lastPlayed[m.a] = seq
      L.lastPlayed[m.b] = seq
    }
    for (const [c, court] of Object.entries(room.courts)) if (court?.matchId === matchId) delete L.courtRefs[c]
    syncs.push(matchId)
  }
  if (L.matches.some((m) => m.stage === 'cup')) L.matches = advanceKnockout(L.matches, L.results)
  const leagueMatches = L.matches.filter((m) => m.stage === 'league')
  if (L.settings.mode === 'leagueCup' && leagueMatches.length && !L.matches.some((m) => m.stage === 'cup') &&
      leagueMatches.every((m) => L.results.some((r) => r.matchId === m.id))) {
    const rows = standings(L.teams.map((t) => t.id), L.results)
    L.matches.push(...knockout(rows.slice(0, L.teams.length >= 4 ? 4 : 2).map((r) => r.team)))
  }
  return { league: L, syncs }
}

function refLabel(ref, teamsById, studentsById) {
  if (!ref) return null
  return ref.kind === 'team' ? teamLabel(teamsById[ref.id], studentsById) : studentsById[ref.id]?.name ?? null
}

function doneSet(league, room) {
  return new Set([...league.results.map((r) => r.matchId), ...Object.keys(room.results)])
}

export function planAssignments(league, room) {
  if (league.settings.mode === 'pairs') return pairsPlan(league, room)
  if (league.settings.mode === 'free') return []
  const live = {}, refs = {}
  for (const [c, court] of Object.entries(room.courts)) {
    if (!court) continue
    live[c] = court.matchId
    if (league.courtRefs[c]) refs[c] = league.courtRefs[c]
  }
  const teamsById = Object.fromEntries(league.teams.map((t) => [t.id, t]))
  const studentsById = Object.fromEntries(league.students.map((s) => [s.id, s]))
  const byId = Object.fromEntries(league.matches.map((m) => [m.id, m]))
  return nextAssignments({
    courts: room.settings.courts, live, refs, matches: league.matches, done: doneSet(league, room),
    lastPlayed: league.lastPlayed, refCount: league.refCount, fixedRefs: league.fixedRefs,
    refUnit: league.settings.refUnit, teams: league.teams, held: league.held, front: league.front,
  }).map((a) => ({
    ...a,
    labels: { a: teamLabel(teamsById[byId[a.matchId].a], studentsById), b: teamLabel(teamsById[byId[a.matchId].b], studentsById), ref: refLabel(a.ref, teamsById, studentsById) },
  }))
}

// 다음 경기 먼저: 코트의 경기를 미룬다. 대신 들어갈 경기가 없으면 false
export function holdMatch(league, room, c) {
  const court = room.courts[c]
  if (!court || court.ended || !league.matches.some((m) => m.id === court.matchId)) return false
  const L = structuredClone(league)
  L.front = L.front.filter((x) => x !== court.matchId)
  L.held = [...L.held.filter((x) => x !== court.matchId), court.matchId]
  // 하다 만 경기의 심판은 안 본 셈이다
  const ref = L.courtRefs[c]
  if (court.ref && ref) {
    const key = ref.kind + ':' + ref.id
    if (L.refCount[key] > 0) L.refCount[key]--
    delete L.courtRefs[c]
  }
  const next = planAssignments(L, { ...room, courts: { ...room.courts, [c]: null } }).find((a) => a.court === Number(c))
  return next && next.matchId !== court.matchId ? L : false
}

// 돌아왔어요: 미룬 경기를 바로 다음 순서로
export function unholdMatch(league, matchId) {
  if (!league.held.includes(matchId)) return false
  return { ...league, held: league.held.filter((x) => x !== matchId), front: [...league.front.filter((x) => x !== matchId), matchId] }
}

// 지금 미뤄 둔 경기 (다시 코트에 들어갔거나 끝난 경기는 뺀다)
export function heldMatches(league, room) {
  const done = doneSet(league, room), live = new Set(Object.values(room.courts).filter(Boolean).map((c) => c.matchId))
  return (league.held || []).map((x) => league.matches.find((m) => m.id === x)).filter((m) => m && !done.has(m.id) && !live.has(m.id))
}

export function applyAssignment(league, a, now = Date.now()) {
  if (league.settings.mode === 'pairs') return pairsApply(league, a, now)
  const L = structuredClone(league)
  if (a.ref) {
    const key = a.ref.kind + ':' + a.ref.id
    L.refCount[key] = (L.refCount[key] || 0) + 1
    L.courtRefs[a.court] = a.ref
  }
  return L
}

export function boardSummary(league, room) {
  if (league.settings.mode === 'pairs') return pairsSummary(league, room)
  const teamsById = Object.fromEntries(league.teams.map((t) => [t.id, t]))
  const studentsById = Object.fromEntries(league.students.map((s) => [s.id, s]))
  const label = (id) => teamLabel(teamsById[id], studentsById)
  const done = doneSet(league, room)
  const live = new Set(Object.values(room.courts).filter(Boolean).map((c) => c.matchId))
  const queue = openMatches({ matches: league.matches, done, liveIds: live, held: league.held, front: league.front }).slice(0, 4)
    .map((m) => ({ matchId: m.id, aLabel: label(m.a), bLabel: label(m.b) }))
  const leagueIds = new Set(league.matches.filter((m) => m.stage === 'league').map((m) => m.id))
  const rows = leagueIds.size ? standings(league.teams.map((t) => t.id), league.results.filter((r) => leagueIds.has(r.matchId))) : []
  const { rounds, champion } = bracketView(league, room)
  // 다음 경기가 앞 경기 승자를 기다리면 아이들이 "다음 누구랑?"을 알 수 있게 흐린 줄로 하나 보여 준다
  if (!queue.length) {
    const next = rounds.flatMap((r) => r.matches).find((c) => !c.done && c.court === null && !done.has(c.id) && (c.a.wait || c.b.wait))
    if (next) queue.push({ matchId: next.id, aLabel: next.a.label, bLabel: next.b.label, wait: (next.a.wait ? 'a' : '') + (next.b.wait ? 'b' : '') })
  }
  const held = heldMatches(league, room).slice(0, 12).map((m) => ({ matchId: m.id, aLabel: label(m.a).slice(0, 60), bLabel: label(m.b).slice(0, 60) }))
  return { queue, held, standings: rows.map((r) => ({ label: label(r.team), win: r.win, draw: r.draw, loss: r.loss, diff: r.diff })), bracket: rounds, champion }
}

export const roundName = (n) => (n === 2 ? '결승' : n + '강')

// 대진표 모양: 라운드마다 칸, 칸마다 두 줄. 방에 그대로 올라가므로 이름표만 담는다
export function bracketView(league, room = null) {
  const cupMs = league.matches.filter((m) => m.stage === 'cup')
  if (!cupMs.length) return { rounds: [], champion: null }
  const teamsById = Object.fromEntries(league.teams.map((t) => [t.id, t]))
  const studentsById = Object.fromEntries(league.students.map((s) => [s.id, s]))
  const known = (t) => !!(t && teamsById[t])
  // 방은 이름표를 60자로 자른다. 미리 맞춰 두지 않으면 호스트가 다르다고 보고 매초 다시 쓴다
  const label = (t) => teamLabel(teamsById[t], studentsById).slice(0, 60)
  const res = Object.fromEntries(league.results.map((r) => [r.matchId, r]))
  const byId = Object.fromEntries(cupMs.map((m) => [m.id, m]))
  const courtOf = {}
  if (room) for (const [c, x] of Object.entries(room.courts)) if (x) courtOf[x.matchId] = Number(c)
  const waitLabel = (fromId) => {
    const p = byId[fromId]
    // 앞 경기가 코트에서 하는 중이면 "2코트 승자"가 이름 넷보다 짧고 아이들이 바로 알아본다
    if (courtOf[fromId]) return courtOf[fromId] + '코트 승자'
    const both = p && known(p.a) && known(p.b) ? `${label(p.a)} ${label(p.b)} 승자` : ''
    return both && both.length <= 60 ? both : '앞 경기 승자'
  }
  const side = (m, k, i) => {
    const t = m[k], r = res[m.id], src = m.from?.[i] ?? null
    if (!known(t)) return { label: src ? waitLabel(src) : '', score: null, win: false, bye: false, wait: true }
    const sc = r ? (r.a === t ? r.sa : r.b === t ? r.sb : null) : null
    return { label: label(t), score: sc, win: !!r && winnerOf(r) === t, bye: m.round > 1 && !src && !r, wait: false }
  }
  const max = Math.max(...cupMs.map((m) => m.round))
  const rounds = []
  for (let rd = 1; rd <= max; rd++) {
    rounds.push({
      name: roundName(2 ** (max - rd + 1)),
      matches: cupMs.filter((m) => m.round === rd).map((m) => ({
        id: m.id, from: m.from ?? null, a: side(m, 'a', 0), b: side(m, 'b', 1), court: courtOf[m.id] ?? null, done: !!res[m.id],
      })),
    })
  }
  const w = winnerOf(res[cupMs.find((m) => m.round === max).id])
  return { rounds, champion: known(w) ? label(w) : null }
}

// 토너먼트는 팀 번호 순서대로 부전승이 가지 않게 섞는다 (아이들이 "1팀만 봐줬다"고 느끼지 않게)
export function buildMatches(mode, teamIds, rand = Math.random) {
  if (mode === 'free') return []
  if (mode !== 'cup') return roundRobin(teamIds)
  const ids = [...teamIds]
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]]
  }
  return knockout(ids)
}

// 전광판이 배정 호스트라 꺼지면 다음 경기가 안 들어간다. 30초마다 남기는 표시가 90초 넘게 없으면 꺼진 것
export const BOARD_ASLEEP_MS = 90000
export function boardAsleep(room, now = Date.now()) {
  return !room.closing && now - (room.boardSeen || room.createdAt) > BOARD_ASLEEP_MS
}

// 오늘 경기 닫기: 끝난 결과는 기다리지 않고 다 옮기고 안 끝난 경기는 기록 없이 대진으로 돌린다
export function finishToday(league, room, code) {
  const L = syncResults(league, room, Infinity).league
  // 기록 없이 돌린 경기의 심판도 안 본 셈이다. 코트에 심판 이름이 없으면 courtRefs는 예전 경기 것이라 건드리지 않는다
  const counts = L.settings.mode === 'pairs' ? todayClass(L)?.refCount : L.refCount
  for (const [c, court] of Object.entries(room.courts)) {
    const r = league.courtRefs[c]
    if (!counts || !court?.ref || !r || room.results[court.matchId]) continue
    const key = r.kind + ':' + r.id
    if (counts[key] > 0) counts[key]--
  }
  // 짝 리그는 경기 기록에서 승점을 다시 계산하니 점수 없는 경기를 남기지 않는다
  if (L.settings.mode === 'pairs') for (const c of L.classes) c.games = c.games.filter((g) => g.sa !== null)
  if (L.settings.mode === 'free') L.matches = L.matches.filter((m) => L.results.some((r) => r.matchId === m.id))
  if (L.room === code) Object.assign(L, { room: null, today: null, courtRefs: {}, held: [], front: [] })
  return L
}
