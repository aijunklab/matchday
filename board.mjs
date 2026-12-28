// 전광판: 방을 그리고 선생님 계정이면 호스트로서 결과 옮기기·자동 배정·순위 쓰기를 맡는다
import { openStore, withMode } from './store.mjs'
import { syncResults, planAssignments, applyAssignment, boardSummary } from './logic.mjs'
import { renderBracket, newlyDone, nextSlot, flyWinner } from './bracket.mjs'
// 많이 쓰이는 QR 만들기 라이브러리(MIT). 버전을 고정해 불러온다
import qrcode from 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/+esm'

const $ = (id) => document.getElementById(id)
const store = await openStore()
const code = new URLSearchParams(location.search).get('code') || ''
const isFake = new URLSearchParams(location.search).has('fake')

let room = null
let league = null
let user = null
let offLeague = null
const cards = {} // court -> { el, matchId, sa, sb }

// ---------- 그리기 ----------
function draw() {
  if (!room) return
  $('stage').hidden = false
  $('title').textContent = room.title || '오늘 경기'
  $('code').textContent = code.slice(0, 3) + ' ' + code.slice(3)
  if (!$('qr').firstChild) $('qr').innerHTML = qrSvg(new URL(withMode('ref.html?code=' + code), location.href).href)
  const n = room.settings.courts
  const grid = $('grid')
  if (grid.dataset.n !== String(n)) {
    grid.dataset.n = n
    grid.replaceChildren()
    for (const k of Object.keys(cards)) delete cards[k]
    for (let c = 1; c <= n; c++) {
      const el = $('courtTpl').content.firstElementChild.cloneNode(true)
      el.querySelector('.c-no').textContent = c + '코트'
      grid.append(el)
      cards[c] = { el, matchId: null }
    }
  }
  for (let c = 1; c <= n; c++) drawCourt(c, room.courts[c])
  drawSide()
}

function drawCourt(c, m) {
  const card = cards[c], el = card.el
  el.classList.toggle('idle', !m)
  if (!m) {
    card.matchId = null
    el.classList.remove('ended', 'fresh')
    el.querySelector('.c-body').hidden = false
    el.querySelector('.c-body').dataset.idle = ''
    el.querySelector('.c-state').textContent = ''
    el.querySelector('.c-foot').textContent = ''
    el.querySelector('.row.a .nm').textContent = '다음 경기 준비 중'
    el.querySelector('.row.b').hidden = true
    el.querySelector('.row.a i').hidden = true
    el.querySelector('.row.a .num').textContent = ''
    return
  }
  el.querySelector('.row.b').hidden = false
  el.querySelector('.row.a i').hidden = false
  if (card.matchId !== m.matchId) {
    card.matchId = m.matchId
    card.sa = card.sb = null
    el.classList.remove('fresh'); void el.offsetWidth; el.classList.add('fresh')
  }
  const rowA = el.querySelector('.row.a'), rowB = el.querySelector('.row.b')
  setLabel(rowA.querySelector('.nm'), m.a.label)
  setLabel(rowB.querySelector('.nm'), m.b.label)
  setScore(card, 'sa', rowA, m.a.sa)
  setScore(card, 'sb', rowB, m.b.sb)
  rowA.classList.toggle('behind', m.a.sa < m.b.sb)
  rowB.classList.toggle('behind', m.b.sb < m.a.sa)
  rowA.classList.toggle('lose', m.ended && m.a.sa < m.b.sb)
  rowB.classList.toggle('lose', m.ended && m.b.sb < m.a.sa)
  rowA.classList.toggle('win', m.ended && m.a.sa > m.b.sb)
  rowB.classList.toggle('win', m.ended && m.b.sb > m.a.sa)
  rowA.classList.toggle('tie', m.ended && m.a.sa === m.b.sb)
  rowB.classList.toggle('tie', m.ended && m.a.sa === m.b.sb)
  el.classList.toggle('ended', m.ended)
  el.querySelector('.c-foot').textContent = m.ref ? '심판 ' + m.ref : '심판 자유'
  courtState(el, m)
}

