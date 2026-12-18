import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MODES, sanitizeLeague, sanitizeRoom, syncResults, planAssignments, applyAssignment, boardSummary } from '../logic.mjs'
import { classStandings } from '../pairs.mjs'

const NAMES = ['김민준', '이서연', '박도윤', '최지우', '정하준', '강서윤', '조시우', '윤하은', '임예준', '한채원']
const kids = (pre) => NAMES.map((name, i) => ({ id: pre + i, name, gender: i % 2 ? 'f' : 'm', skill: (i % 5) + 1 }))
const D1 = '2026-12-17'
const pairsLeague = (over = {}) => sanitizeLeague({
  id: 'g1', title: '배드민턴',
  settings: { mode: 'pairs', courts: 2, refUnit: 'student', buttons: [1] },
  classes: [
    { id: 'c1', name: '1반', students: kids('a'), games: [], days: {}, helperCount: {}, refCount: {}, lastPlayed: {} },
    { id: 'c2', name: '2반', students: kids('b'), games: [], days: {}, helperCount: {}, refCount: {}, lastPlayed: {} },
  ],
  today: { classId: 'c1', date: D1 },
  ...over,
})
const room = (over = {}) => sanitizeRoom({ owner: 'u', leagueId: 'g1', settings: { courts: 2, mode: 'pairs' }, ...over })
const courtOf = (a) => ({ matchId: a.matchId, a: { label: a.labels.a, sa: 0 }, b: { label: a.labels.b, sb: 0 }, ref: a.labels.ref, startedAt: 1, ended: false })

test('MODES에 짝 바꾸기 리그가 있다', () => {
  assert.ok(MODES.includes('pairs'))
})

test('sanitizeLeague: Firebase 모양의 반과 경기를 배열로 맞추고 빠진 점수는 null', () => {
  const L = sanitizeLeague({
    id: 'g1', settings: { mode: 'pairs' },
    classes: { 0: { id: 'c1', name: '1반', students: { 0: { id: 'a0', name: '김민준', gender: 'm', skill: 3 } },
      games: { 0: { id: 'p1', date: D1, a: { pair: { 0: 'a0', 1: 'a1' }, players: ['a0', 'a1'] }, b: { pair: ['a2', 'bad id!'], players: ['a2', 'a3'] } } },
      days: { [D1]: { a3: 'unexcused', a4: 'nope' }, bad: { a1: 'excused' } } } },
    today: { classId: 'c1', date: D1 },
  })
  const c = L.classes[0]
  assert.equal(L.settings.mode, 'pairs')
  assert.deepEqual(c.games[0].a, { pair: ['a0', 'a1'], players: ['a0', 'a1'] })
  assert.equal(c.games[0].b.pair, null)
  assert.equal(c.games[0].sa, null)
  assert.equal(c.games[0].sb, null)
  assert.deepEqual(c.days, { [D1]: { a3: 'unexcused' } })
  assert.deepEqual(L.today, { classId: 'c1', date: D1 })
})

test('sanitizeLeague: 명단에서 빠진 아이가 든 경기도 남긴다 (전학 간 아이와 치른 점수 유지)', () => {
  const L = sanitizeLeague({ settings: { mode: 'pairs' }, classes: [{ id: 'c1', students: [], games: [{ id: 'p1', date: D1, a: { pair: ['a0', 'a1'], players: ['a0', 'a1'] }, b: { pair: ['a2', 'a3'], players: ['a2', 'a3'] }, sa: 21, sb: 3 }] }] })
  assert.equal(L.classes[0].games.length, 1)
})

test('sanitizeRoom: 순위 승점은 0.5 단위만 진행률은 정수만', () => {
  const r = sanitizeRoom({ ranks: [{ name: '1반', rows: [{ label: '김민준', pts: 41.5, games: 15 }, { label: 'x', pts: 41.3, games: 1 }, { label: 'y', pts: 'x', games: 1 }] }], progress: { done: 52, total: 138 } })
  assert.deepEqual(r.ranks[0].rows.map((x) => x.pts), [41.5, 0, 0])
  assert.deepEqual(r.progress, { done: 52, total: 138 })
  assert.equal(sanitizeRoom({ progress: { done: 1.5, total: 3 } }).progress, null)
})

