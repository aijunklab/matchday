import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pairPoints, credits, classStandings, classProgress, pickGames, pickRef } from '../pairs.mjs'

const NAMES = ['김민준', '이서연', '박도윤', '최지우', '정하준', '강서윤', '조시우', '윤하은', '임예준', '한채원']
const kids = (n, skill = () => 3) => NAMES.slice(0, n).map((name, i) => ({ id: 's' + i, name, gender: i % 2 ? 'f' : 'm', skill: skill(i) }))
const D1 = '2026-12-17', D2 = '2026-12-18'
const side = (pair, players = pair) => ({ pair, players })
const game = (id, date, a, b, sa, sb) => ({ id, date, a: side(...a), b: side(...b), sa, sb })
const cls = (over = {}) => ({ id: 'c1', name: '1반', students: kids(8), games: [], days: {}, helperCount: {}, refCount: {}, lastPlayed: {}, ...over })
const row = (c, id) => classStandings(c).find((r) => r.id === id)

test('pairPoints: 승 3 패 2 무 2.5', () => {
  assert.equal(pairPoints(21, 18), 3)
  assert.equal(pairPoints(18, 21), 2)
  assert.equal(pairPoints(5, 5), 2.5)
})

test('이긴 짝은 각 3점 진 짝은 각 2점', () => {
  const c = cls({ games: [game('p1', D1, [['s0', 's1']], [['s2', 's3']], 21, 18)] })
  assert.deepEqual([row(c, 's0').pts, row(c, 's1').pts, row(c, 's2').pts, row(c, 's3').pts], [3, 3, 2, 2])
  assert.equal(row(c, 's0').games, 1)
  assert.equal(row(c, 's0').left, 6)
})

test('비기면 네 명 모두 2.5점', () => {
  const c = cls({ games: [game('p1', D1, [['s0', 's1']], [['s2', 's3']], 7, 7)] })
  for (const id of ['s0', 's1', 's2', 's3']) assert.equal(row(c, id).pts, 2.5)
})

test('미인정결석생은 그 짝 경기 0점 짝은 정상 점수 도우미는 아무것도 없음', () => {
  const c = cls({ games: [game('p1', D1, [['s0', 's1']], [['s2', 's3'], ['s2', 's7']], 18, 21)], days: { [D1]: { s3: 'unexcused' } } })
  const cr = credits(c)
  assert.deepEqual(cr.get('s3').get('s2'), { gameId: 'p1', pts: 0, played: false })
  assert.equal(row(c, 's2').pts, 3)
  assert.equal(row(c, 's3').pts, 0)
  assert.equal(row(c, 's3').games, 0)
  assert.equal(row(c, 's7').pts, 0)
  assert.equal(row(c, 's7').left, 7)
})

test('인정결석으로 바꾸면 결석생은 그 짝이 남고 짝 점수는 그대로', () => {
  const c = cls({ games: [game('p1', D1, [['s0', 's1']], [['s2', 's3'], ['s2', 's7']], 18, 21)], days: { [D1]: { s3: 'excused' } } })
  assert.equal(credits(c).get('s3')?.has('s2') ?? false, false)
  assert.equal(row(c, 's3').left, 7)
  assert.equal(row(c, 's2').pts, 3)
})

test('보충 경기는 결석생에게만 새 점수를 준다', () => {
  const c = cls({
    games: [
      game('p1', D1, [['s0', 's1']], [['s2', 's3'], ['s2', 's7']], 18, 21),
      game('p2', D2, [['s2', 's3']], [['s4', 's5']], 21, 10),
    ],
    days: { [D1]: { s3: 'excused' } },
  })
  assert.equal(row(c, 's3').pts, 3)
  assert.equal(row(c, 's2').pts, 3, 's2는 s3 짝 점수를 이미 받았다')
  assert.equal(row(c, 's4').pts, 2)
})

test('진행 중인 경기는 점수가 없다', () => {
  const c = cls({ games: [game('p1', D1, [['s0', 's1']], [['s2', 's3']], null, null)] })
  assert.equal(row(c, 's0').pts, 0)
  assert.equal(row(c, 's0').left, 7)
})

test('같은 승점은 같은 순위 다음 순위는 건너뛴다', () => {
  const c = cls({ games: [game('p1', D1, [['s0', 's1']], [['s2', 's3']], 21, 18)] })
  const rows = classStandings(c)
  assert.deepEqual(rows.slice(0, 3).map((r) => r.rank), [1, 1, 3])
  assert.equal(rows[0].pts, 3)
})