// 짝 리그 이름표의 "(용병)"은 점수 없이 뛰는 아이라 눈에 띄는 표시로
function setLabel(el, label) {
  el.replaceChildren(...label.split(/(\(용병\))/).filter(Boolean).map((part) => {
    if (part !== '(용병)') return document.createTextNode(part)
    const s = document.createElement('span'); s.className = 'merc'; s.textContent = '용병'
    return s
  }))
}

function setScore(card, key, row, v) {
  const num = row.querySelector('.num')
  if (card[key] !== null && card[key] !== v) { num.classList.remove('pop'); void num.offsetWidth; num.classList.add('pop') }
  card[key] = v
  num.textContent = v
}

// 심판 화면 주소를 QR로. 칸마다 사각형을 그리는 SVG 한 장
function qrSvg(text) {
  const qr = qrcode(0, 'M')
  qr.addData(text)
  qr.make()
  const n = qr.getModuleCount()
  let d = ''
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`
  return `<svg viewBox="-2 -2 ${n + 4} ${n + 4}" shape-rendering="crispEdges"><rect x="-2" y="-2" width="${n + 4}" height="${n + 4}" fill="#fff"/><path d="${d}" fill="#111"/></svg>`
}

// 코트 오른쪽 위: 끝 / 남은 시간 / 목표 점수
function courtState(el, m) {
  const s = room.settings
  let t = ''
  if (m.ended) t = '경기 끝'
  else if (s.minutes && m.startedAt) {
    const left = Math.max(0, s.minutes * 60 - Math.floor((Date.now() - m.startedAt) / 1000))
    t = left ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} 남음` : '시간 끝'
  } else if (s.target) t = `${s.target}점까지`
  el.querySelector('.c-state').textContent = t
}

function drawSide() {
  const rows = room.standings
  const pairs = room.ranks.length > 0
  const cupOn = room.bracket.length > 0
  $('rankBlock').hidden = rows.length === 0 || pairs || cupOn
  $('cupBlock').hidden = !cupOn
  $('bkOpen').hidden = !cupOn
  if (cupOn) drawCup()
  if (!$('bkPop').hidden) drawBracketPop()
  $('progBlock').hidden = !pairs || !room.progress
  $('rankOpen').hidden = !pairs
  if (pairs && room.progress) {
    const { done, total } = room.progress
    $('progName').textContent = room.ranks[0].name + ' 진행'
    $('progDone').textContent = done
    $('progTotal').textContent = '/ ' + total
    $('progBar').style.width = (total ? (done / total) * 100 : 0) + '%'
  }
  if (!$('ranks').hidden) drawRanks()
  $('rank').replaceChildren(...rows.slice(0, 5).map((r, i) => {
    const li = document.createElement('li')
    li.innerHTML = `<span class="r">${i + 1}</span><span></span><span class="w"><b>${r.win}승</b>${r.diff > 0 ? '+' : ''}${r.diff}</span>`
    li.children[1].textContent = r.label
    return li
  }))
  const q = room.queue
  if (!q.length) {
    const li = document.createElement('li'); li.className = 'empty'
    li.textContent = room.progress ? (room.progress.total && room.progress.done === room.progress.total ? '모든 짝 경기가 끝났어요' : '쉬는 학생이 4명 모이면 다음 경기가 나와요') : '남은 경기가 없어요'
    $('queue').replaceChildren(li)
  } else {
    $('queue').replaceChildren(...q.slice(0, 1).map((x) => {
      const li = document.createElement('li')
      const a = document.createElement('span'), vs = document.createElement('em'), b = document.createElement('span')
      setLabel(a, x.aLabel); vs.textContent = 'VS'; setLabel(b, x.bLabel)
      a.classList.toggle('wait', !!x.wait?.includes('a')); b.classList.toggle('wait', !!x.wait?.includes('b'))
      li.append(a, vs, b)
      return li
    }))
  }
  const held = room.held.filter((x) => x.matchId !== q[0]?.matchId) // 바로 다음 순서면 위에 이미 보인다
  $('heldBlock').hidden = !held.length
  $('held').replaceChildren(...held.slice(0, 2).map((x) => {
    const li = document.createElement('li')
    li.textContent = `${x.aLabel} : ${x.bLabel}`
    return li
  }))
  if (held.length > 2) $('held').lastChild.textContent += ` 외 ${held.length - 2}경기`
  fitSide()
}

