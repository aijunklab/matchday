import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bracketView, roundName, boardSummary, buildMatches, knockout, roundRobin, sanitizeRoom } from '../logic.mjs'

const students = Array.from({ length: 16 }, (_, i) => ({ id: 's' + i, name: '학생' + i, gender: i % 2 ? 'f' : 'm', skill: 3 }))
const teamsOf = (n) => Array.from({ length: n }, (_, i) => ({ id: 't' + (i + 1), members: ['s' + i] }))
const cup = (n, over = {}) => {
  const teams = teamsOf(n)
  return { id: 'g1', title: '1반', students, teams, settings: { courts: 2, mode: 'cup', refUnit: 'team', buttons: [1] }, fixedRefs: [], matches: knockout(teams.map((t) => t.id)), results: [], refCount: {}, lastPlayed: {}, courtRefs: {}, ...over }
}
const room = (over = {}) => sanitizeRoom({ settings: { courts: 2 }, ...over })
const win = (m, sa = 11, sb = 5) => ({ matchId: m.id, a: m.a, b: m.b, sa, sb })

test('buildMatches: 토너먼트는 rand로 팀 순서를 섞는다', () => {
  const ids = ['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8']
  const plain = knockout(ids).filter((m) => m.round === 1).map((m) => [m.a, m.b])
  const ms = buildMatches('cup', ids, () => 0)
  const first = ms.filter((m) => m.round === 1).map((m) => [m.a, m.b])
  assert.notDeepEqual(first, plain)
  assert.deepEqual(first.flat().sort(), [...ids].sort())
  assert.deepEqual(buildMatches('league', ids.slice(0, 4), () => 0), roundRobin(ids.slice(0, 4)))
})

test('roundName: 2는 결승 4는 4강 8은 8강 16은 16강', () => {
  assert.deepEqual([2, 4, 8, 16].map(roundName), ['결승', '4강', '8강', '16강'])
})

test('bracketView: 4팀이면 4강 결승 두 라운드이고 결승 칸은 앞 경기 두 팀 승자를 기다린다', () => {
  const v = bracketView(cup(4))
  assert.deepEqual(v.rounds.map((r) => r.name), ['4강', '결승'])
  const fin = v.rounds[1].matches[0]
  assert.equal(fin.a.wait, true)
  const s1 = v.rounds[0].matches[0]
  assert.equal(fin.a.label, `${s1.a.label} ${s1.b.label} 승자`)
  assert.equal(v.champion, null)
})

test('bracketView: 4강 하나가 끝나면 이긴 팀이 결승 칸에 들어가고 점수와 win이 붙는다', () => {
  const L = cup(4)
  const m = L.matches.find((x) => x.round === 1)
  L.results = [win(m, 9, 11)]
  L.matches = L.matches.map((x) => (x.from?.[0] === m.id ? { ...x, a: m.b } : x))
  const v = bracketView(L)
  const c = v.rounds[0].matches.find((x) => x.id === m.id)
  assert.equal(c.done, true)
  assert.deepEqual([c.a.score, c.a.win, c.b.score, c.b.win], [9, false, 11, true])
  const fin = v.rounds[1].matches[0]
  assert.equal(fin.a.wait, false)
  assert.equal(fin.a.label, '학생' + (Number(m.b.slice(1)) - 1))
})

test('bracketView: 5팀이면 2라운드에 부전승 칸이 있다', () => {
  const v = bracketView(cup(5))
  assert.equal(v.rounds[0].matches.length, 1)
  assert.equal(v.rounds[1].name, '4강')
  assert.equal(v.rounds[1].matches.flatMap((m) => [m.a, m.b]).filter((s) => s.bye).length, 3)
  assert.equal(v.rounds[0].matches[0].a.bye, false)
})

test('bracketView: 경기 중인 코트 번호가 붙는다', () => {
  const L = cup(4)
  const m = L.matches[0]
  const r = room({ courts: { 2: { matchId: m.id, a: { label: 'x', sa: 3 }, b: { label: 'y', sb: 1 } } } })
  assert.equal(bracketView(L, r).rounds[0].matches[0].court, 2)
  assert.equal(bracketView(L, r).rounds[0].matches[1].court, null)
})

test('bracketView: 결승 결과가 있으면 champion이 이긴 팀 이름표다', () => {
  const L = cup(2)
  L.results = [win(L.matches[0], 11, 3)]
  assert.equal(bracketView(L).champion, '학생0')
})

test('bracketView: 리그 후 결선에서 리그가 끝나기 전에는 rounds가 비어 있다', () => {
  const teams = teamsOf(4)
  const L = cup(4, { settings: { courts: 1, mode: 'leagueCup' }, matches: roundRobin(teams.map((t) => t.id)) })
  assert.deepEqual(bracketView(L).rounds, [])
  assert.deepEqual(boardSummary(L, room()).bracket, [])
})