test('학생을 명단에서 빼도 다른 아이 점수는 남고 남은 경기와 진행률은 지금 명단 기준', () => {
  const c = cls({ games: [game('p1', D1, [['s0', 's1']], [['s2', 's3']], 21, 18)] })
  c.students = c.students.filter((s) => s.id !== 's3')
  assert.equal(row(c, 's3'), undefined)
  assert.equal(row(c, 's2').pts, 2)
  assert.equal(row(c, 's2').left, 6)
  assert.equal(classProgress(c).total, 21)
})

test('진행률: 둘이 서로 점수가 있는 짝만 끝난 짝', () => {
  const c = cls({ games: [game('p1', D1, [['s0', 's1']], [['s2', 's3']], 21, 18)] })
  assert.deepEqual(classProgress(c), { done: 2, total: 28 })
})

// ---------- 대진 고르기 ----------

// 고를 게 없을 때까지 경기를 고르고 끝낸다. 결과는 a가 이기거나 비기게 돌아가며 정한다
function runLeague(c, { courts = 2, date = D1 } = {}) {
  let n = c.games.length, seq = Math.max(0, ...Object.values(c.lastPlayed))
  for (let lap = 0; lap < 2000; lap++) {
    const picks = pickGames(c, { date, count: courts, busy: new Set() })
    if (!picks.length) return c
    for (const p of picks) {
      n++
      c.games.push({ id: 'p' + n, date, a: p.a, b: p.b, sa: n % 3 === 0 ? 5 : 21, sb: n % 3 === 0 ? 5 : 15 })
      seq++
      for (const id of [...p.a.players, ...p.b.players]) c.lastPlayed[id] = seq
      for (const h of p.helpers) c.helperCount[h] = (c.helperCount[h] || 0) + 1
    }
  }
  throw new Error('끝나지 않음')
}

for (const n of [8, 7, 10, 5]) {
  test(`${n}명 반은 모든 짝을 정확히 한 번씩 끝낸다`, () => {
    const c = runLeague(cls({ students: kids(n) }))
    assert.ok(classStandings(c).every((r) => r.left === 0))
    const p = classProgress(c)
    assert.equal(p.done, p.total)
    assert.equal(p.total, (n * (n - 1)) / 2)
    for (const m of credits(c).values()) assert.equal(m.size, n - 1)
  })
}

test('한 번에 고른 여러 경기에 같은 아이가 두 번 들어가지 않는다', () => {
  const c = cls({ students: kids(10).concat(kids(10).map((s) => ({ ...s, id: 'x' + s.id }))) })
  const picks = pickGames(c, { date: D1, count: 3, busy: new Set() })
  assert.equal(picks.length, 3)
  const all = picks.flatMap((p) => [...p.a.players, ...p.b.players])
  assert.equal(new Set(all).size, 12)
})

test('지금 뛰는 아이는 고르지 않는다', () => {
  const picks = pickGames(cls(), { date: D1, count: 1, busy: new Set(['s0', 's1', 's2', 's3']) })
  const all = picks.flatMap((p) => [...p.a.players, ...p.b.players, ...(p.a.pair || []), ...(p.b.pair || [])])
  for (const id of ['s0', 's1', 's2', 's3']) assert.ok(!all.includes(id))
})

test('인정결석인 아이는 그날 어떤 경기에도 없다', () => {
  const c = runLeague(cls({ days: { [D1]: { s3: 'excused' } } }))
  for (const g of c.games) assert.ok(![...g.a.players, ...g.b.players, ...(g.a.pair || []), ...(g.b.pair || [])].includes('s3'))
})

test('미인정결석생 자리에는 같은 실력의 도우미가 들어간다', () => {
  const c = cls({ students: kids(8, (i) => (i === 3 || i === 6 ? 5 : 2)), days: { [D1]: { s3: 'unexcused' } } })
  runLeague(c)
  const withS3 = c.games.filter((g) => [g.a, g.b].some((s) => s.pair?.includes('s3')))
  assert.ok(withS3.length > 0)
  let checked = 0
  for (const g of withS3) {
    const s = [g.a, g.b].find((x) => x.pair?.includes('s3'))
    const helper = s.players.find((p) => !s.pair.includes(p))
    const s6Playing = [...g.a.players, ...g.b.players].includes('s6') && helper !== 's6'
    if (!s6Playing) { assert.equal(helper, 's6'); checked++ }
  }
  assert.ok(checked > 0)
})

