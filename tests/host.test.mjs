import { test } from 'node:test'
import assert from 'node:assert/strict'
import { syncResults, planAssignments, applyAssignment, boardSummary, roundRobin, knockout, sanitizeRoom } from '../logic.mjs'

const students = ['김민준', '이서연', '박도윤', '최지우', '정하준', '강서윤', '조시우', '윤하은'].map((name, i) => ({ id: 's' + i, name, gender: i % 2 ? 'f' : 'm', skill: 3 }))
const teams = [0, 1, 2, 3].map((i) => ({ id: 't' + (i + 1), members: ['s' + i * 2, 's' + (i * 2 + 1)] }))
const league = (over = {}) => ({ id: 'g1', title: '1반', students, teams, settings: { courts: 1, mode: 'league', refUnit: 'team', buttons: [1] }, fixedRefs: [], matches: roundRobin(teams.map((t) => t.id)), results: [], refCount: {}, lastPlayed: {}, courtRefs: {}, ...over })
const room = (over = {}) => sanitizeRoom({ settings: { courts: 1 }, ...over })

test('syncResults: 끝난 지 4초 지난 결과만 리그로 옮긴다', () => {
  const L = league()
  const m = L.matches[0]
  const r = room({ courts: { 1: { matchId: m.id, a: { label: 'x', sa: 11 }, b: { label: 'y', sb: 5 }, ended: true } }, results: { [m.id]: { sa: 11, sb: 5, endedAt: 1000, synced: false } } })
  assert.deepEqual(syncResults(L, r, 3000).syncs, [])
  const { league: L2, syncs } = syncResults(L, r, 5000)
  assert.deepEqual(syncs, [m.id])
  assert.deepEqual(L2.results, [{ matchId: m.id, a: m.a, b: m.b, sa: 11, sb: 5, date: new Date(1000 - new Date(1000).getTimezoneOffset() * 6e4).toISOString().slice(0, 10) }])
  assert.equal(L2.lastPlayed[m.a], 1)
  assert.equal(L.results.length, 0, '원본은 그대로')
})

test('syncResults: 이미 옮긴 결과는 두 번 넣지 않는다', () => {
  const L = league()
  const m = L.matches[0]
  L.results.push({ matchId: m.id, a: m.a, b: m.b, sa: 1, sb: 0 })
  const r = room({ results: { [m.id]: { sa: 11, sb: 5, endedAt: 0, synced: false } } })
  const out = syncResults(L, r, 9999)
  assert.equal(out.league.results.length, 1)
  assert.deepEqual(out.syncs, [m.id])
})

test('syncResults: 토너먼트는 승자를 다음 경기에 채운다', () => {
  const ms = knockout(['t1', 't2', 't3', 't4'])
  const L = league({ matches: ms, settings: { courts: 2, mode: 'cup' } })
  const r1 = ms.filter((m) => m.round === 1)
  const r = room({ results: Object.fromEntries(r1.map((m) => [m.id, { sa: 11, sb: 2, endedAt: 0, synced: false }])) })
  const final = syncResults(L, r, 9999).league.matches.find((m) => m.round === 2)
  assert.deepEqual([final.a, final.b].sort(), r1.map((m) => m.a).sort())
})

test('syncResults: 리그 후 결선이면 리그가 다 끝났을 때 상위 4팀 토너먼트를 만든다', () => {
  const L = league({ settings: { courts: 1, mode: 'leagueCup' } })
  const last = L.matches.at(-1)
  L.results = L.matches.slice(0, -1).map((m) => ({ matchId: m.id, a: m.a, b: m.b, sa: 11, sb: 3 }))
  const r = room({ results: { [last.id]: { sa: 11, sb: 9, endedAt: 0, synced: false } } })
  const cup = syncResults(L, r, 9999).league.matches.filter((m) => m.stage === 'cup')
  assert.equal(cup.length, 3)
})

test('planAssignments: 빈 코트에 경기와 이름표를 준다', () => {
  const [a] = planAssignments(league(), room())
  assert.equal(a.court, 1)
  assert.match(a.labels.a, / · /)
  assert.ok(a.labels.ref, '쉬는 팀이 심판')
})

test('planAssignments: 그냥 점수판 방식은 자동 배정이 없다', () => {
  assert.deepEqual(planAssignments(league({ settings: { courts: 1, mode: 'free' } }), room()), [])
})

test('planAssignments: 차 있는 코트는 건너뛴다', () => {
  const L = league()
  assert.deepEqual(planAssignments(L, room({ courts: { 1: { matchId: L.matches[0].id, a: {}, b: {} } } })), [])
})

test('applyAssignment: 심판 횟수와 코트 심판을 기록한다', () => {
  const L = league()
  const [a] = planAssignments(L, room())
  const L2 = applyAssignment(L, a)
  assert.equal(L2.refCount[a.ref.kind + ':' + a.ref.id], 1)
  assert.deepEqual(L2.courtRefs[1], a.ref)
})

test('boardSummary: 다음 순서와 순위 이름표에 실력·성별이 없다', () => {
  const L = league()
  L.results = [{ matchId: L.matches[0].id, a: L.matches[0].a, b: L.matches[0].b, sa: 11, sb: 4 }]
  const s = boardSummary(L, room())
  assert.ok(s.queue.length > 0 && s.queue.length <= 4)
  assert.ok(!s.queue.some((q) => q.matchId === L.matches[0].id))
  assert.equal(s.standings[0].win, 1)
  const text = JSON.stringify(s)
  assert.ok(!text.includes('skill') && !text.includes('gender'))
})

import { buildMatches, closeBlocker } from '../logic.mjs'
test('buildMatches: 방식마다 대진', () => {
  const ids = teams.map((t) => t.id)
  assert.equal(buildMatches('league', ids).length, 6)
  assert.equal(buildMatches('leagueCup', ids).length, 6)
  assert.equal(buildMatches('cup', ids).length, 3)
  assert.deepEqual(buildMatches('free', ids), [])
})
test('closeBlocker: 진행 중이거나 옮기지 않은 결과가 있으면 이유를 준다', () => {
  assert.equal(closeBlocker(room()), null)
  assert.match(closeBlocker(room({ courts: { 1: { matchId: 'L1-1', a: { label: 'x', sa: 3 }, b: { label: 'y', sb: 1 } } } })), /진행/)
  assert.match(closeBlocker(room({ results: { 'L1-1': { sa: 1, sb: 0, endedAt: 1, synced: false } } })), /옮기/)
})
