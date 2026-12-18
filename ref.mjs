// 심판 화면: 방 코드 → 코트 고르기 → 점수 누르기 → 경기 끝 → 다음 경기 기다리기
import { openStore } from './store.mjs'

const $ = (id) => document.getElementById(id)
const store = await openStore()
const params = new URLSearchParams(location.search)

let code = params.get('code') || ''
let court = Number(params.get('court')) || 0
let room = null
let unwatch = null
let typed = ''
let shownMatch = null
let prev = { a: null, b: null }
let armTimer = 0

function remember() {
  const p = new URLSearchParams(location.search)
  code ? p.set('code', code) : p.delete('code')
  court ? p.set('court', court) : p.delete('court')
  history.replaceState(null, '', '?' + p.toString().replace('fake=', 'fake'))
}

let shownAt = 0 // 화면이 바뀐 직후 0.5초는 누름을 받지 않는다 (바뀌기 전 화면을 누르려던 손가락)
function show(id) {
  if ($(id).hidden) shownAt = Date.now()
  for (const s of ['connecting', 'join', 'pick', 'score', 'wait']) $(s).hidden = s !== id
}
const justShown = () => Date.now() - shownAt < 500

// ---------- 1. 방 코드 ----------
function drawSlots() {
  ;[...$('slots').children].forEach((el, i) => { el.textContent = typed[i] || ''; el.classList.toggle('on', i < typed.length) })
}
function keyIn(k) {
  if (k === 'clear') typed = ''
  else if (k === 'back') typed = typed.slice(0, -1)
  else if (/^\d$/.test(k) && typed.length < 6) typed += k
  $('joinErr').textContent = ''
  $('joinErr').classList.remove('calm')
  drawSlots()
  if (typed.length === 6) join(typed)
}
$('pad').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) keyIn(b.dataset.k || b.textContent) })
addEventListener('keydown', (e) => {
  if ($('join').hidden) return
  if (/^\d$/.test(e.key)) keyIn(e.key)
  else if (e.key === 'Backspace') keyIn('back')
})

function join(c) {
  unwatch?.()
  let first = true
  unwatch = store.watchRoom(c, (r) => {
    if (first && !r) { badCode(); return }
    if (!r && room) { ended(); return }
    first = false
    code = c
    room = r
    render()
  })
}
function ended() {
  unwatch?.(); unwatch = null
  code = ''; court = 0; typed = ''; room = null
  remember(); drawSlots(); show('join')
  $('joinErr').textContent = '오늘 경기가 끝났어요. 수고했어요'
  $('joinErr').classList.add('calm')
}
function badCode() {
  unwatch?.(); unwatch = null
  code = ''; court = 0; typed = ''
  remember(); drawSlots(); show('join')
  $('joinErr').textContent = '그런 방이 없어요. 코드를 다시 확인해 주세요'
  $('joinErr').classList.remove('calm')
  $('slots').classList.remove('shake'); void $('slots').offsetWidth; $('slots').classList.add('shake')
}

// ---------- 2. 코트 고르기 ----------
function drawPick() {
  $('pickTitle').textContent = room.title || '오늘 경기'
  const n = room.settings.courts
  const rows = []
  for (let c = 1; c <= n; c++) {
    const m = room.courts[c]
    const li = document.createElement('li')
    const b = document.createElement('button')
    b.dataset.court = c
    const live = m && !m.ended
    li.className = live ? '' : 'idle'
    b.innerHTML = `<span class="no num">${c}<small>코트</small></span><span class="vs"></span><span class="st"></span>`
    const vs = b.querySelector('.vs'), st = b.querySelector('.st')
    if (live) {
      for (const [side, label] of [['a', m.a.label], ['b', m.b.label]]) {
        const s = document.createElement('span')
        s.innerHTML = `<i style="background:var(--${side === 'a' ? 'blue' : 'red'})"></i>`
        s.append(label)
        vs.append(s)
      }
      st.innerHTML = `<b class="num">${m.a.sa} : ${m.b.sb}</b><span></span>`
      st.lastChild.textContent = m.ref ? '심판 ' + m.ref : '심판 자유'
    } else {
      vs.textContent = m?.ended ? '경기가 끝났어요' : '다음 경기를 기다리는 중'
    }
    li.append(b)
    rows.push(li)
  }
  $('courts').replaceChildren(...rows)
}
$('courts').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-court]')
  if (!b || justShown()) return
  court = Number(b.dataset.court)
  shownMatch = null
  remember(); render()
})
$('leave').addEventListener('click', () => { unwatch?.(); unwatch = null; code = ''; court = 0; room = null; typed = ''; drawSlots(); remember(); show('join') })
const toPick = () => { court = 0; remember(); render() }
$('toPick').addEventListener('click', toPick)
$('toPick2').addEventListener('click', toPick)

// ---------- 3. 점수 ----------
const SIDE_NAME = { a: '청', b: '홍' }

