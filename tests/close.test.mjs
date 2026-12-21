import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createFakeStore } from '../store-fake.mjs'
import { saveResults, closeToday, readRoom } from '../host.mjs'
import { roundRobin, knockout, planAssignments, applyAssignment, sanitizeLeague, finishToday, sanitizeRoom } from '../logic.mjs'

function memoryStorage() {
  const m = new Map()
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size } }
}
function stores(n = 2) {
  const storage = memoryStorage()
  const name = 'pesb-close-' + Math.random()
  return Array.from({ length: n }, () => { const channel = new BroadcastChannel(name); channel.unref?.(); return createFakeStore({ storage, channel }) })
}

const students = ['김하늘', '이바다', '박구름', '최별빛', '정나무', '강노을', '조새벽', '윤들꽃'].map((name, i) => ({ id: 's' + i, name, gender: i % 2 ? 'f' : 'm', skill: 3 }))
const teams = [0, 1, 2, 3].map((i) => ({ id: 't' + (i + 1), members: ['s' + i * 2, 's' + (i * 2 + 1)] }))
const teamLeague = (mode = 'league', over = {}) => sanitizeLeague({
  id: 'g1', title: '연습', students, teams, settings: { courts: 2, mode, refUnit: 'team', buttons: [1] },
  matches: mode === 'cup' ? knockout(teams.map((t) => t.id)) : mode === 'free' ? [] : roundRobin(teams.map((t) => t.id)), ...over,
})
const kids = (pre) => students.map((s, i) => ({ ...s, id: pre + i, skill: (i % 5) + 1 }))
const pairsLeague = () => sanitizeLeague({
  id: 'g1', title: '짝', settings: { mode: 'pairs', courts: 2, refUnit: 'student', buttons: [1] },
  classes: [{ id: 'c1', name: '1반', students: kids('a'), games: [], days: {}, helperCount: {}, refCount: {}, lastPlayed: {} }],
  today: { classId: 'c1', date: '2026-12-18' },
})

// 방을 만들고 두 코트에 배정한 뒤 1코트만 끝낸다
async function setup(s, league) {
  await s.signIn()
  const code = await s.createRoom('demo', { title: 't', leagueId: league.id, settings: league.settings })
  await s.saveLeague('demo', { ...league, room: code })
  let L = (await s.listLeagues('demo'))[0]
  const room = await readRoom(s, code)
  for (const a of planAssignments(L, room)) {
    if (league.settings.mode === 'pairs') await s.changeLeague('demo', L.id, (x) => applyAssignment(x, a, 1))
    await s.assign(code, a, a.labels)
    if (league.settings.mode !== 'pairs') await s.changeLeague('demo', L.id, (x) => applyAssignment(x, a, 1))
  }
  await s.tap(code, 1, 'a', 1)
  await s.endMatch(code, 1)
  await s.tap(code, 2, 'b', 1)
  const r = await readRoom(s, code)
  return { code, ended: r.courts[1].matchId, live: r.courts[2].matchId }
}
const getLeague = async (s) => (await s.listLeagues('demo'))[0]

test('닫는 중인 방에는 새 경기가 배정되지 않는다', async () => {
  const [s] = stores(1)
  await s.signIn()
  const code = await s.createRoom('demo', { title: 't', settings: { courts: 2 } })
  await s.setClosing(code)
  assert.equal(await s.assign(code, { court: 1, matchId: 'L1-1' }, { a: 'x', b: 'y', ref: null }), false)
  assert.equal((await readRoom(s, code)).closing, true)
})

for (const mode of ['league', 'cup', 'leagueCup']) {
  test(`닫기(${mode}): 끝난 경기는 리그에 들어가고 하던 경기는 기록 없이 다음 시간 대진으로 남는다`, async () => {
    const [s] = stores(1)
    const { code, ended, live } = await setup(s, teamLeague(mode))
    await closeToday(s, 'demo', code)
    const L = await getLeague(s)
    assert.deepEqual(L.results.map((r) => r.matchId), [ended])
    assert.equal(L.room, null)
    assert.deepEqual(L.courtRefs, {})
    assert.equal(await readRoom(s, code), null)
    // 다시 열면 하던 경기가 다시 나온다
    const next = planAssignments(L, sanitizeRoom({ settings: { courts: 2 } })).map((a) => a.matchId)
    assert.ok(next.includes(live), '하던 경기부터 다시')
  })
}

test('닫기(짝 리그): 안 끝난 경기는 경기 기록에서 지워지고 끝난 경기만 남는다', async () => {
  const [s] = stores(1)
  const { code, ended, live } = await setup(s, pairsLeague())
  await closeToday(s, 'demo', code)
  const L = await getLeague(s)
  const games = L.classes[0].games
  assert.deepEqual(games.map((g) => g.id), [ended])
  assert.ok(games[0].sa !== null)
  assert.ok(!games.some((g) => g.id === live))
  assert.equal(L.today, null)
})

