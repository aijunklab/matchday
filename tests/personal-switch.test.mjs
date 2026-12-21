import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sanitizeLeague, personalOn, teamLeagueCsv } from '../logic.mjs'

const base = (settings) => sanitizeLeague({
  settings,
  students: ['a1', 'b1'].map((id) => ({ id, name: id, gender: 'm', skill: 3 })),
  teams: [{ id: 'tA', members: ['a1'] }, { id: 'tB', members: ['b1'] }],
  matches: [{ id: 'm1', a: 'tA', b: 'tB' }],
  results: [{ matchId: 'm1', a: 'tA', b: 'tB', sa: 11, sb: 5, date: '2026-12-17' }],
})
const text = (rows) => rows.flat().join('|')

test('새 리그는 개인 승점이 켜져 있다', () => {
  assert.equal(sanitizeLeague({}).settings.personal, true)
})

test('스위치가 없던 예전 리그도 켜진 채로 읽힌다', () => {
  assert.equal(base({ mode: 'league', courts: 2 }).settings.personal, true)
  assert.equal(personalOn(base({ mode: 'league' })), true)
})

test('끄면 false로 저장되고 이상한 값은 켜짐', () => {
  assert.equal(base({ personal: false }).settings.personal, false)
  assert.equal(base({ personal: 'no' }).settings.personal, true)
})

test('짝 리그는 꺼 둬도 항상 켜짐', () => {
  assert.equal(personalOn(sanitizeLeague({ settings: { mode: 'pairs', personal: false } })), true)
  assert.equal(personalOn(base({ mode: 'league', personal: false })), false)
})

test('켜면 엑셀에 개인 승점이 있고 끄면 없다', () => {
  const on = text(teamLeagueCsv(base({ mode: 'league' })))
  assert.ok(on.includes('개인 승점') && on.includes('미인정결석'))
  const off = text(teamLeagueCsv(base({ mode: 'league', personal: false })))
  assert.ok(!off.includes('개인 승점') && !off.includes('결석'))
  assert.ok(off.includes('팀 순위') && off.includes('경기 결과') && off.includes('11'))
})

test('끄고 켜도 경기 기록은 그대로라 승점이 다시 나온다', () => {
  const off = base({ mode: 'league', personal: false })
  const back = sanitizeLeague({ ...off, settings: { ...off.settings, personal: true } })
  assert.equal(back.results.length, 1)
  assert.ok(text(teamLeagueCsv(back)).includes('개인 승점'))
})