test('짝 리그 한 바퀴: 배정 → 결과 → 순위에 점수가 들어간다', () => {
  let L = pairsLeague()
  const plans = planAssignments(L, room())
  assert.equal(plans.length, 2)
  for (const a of plans) L = applyAssignment(L, a, 1000)
  const [a1] = plans
  assert.match(a1.matchId, /^p\d+$/)
  assert.equal(L.classes[0].games.length, 2)
  const r = room({ courts: { 1: courtOf(a1), 2: courtOf(plans[1]) }, results: { [a1.matchId]: { sa: 21, sb: 10, endedAt: 0, synced: false } } })
  const { league: L2, syncs } = syncResults(L, r, 99999)
  assert.deepEqual(syncs, [a1.matchId])
  const g = L2.classes[0].games.find((x) => x.id === a1.matchId)
  assert.deepEqual([g.sa, g.sb], [21, 10])
  const winner = g.a.pair[0]
  assert.equal(classStandings(L2.classes[0]).find((x) => x.id === winner).pts, 3)
  assert.ok(L2.classes[0].lastPlayed[winner] > 0)
})

test('지금 뛰는 아이는 다음 배정에 다시 나오지 않는다', () => {
  let L = pairsLeague({ settings: { mode: 'pairs', courts: 1, refUnit: 'student', buttons: [1] } })
  const [a1] = planAssignments(L, room({ settings: { courts: 1 } }))
  L = applyAssignment(L, a1, 1000)
  const r = room({ settings: { courts: 2 }, courts: { 1: courtOf(a1) } })
  const [a2] = planAssignments(L, r)
  assert.equal(a2.court, 2)
  const onCourt = [...a1.game.a.players, ...a1.game.b.players]
  for (const p of [...a2.game.a.players, ...a2.game.b.players]) assert.ok(!onCourt.includes(p))
  assert.ok(!onCourt.includes(a2.ref?.id))
})

test('경기 빼기: 결과 없이 코트에서 사라진 경기는 지워지고 그 짝은 다시 나온다', () => {
  let L = pairsLeague({ settings: { mode: 'pairs', courts: 1, refUnit: 'student', buttons: [1] } })
  const [a1] = planAssignments(L, room({ settings: { courts: 1 } }))
  L = applyAssignment(L, a1, 1000)
  const fresh = syncResults(L, room({ settings: { courts: 1 } }), 2000)
  assert.equal(fresh.league.classes[0].games.length, 1, '방금 넣은 경기는 방이 늦게 와도 지우지 않는다')
  const out = syncResults(L, room({ settings: { courts: 1 } }), 60000)
  assert.equal(out.dirty, true)
  assert.equal(out.league.classes[0].games.length, 0)
  const [again] = planAssignments(out.league, room({ settings: { courts: 1 } }))
  assert.deepEqual(again.game, a1.game)
})

test('이름표: 도우미에게는 도우미가 붙는다', () => {
  const L = pairsLeague({ classes: [{ id: 'c1', name: '1반', students: kids('a').slice(0, 5), days: { [D1]: { a0: 'unexcused' } } }] })
  const plans = planAssignments(L, room())
  const all = plans.map((p) => p.labels.a + ' ' + p.labels.b).join(' ')
  assert.match(all, /용병/)
})

test('전광판 요약: 오늘 반 순위가 먼저 다음 순서와 진행률', () => {
  const L = pairsLeague({ today: { classId: 'c2', date: D1 } })
  const s = boardSummary(L, room())
  assert.deepEqual(s.ranks.map((x) => x.name), ['2반', '1반'])
  assert.equal(s.ranks[0].rows.length, 10)
  assert.deepEqual(s.progress, { done: 0, total: 45 })
  assert.ok(s.queue.length > 0 && s.queue[0].aLabel.includes('·'))
  assert.deepEqual(s.standings, [])
})

test('배정과 전광판 요약에 실력과 성별이 없다', () => {
  const L = pairsLeague()
  const text = JSON.stringify([planAssignments(L, room()).map((a) => a.labels), boardSummary(L, room())])
  assert.ok(!/skill|gender/.test(text))
})