test('닫기(그냥 점수판): 하던 경기는 대진에서도 빠진다', () => {
  const L = teamLeague('free', { matches: [{ id: 'F1', a: 't1', b: 't2' }, { id: 'F2', a: 't3', b: 't4' }], room: '123456' })
  const room = sanitizeRoom({ courts: { 1: { matchId: 'F1', a: { sa: 3 }, b: { sb: 1 }, ended: true }, 2: { matchId: 'F2', a: { sa: 1 }, b: { sb: 1 } } }, results: { F1: { sa: 3, sb: 1, endedAt: Date.now(), synced: false } } })
  const out = finishToday(L, room, '123456')
  assert.deepEqual(out.matches.map((m) => m.id), ['F1'])
  assert.deepEqual(out.results.map((r) => r.matchId), ['F1'])
  assert.equal(out.room, null)
})

test('닫기는 방금 끝난 결과도 기다리지 않고 저장한다', async () => {
  const [s] = stores(1)
  const { code, ended } = await setup(s, teamLeague())
  await closeToday(s, 'demo', code) // endedAt이 방금이라 전광판이라면 4초를 기다렸을 결과
  assert.deepEqual((await getLeague(s)).results.map((r) => r.matchId), [ended])
})

test('두 화면이 같은 결과를 동시에 저장해도 리그에는 한 번만 들어간다', async () => {
  const [a, b] = stores(2)
  const { code, ended } = await setup(a, teamLeague())
  await b.signIn()
  const room = await readRoom(a, code)
  const later = Date.now() + 10000
  const [x, y] = await Promise.all([saveResults(a, 'demo', room, code, later), saveResults(b, 'demo', room, code, later)])
  assert.deepEqual([...x, ...y], [ended, ended])
  const L = await getLeague(a)
  assert.equal(L.results.filter((r) => r.matchId === ended).length, 1)
  assert.equal((await readRoom(a, code)).results[ended].synced, true)
})

test('짝 리그도 두 화면이 동시에 저장하면 점수가 한 번만 들어간다', async () => {
  const [a, b] = stores(2)
  const { code, ended } = await setup(a, pairsLeague())
  await b.signIn()
  const room = await readRoom(a, code)
  const later = Date.now() + 10000
  await Promise.all([saveResults(a, 'demo', room, code, later), saveResults(b, 'demo', room, code, later)])
  const L = await getLeague(a)
  assert.equal(L.classes[0].games.filter((g) => g.id === ended && g.sa !== null).length, 1)
})

test('전광판 없이 선생님 화면만으로 결과가 순위에 들어간다', async () => {
  const [s] = stores(1)
  const { code, ended } = await setup(s, teamLeague())
  const room = await readRoom(s, code)
  assert.deepEqual(await saveResults(s, 'demo', room, code, Date.now() + 10000), [ended])
  assert.equal((await getLeague(s)).results.length, 1)
})

test('다른 리그를 가리키는 방을 닫아도 그 리그의 지금 방은 지우지 않는다', () => {
  const L = teamLeague('league', { room: '999999' })
  assert.equal(finishToday(L, sanitizeRoom({}), '123456').room, '999999')
})

test('닫기(팀 리그): 되돌린 경기의 심판 횟수도 되돌린다', async () => {
  const [s] = stores(1)
  const { code } = await setup(s, teamLeague('league', { fixedRefs: ['s0', 's1'] }))
  const before = await getLeague(s)
  assert.deepEqual(before.refCount, { 'student:s0': 1, 'student:s1': 1 })
  await closeToday(s, 'demo', code)
  // 1코트 심판(s0)은 끝난 경기라 남고 2코트 심판(s1)은 되돌린 경기라 빠진다
  assert.deepEqual((await getLeague(s)).refCount, { 'student:s0': 1, 'student:s1': 0 })
})

test('닫기(짝 리그): 되돌린 경기의 심판 횟수도 되돌린다', async () => {
  const [s] = stores(1)
  const L0 = pairsLeague()
  // 8명은 두 코트에서 다 뛰니 심판 볼 아이 둘을 더 둔다
  L0.classes[0].students.push({ id: 'a8', name: '한여름', gender: 'm', skill: 3 }, { id: 'a9', name: '서가을', gender: 'f', skill: 3 })
  const { code } = await setup(s, L0)
  const total = (L) => Object.values(L.classes[0].refCount).reduce((x, y) => x + y, 0)
  assert.equal(total(await getLeague(s)), 2)
  await closeToday(s, 'demo', code)
  assert.equal(total(await getLeague(s)), 1)
})

test('닫기: 심판 없이 배정된 코트는 예전 심판 횟수를 건드리지 않는다', () => {
  const L = teamLeague('league', { room: '123456', refCount: { 'team:t3': 2 }, courtRefs: { 2: { kind: 'team', id: 't3' } } })
  const room = sanitizeRoom({ courts: { 2: { matchId: L.matches[0].id, a: { sa: 0 }, b: { sb: 0 }, ref: null } } })
  assert.deepEqual(finishToday(L, room, '123456').refCount, { 'team:t3': 2 })
})
