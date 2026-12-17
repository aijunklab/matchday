import { test } from 'node:test'
import assert from 'node:assert/strict'
import { roundRobin, knockout, standings, advanceKnockout } from '../logic.mjs'

const ids = (n) => Array.from({ length: n }, (_, i) => 't' + (i + 1))
const pairKey = (m) => [m.a, m.b].sort().join('-')

test('roundRobin 4팀 = 6경기 모든 쌍 한 번', () => {
  const ms = roundRobin(ids(4))
  assert.equal(ms.length, 6)
  assert.equal(new Set(ms.map(pairKey)).size, 6)
  assert.ok(ms.every((m) => m.stage === 'league' && m.a && m.b && m.a !== m.b))
})

test('roundRobin 5팀 = 10경기 같은 라운드에 같은 팀 두 번 없음', () => {
  const ms = roundRobin(ids(5))
  assert.equal(ms.length, 10)
  assert.equal(new Set(ms.map(pairKey)).size, 10)
  const byRound = {}
  for (const m of ms) (byRound[m.round] ||= []).push(m.a, m.b)
  for (const r of Object.values(byRound)) assert.equal(new Set(r).size, r.length)
})

test('roundRobin 경기 id는 서로 다르다', () => {
  const ms = roundRobin(ids(6))
  assert.equal(new Set(ms.map((m) => m.id)).size, ms.length)
})

test('knockout 8팀 = 7경기 결승 1개', () => {
  const ms = knockout(ids(8))
  assert.equal(ms.length, 7)
  const maxRound = Math.max(...ms.map((m) => m.round))
  assert.equal(ms.filter((m) => m.round === maxRound).length, 1)
  assert.ok(ms.every((m) => m.stage === 'cup'))
})

test('knockout 6팀 = 상위 2시드 부전승 첫 라운드 2경기', () => {
  const ms = knockout(ids(6))
  const r1 = ms.filter((m) => m.round === 1)
  assert.equal(r1.length, 2)
  const r1Teams = r1.flatMap((m) => [m.a, m.b])
  assert.ok(!r1Teams.includes('t1') && !r1Teams.includes('t2'))
  const r2 = ms.filter((m) => m.round === 2)
  assert.deepEqual(r2.flatMap((m) => [m.a, m.b]).filter(Boolean).sort(), ['t1', 't2'])
  assert.equal(ms.length, 5)
})

test('standings: 승수 같으면 득실차', () => {
  const rows = standings(['a', 'b', 'c'], [
    { matchId: 1, a: 'a', b: 'c', sa: 11, sb: 2 },
    { matchId: 2, a: 'b', b: 'c', sa: 11, sb: 9 },
  ])
  assert.deepEqual(rows.map((r) => r.team), ['a', 'b', 'c'])
  assert.deepEqual(rows.map((r) => r.rank), [1, 2, 3])
  assert.equal(rows[0].diff, 9)
})

test('standings: 승수·득실차 같으면 맞대결 승자 위', () => {
  const rows = standings(['b', 'a', 'c', 'd'], [
    { matchId: 1, a: 'a', b: 'b', sa: 11, sb: 9 },
    { matchId: 2, a: 'a', b: 'd', sa: 9, sb: 11 },
    { matchId: 3, a: 'b', b: 'c', sa: 11, sb: 9 },
  ])
  const ia = rows.findIndex((r) => r.team === 'a'), ib = rows.findIndex((r) => r.team === 'b')
  assert.ok(ia < ib, JSON.stringify(rows))
})

test('standings: 무승부와 경기 수를 센다', () => {
  const [r] = standings(['a', 'b'], [{ matchId: 1, a: 'a', b: 'b', sa: 3, sb: 3 }])
  assert.deepEqual([r.played, r.win, r.draw, r.loss], [1, 0, 1, 0])
})

test('advanceKnockout: 1라운드 결과가 다음 경기에 채워진다', () => {
  const ms = knockout(ids(4))
  const r1 = ms.filter((m) => m.round === 1)
  const res = r1.map((m) => ({ matchId: m.id, a: m.a, b: m.b, sa: 11, sb: 3 }))
  const next = advanceKnockout(ms, res)
  const final = next.find((m) => m.round === 2)
  assert.deepEqual([final.a, final.b].sort(), r1.map((m) => m.a).sort())
})

test('advanceKnockout: 비긴 경기는 채우지 않는다', () => {
  const ms = knockout(ids(4))
  const r1 = ms.filter((m) => m.round === 1)
  const next = advanceKnockout(ms, [{ matchId: r1[0].id, a: r1[0].a, b: r1[0].b, sa: 5, sb: 5 }])
  const final = next.find((m) => m.round === 2)
  assert.equal(final.a ?? final.b ?? null, null)
})
