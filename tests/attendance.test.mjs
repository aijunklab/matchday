import { test } from 'node:test'
import assert from 'node:assert/strict'
import { personalStandings, teamName, syncResults, sanitizeLeague } from '../logic.mjs'

const league = (over = {}) => ({
  settings: { mode: 'league' },
  students: ['a1', 'a2', 'b1', 'b2'].map((id) => ({ id, name: id })),
  teams: [{ id: 'tA', members: ['a1', 'a2'] }, { id: 'tB', members: ['b1', 'b2'] }],
  results: [], days: {}, ...over,
})
const row = (rows, id) => rows.find((r) => r.id === id)

test('출석한 학생은 팀 결과대로 이기면 3 지면 2 비기면 2.5', () => {
  const rows = personalStandings(league({ results: [
    { matchId: 'm1', a: 'tA', b: 'tB', sa: 11, sb: 5, date: '2026-12-17' },
    { matchId: 'm2', a: 'tA', b: 'tB', sa: 7, sb: 7, date: '2026-12-18' },
  ] }))
  assert.equal(row(rows, 'a1').pts, 5.5)
  assert.equal(row(rows, 'b1').pts, 4.5)
  assert.equal(row(rows, 'a1').games, 2)
  assert.equal(row(rows, 'a1').rank, 1)
})

test('미인정결석이면 그날 팀 경기가 0점이고 경기 수에도 안 들어간다', () => {
  const rows = personalStandings(league({
    results: [{ matchId: 'm1', a: 'tA', b: 'tB', sa: 11, sb: 5, date: '2026-12-17' }],
    days: { '2026-12-17': { a2: 'unexcused' } },
  }))
  assert.equal(row(rows, 'a2').pts, 0)
  assert.equal(row(rows, 'a2').games, 0)
  assert.equal(row(rows, 'a2').unexcused, 1)
  assert.equal(row(rows, 'a1').pts, 3)
})

test('인정결석이면 팀 결과를 그대로 받는다', () => {
  const rows = personalStandings(league({
    results: [{ matchId: 'm1', a: 'tA', b: 'tB', sa: 3, sb: 11, date: '2026-12-17' }],
    days: { '2026-12-17': { a2: 'excused' } },
  }))
  assert.equal(row(rows, 'a2').pts, 2)
  assert.equal(row(rows, 'a2').excused, 1)
  assert.equal(row(rows, 'a2').games, 0)
})

test('날짜 없는 예전 결과는 모두 출석으로 친다', () => {
  const rows = personalStandings(league({
    results: [{ matchId: 'm1', a: 'tA', b: 'tB', sa: 11, sb: 5 }],
    days: { '2026-12-17': { a2: 'unexcused' } },
  }))
  assert.equal(row(rows, 'a2').pts, 3)
})

test('팀 이름이 없으면 순서대로 N팀', () => {
  const teams = [{ id: 'x', members: [] }, { id: 'y', name: '호랑이', members: [] }]
  assert.equal(teamName(teams, 'x'), '1팀')
  assert.equal(teamName(teams, 'y'), '호랑이')
  assert.equal(teamName(teams, 'zz'), '')
})

test('세 명 이하 팀은 이름을 붙이지 않았으면 팀원 이름으로', () => {
  const st = { a: { id: 'a', name: '민준' }, b: { id: 'b', name: '서연' } }
  const teams = [{ id: 'x', members: ['a', 'b'] }, { id: 'y', name: '호랑이', members: ['a'] }, { id: 'z', members: ['a', 'b', 'a', 'b'] }]
  assert.equal(teamName(teams, 'x', st), '민준 · 서연')
  assert.equal(teamName(teams, 'y', st), '호랑이')
  assert.equal(teamName(teams, 'z', st), '3팀')
})

test('전광판이 결과를 옮길 때 끝난 날짜를 적는다', () => {
  const end = new Date(2026, 11, 17, 10, 30).getTime()
  const l = league({ matches: [{ id: 'm1', a: 'tA', b: 'tB', round: 1, stage: 'league' }], lastPlayed: {}, courtRefs: {} })
  const room = { results: { m1: { sa: 11, sb: 4, endedAt: end } }, courts: {} }
  const { league: out } = syncResults(l, room, end + 60000)
  assert.equal(out.results[0].date, '2026-12-17')
})

test('데이터 검사가 날짜 팀 이름 출석을 남기고 이상한 값은 버린다', () => {
  const s = sanitizeLeague({
    students: [{ id: 'a1', name: 'a' }],
    teams: [{ id: 'tA', name: '호랑이팀입니다아주길게길게길게', members: ['a1'] }, { id: 'tB', members: [] }],
    results: [{ matchId: 'm1', a: 'tA', b: 'tB', sa: 1, sb: 0, date: '2026-12-17' }, { matchId: 'm2', a: 'tA', b: 'tB', sa: 1, sb: 0, date: 'x' }],
    days: { '2026-12-17': { a1: 'excused', zz: 'present' }, nope: {} },
  })
  assert.equal(s.teams[0].name.length <= 12, true)
  assert.equal(s.teams[1].name, undefined)
  assert.equal(s.results[0].date, '2026-12-17')
  assert.equal(s.results[1].date, undefined)
  assert.deepEqual(s.days, { '2026-12-17': { a1: 'excused' } })
})
