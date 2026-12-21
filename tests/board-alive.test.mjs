import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createFakeStore } from '../store-fake.mjs'
import { readRoom } from '../host.mjs'
import { sanitizeRoom, boardAsleep } from '../logic.mjs'

function memoryStorage() {
  const m = new Map()
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size } }
}
const store = () => { const channel = new BroadcastChannel('pesb-alive-' + Math.random()); channel.unref?.(); return createFakeStore({ storage: memoryStorage(), channel }) }

test('전광판이 살아 있다고 남긴 시각은 방에 그대로 남는다', async () => {
  const s = store()
  await s.signIn()
  const code = await s.createRoom('demo', { title: 't', settings: { courts: 2 } })
  assert.equal(await s.boardSeen(code, 12345), true)
  assert.equal((await readRoom(s, code)).boardSeen, 12345)
})

test('닫힌 방에는 전광판 표시가 방을 되살리지 않는다', async () => {
  const s = store()
  await s.signIn()
  const code = await s.createRoom('demo', { title: 't', settings: { courts: 2 } })
  await s.closeRoom(code)
  assert.equal(await s.boardSeen(code, 1), false)
  assert.equal(await readRoom(s, code), null)
})

test('이상한 표시 값은 0으로 읽는다', () => {
  assert.equal(sanitizeRoom({ boardSeen: 'x' }).boardSeen, 0)
  assert.equal(sanitizeRoom({ boardSeen: 99 }).boardSeen, 99)
})

test('전광판 표시가 90초 넘게 없으면 꺼진 것으로 본다', () => {
  const room = sanitizeRoom({ createdAt: 1000, boardSeen: 100000 })
  assert.equal(boardAsleep(room, 100000 + 90000), false)
  assert.equal(boardAsleep(room, 100000 + 90001), true)
})

test('전광판을 한 번도 안 열었으면 방을 만든 때부터 잰다', () => {
  const room = sanitizeRoom({ createdAt: 1000 })
  assert.equal(boardAsleep(room, 1000 + 60000), false)
  assert.equal(boardAsleep(room, 1000 + 91000), true)
})

test('닫는 중인 방은 경고하지 않는다', () => {
  assert.equal(boardAsleep(sanitizeRoom({ createdAt: 1, closing: true }), 1e9), false)
})