function drawScore(m) {
  const s = room.settings
  if (shownMatch !== m.matchId) {
    shownMatch = m.matchId
    prev = { a: null, b: null }
    $('score').classList.remove('used')
    disarm()
  }
  $('courtNo').textContent = court + '코트 심판'
  $('refName').textContent = m.ref ? '심판 ' + m.ref : ''
  $('nameA').textContent = m.a.label
  $('nameB').textContent = m.b.label
  setNum('a', m.a.sa)
  setNum('b', m.b.sb)
  for (const side of ['a', 'b']) {
    const box = $(side === 'a' ? 'plusA' : 'plusB')
    const want = s.buttons.filter((d) => d > 1).join()
    if (box.dataset.k !== want) {
      box.dataset.k = want
      box.replaceChildren(...s.buttons.filter((d) => d > 1).map((d) => {
        const b = document.createElement('button')
        b.dataset.side = side; b.dataset.d = d; b.textContent = '+' + d
        b.setAttribute('aria-label', `${SIDE_NAME[side]} 팀 ${d}점 올리기`)
        return b
      }))
    }
  }
  if (m.lastTap) $('score').classList.add('used')
  tickClock(m)
}

function setNum(side, v) {
  const el = $(side === 'a' ? 'numA' : 'numB')
  const before = prev[side]
  prev[side] = v
  el.textContent = v
  if (before === null || before === v) return
  el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop')
  const half = el.closest('.half')
  half.classList.add('flash'); requestAnimationFrame(() => requestAnimationFrame(() => half.classList.remove('flash')))
  const g = document.createElement('span')
  g.className = 'ghost-up'
  g.textContent = (v > before ? '+' : '−') + Math.abs(v - before)
  const r = el.getBoundingClientRect(), h = half.getBoundingClientRect()
  g.style.left = (r.right - h.left + 6) + 'px'
  g.style.top = (r.top - h.top) + 'px'
  half.append(g)
  setTimeout(() => g.remove(), 800)
}

// 남은 시간·목표 도착·마지막 입력은 1초마다 다시 쓴다
function tickClock(m = room?.courts[court]) {
  if (!m || m.ended || $('score').hidden) return
  const s = room.settings
  const parts = []
  let due = false
  if (s.target) {
    if (Math.max(m.a.sa, m.b.sb) >= s.target) { parts.push(`${s.target}점 도착`); due = true }
    else parts.push(`목표 ${s.target}점`)
  }
  if (s.minutes && m.startedAt) {
    const left = Math.max(0, s.minutes * 60 - Math.floor((Date.now() - m.startedAt) / 1000))
    if (left === 0) { parts.push('시간 끝'); due = true }
    else parts.push(`${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`)
  }
  $('goal').textContent = parts.join('  ')
  $('goal').classList.toggle('due', due)
  if (!$('end').classList.contains('arm')) $('end').classList.toggle('due', due)
  const t = m.lastTap
  if (t) {
    const sec = Math.max(0, Math.round((Date.now() - t.at) / 1000))
    $('last').innerHTML = '마지막 <b></b> '
    $('last').querySelector('b').textContent = `${SIDE_NAME[t.side]} ${t.delta > 0 ? '+' + t.delta : '−1'}`
    $('last').append(sec < 5 ? '방금' : sec < 60 ? `${sec}초 전` : `${Math.floor(sec / 60)}분 전`)
  } else $('last').textContent = '아직 누른 점수가 없어요'
}
setInterval(tickClock, 1000)

$('score').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-side]')
  if (!b || justShown()) return
  const m = room?.courts[court]
  if (!m || m.ended) return
  navigator.vibrate?.(15)
  store.tap(code, court, b.dataset.side, Number(b.dataset.d))
})

// 경기 끝은 2초 안에 한 번 더 눌러야 확정된다 (창을 띄우지 않는다)
function disarm() {
  clearTimeout(armTimer)
  $('end').classList.remove('arm')
  $('end').textContent = '경기 끝'
}
$('end').addEventListener('click', () => {
  if ($('end').classList.contains('arm')) { disarm(); store.endMatch(code, court); return }
  $('end').classList.remove('due')
  $('end').classList.add('arm')
  $('end').textContent = '한 번 더 누르면 끝나요'
  armTimer = setTimeout(() => { disarm(); tickClock() }, 2000)
})

// ---------- 4. 기다리기 ----------
function drawWait(m) {
  $('courtNo2').textContent = court + '코트'
  if (m?.ended) {
    const t = (side, label, n, lose) => `<div class="t${lose ? ' lose' : ''}"><i style="background:var(--${side})"></i><span></span><b class="num">${n}</b></div>`
    $('finalRow').innerHTML = t('blue', m.a.label, m.a.sa, m.a.sa < m.b.sb) + '<span class="sep">:</span>' + t('red', m.b.label, m.b.sb, m.b.sb < m.a.sa)
    const names = $('final').querySelectorAll('.t span')
    names[0].textContent = m.a.label; names[1].textContent = m.b.label
    $('final').hidden = false
  } else $('final').hidden = true
  const next = room.queue[0]
  $('waitNext').textContent = next ? `다음 순서는 ${next.aLabel} 대 ${next.bLabel}` : ''
}

// ---------- 그리기 ----------
function render() {
  if (!code || !room) { drawSlots(); show('join'); return }
  if (!court || court > room.settings.courts) { court = 0; drawPick(); show('pick'); return }
  const m = room.courts[court]
  if (m && !m.ended) { show('score'); drawScore(m) } else { shownMatch = null; show('wait'); drawWait(m) }
}

store.onConnection((ok) => { $('offline').hidden = ok })
if (/^\d{6}$/.test(code)) { show('connecting'); join(code) }
else render()
