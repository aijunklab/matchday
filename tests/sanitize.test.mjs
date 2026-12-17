import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sanitizeRoom, sanitizeLeague } from '../logic.mjs'

const court = (over = {}) => ({ matchId: 'L1-1', a: { label: '김민준 · 이서연', sa: 3 }, b: { label: '박도윤 · 최지우', sb: 5 }, ref: '안현우', startedAt: 1, lastTap: null, ended: false, ...over })

test('음수·소수·문자열 점수는 0', () => {
  const r = sanitizeRoom({ courts: { 1: court({ a: { label: 'x', sa: -3 } }), 2: court({ a: { label: 'x', sa: 2.5 } }), 3: court({ a: { label: 'x', sa: '7' } }) } })
  assert.deepEqual([1, 2, 3].map((c) => r.courts[c].a.sa), [0, 0, 0])
})

test('1000점은 0', () => {
  assert.equal(sanitizeRoom({ courts: { 1: court({ b: { label: 'y', sb: 1000 } }) } }).courts[1].b.sb, 0)
})

test('코트 7은 버린다', () => {
  const r = sanitizeRoom({ courts: { 1: court(), 7: court() } })
  assert.deepEqual(Object.keys(r.courts), ['1', '2', '3', '4', '5', '6'])
  assert.ok(r.courts[1]); assert.equal(r.courts[2], null)
})

test('팀 이름표는 60자에서 자른다', () => {
  const r = sanitizeRoom({ courts: { 1: court({ a: { label: '가'.repeat(80), sa: 1 } }) } })
  assert.equal(r.courts[1].a.label.length, 60)
})

test('rooms에 skill·gender 키가 와도 결과에 없다', () => {
  const r = sanitizeRoom({ owner: 'u', skill: 5, courts: { 1: { ...court(), skill: 3, gender: 'f' } }, queue: [{ matchId: 'a', aLabel: 'x', bLabel: 'y', skill: 4 }] })
  const text = JSON.stringify(r)
  assert.ok(!text.includes('skill') && !text.includes('gender'))
})

test('null·문자열 같은 망가진 방도 기본 모양으로', () => {
  for (const raw of [null, 'x', 42, []]) {
    const r = sanitizeRoom(raw)
    assert.equal(typeof r.courts, 'object')
    assert.deepEqual(r.queue, [])
  }
})

test('lastTap은 a·b와 1 2 3 -1만', () => {
  assert.deepEqual(sanitizeRoom({ courts: { 1: court({ lastTap: { side: 'a', delta: -1, at: 5 } }) } }).courts[1].lastTap, { side: 'a', delta: -1, at: 5 })
  assert.equal(sanitizeRoom({ courts: { 1: court({ lastTap: { side: 'c', delta: 9, at: 5 } }) } }).courts[1].lastTap, null)
})

test('settings: 목표 점수·시간은 범위 밖이면 null, 버튼에는 1이 꼭 있다', () => {
  const s = sanitizeRoom({ settings: { target: 0, minutes: 500, buttons: [3], courts: 9 } }).settings
  assert.equal(s.target, null); assert.equal(s.minutes, null)
  assert.deepEqual(s.buttons, [1, 3]); assert.equal(s.courts, 6)
})

test('results 키는 경기 id 모양만 받는다', () => {
  const r = sanitizeRoom({ results: { 'L1-1': { sa: 11, sb: 4, endedAt: 9, synced: false }, '../x': { sa: 1, sb: 1 } } })
  assert.deepEqual(Object.keys(r.results), ['L1-1'])
})

test('sanitizeLeague: 실력 1~5 성별 m/f, 이름 20자', () => {
  const lg = sanitizeLeague({ id: 'g1', title: '2-3 배드민턴', students: [
    { id: 's1', name: '가'.repeat(30), gender: 'x', skill: 9 },
    { id: 's2', name: '이서연', gender: 'f', skill: 0 },
  ] })
  assert.equal(lg.students[0].name.length, 20)
  assert.equal(lg.students[0].gender, 'm')
  assert.equal(lg.students[0].skill, 5)
  assert.equal(lg.students[1].skill, 1)
})

test('sanitizeLeague: 없는 학생을 가리키는 팀원은 뺀다', () => {
  const lg = sanitizeLeague({ students: [{ id: 's1', name: 'a', gender: 'm', skill: 3 }], teams: [{ id: 't1', members: ['s1', 'ghost'] }] })
  assert.deepEqual(lg.teams[0].members, ['s1'])
})

test('방의 leagueId는 id 모양만', () => {
  assert.equal(sanitizeRoom({ leagueId: 'g1' }).leagueId, 'g1')
  assert.equal(sanitizeRoom({ leagueId: '../x' }).leagueId, null)
})

test('sanitizeLeague: lastPlayed와 courtRefs를 지킨다', () => {
  const lg = sanitizeLeague({ teams: [{ id: 't1', members: [] }], lastPlayed: { t1: 3, zz: 'x' }, courtRefs: { 1: { kind: 'team', id: 't1' }, 9: { kind: 'team', id: 't1' }, 2: { kind: 'x', id: 't1' } } })
  assert.deepEqual(lg.lastPlayed, { t1: 3 })
  assert.deepEqual(lg.courtRefs, { 1: { kind: 'team', id: 't1' } })
})

test('sanitizeLeague: room 코드는 숫자 6자리만', () => {
  assert.equal(sanitizeLeague({ room: '123456' }).room, '123456')
  assert.equal(sanitizeLeague({ room: '12a' }).room, null)
})

test('sanitizeLeague: Firebase가 배열을 객체로 돌려줘도 토너먼트 from을 지킨다', () => {
  const lg = sanitizeLeague({ teams: [{ id: 't1', members: [] }], matches: { 0: { id: 'C2-1', a: 't1', round: 2, stage: 'cup', from: { 1: 'C1-1' } } } })
  assert.deepEqual(lg.matches[0].from, [null, 'C1-1'])
  assert.equal(lg.matches[0].b, null)
})