test('오늘 반이 없으면 배정하지 않는다', () => {
  assert.deepEqual(planAssignments(pairsLeague({ today: null }), room()), [])
})

test('심판 보는 아이는 다른 코트 선수로 잡히지 않는다', () => {
  let L = pairsLeague({ settings: { mode: 'pairs', courts: 1, refUnit: 'student', buttons: [1] } })
  const [a1] = planAssignments(L, room({ settings: { courts: 1 } }))
  L = applyAssignment(L, a1, 1000)
  const [a2] = planAssignments(L, room({ settings: { courts: 2 }, courts: { 1: courtOf(a1) } }))
  assert.ok(a1.ref)
  assert.ok(![...a2.game.a.players, ...a2.game.b.players].includes(a1.ref.id))
})

test('리그에 없는 경기의 결과는 1분 동안 기다렸다가 버린다 (리그 소식이 늦게 와도 점수를 잃지 않게)', () => {
  const L = pairsLeague()
  const r = room({ results: { p99: { sa: 21, sb: 3, endedAt: 1000, synced: false } } })
  assert.deepEqual(syncResults(L, r, 10000).syncs, [])
  assert.deepEqual(syncResults(L, r, 70000).syncs, ['p99'])
})

test('용병 이름표는 이름(용병)', () => {
  const L = pairsLeague({ classes: [{ id: 'c1', name: '1반', students: kids('a').slice(0, 5), days: { [D1]: { a0: 'unexcused' } } }] })
  const all = planAssignments(L, room()).map((p) => p.labels.a + ' ' + p.labels.b).join(' ')
  assert.match(all, /[가-힣]+\(용병\)/)
})

test('다음 순서: 모두 코트에 있거나 심판이어도 지금 경기가 끝난 뒤의 경기를 미리 보여 준다', () => {
  let L = pairsLeague({ settings: { mode: 'pairs', courts: 2, refUnit: 'student', buttons: [1] } })
  let courts = {}
  const live = []
  for (const a of planAssignments(L, room({ settings: { courts: 2 } }))) { L = applyAssignment(L, a, 1000); courts[a.court] = courtOf(a); live.push(a) }
  assert.equal(live.length, 2)
  const r = room({ settings: { courts: 2 }, courts })
  const q = boardSummary(L, r).queue
  assert.ok(q.length >= 1, '다음 순서가 비지 않는다')
  const onCourt = live.map((a) => [a.labels.a, a.labels.b].sort().join('|'))
  for (const x of q) assert.ok(!onCourt.includes([x.aLabel, x.bLabel].sort().join('|')), '지금 하는 경기를 또 보여 주지 않는다')
})

test('전광판이 둘일 때: 낡은 정보로 고른 배정은 거절한다 (같은 짝 다시 배정 막기)', () => {
  const L0 = pairsLeague()
  const [a] = planAssignments(L0, room())
  const L1 = applyAssignment(L0, a, 1000)
  assert.equal(applyAssignment(L1, a, 1000), false, '같은 경기 번호가 이미 있음')
  // 다른 전광판이 같은 짝 경기를 이미 끝냈다
  const done = structuredClone(L1)
  const g = done.classes[0].games.at(-1)
  g.id = 'p77'; g.sa = 21; g.sb = 3
  const again = { ...a, matchId: 'p78' }
  assert.equal(applyAssignment(done, again, 2000), false, '이미 점수 난 짝')
  // 다른 전광판이 그 아이를 다른 코트에 이미 넣었다
  const busy = structuredClone(L0)
  busy.classes[0].games.push({ id: 'p50', date: D1, a: a.game.a, b: { pair: null, players: [] }, sa: null, sb: null, at: 500 })
  assert.equal(applyAssignment(busy, { ...a, matchId: 'p51' }, 1000), false, '이미 코트에 있는 아이')
})

test('sanitizeLeague: 짝 리그 고정 심판은 반 학생이면 남는다', () => {
  assert.deepEqual(pairsLeague({ fixedRefs: ['a3', 'b2', 'ghost'] }).fixedRefs, ['a3', 'b2'])
})