// ---------- 토너먼트 ----------
function drawCup() {
  const rd = room.bracket.find((r) => r.matches.some((c) => !c.done))
  const line = $('cupLine')
  if (!rd) {
    $('cupName').textContent = '우승'
    line.innerHTML = '<b class="champ"></b>'
    line.firstChild.textContent = room.champion || ''
    $('cupBar').style.width = '100%'
    return
  }
  const done = rd.matches.filter((c) => c.done).length, total = rd.matches.length
  $('cupName').textContent = rd.name + ' 진행'
  line.innerHTML = `<b class="num">${done}</b><span class="num">/ ${total} 경기 끝</span>`
  $('cupBar').style.width = (done / total) * 100 + '%'
}

let bkTimer = null, bkShown = ''
function drawBracketPop() {
  const key = JSON.stringify([room.bracket, room.champion])
  if (key === bkShown) return
  bkShown = key
  renderBracket($('bkHost'), room.bracket, room.champion)
}
// 방금 끝난 경기 줄: 진 쪽은 흐리게, 이긴 쪽 옆에 어디로 가는지
function justLine(cell, court) {
  const p = $('bkJust')
  p.hidden = !cell
  if (!cell) return
  const to = nextSlot(room.bracket, cell.id)
  const toName = to && room.bracket.find((r) => r.matches.some((c) => c.id === to.cell.id))?.name
  const win = cell.a.win || cell.b.win
  const part = (x) => `<span class="${x.win || !win ? '' : 'lo'}"></span>`
  p.innerHTML = `${court ? court + '코트 끝 ' : ''}${part(cell.a)} <span class="num ${cell.a.win || !win ? '' : 'lo'}">${cell.a.score ?? 0}</span> : <span class="num ${cell.b.win || !win ? '' : 'lo'}">${cell.b.score ?? 0}</span> ${part(cell.b)}${win ? '<em></em>' : ''}`
  const names = p.querySelectorAll('span:not(.num)')
  names[0].textContent = cell.a.label; names[1].textContent = cell.b.label
  if (win) p.querySelector('em').textContent = to ? toName + ' 진출' : '우승'
}
function openBracket(secs = 30, fresh = null, court = null) {
  closeRanks()
  const p = $('bkPop')
  $('bkNote').textContent = room.settings.mode === 'leagueCup' ? '리그 순위로 짰어요' : '대진과 부전승은 무작위로 뽑았어요'
  justLine(fresh, court)
  p.hidden = false
  bkShown = ''
  drawBracketPop()
  if (fresh) flyWinner($('bkHost'), room.bracket, fresh)
  p.style.setProperty('--bk-secs', secs + 's')
  p.classList.remove('run'); void p.offsetWidth; p.classList.add('run')
  clearTimeout(bkTimer)
  bkTimer = setTimeout(closeBracket, secs * 1000)
  if (!fresh) $('bkClose').focus()
}
function closeBracket() {
  clearTimeout(bkTimer)
  $('bkPop').hidden = true
  $('bkPop').classList.remove('run')
}
$('bkOpen').addEventListener('click', () => ($('bkPop').hidden ? openBracket() : closeBracket()))
$('bkClose').addEventListener('click', () => { closeBracket(); $('bkOpen').focus() })
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('bkPop').hidden) closeBracket() })

// ---------- 순위판 ----------
let rankTab = 0
let rankTimer = null
const fmtPts = (p) => (Number.isInteger(p) ? String(p) : p.toFixed(1))

