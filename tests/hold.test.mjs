import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planAssignments, boardSummary, holdMatch, unholdMatch, heldMatches, finishToday, sanitizeLeague, sanitizeRoom, roundRobin, knockout, syncResults } from '../logic.mjs'
import { createFakeStore } from '../store-fake.mjs'

const T = (n) => Array.from({ length: n }, (_, i) => 't' + (i + 1))
const league = (n = 6, over = {}) => sanitizeLeague({
  id: 'g1', students: T(n).map((t, i) => ({ id: 's' + (i + 1), name: '학생' + (i + 1), skill: 3 })), teams: T(n).map((id, i) => ({ id, members: ['s' + (i + 1)] })),
  settings: { mode: 'league', courts: 1, refUnit: 'team' }, matches: roundRobin(T(n)), ...over,
})
const court = (id, over = {}) => ({ matchId: id, a: { label: 'A', sa: 0 }, b: { label: 'B', sb: 0 }, ref: '심판', ...over })
const room = (courts = {}, n = 1) => sanitizeRoom({ settings: { courts: n }, courts })
const next = (L, r = room()) => planAssignments(L, r)[0]?.matchId
const byId = (L, id) => L.matches.find((m) => m.id === id)

test('미루면 같은 경기도 같은 팀의 다른 경기도 아닌 경기가 들어온다', () => {
  const L = league(), first = next(L)
  const H = holdMatch(L, room({ 1: court(first) }), 1)
  assert.deepEqual(H.held, [first])
  const { a, b } = byId(L, first), n = byId(L, next(H))
  assert.notEqual(n.id, first)
  assert.ok(![n.a, n.b].some((t) => t === a || t === b), '자리를 비운 아이의 팀이 바로 또 나오지 않는다')
  assert.equal(boardSummary(H, room()).queue[0].matchId, n.id, '전광판 다음 순서도 같다')
  assert.deepEqual(boardSummary(H, room()).held.map((x) => x.matchId), [first])
  assert.deepEqual(L.held, [], '원본은 그대로')
})

test('돌아왔어요: 방금 뛴 팀이라도 바로 다음 순서', () => {
  const L = league(), first = next(L), m = byId(L, first)
  const H = holdMatch({ ...L, lastPlayed: { [m.a]: 1 } }, room({ 1: court(first) }), 1)
  const U = unholdMatch(H, first)
  assert.equal(next(U), first)
  assert.deepEqual(heldMatches(U, room()), [])
  assert.equal(unholdMatch(U, first), false, '두 번 눌러도 그대로')
})

test('안 눌러도 모든 경기를 빠짐없이 치르고 미룬 경기는 맨 끝에 저절로 들어온다', () => {
  let L = league(4)
  const first = next(L), order = []
  L = holdMatch(L, room({ 1: court(first) }), 1)
  for (let id; (id = next(L)) && order.length < 20;) { order.push(id); L = syncResults(L, sanitizeRoom({ results: { [id]: { sa: 1, sb: 0, endedAt: 0 } } }), 9999).league }
  assert.equal(order.length, 6)
  assert.equal(new Set(order).size, 6)
  assert.equal(order.at(-1), first)
})

test('여러 경기를 미루면 먼저 미룬 경기부터 돌아온다', () => {
  const L = league(3), [x, y, z] = L.matches.map((m) => m.id)
  let H = holdMatch(L, room({ 1: court(y) }), 1)
  H = holdMatch(H, room({ 1: court(x) }), 1)
  H = holdMatch(H, room({ 1: court(z) }), 1)
  assert.equal(next(H), y)
})

test('먼저 할 경기가 없거나 이미 끝난 경기면 미루지 않는다', () => {
  const only = league(2)
  assert.equal(holdMatch(only, room({ 1: court(only.matches[0].id) }), 1), false)
  const L = league(), id = next(L)
  assert.equal(holdMatch(L, room({ 1: court(id, { ended: true }) }), 1), false)
  assert.equal(holdMatch(L, room(), 1), false)
  // 두 코트: 남은 경기의 팀이 옆 코트에서 뛰는 중
  const C = league(3), [m1, m2] = C.matches
  assert.equal(holdMatch(C, room({ 1: court(m1.id), 2: court(m2.id) }, 2), 1), false)
})

test('토너먼트: 결승이 미룬 경기를 기다리면 남은 경기를 먼저 하고 그다음 미룬 경기', () => {
  const L = league(4, { matches: knockout(T(4)), settings: { mode: 'cup', courts: 1 } })
  const first = next(L), H = holdMatch(L, room({ 1: court(first) }), 1), other = next(H)
  assert.notEqual(other, first)
  const after = syncResults(H, sanitizeRoom({ results: { [other]: { sa: 1, sb: 0, endedAt: 0 } } }), 9999).league
  assert.equal(next(after), first)
})

test('하다 만 경기의 심판 횟수는 돌려주고 오늘 경기를 닫으면 미룬 기록을 지운다', () => {
  const L = { ...league(), refCount: { 'team:t3': 1 }, courtRefs: { 1: { kind: 'team', id: 't3' } }, room: '123456' }
  const H = holdMatch(L, room({ 1: court(next(L)) }), 1)
  assert.equal(H.refCount['team:t3'], 0)
  assert.deepEqual(H.courtRefs, {})
  const F = finishToday(H, room(), '123456')
  assert.deepEqual([F.held, F.front], [[], []])
})

test('저장된 미룬 목록은 대진에 있는 경기만 한 번씩 읽는다', () => {
  const m = roundRobin(T(6))[0].id
  assert.deepEqual(league(6, { held: [m, m, 'zzz', 5], front: null }).held, [m])
  assert.deepEqual(sanitizeRoom({ held: [{ matchId: 'a', aLabel: 'x'.repeat(99), bLabel: 1 }, 'x'] }).held, [{ matchId: 'a', aLabel: 'x'.repeat(60), bLabel: '' }])
})

test('clearCourt: 그사이 끝났거나 바뀐 경기는 비우지 않는다', async () => {
  const mem = new Map(), storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), key: (i) => [...mem.keys()][i] ?? null, get length() { return mem.size } }
  const channel = new BroadcastChannel('pesb-hold-' + Math.random()); channel.unref?.()
  const s = createFakeStore({ storage, channel })
  const code = await s.createRoom('u', { settings: { courts: 1 } })
  await s.assign(code, { court: 1, matchId: 'm1' }, { a: 'A', b: 'B', ref: null })
  assert.equal(await s.clearCourt(code, 1, 'm2'), false)
  assert.equal(await s.clearCourt(code, 1, 'm1'), true)
})

test('미룬 팀은 심판으로도 부르지 않는다. 다른 팀이 없을 때만 부른다', () => {
  const L = league(), first = next(L), m = byId(L, first)
  const [p] = planAssignments(holdMatch(L, room({ 1: court(first) }), 1), room())
  assert.ok(p.ref && p.ref.id !== m.a && p.ref.id !== m.b)
  const S = league(3), x = S.matches[0]
  assert.ok(planAssignments(holdMatch(S, room({ 1: court(x.id) }), 1), room())[0].ref)
})
