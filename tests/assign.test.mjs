import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nextAssignments, roundRobin } from '../logic.mjs'

const teams = (n, size = 2) => Array.from({ length: n }, (_, i) => ({ id: 't' + (i + 1), members: Array.from({ length: size }, (_, k) => `s${i + 1}${k}`) }))
const base = (over = {}) => {
  const T = over.teams || teams(6)
  return { courts: 2, live: {}, refs: {}, matches: roundRobin(T.map((t) => t.id)), done: new Set(), lastPlayed: {}, refCount: {}, fixedRefs: [], refUnit: 'team', teams: T, ...over }
}
const teamsOf = (st, as) => as.flatMap((x) => { const m = st.matches.find((mm) => mm.id === x.matchId); return [m.a, m.b] })

test('빈 코트 2개면 겹치지 않는 경기 2개를 배정', () => {
  const st = base()
  const as = nextAssignments(st)
  assert.equal(as.length, 2)
  assert.deepEqual(as.map((a) => a.court).sort(), [1, 2])
  const ts = teamsOf(st, as)
  assert.equal(new Set(ts).size, 4)
})

test('같은 팀이 두 코트에 동시에 들어가지 않는다', () => {
  const st = base({ courts: 3, teams: teams(4) })
  const as = nextAssignments(st)
  const ts = teamsOf(st, as)
  assert.equal(new Set(ts).size, ts.length)
  assert.equal(as.length, 2)
})

test('지금 뛰는 팀이 든 경기는 다른 코트에 넣지 않는다', () => {
  const st = base()
  const first = st.matches[0]
  const as = nextAssignments({ ...st, live: { 1: first.id } })
  assert.equal(as.length, 1)
  assert.equal(as[0].court, 2)
  const ts = teamsOf(st, as)
  assert.ok(!ts.includes(first.a) && !ts.includes(first.b))
})

test('방금 끝난 팀은 다른 후보가 있으면 쉰다', () => {
  const st = base({ courts: 1 })
  const m0 = st.matches[0]
  const as = nextAssignments({ ...st, done: new Set([m0.id]), lastPlayed: { [m0.a]: 1, [m0.b]: 1 } })
  const ts = teamsOf(st, as)
  assert.ok(!ts.includes(m0.a) && !ts.includes(m0.b))
})

test('심판은 쉬는 팀 중 심판 횟수가 적은 팀', () => {
  const st = base({ courts: 1, teams: teams(4) })
  const ts = teamsOf(st, nextAssignments(st))
  const resting = ['t1', 't2', 't3', 't4'].filter((x) => !ts.includes(x))
  const [a] = nextAssignments({ ...st, refCount: { ['team:' + resting[0]]: 2 } })
  assert.deepEqual(a.ref, { kind: 'team', id: resting[1] })
})

test('refUnit student면 쉬는 팀의 학생이 심판', () => {
  const st = base({ courts: 1, teams: teams(4), refUnit: 'student' })
  const [a] = nextAssignments(st)
  assert.equal(a.ref.kind, 'student')
  const ts = teamsOf(st, [a])
  const playing = st.teams.filter((t) => ts.includes(t.id)).flatMap((t) => t.members)
  assert.ok(!playing.includes(a.ref.id))
})

test('고정 심판이 있으면 우선', () => {
  const st = base({ fixedRefs: ['x1', 'x2'] })
  const as = nextAssignments(st)
  assert.deepEqual(as.map((a) => a.ref), [{ kind: 'student', id: 'x1' }, { kind: 'student', id: 'x2' }])
})

test('고정 심판이 이미 다른 코트를 보고 있으면 다음 사람', () => {
  const st = base({ fixedRefs: ['x1', 'x2'], courts: 2 })
  const first = st.matches[0]
  const as = nextAssignments({ ...st, live: { 1: first.id }, refs: { 1: { kind: 'student', id: 'x1' } } })
  assert.deepEqual(as[0].ref, { kind: 'student', id: 'x2' })
})

test('쉬는 팀이 없으면 ref null', () => {
  const st = base({ courts: 2, teams: teams(4) })
  const as = nextAssignments(st)
  assert.ok(as.every((a) => a.ref === null))
})

test('a나 b가 비어 있는 토너먼트 경기는 배정하지 않는다', () => {
  const st = base({ courts: 1, matches: [{ id: 'C2-1', a: 't1', b: null, round: 2, stage: 'cup' }] })
  assert.deepEqual(nextAssignments(st), [])
})

test('끝난 경기와 이미 코트에 있는 경기는 다시 배정하지 않는다', () => {
  const st = base({ courts: 3, teams: teams(4) })
  const [m0, m1] = st.matches
  const as = nextAssignments({ ...st, done: new Set([m0.id]), live: { 1: m1.id } })
  assert.ok(as.every((a) => a.matchId !== m0.id && a.matchId !== m1.id))
})

test('다른 코트 심판을 보는 팀은 선수로 잡히지 않는다 (팀 심판과 학생 심판 모두)', () => {
  for (const ref of [{ kind: 'team', id: 't3' }, { kind: 'student', id: 's30' }]) {
    const st = base({ courts: 2 })
    const m1 = st.matches.find((m) => m.a !== 't3' && m.b !== 't3')
    // 남은 경기는 m1과 t3 경기뿐: 예전 코드는 t3 경기를 2코트에 넣었다
    const done = new Set(st.matches.filter((m) => m !== m1 && m.a !== 't3' && m.b !== 't3').map((m) => m.id))
    const as = nextAssignments({ ...st, done, live: { 1: m1.id }, refs: { 1: ref } })
    assert.ok(!teamsOf(st, as).includes('t3'), ref.kind)
  }
})