function drawRanks() {
  const all = room?.ranks || []
  if (!all.length) return closeRanks()
  rankTab = Math.min(rankTab, all.length - 1)
  $('rTabs').hidden = all.length < 2 // 반이 하나면 탭은 필요 없다
  $('rTabs').replaceChildren(...all.map((c, i) => {
    const b = document.createElement('button')
    b.textContent = c.name; b.setAttribute('aria-pressed', String(i === rankTab))
    b.addEventListener('click', () => { rankTab = i; drawRanks(); restartRankTimer() })
    return b
  }))
  const rows = all[rankTab].rows
  const list = $('rList')
  // 15명까지는 한 단, 그보다 많으면 두 단으로 나눠 글씨가 너무 작아지지 않게
  const perCol = rows.length > 15 ? Math.ceil(rows.length / 2) : Math.max(rows.length, 10)
  list.style.setProperty('--rows', perCol)
  $('ranks').classList.toggle('one', rows.length <= 15)
  list.style.setProperty('--fs', `calc(var(--u) * ${Math.min(2.2, Math.max(1.3, 26 / perCol))})`)
  let prev = null, rank = 0
  list.replaceChildren(...(rows.length ? rows.map((r, i) => {
    if (r.pts !== prev) { rank = i + 1; prev = r.pts }
    const li = document.createElement('li')
    if (rank <= 3) li.className = 'top'
    li.innerHTML = '<span class="r"></span><span class="nm"></span><span class="pt"></span><span class="g"></span>'
    li.children[0].textContent = rank
    li.children[1].textContent = r.label
    li.children[2].textContent = fmtPts(r.pts) + '점'
    li.children[3].textContent = r.games + '경기'
    return li
  }) : [Object.assign(document.createElement('li'), { className: 'empty', textContent: '아직 명단이 없어요' })]))
}

function restartRankTimer() {
  clearTimeout(rankTimer)
  const p = $('ranks')
  p.classList.remove('run'); void p.offsetWidth; p.classList.add('run')
  rankTimer = setTimeout(closeRanks, 30000)
}
function openRanks() {
  rankTab = 0
  $('ranks').hidden = false
  drawRanks()
  restartRankTimer()
  $('rankClose').focus()
}
function closeRanks() {
  clearTimeout(rankTimer)
  $('ranks').hidden = true
  $('ranks').classList.remove('run')
}
$('rankOpen').addEventListener('click', () => ($('ranks').hidden ? openRanks() : closeRanks()))
$('rankClose').addEventListener('click', () => { closeRanks(); $('rankOpen').focus() })
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('ranks').hidden) closeRanks() })

// 옆 칸이 화면보다 길면 반쯤 잘린 줄 대신 다 들어가는 줄까지만 보여 준다
function fitSide() {
  for (const ol of [$('rank'), $('queue')]) {
    const kids = [...ol.children]
    kids.forEach((li) => { li.hidden = false })
    const bottom = ol.closest('.block').getBoundingClientRect().bottom
    kids.forEach((li, i) => { if (i > 0 && li.getBoundingClientRect().bottom > bottom + 1) li.hidden = true })
  }
}
addEventListener('resize', () => { if (room) fitSide() })

function tick() {
  const d = new Date()
  $('clock').textContent = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
  if (room) for (const [c, card] of Object.entries(cards)) if (room.courts[c]) courtState(card.el, room.courts[c])
}
setInterval(tick, 1000)
tick()