test('boardSummary: 남은 경기가 승자를 기다리면 다음 순서에 wait 항목 하나가 들어간다', () => {
  const L = cup(4)
  const [m1, m2] = L.matches.filter((x) => x.round === 1)
  const r = room({ courts: { 1: { matchId: m1.id, a: { label: 'x', sa: 0 }, b: { label: 'y', sb: 0 } }, 2: { matchId: m2.id, a: { label: 'x', sa: 0 }, b: { label: 'y', sb: 0 } } } })
  const s = boardSummary(L, r)
  assert.equal(s.queue.length, 1)
  assert.equal(s.queue[0].wait, 'ab')
  assert.deepEqual([s.queue[0].aLabel, s.queue[0].bLabel], ['1코트 승자', '2코트 승자'])
})

test('boardSummary: bracket 이름표에 실력·성별이 없다', () => {
  const s = boardSummary(cup(6), room())
  const text = JSON.stringify(s.bracket)
  assert.ok(s.bracket.length > 0)
  assert.ok(!text.includes('skill') && !text.includes('gender'))
})

test('sanitizeRoom: Firebase가 bracket from을 객체로 돌려줘도 배열로 지킨다', () => {
  const side = { label: '학생1', score: null, win: false, bye: false, wait: false }
  const r = sanitizeRoom({ bracket: { 0: { name: '결승', matches: { 0: { id: 'C2-1', from: { 1: 'C1-1' }, a: side, b: side, court: null, done: false } } } }, champion: '학생1' })
  assert.deepEqual(r.bracket[0].matches[0].from, [null, 'C1-1'])
  assert.equal(r.champion, '학생1')
})

test('sanitizeRoom: bracket이 없으면 빈 배열 champion은 null', () => {
  const r = sanitizeRoom({})
  assert.deepEqual(r.bracket, [])
  assert.equal(r.champion, null)
})

test('boardSummary: 방에 올렸다 다시 읽어도 bracket과 queue가 같다 (호스트가 매초 다시 쓰지 않게)', () => {
  const L = cup(5)
  const s = boardSummary(L, room())
  const back = sanitizeRoom({ settings: { courts: 2 }, ...JSON.parse(JSON.stringify(s)) })
  assert.deepEqual([back.bracket, back.champion, back.queue], [s.bracket, s.champion, s.queue])
})

import { newlyDone, nextSlot, slotsOf } from '../bracket.mjs'
test('slotsOf: 5팀이면 1라운드 칸이 자기가 올라갈 4강 칸 줄에 선다', () => {
  const rounds = bracketView(cup(5)).rounds
  const slot = slotsOf(rounds)
  const r1 = rounds[0].matches[0], to = nextSlot(rounds, r1.id)
  assert.equal(Math.floor(slot[r1.id] / 2), slot[to.cell.id])
  assert.deepEqual(rounds[1].matches.map((c) => slot[c.id]).sort(), [0, 1])
})
test('newlyDone: 새로 끝난 칸을 찾고 처음 받은 상태(prev 빈 배열)면 null', () => {
  const L = cup(4)
  const before = bracketView(L).rounds
  const m = L.matches[0]
  L.results = [win(m)]
  const after = bracketView(L).rounds
  assert.equal(newlyDone([], after), null)
  assert.equal(newlyDone(before, after).id, m.id)
  assert.equal(newlyDone(after, after), null)
  const to = nextSlot(after, m.id)
  assert.deepEqual([to.cell.id, to.side], ['C2-1', 'a'])
})

test('bracketView: 부전승 팀도 경기를 마치면 부전승이 아니라 승패로 보인다', () => {
  const L = cup(5)
  const m = L.matches.find((x) => x.round === 2 && x.a && x.b)
  L.results = [win(m)]
  const c = bracketView(L).rounds[1].matches.find((x) => x.id === m.id)
  assert.deepEqual([c.a.bye, c.b.bye, c.a.win, c.b.win], [false, false, true, false])
})

test('boardSummary: 6명 팀도 방에 올렸다 다시 읽으면 같다 (긴 이름표)', () => {
  const big = Array.from({ length: 30 }, (_, i) => ({ id: 's' + i, name: '가나다' + i, gender: 'm', skill: 3 }))
  const teams = Array.from({ length: 5 }, (_, i) => ({ id: 't' + (i + 1), members: big.slice(i * 6, i * 6 + 6).map((s) => s.id) }))
  const L = cup(5, { students: big, teams, matches: knockout(teams.map((t) => t.id)) })
  const s = boardSummary(L, room())
  const back = sanitizeRoom({ settings: { courts: 2 }, ...JSON.parse(JSON.stringify(s)) })
  assert.deepEqual([back.bracket, back.queue], [s.bracket, s.queue])
})
