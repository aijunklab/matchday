import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeTeams, teamStrength, teamLabel } from '../logic.mjs'

function seq(seed = 1) { return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646 } }
const mk = (n, f = () => 'm', s = () => 3) => Array.from({ length: n }, (_, i) => ({ id: 's' + i, name: '학생' + i, gender: f(i), skill: s(i) }))
const byId = (st) => Object.fromEntries(st.map((s) => [s.id, s]))
const sizes = (teams) => teams.map((t) => t.members.length).sort((a, b) => b - a)

test('random: 모든 학생이 정확히 한 번씩 들어간다', () => {
  const st = mk(11)
  const teams = makeTeams(st, { count: 3, mode: 'random', mixGender: false }, seq(3))
  assert.deepEqual(teams.flatMap((t) => t.members).sort(), st.map((s) => s.id).sort())
})

test('size 2로 7명이면 4팀이고 한 팀만 1명 차이', () => {
  const teams = makeTeams(mk(7), { size: 2, mode: 'random', mixGender: false }, seq())
  assert.deepEqual(sizes(teams), [2, 2, 2, 1])
})

test('balanced: 실력 [5,5,4,4,3,3,2,2,1,1] 4팀이면 팀 합 최대-최소 ≤ 2', () => {
  const sk = [5, 5, 4, 4, 3, 3, 2, 2, 1, 1]
  const st = mk(10, () => 'm', (i) => sk[i])
  const teams = makeTeams(st, { count: 4, mode: 'balanced', mixGender: false }, seq())
  const sums = teams.map((t) => teamStrength(t, byId(st)))
  assert.ok(Math.max(...sums) - Math.min(...sums) <= 2, String(sums))
})

test('mixGender: 남 4 여 4 를 4팀으로 나누면 팀마다 남1 여1', () => {
  const st = mk(8, (i) => (i < 4 ? 'm' : 'f'))
  const teams = makeTeams(st, { count: 4, mode: 'random', mixGender: true }, seq(5))
  const g = byId(st)
  for (const t of teams) assert.deepEqual(t.members.map((id) => g[id].gender).sort(), ['f', 'm'])
})

test('mixGender + balanced: 성비가 고르고 팀 합 차이 ≤ 3', () => {
  const st = mk(12, (i) => (i % 2 ? 'f' : 'm'), (i) => (i % 5) + 1)
  const teams = makeTeams(st, { count: 3, mode: 'balanced', mixGender: true }, seq(7))
  const g = byId(st)
  for (const t of teams) assert.equal(t.members.filter((id) => g[id].gender === 'f').length, 2)
  const sums = teams.map((t) => teamStrength(t, g))
  assert.ok(Math.max(...sums) - Math.min(...sums) <= 3, String(sums))
})

test('여학생 0명이어도 mixGender가 멈추지 않는다', () => {
  const teams = makeTeams(mk(6), { count: 3, mode: 'balanced', mixGender: true }, seq())
  assert.deepEqual(sizes(teams), [2, 2, 2])
})

test('mixGender에서 남는 아이는 고르게 퍼진다(남3 여3 를 2팀)', () => {
  const teams = makeTeams(mk(6, (i) => (i < 3 ? 'm' : 'f')), { count: 2, mode: 'random', mixGender: true }, seq(9))
  assert.deepEqual(sizes(teams), [3, 3])
})

test('count가 학생 수보다 크면 빈 팀 없이 학생 수만큼만 만든다', () => {
  const teams = makeTeams(mk(3), { count: 5, mode: 'random', mixGender: false }, seq())
  assert.equal(teams.length, 3)
  assert.ok(teams.every((t) => t.members.length === 1))
})

test('rng를 고정하면 같은 결과', () => {
  const st = mk(9, (i) => (i % 3 ? 'm' : 'f'), (i) => (i % 5) + 1)
  const o = { count: 3, mode: 'random', mixGender: true }
  assert.deepEqual(makeTeams(st, o, seq(4)), makeTeams(st, o, seq(4)))
})

test('teamLabel은 이름을 가운뎃점으로 잇는다', () => {
  const st = mk(2)
  assert.equal(teamLabel({ id: 't1', members: ['s0', 's1'] }, byId(st)), '학생0 · 학생1')
})

import { parseRoster } from '../logic.mjs'
test('parseRoster: 이름 성별 실력 한 줄씩', () => {
  assert.deepEqual(parseRoster('김민준 남 4\n이서연\t여\t5\n\n박도윤\n최지우 f 9'), [
    { name: '김민준', gender: 'm', skill: 4 },
    { name: '이서연', gender: 'f', skill: 5 },
    { name: '박도윤', gender: 'm', skill: 3 },
    { name: '최지우', gender: 'f', skill: 5 },
  ])
})
test('parseRoster: 쉼표로 나뉜 엑셀 붙여넣기도', () => {
  assert.deepEqual(parseRoster('정하준,남,2'), [{ name: '정하준', gender: 'm', skill: 2 }])
})