// ---------- 호스트 ----------
// 선생님 계정으로 열린 전광판만 한다. 탭이 둘이어도 assign은 트랜잭션이라 겹치지 않는다
let busy = false
async function host() {
  if (busy || !room || room.closing || !league || !user || user.uid !== room.owner) return
  busy = true
  try {
    const now = Date.now()
    const { syncs, dirty } = syncResults(league, room, now)
    if (syncs.length || dirty) {
      // 리그에 먼저 쓰고 나서 방에서 지운다. 트랜잭션이라 선생님 화면이 그사이 바꾼 출석을 덮어쓰지 않는다
      let done = []
      const ok = await store.changeLeague(user.uid, league.id, (L) => { const r = syncResults(L, room, now); done = r.syncs; return r.league })
      if (ok) for (const id of done) await store.markSynced(code, id)
      return // 방이 바뀌었으니 다음 바퀴에 새 방으로 배정한다
    }
    const pairs = league.settings.mode === 'pairs'
    for (const a of planAssignments(league, room)) {
      // 짝 리그는 경기 기록을 먼저 남긴다. 방에 못 넣으면 10초 뒤 저절로 지워진다
      if (pairs && !(await store.changeLeague(user.uid, league.id, (L) => applyAssignment(L, a, now)))) continue
      const ok = await store.assign(code, a, a.labels)
      if (ok && !pairs) await store.changeLeague(user.uid, league.id, (L) => applyAssignment(L, a, now))
    }
    const sum = boardSummary(league, room)
    const key = (x) => JSON.stringify([x.queue, x.held ?? [], x.standings, x.ranks ?? [], x.progress ?? null, x.bracket ?? [], x.champion ?? null])
    if (key(sum) !== key(room)) await store.publish(code, sum)
  } catch (e) {
    console.error('host', e)
  } finally {
    busy = false
  }
}
setInterval(host, 1000)

// 선생님 화면이 전광판이 꺼진 걸 알아채게 30초마다 살아 있다고 남긴다 (호스트로 도는 전광판만)
const isHost = () => room && !room.closing && user && user.uid === room.owner
const beat = () => { if (isHost()) store.boardSeen(code).catch(() => {}) }
setInterval(beat, 30000)

// 프로젝터 노트북이 절전으로 꺼지면 배정이 멈춘다. 탭을 다시 보면 잠금이 풀려 있으니 다시 건다
let wakeLock = null
async function keepAwake() {
  if (document.visibilityState !== 'visible' || wakeLock || !navigator.wakeLock) return
  try {
    wakeLock = await navigator.wakeLock.request('screen')
    wakeLock.addEventListener('release', () => { wakeLock = null })
  } catch { wakeLock = null } // 지원 안 하거나 배터리 절약 중이면 조용히 넘어간다
}
document.addEventListener('visibilitychange', () => { keepAwake(); beat() })
keepAwake()

// ---------- 시작 ----------
$('full').addEventListener('click', () => document.documentElement.requestFullscreen?.())
$('login').addEventListener('click', () => store.signIn())
store.onConnection((ok) => { $('offline').hidden = ok })
store.onUser((u) => {
  user = u
  $('login').hidden = !!u
  watchLeagueIfOwner()
  beat()
})

function watchLeagueIfOwner() {
  offLeague?.(); offLeague = null; league = null
  if (user && room && user.uid === room.owner && room.leagueId) {
    offLeague = store.watchLeague(user.uid, room.leagueId, (l) => { league = l })
  }
}

if (!/^\d{6}$/.test(code)) $('nocode').hidden = false
else {
  if (isFake) store.signIn()
  store.watchRoom(code, (r) => {
    if (!r) {
      // 보고 있던 방이 사라졌으면 선생님이 닫은 것
      if (room) { $('nocode').querySelector('h1').textContent = '오늘 경기가 끝났어요'; $('nocode').querySelector('p').textContent = '모두 수고했어요. 결과는 선생님 리그에 저장됐어요' }
      room = null; $('stage').hidden = true; $('nocode').hidden = false; return
    }
    const ownerChanged = !room || room.owner !== r.owner || room.leagueId !== r.leagueId
    // 처음 받은 방은 기준으로만 삼는다. 새로고침 때 지난 경기로 팝업이 뜨지 않게
    const prevBk = room?.bracket ?? null
    room = r
    if (ownerChanged) { watchLeagueIfOwner(); beat() }
    draw()
    const fresh = newlyDone(prevBk, r.bracket)
    if (fresh) openBracket(10, fresh, prevBk.flatMap((x) => x.matches).find((c) => c.id === fresh.id)?.court)
  })
}