test('미인정결석생 때문에 짝이 손해 보지 않는다', () => {
  const c = cls({ days: { [D1]: { s3: 'unexcused' } } })
  for (let i = 0; i < 6; i++) {
    const [p] = pickGames(c, { date: D1, count: 1, busy: new Set() })
    c.games.push({ id: 'd' + i, date: D1, a: p.a, b: p.b, sa: 21, sb: 10 })
  }
  assert.ok(c.games.some((g) => [g.a, g.b].some((x) => x.pair?.includes('s3'))), '첫날 s3 짝 경기가 열린다')
  runLeague(c, { date: D2 })
  const cr = credits(c)
  for (const [p, m] of cr) if (p !== 's3') for (const v of m.values()) assert.equal(v.played, true)
})

test('인정결석했던 아이가 돌아오면 그날 첫 경기에 들어간다', () => {
  const c = cls({ days: { [D1]: { s3: 'excused' } } })
  for (let i = 0; i < 3; i++) {
    const [p] = pickGames(c, { date: D1, count: 1, busy: new Set() })
    c.games.push({ id: 'p' + i, date: D1, a: p.a, b: p.b, sa: 21, sb: 10 })
  }
  const [first] = pickGames(c, { date: D2, count: 1, busy: new Set() })
  assert.ok([...first.a.players, ...first.b.players].includes('s3'))
})

test('출석이 3명이면 경기를 고르지 않는다', () => {
  const c = cls({ students: kids(5), days: { [D1]: { s0: 'excused', s1: 'excused' } } })
  assert.deepEqual(pickGames(c, { date: D1, count: 2, busy: new Set() }), [])
})

test('pickRef: 고정 심판이 먼저 뛰는 아이와 인정결석은 빼고 적게 본 아이', () => {
  const c = cls({ refCount: { 'student:s4': 2, 'student:s5': 0 }, days: { [D1]: { s6: 'excused', s7: 'unexcused' } } })
  const busy = new Set(['s0', 's1', 's2', 's3'])
  assert.deepEqual(pickRef(c, { date: D1, busy, used: new Set(), fixedRefs: ['s4'] }), { kind: 'student', id: 's4' })
  assert.deepEqual(pickRef(c, { date: D1, busy, used: new Set(), fixedRefs: [] }), { kind: 'student', id: 's5' })
  assert.equal(pickRef(c, { date: D1, busy, used: new Set(['student:s4', 'student:s5']), fixedRefs: [] }), null)
})

test('미인정결석생은 한 번에 두 코트에 잡히지 않는다 (지금 경기 중인 짝도 포함)', () => {
  const c = cls({ students: kids(10), days: { [D1]: { s0: 'unexcused' } } })
  const picks = pickGames(c, { date: D1, count: 2, busy: new Set() })
  const pairsWithS0 = picks.flatMap((p) => [p.a.pair, p.b.pair]).filter((x) => x?.includes('s0'))
  assert.ok(pairsWithS0.length <= 1)
  // s0 짝 경기가 코트에 있는 동안에는 busy로 넘긴다
  const again = pickGames(c, { date: D1, count: 1, busy: new Set(['s0']) })
  assert.ok(!again.some((p) => [p.a.pair, p.b.pair].some((x) => x?.includes('s0'))))
})

test('점수 받을 아이가 더 많은 조합을 고른다 (용병 셋 경기를 피한다)', () => {
  const g = (id, a, b, sa = 21, sb = 10) => ({ id, date: '2026-12-10', a, b, sa, sb })
  const s = (pair, players = pair) => ({ pair, players })
  const c = cls({
    students: kids(6),
    games: [
      g('g1', s(['s0', 's2']), s(['s1', 's3'])),
      g('g2', s(['s0', 's3']), s(['s1', 's2'])),
      g('g3', s(['s2', 's3']), s(['s1', 's4'], ['s1', 's5'])),
    ],
    days: { '2026-12-10': { s4: 'unexcused' }, [D1]: { s4: 'unexcused', s5: 'excused' } },
  })
  const [p] = pickGames(c, { date: D1, count: 1, busy: new Set() })
  assert.ok(p.a.pair && p.b.pair, '두 쪽 다 진짜 짝')
  const counted = [p.a, p.b].flatMap((x) => x.pair.filter((id) => x.players.includes(id)))
  assert.ok(counted.length >= 3)
})
