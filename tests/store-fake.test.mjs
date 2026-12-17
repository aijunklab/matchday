import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createFakeStore } from '../store-fake.mjs'

function memoryStorage() {
  const m = new Map()
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size } }
}
function pair() {
  const storage = memoryStorage()
  const name = 'pesb-test-' + Math.random()
  const chans = [new BroadcastChannel(name), new BroadcastChannel(name)]
  chans.forEach((c) => c.unref?.())
  return chans.map((channel) => createFakeStore({ storage, channel }))
}
const tick = () => new Promise((r) => setTimeout(r, 20))
const init = { title: '2-3 배드민턴', settings: { courts: 2, target: 11, buttons: [1] } }
const labels = { a: '김민준 · 이서연', b: '박도윤 · 최지우', ref: '안현우' }

async function roomWithCourt(s) {
  const code = await s.createRoom('demo', init)
  assert.equal(await s.assign(code, { court: 1, matchId: 'L1-1' }, labels), true)
  return code
}

test('createRoom은 숫자 6자리 코드', async () => {
  const [s] = pair()
  const code = await s.createRoom('demo', init)
  assert.match(code, /^\d{6}$/)
})

test('tap +1 두 번이면 2', async () => {
  const [s] = pair()
  const code = await roomWithCourt(s)
  await s.tap(code, 1, 'a', 1); await s.tap(code, 1, 'a', 1)
  const room = await new Promise((r) => { const off = s.watchRoom(code, (v) => { off(); r(v) }) })
  assert.equal(room.courts[1].a.sa, 2)
  assert.deepEqual(room.courts[1].lastTap.side, 'a')
})

test('tap -1은 0 밑으로 안 내려간다', async () => {
  const [s] = pair()
  const code = await roomWithCourt(s)
  await s.tap(code, 1, 'b', -1)
  const room = await new Promise((r) => { const off = s.watchRoom(code, (v) => { off(); r(v) }) })
  assert.equal(room.courts[1].b.sb, 0)
})

test('끝난 경기에는 tap이 먹지 않는다', async () => {
  const [s] = pair()
  const code = await roomWithCourt(s)
  await s.tap(code, 1, 'a', 1)
  await s.endMatch(code, 1)
  await s.tap(code, 1, 'a', 1)
  const room = await new Promise((r) => { const off = s.watchRoom(code, (v) => { off(); r(v) }) })
  assert.equal(room.courts[1].a.sa, 1)
  assert.deepEqual(room.results['L1-1'], { sa: 1, sb: 0, endedAt: room.results['L1-1'].endedAt, synced: false })
})

test('같은 코트에 assign 두 번이면 두 번째는 false', async () => {
  const [s, t] = pair()
  const code = await roomWithCourt(s)
  assert.equal(await t.assign(code, { court: 1, matchId: 'L1-2' }, labels), false)
})

test('markSynced는 결과를 표시하고 그 코트를 비운다', async () => {
  const [s] = pair()
  const code = await roomWithCourt(s)
  await s.endMatch(code, 1)
  await s.markSynced(code, 'L1-1')
  const room = await new Promise((r) => { const off = s.watchRoom(code, (v) => { off(); r(v) }) })
  assert.equal(room.results['L1-1'].synced, true)
  assert.equal(room.courts[1], null)
})

test('watchRoom 콜백이 다른 탭의 tap 뒤에 새 값을 받는다', async () => {
  const [s, t] = pair()
  const code = await roomWithCourt(s)
  const seen = []
  const off = t.watchRoom(code, (v) => seen.push(v?.courts[1]?.a.sa))
  await tick()
  await s.tap(code, 1, 'a', 3)
  await tick()
  off()
  assert.equal(seen.at(-1), 3)
})

test('리그 저장과 목록과 삭제', async () => {
  const [s] = pair()
  await s.saveLeague('demo', { id: 'g1', title: '1반', students: [{ id: 's1', name: '김민준', gender: 'm', skill: 4 }] })
  assert.deepEqual((await s.listLeagues('demo')).map((l) => l.title), ['1반'])
  await s.deleteLeague('demo', 'g1')
  assert.deepEqual(await s.listLeagues('demo'), [])
})

test('없는 방을 보면 null', async () => {
  const [s] = pair()
  const v = await new Promise((r) => { const off = s.watchRoom('000000', (x) => { off(); r(x) }) })
  assert.equal(v, null)
})

test('이미 다른 코트에 있거나 끝난 경기는 assign이 false', async () => {
  const [s, t] = pair()
  const code = await roomWithCourt(s)
  assert.equal(await t.assign(code, { court: 2, matchId: 'L1-1' }, labels), false)
  await s.endMatch(code, 1)
  await s.markSynced(code, 'L1-1')
  assert.equal(await t.assign(code, { court: 2, matchId: 'L1-1' }, labels), false)
})

test('watchLeague는 다른 탭의 saveLeague 뒤 새 값을 받는다', async () => {
  const [s, t] = pair()
  await s.saveLeague('demo', { id: 'g1', title: '1반' })
  const seen = []
  const off = t.watchLeague('demo', 'g1', (l) => seen.push(l?.title))
  await tick()
  await s.saveLeague('demo', { id: 'g1', title: '2반' })
  await tick()
  off()
  assert.deepEqual(seen.filter((v, i) => v !== seen[i - 1]), ['1반', '2반']) // 앞서 보낸 알림이 늦게 와서 같은 값이 두 번 올 수 있다
})

test('publish는 짝 리그 순위와 진행률도 올린다', async () => {
  const [s] = pair()
  const code = await s.createRoom('demo', init)
  const ranks = [{ name: '1반', rows: [{ label: '김민준', pts: 41.5, games: 15 }] }]
  await s.publish(code, { queue: [], standings: [], ranks, progress: { done: 52, total: 138 } })
  const room = await new Promise((r) => { const off = s.watchRoom(code, (v) => { off(); r(v) }) })
  assert.deepEqual(room.ranks, ranks)
  assert.deepEqual(room.progress, { done: 52, total: 138 })
})

test('changeLeague는 저장된 최신 리그에 바꾸기를 적용한다 (낡은 사본으로 덮어쓰지 않는다)', async () => {
  const [s] = pair()
  await s.saveLeague('demo', { id: 'g1', title: 'a', settings: {}, classes: [{ id: 'c1', students: [], games: [] }] })
  await s.saveLeague('demo', { id: 'g1', title: 'b', settings: {}, classes: [{ id: 'c1', students: [], games: [] }] })
  assert.equal(await s.changeLeague('demo', 'g1', (L) => ({ ...L, classes: L.classes.map((c) => ({ ...c, name: '1반' })) })), true)
  const [L] = await s.listLeagues('demo')
  assert.equal(L.title, 'b')
  assert.equal(L.classes[0].name, '1반')
  assert.equal(await s.changeLeague('demo', 'g1', () => false), false)
  assert.equal(await s.changeLeague('demo', 'nope', (L) => L), false)
})
