// 선생님 화면: 로그인 → 리그 목록 → 명단 / 팀 / 경기 설정 / 오늘 경기
import { openStore, withMode } from './store.mjs'
import * as L from './logic.mjs'
import { demoBoard, runDemo } from './hello-demo.mjs'
import { classStandings, classProgress } from './pairs.mjs'
import { saveResults, closeToday } from './host.mjs'
import { renderBracket } from './bracket.mjs'

const $ = (id) => document.getElementById(id)
const app = $('app')
const store = await openStore()

let user = null
let leagues = []
let cur = null        // 지금 연 리그
let offLeague = null
let room = null       // 지금 연 리그의 오늘 경기 방
let offRoom = null
let picked = null     // 팀 옮기기: 고른 학생 id
let fixing = null     // 점수 고치는 코트 번호
let teamOpts = { by: 'size', count: 4, size: 2, mode: 'balanced', mixGender: true }
let stopDemo = null    // 첫 화면 전광판 멈추기
let offLive = null     // 리그 목록의 경기 중 띠가 보는 방
let entry = { gender: 'm', skill: 3 } // 학생 넣기 칸: 성별·수준은 다음 학생에도 그대로 둔다
let editing = null, entrySaved = null // 명단에서 누른 학생을 왼쪽 칸에서 고치는 중

const e = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const newId = (p) => p + Date.now().toString(36).slice(-4) + Math.random().toString(36).slice(2, 6)
const MODE_NAME = { league: '리그전', cup: '토너먼트', leagueCup: '리그 후 결선', free: '그냥 점수판', pairs: '짝 바꾸기 리그' }
let moreOpen = false // 경기 설정의 더 보기: 저장 후 다시 그려도 펼친 채로
let clsTab = null // 짝 리그: 지금 보는 반
let openCls = null // 리그 카드에서 고른 반 (리그를 열 때 그 반을 띄운다)
let liveRoom = null // 끝난 결과를 옮길 방: 리그 화면이든 목록이든 지금 경기 중인 방

// ---------- 짝 바꾸기 리그 ----------
const isPairs = () => cur?.settings.mode === 'pairs'
const curClass = () => cur.classes.find((c) => c.id === clsTab) || cur.classes[0] || null
const todayDate = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10) }
const roster = () => (isPairs() ? curClass()?.students || [] : cur.students)
const emptyClass = (name, students = []) => ({ id: newId('c'), name, students, games: [], days: {}, helperCount: {}, refCount: {}, lastPlayed: {} })
const hasPairGames = (l = cur) => l.classes.some((c) => c.games.length > 0)
function saveClass(fn) {
  const k = curClass()
  return save({ ...cur, classes: cur.classes.map((c) => (c.id === k.id ? fn(c) : c)) })
}
function saveRoster(students) {
  return isPairs() ? saveClass((c) => ({ ...c, students })) : save({ ...cur, students })
}
const ATT_NEXT = { present: 'excused', excused: 'unexcused', unexcused: 'present' }
const ATT_NAME = { present: '출석', excused: '인정결석', unexcused: '미인정결석' }
function cycleAttendance(cls, date, id) {
  const day = { ...(cls.days[date] || {}) }
  const next = ATT_NEXT[day[id] || 'present']
  if (next === 'present') delete day[id]; else day[id] = next
  return { ...cls, days: { ...cls.days, [date]: day } }
}
const fmtPts = (p) => (Number.isInteger(p) ? String(p) : p.toFixed(1))

function classBar(act) {
  return `<div class="cls-bar" role="group" aria-label="반">${cur.classes.map((c) => `<button data-act="${act}" data-v="${e(c.id)}" aria-pressed="${c.id === curClass()?.id}">${e(c.name || '이름 없는 반')}<small>${c.students.length}명</small></button>`).join('')}${act === 'clsTab' ? '<button class="add" data-act="addClass">+ 반 추가</button>' : ''}</div>`
}

function attendanceGrid(cls, date, note = '미인정결석은 그날 짝 경기가 0점이에요<br>인정결석은 나중에 보충해요') {
  const day = cls.days[date] || {}
  const n = { present: 0, excused: 0, unexcused: 0 }
  const cells = cls.students.map((st) => {
    const a = day[st.id] || 'present'
    n[a]++
    return `<button class="att-c ${a}" data-act="att" data-v="${e(st.id)}"><span>${e(st.name)}</span><small>${ATT_NAME[a]}</small></button>`
  }).join('')
  if (!cells) return { n, html: `<p class="lead">${isPairs() ? '반과 명단' : '명단'}에서 학생을 먼저 넣어 주세요</p>` }
  return { n, html: `<div class="att">${cells}</div>
    <p class="lead att-note">누를 때마다 출석 인정결석 미인정결석 순서로 바뀌어요<br>${note}</p>` }
}

function rankTable(cls) {
  const rows = classStandings(cls)
  if (!rows.length) return '<p class="blank">명단을 넣으면 순위가 나와요</p>'
  return `<ol class="prank">${rows.map((r) => `<li><span class="r">${r.rank}</span><span class="nm">${e(r.name)}</span><b>${fmtPts(r.pts)}점</b><small>${r.left ? r.left + '경기 남음' : '다 끝'}</small></li>`).join('')}</ol>`
}

function progressLine(cls) {
  const p = classProgress(cls)
  return `<div class="bar"><i style="width:${p.total ? Math.round(p.done / p.total * 100) : 0}%"></i></div>
    <div class="prog"><span>짝 ${p.total}개 중</span><b>${p.done === p.total && p.total ? '모두 끝' : p.done + '개 끝'}</b></div>`
}

function attLog(cls) {
  const days = Object.entries(cls.days).filter(([, d]) => Object.keys(d).length).sort(([a], [b]) => (a < b ? 1 : -1))
  const sById = byId(cls.students)
  const history = days.map(([date, d]) => `<li><span class="dt">${date.slice(5).replace('-', '월 ')}일</span><span class="who">${Object.entries(d).filter(([id]) => sById[id]).map(([id, a]) => `<button class="att-c ${a}" data-act="attPast" data-v="${e(date + '|' + id)}"><span>${e(sById[id].name)}</span><small>${ATT_NAME[a]}</small></button>`).join('')}</span></li>`).join('')
  return `<section class="part"><div class="part-h"><h2>출석 기록</h2><small>누르면 바뀌고 승점이 다시 계산돼요</small></div>
      ${history ? `<ol class="att-log">${history}</ol>` : '<p class="lead">아직 결석한 학생이 없어요</p>'}</section>`
}

function drawPairRank() {
  const cls = curClass()
  if (!cls) return '<p class="blank">반을 먼저 만들어 주세요</p>'
  return `${classBar('clsTab')}<div class="cols"><div class="col">
    <section class="part"><div class="part-h"><h2>${e(cls.name)} 순위</h2>${xlButton('모든 반 순위')}</div><p class="lead rule">승 3 무 2.5 패 2</p>${progressLine(cls)}${rankTable(cls)}</section></div><div class="col">
    ${attLog(cls)}</div></div>`
}

// 팀 리그 순위 탭: 팀 순위 + 개인 승점(수행평가용) + 출석 기록
function drawLeagueRank() {
  return drawBracketPart() + drawLeagueRankBody()
}
function drawLeagueRankBody() {
  if (!L.personalOn(cur)) {
    const st = drawStandings(), res = drawResults(!st)
    return st || res ? `<div class="cols"><div class="col">${st}</div><div class="col">${res}</div></div>` : '<p class="blank">경기가 끝나면 순위와 결과가 나와요</p>'
  }
  const rows = L.personalStandings(cur)
  const list = rows.length ? `<ol class="prank">${rows.map((r) => `<li><span class="r">${r.rank}</span><span class="nm">${e(r.name)} <small>${e(labelOf(r.team))}</small></span><b>${fmtPts(r.pts)}점</b><small>${r.games}경기</small></li>`).join('')}</ol>` : '<p class="blank">명단을 넣으면 순위가 나와요</p>'
  return `<div class="cols"><div class="col">
    ${drawStandings(false)}
    <section class="part"><div class="part-h"><h2>개인 승점</h2>${xlButton('순위·경기 결과')}</div><p class="lead rule">팀이 이기면 3 비기면 2.5 지면 2. 미인정결석한 날은 0</p>${list}</section></div><div class="col">
    ${attLog(cur)}</div></div>`
}

// ---------- 엑셀(CSV) 내보내기 ----------
// 엑셀이 한글을 깨뜨리지 않게 BOM을 붙인다. 따옴표 쉼표 줄바꿈이 든 칸은 따옴표로 감싼다
function downloadCsv(name, rows) {
  const cell = (v) => { const t = String(v ?? ''); return /[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t }
  const blob = new Blob(['﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name.replace(/[\\/:*?"<>|]/g, '') + '.csv'
  document.body.append(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
function leagueCsv(l) {
  if (l.settings.mode === 'pairs') {
    const rows = [['반', '순위', '이름', '승점', '경기 수', '남은 짝', '인정결석', '미인정결석']]
    for (const cls of l.classes) {
      const days = Object.values(cls.days)
      const count = (id, k) => days.filter((d) => d[id] === k).length
      for (const r of classStandings(cls)) rows.push([cls.name, r.rank, r.name, r.pts, r.games, r.left, count(r.id, 'excused'), count(r.id, 'unexcused')])
    }
    return rows
  }
  return L.teamLeagueCsv(l)
}

let toastTimer = 0
function toast(msg) {
  $('toast').textContent = msg
  $('toast').classList.add('on')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => $('toast').classList.remove('on'), 2600)
}

async function save(next) {
  cur = L.sanitizeLeague({ ...next, updatedAt: Date.now() })
  await store.saveLeague(user.uid, cur)
}

const byId = (list) => Object.fromEntries(list.map((x) => [x.id, x]))
// 선생님 화면은 짧은 팀 이름(1팀). 전광판·심판에 넘기는 이름은 아이들이 자기 팀을 알아보게 팀원 이름
const labelOf = (teamId) => L.teamName(cur.teams, teamId, byId(cur.students))
const membersOf = (teamId) => (teamId ? L.teamLabel(byId(cur.teams)[teamId] || { members: [] }, byId(cur.students)) : '')
const isLive = () => !!(cur?.room && room)

// ---------- 화면 고르기 ----------
function route() {
  const [, page, id, tab] = location.hash.split('/')
  stopDemo?.(); stopDemo = null
  offLive?.(); offLive = null
  document.body.classList.remove('is-hello')
  // 입력 칸에 커서가 있으면 redraw가 화면을 안 바꾸므로 탭을 옮길 때는 먼저 놓는다
  if (app.contains(document.activeElement)) document.activeElement.blur()
  if (!user) return drawHello()
  if (page === 'l' && id) return openLeague(id, tab || 'roster')
  closeLeague()
  drawList()
}
addEventListener('hashchange', route)

function closeLeague() {
  offLeague?.(); offLeague = null
  offRoom?.(); offRoom = null
  cur = null; room = null; picked = null; fixing = null; clsTab = null; liveRoom = null
}

function openLeague(id, tab) {
  if (cur?.id !== id) {
    closeLeague()
    clsTab = openCls; openCls = null
    offLeague = store.watchLeague(user.uid, id, (l) => {
      if (!l) { location.hash = '#/'; return }
      cur = l
      watchRoomOf(l)
      redraw()
    })
    app.innerHTML = '<p class="blank">불러오는 중</p>'
    return
  }
  redraw(tab)
}

function watchRoomOf(l) {
  if (offRoom && room?.__code === l.room) return
  offRoom?.(); offRoom = null; room = null
  if (!l.room) return
  offRoom = store.watchRoom(l.room, (r) => {
    room = r && { ...r, __code: l.room }
    liveRoom = r && { room: r, code: l.room }
    // 방이 없어졌으면 리그에서도 지운다. 전광판이 쓴 결과를 덮지 않게 트랜잭션으로
    if (!r && cur?.room === l.room) store.changeLeague(user.uid, cur.id, (lg) => (lg.room === l.room ? { ...lg, room: null, today: null, courtRefs: {} } : false))
    redraw()
  })
}

// 입력 중에는 다시 그리지 않는다 (전광판이 리그를 저장할 때 글자가 날아가지 않게)
function redraw(tab = location.hash.split('/')[3] || 'roster') {
  if (!cur) return
  const a = document.activeElement
  if (a && app.contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) return
  drawLeague(tab)
}

// ---------- 로그인 ----------
const G_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.3z"/><path fill="currentColor" opacity=".75" d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22z"/><path fill="currentColor" opacity=".55" d="M6.4 14c-.2-.6-.3-1.3-.3-2s.1-1.4.3-2V7.4H3.1a10 10 0 0 0 0 9.2L6.4 14z"/><path fill="currentColor" opacity=".9" d="M12 5.9c1.5 0 2.8.5 3.8 1.5l2.9-2.9A10 10 0 0 0 3.1 7.4L6.4 10c.8-2.3 3-4.1 5.6-4.1z"/></svg>'
function drawHello() {
  $('me').innerHTML = '<span>ai.junklab 교사 도구</span>'
  document.body.classList.add('is-hello')
  app.innerHTML = `
    <div class="hello">
      <div class="copy">
        <h1>심판은 아이들이<br>점수는 큰 화면에<br>대진은 알아서</h1>
        <p>태블릿으로 누른 점수가 체육관 화면에 바로 떠요.<br>다음 경기와 심판도 저절로 정해져요</p>
        <button class="btn big" data-act="signin">${G_ICON}구글 계정으로 로그인</button>
        <small>명단과 리그는 선생님 계정에만 저장돼요</small>
      </div>
      <div class="stage">${demoBoard()}<img class="watch" src="assets/teacher-watch.png" alt=""></div>
      <ol class="how">
        <li><b>1</b><strong>경기 정하기</strong><span>경기 방식과 코트 수를 먼저 골라요</span></li>
        <li><b>2</b><strong>명단 넣고 팀 짜기</strong><span>무작위나 수준 고르게 한 번에</span></li>
        <li><b>3</b><strong>오늘 경기 시작</strong><span>전광판을 띄우고 코드만 알려 주면 끝</span></li>
      </ol>
    </div>`
  stopDemo = runDemo(app)
}

// ---------- 리그 목록 ----------
const dateOf = (t) => { const d = new Date(t); return `${d.getMonth() + 1}월 ${d.getDate()}일` }

// 목록에서 오늘 경기 탭으로 바로 가기: 준비된 리그만. 출석과 고정 심판을 거쳐 시작한다
function quickStart(l) {
  if (l.room) return ''
  // 경기는 한 번에 하나만 연다. 버튼을 숨기면 왜 없는지 모르니 이유를 적는다
  if (leagues.some((x) => x.room)) return '<p class="quick note">경기 중인 리그를 닫으면 오늘 경기를 열 수 있어요</p>'
  if (l.settings.mode === 'pairs') {
    const ready = l.classes.filter((c) => c.students.length >= 4)
    if (!ready.length) return ''
    return `<div class="quick">${ready.map((c) => `<button class="btn sm" data-act="quickOpen" data-v="${e(l.id)}|${e(c.id)}">${l.classes.length > 1 ? e(c.name) + ' 오늘 경기 열기' : '오늘 경기 열기'}</button>`).join('')}</div>`
  }
  const left = l.matches.some((m) => !l.results.some((r) => r.matchId === m.id))
  if (l.teams.length < 2 || (l.settings.mode !== 'free' && !left)) return ''
  return `<div class="quick"><button class="btn sm" data-act="quickOpen" data-v="${e(l.id)}|">오늘 경기 열기</button></div>`
}

function pairCard(l) {
  const kids = l.classes.reduce((a, c) => a + c.students.length, 0)
  const ps = l.classes.map(classProgress), done = ps.reduce((a, p) => a + p.done, 0), total = ps.reduce((a, p) => a + p.total, 0)
  return `<div class="card"><a class="go" href="#/l/${e(l.id)}/${firstTab(l)}" aria-label="${e(l.title || '리그')} 열기"></a>
    <div class="t"><div><h3>${e(l.title || '이름 없는 리그')}</h3><div class="meta">${l.classes.length}개 반 ${kids}명 <span>코트 ${l.settings.courts}개</span></div></div>
      ${l.room ? '<span class="chip live">경기 중</span>' : `<span class="chip">${MODE_NAME.pairs}</span>`}</div>
    <div>${total ? `<div class="bar"><i style="width:${Math.round(done / total * 100)}%"></i></div><div class="prog"><span>짝 ${total}개 중</span><b>${done}개 끝</b></div>` : '<div class="prog"><span>아직 명단이 없어요</span></div>'}</div>
    ${quickStart(l)}<div class="foot"><span>마지막 저장</span><b>${l.updatedAt ? dateOf(l.updatedAt) : '처음'}</b>${l.room ? '' : `<button class="del" data-act="delCard" data-v="${e(l.id)}">지우기</button>`}</div></div>`
}

function leagueCard(l) {
  if (l.settings.mode === 'pairs') return pairCard(l)
  const done = l.results.length, total = l.matches.length
  const students = byId(l.students), teams = byId(l.teams)
  let prog = ''
  if (l.settings.mode === 'free') prog = `<div class="prog"><span>자유 경기</span><b>${done}경기 끝</b></div>`
  else if (total) prog = `<div class="bar"><i style="width:${Math.round(done / total * 100)}%"></i></div>
    <div class="prog"><span>${total}경기 중</span><b>${done === total ? '모두 끝' : done + '경기 끝'}</b></div>`
  else prog = '<div class="prog"><span>아직 대진이 없어요</span></div>'
  const top = done && l.teams.length ? L.standings(l.teams.map((t) => t.id), l.results)[0] : null
  const foot = top
    ? `<span>${total && done === total ? '우승' : '1위'}</span><b>${e(L.teamLabel(teams[top.team] || { members: [] }, students))}</b>`
    : `<span>마지막 저장</span><b>${l.updatedAt ? dateOf(l.updatedAt) : '처음'}</b>`
  return `<div class="card${total && done === total ? ' done' : ''}"><a class="go" href="#/l/${e(l.id)}/${firstTab(l)}" aria-label="${e(l.title || '리그')} 열기"></a>
    <div class="t"><div><h3>${e(l.title || '이름 없는 리그')}</h3><div class="meta">${l.students.length}명 ${l.teams.length}팀 <span>코트 ${l.settings.courts}개</span></div></div>
      ${l.room ? '<span class="chip live">경기 중</span>' : `<span class="chip">${MODE_NAME[l.settings.mode]}</span>`}</div>
    <div>${prog}</div>
    ${quickStart(l)}<div class="foot">${foot}${l.room ? '' : `<button class="del" data-act="delCard" data-v="${e(l.id)}">지우기</button>`}</div></div>`
}

function liveBand(l) {
  return `<section class="liveband">
    <div><span class="dot">지금 경기 중</span><h2>${e(l.title || '오늘 경기')}</h2></div>
    <div class="courts" id="liveCourts"></div>
    <div class="code"><small>심판 코드</small><b class="num">${l.room.slice(0, 3)} ${l.room.slice(3)}</b></div>
    <div class="go"><a class="btn inv" href="${withMode('board.html?code=' + l.room)}" target="_blank" rel="noopener">전광판 열기</a>
      <a class="btn ghost" href="#/l/${e(l.id)}/today">경기 관리</a></div></section>`
}

function drawLiveCourts(r) {
  const box = $('liveCourts')
  if (!box || !r) return
  const n = r.settings.courts, cells = []
  for (let c = 1; c <= n; c++) {
    const m = r.courts[c]
    cells.push(m ? `<span>${c}코트<b class="num">${m.a.sa} : ${m.b.sb}</b></span>` : `<span class="idle">${c}코트<b>대기</b></span>`)
  }
  box.innerHTML = cells.join('')
}

async function drawList() {
  leagues = await store.listLeagues(user.uid)
  const live = leagues.find((l) => l.room)
  app.innerHTML = `
    <div class="head"><div><h1>내 리그</h1><p class="lead">반이나 학기마다 리그를 하나씩 만들어 두면 이어서 써요</p></div></div>
    ${live ? liveBand(live) : ''}
    <div class="cards">${leagues.map(leagueCard).join('')}
      <button class="card new" data-act="newLeague"><i aria-hidden="true">+</i>새 리그 만들기<small>누르면 바로 만들어지고 이름은 안에서 바꿔요</small></button></div>`
  if (live) offLive = store.watchRoom(live.room, (r) => { liveRoom = r && { room: r, code: live.room }; drawLiveCourts(r) })
}

// ---------- 리그 ----------
let renameNext = false
const rosterSize = (l) => (l.settings.mode === 'pairs' ? l.classes.reduce((a, c) => a + c.students.length, 0) : l.students.length)
// 명단이 없는 리그는 경기 설정부터 연다
// 명단과 팀이 준비된 리그는 바로 오늘 경기로 연다 (출석 누르고 시작)
const firstTab = (l) => (l.room ? 'today' : !rosterSize(l) ? 'setup' : l.settings?.mode !== 'pairs' && !l.teams?.length ? 'teams' : 'today')
function drawLeague(tab) {
  const tabs = isPairs()
    ? [['setup', '경기 설정', MODE_NAME.pairs], ['roster', '반과 명단', cur.classes.length + '개 반'], ['today', '오늘 경기', cur.room ? '진행 중' : ''], ['rank', '순위', '']]
    : [['setup', '경기 설정', MODE_NAME[cur.settings.mode]], ['roster', '명단', cur.students.length + '명'], ['teams', '팀', cur.teams.length + '팀'], ['today', '오늘 경기', cur.room ? '진행 중' : ''], ['rank', '순위', '']]
  const body = { roster: drawRoster, teams: isPairs() ? drawRoster : drawTeams, setup: drawSetup, today: drawToday, rank: isPairs() ? drawPairRank : drawLeagueRank }[tab] || drawRoster
  app.innerHTML = `
    <a class="home" href="#/">처음으로</a>
    <div class="title-row"><input class="title-in" data-field="title" value="${e(cur.title)}" placeholder="리그 이름 (예: 2-3 배드민턴)" aria-label="리그 이름">${tab === 'setup' && !isPairs() ? `<small>대진 ${cur.matches.length}경기${cur.results.length ? ` 중 ${cur.results.length}경기 끝` : ''}</small>` : ''}</div>
    <nav class="steps">${tabs.map(([k, t, s], i) => { const ok = (k === 'setup' && rosterSize(cur) > 0) || (isPairs() ? k === 'roster' && cur.classes.some((c) => c.students.length >= 4) : (k === 'roster' && cur.students.length > 1) || (k === 'teams' && cur.teams.length > 0)); return `<a href="#/l/${e(cur.id)}/${k}" class="${k === tab ? 'on' : ''}${ok ? ' ok' : ''}${k === 'today' && cur.room ? ' dot' : ''}"${k === tab ? ' aria-current="step"' : ''}><b aria-hidden="true">${ok ? '' : i + 1}</b><span>${t}<small>${e(s)}</small></span></a>` }).join('')}</nav>
    ${isLive() && tab !== 'today' ? '<p class="lock">오늘 경기가 진행 중이라 바꿀 수 없어요. 오늘 경기를 닫으면 다시 고칠 수 있어요</p>' : ''}
    ${body()}`
  const bk = app.querySelector('.bk-admin')
  if (bk) { const v = L.bracketView(cur, isLive() ? room : null); renderBracket(bk, v.rounds, v.champion) }
  if (isLive() && tab !== 'today') app.querySelectorAll('.part input, .part textarea, .part button, .part select').forEach((x) => { x.disabled = true })
  if (renameNext) { renameNext = false; const t = app.querySelector('.title-in'); t.focus(); t.select() }
}

function seg(act, options, value, cls = '') {
  return `<div class="seg ${cls}" role="group">${options.map(([v, t]) => `<button data-act="${act}" data-v="${e(v)}" aria-pressed="${String(v) === String(value)}">${t}</button>`).join('')}</div>`
}

// 명단
function drawRoster() {
  const list = roster()
  if (editing && !list.some((s) => s.id === editing)) stopEdit()
  const ed = list.find((s) => s.id === editing)
  const rows = list.map((s) => `<li${s.id === editing ? ' class="on"' : ''}>
      <button class="who" data-act="editStudent" data-v="${e(s.id)}" aria-label="${e(s.name)} 고치기"><span>${e(s.name)}</span>
        <i class="g ${s.gender}" title="${s.gender === 'm' ? '남' : '여'}"></i>${levelDots(s.skill)}</button>
      <button class="x" data-act="delStudent" data-v="${e(s.id)}" aria-label="${e(s.name)} 빼기">×</button>
    </li>`).join('')
  const cls = isPairs() ? curClass() : null
  const clsHead = cls ? `${classBar('clsTab')}<div class="cls-edit"><label class="f">반 이름<input class="cls-name" data-field="clsName" value="${e(cls.name)}" maxlength="20"></label>
      ${cur.classes.length > 1 && !cls.games.length ? '<button class="danger" data-act="delClass">이 반 지우기</button>' : ''}</div>` : ''
  return `${clsHead}<div class="cols"><div class="col">
    <section class="part add${ed ? ' editing' : ''}">
      <div class="part-h"><h2>${ed ? '학생 고치기' : '학생 넣기'}</h2></div>
      <label class="f">이름<input type="text" id="newName" spellcheck="false" value="${ed ? e(ed.name) : ''}" placeholder="이름을 쓰고 Enter" maxlength="20" autocomplete="off"></label>
      <div class="opt"><span>성별</span>${seg('entryG', [['m', '남'], ['f', '여']], entry.gender, 'gender big')}</div>
      <div class="opt"><span>수준</span>${seg('entryS', [1, 2, 3, 4, 5].map((n) => [n, n]), entry.skill, 'level big')}
        <p>1은 처음 해 보는 수준 5는 아주 잘하는 수준이에요<br>${cls ? '실력을 고려해 리그를 운영할 수 있어요' : '팀을 고르게 짤 때 써요'}<br>선생님 화면에만 보여요</p></div>
      <button class="btn wide" data-act="addOne">${ed ? '고치기 완료' : '명단에 넣기'}</button>
      ${ed ? '' : `<details class="bulk"><summary>엑셀 명단을 한꺼번에 붙여 넣기</summary>
        <textarea id="paste" placeholder="김민준 남 4&#10;이서연 여 5"></textarea>
        <p class="lead">한 줄에 이름 성별 수준 순서예요. 엑셀에서 세 칸을 복사해 붙여도 돼요</p>
        <button class="btn line" data-act="addRoster">한꺼번에 넣기</button></details>`}
    </section></div><div class="col">
    <section class="part">
      <div class="part-h"><h2>${cls ? e(cls.name) : '우리 반'} ${list.length}명</h2><small>이름을 누르면 고칠 수 있어요</small></div>
      ${rows ? `<ol class="roster">${rows}</ol>` : '<p class="blank">왼쪽에서 이름을 넣으면 여기에 쌓여요</p>'}
    </section></div></div>`
}

// 팀
function drawTeams() {
  const sById = byId(cur.students)
  const inTeam = new Set(cur.teams.flatMap((t) => t.members))
  const loose = cur.students.filter((s) => !inTeam.has(s.id))
  const locked = cur.results.length > 0
  const chip = (id) => { const s = sById[id]; return `<li class="chip${picked === id ? ' pick' : ''}" data-act="pick" data-v="${e(id)}"><i class="${s.gender}"></i>${e(s.name)}${levelDots(s.skill)}</li>` }
  const power = cur.teams.map((t) => L.teamStrength(t, sById)), top = Math.max(1, ...power)
  const cards = cur.teams.map((t, i) => `<div class="team${picked ? ' target' : ''}" data-act="moveTo" data-v="${e(t.id)}">
      <h3><b>${i + 1}</b><input class="tname" data-field="teamName" data-v="${e(t.id)}" value="${e(t.name || '')}" placeholder="${t.members.length <= 3 ? '팀 이름' : '팀'}" maxlength="12" title="눌러서 팀 이름 바꾸기" aria-label="${i + 1}팀 이름"><small>수준 합 ${power[i]}</small></h3><div class="pow"><i style="width:${Math.round(power[i] / top * 100)}%"></i></div><ul>${t.members.map(chip).join('')}</ul></div>`).join('')
  return `<div class="cols"><div class="col">
    <section class="part">
      <div class="part-h"><h2>팀 짜기</h2><small>${cur.students.length}명</small></div>
      <div class="opt"><span>나누는 기준</span>
        <div class="row2">${seg('teamBy', [['size', '한 팀 인원'], ['count', '팀 수']], teamOpts.by)}
        <div class="stepper" role="group" aria-label="${teamOpts.by === 'size' ? '한 팀 인원' : '팀 수'}"><button data-act="teamN" data-v="-1" aria-label="하나 줄이기" ${teamOpts[teamOpts.by] <= 1 ? 'disabled' : ''}>−</button><output aria-live="polite">${teamOpts[teamOpts.by]}<small>${teamOpts.by === 'size' ? '명' : '팀'}</small></output><button data-act="teamN" data-v="1" aria-label="하나 늘리기" ${teamOpts[teamOpts.by] >= 30 ? 'disabled' : ''}>+</button></div></div></div>
      <div class="opt"><span>짜는 방법</span>${seg('teamMode', [['random', '랜덤'], ['balanced', '수준 고르게']], teamOpts.mode)}</div>
      <div class="opt"><span>남녀 섞기</span>${seg('teamMix', [['1', '섞기'], ['0', '안 섞기']], teamOpts.mixGender ? '1' : '0')}</div>
      <div class="actions"><button class="btn" data-act="makeTeams" ${cur.students.length < 2 || locked ? 'disabled' : ''}>${cur.teams.length ? '팀 다시 짜기' : '팀 짜기'}</button></div>
      ${locked ? '<p class="lead">경기 결과가 있는 리그라 팀을 새로 짤 수 없어요. 학생을 눌러 다른 팀으로 옮기는 것은 돼요</p>' : ''}
    </section></div><div class="col">
    ${cur.teams.length ? `<section class="part">
      <div class="part-h"><h2>${cur.teams.length}팀</h2><small>${picked ? '옮길 팀을 누르세요' : '학생을 누르면 다른 팀으로 옮길 수 있어요'}</small></div>
      <div class="teams">${cards}</div>
      ${loose.length ? `<p class="lead">팀에 없는 학생 ${loose.length}명</p><ul class="teams-loose" style="list-style:none;padding:0;display:flex;flex-wrap:wrap;gap:6px">${loose.map((s) => chip(s.id)).join('')}</ul>` : ''}
    </section>` : '<p class="blank">왼쪽에서 팀 짜기를 누르면 여기에 팀이 나와요</p>'}</div></div>`
}

// 경기 설정
// 경기 설정 오른쪽: 고른 설정이 전광판과 심판 태블릿에서 어떻게 보이는지 (넓은 화면만)
function setupPreview() {
  const s = cur.settings, pairs = isPairs()
  const goal = s.target && s.minutes ? `${s.target}점 또는 ${s.minutes}분` : s.target ? `${s.target}점 먼저` : s.minutes ? `${s.minutes}분 경기` : '끝은 심판이 정해요'
  const side = (n) => pairs ? `짝 ${n}` : `${n}팀`
  const courts = Array.from({ length: s.courts }, (_, i) => `<div class="pv-court"><small>${i + 1}코트</small>
    <span><em>${side(i * 2 + 1)}</em><b>0</b></span><span><em>${side(i * 2 + 2)}</em><b>0</b></span></div>`).join('')
  const pad = (c) => `<div class="pv-half ${c}"><b>0</b><span>${s.buttons.map((n) => `<i>+${n}</i>`).join('')}</span></div>`
  const ref = pairs ? '쉬는 학생이 돌아가며 심판' : s.refUnit === 'team' ? '쉬는 팀이 심판' : '쉬는 학생 한 명이 심판'
  return `<aside class="pv" aria-label="설정 미리보기">
    <p class="pv-h">이렇게 보여요</p>
    <div class="pv-card"><div class="pv-bar"><span>전광판</span><span>${goal}</span></div>
      <div class="pv-courts c${s.courts === 4 ? 2 : Math.min(s.courts, 3)}">${courts}</div>
      ${s.mode === 'free' ? '<p class="pv-note">팀은 오늘 경기에서 코트마다 직접 넣어요</p>' : '<p class="pv-note">빈 코트에 다음 경기가 저절로 들어가요</p>'}</div>
    <div class="pv-card"><div class="pv-bar"><span>심판 태블릿</span><span>${ref}</span></div>
      <div class="pv-pad">${pad('b')}${pad('r')}</div></div>
  </aside>`
}

function drawSetup() {
  const s = cur.settings, locked = cur.results.length > 0 || hasPairGames()
  const row = (label, body, right = '') => `<div class="srow"><div class="slab"><span>${label}</span>${right ? `<small>${right}</small>` : ''}</div>${body}</div>`
  const note = (t) => `<p class="snote">${t}</p>`
  const kind = (v, name, desc) => `<button class="kind" data-act="mode" data-v="${v === 'pairs' ? 'pairs' : 'league'}" aria-pressed="${(v === 'pairs') === isPairs()}"${locked ? ' disabled' : ''}><b>${name}</b><span>${desc}</span></button>`
  const unit = (key, max, u) => `<label class="unit"><input type="number" min="1" max="${max}" data-set="${key}" value="${s[key] ?? ''}" placeholder="없음"><span>${u}</span></label>`
  const btnSet = s.buttons.join(',')
  const btnName = { '1': '+1', '1,2': '+1 +2', '1,2,3': '+1 +2 +3' }[btnSet] || ''
  return `<div class="setup-grid"><div>
  <section class="part setup">
    ${row('리그 종류', `<div class="kinds">${kind('team', '팀 리그', '팀을 짜서 팀끼리 겨뤄요')}${kind('pairs', '짝 바꾸기 리그', '팀 없이 2대2 짝이 매번 바뀌어요<br>순위는 개인 승점으로 매겨요')}</div>`)}
    ${isPairs() ? '' : row('경기 방식', seg('mode', Object.entries(MODE_NAME).filter(([k]) => k !== 'pairs'), s.mode, 'wide')
      + note({ league: '모든 팀이 한 번씩 맞붙어요', cup: '지면 떨어지는 한 판 승부예요. 팀 수가 안 맞으면 부전승이 생겨요', leagueCup: '리그전이 끝나면 상위 팀끼리 결선 토너먼트를 해요', free: '자동 배정 없이 점수판만 써요. 오늘 경기에서 코트마다 팀을 넣어요' }[s.mode]))}
    ${locked ? note('경기 결과가 있어서 리그 종류와 방식은 바꿀 수 없어요') : ''}
    ${row('코트 수', seg('courts', [1, 2, 3, 4, 5, 6].map((n) => [n, n]), s.courts, 'wide num'))}
    ${row('경기 끝', `<div class="two"><div><small>목표 점수</small>${unit('target', 999, '점')}</div><div><small>경기 시간</small>${unit('minutes', 120, '분')}</div></div>`, '닿으면 심판 화면의 경기 끝 버튼이 커져요')}
    ${row('심판은 누가', isPairs() ? note('쉬는 학생 중 심판을 가장 적게 본 학생이 돌아가며 맡아요') : seg('refUnit', [['team', '쉬는 팀이'], ['student', '쉬는 학생 한 명이']], s.refUnit, 'wide'))}
    ${isPairs() ? row('개인 승점', note('이기면 3점 지면 2점이에요. 시간이 끝나 비기면 네 명 모두 2.5점이에요'), '수행평가용')
      : row('개인 승점과 출석', seg('personal', [['1', '켜기'], ['0', '끄기']], s.personal ? '1' : '0', 'wide half')
        + note(s.personal ? '팀이 이기면 3점 비기면 2.5점 지면 2점이 그 팀 학생 모두에게 쌓이고 엑셀로 받아요' : '출석을 받지 않고 순위는 팀 순위만 보여요. 꺼 둔 날은 모두 출석으로 계산돼요'), '수행평가용')}
    <details class="sfold"${moreOpen ? ' open' : ''}><summary><span>더 보기</span><small>심판 화면 점수 버튼 ${btnName}</small></summary>
      ${row('심판 화면 점수 버튼', seg('buttons', [['1', '+1'], ['1,2', '+1 +2'], ['1,2,3', '+1 +2 +3']], btnSet, 'wide half') + note('농구처럼 2점 3점이 있으면 늘려 주세요'))}
    </details>
  </section>
  <section class="part setup-end"><button class="danger" data-act="delLeague">이 리그 지우기</button></section></div>
  ${setupPreview()}</div>`
}

// 대진표: 칸은 그린 뒤 drawLeague가 renderBracket으로 채운다
function drawBracketPart() {
  if (!cur.matches.some((m) => m.stage === 'cup')) return ''
  const cup = cur.settings.mode === 'cup'
  const redraw = cup && !cur.results.length && !isLive() ? '<button class="btn line sm" data-act="redraw">대진 다시 뽑기</button>' : ''
  return `<section class="part bracket-part"><div class="part-h"><h2>대진표</h2><small>${cup ? '대진과 부전승은 무작위로 뽑았어요' : '리그 순위로 짰어요'}</small>${redraw}</div>
    <div class="bk-scroll"><div class="bk-admin"></div></div></section>`
}

// 오늘 경기
// 고정 심판은 그날 사정이라 오늘 경기를 열기 전에 고른다
const attCount = (n) => n.present + n.excused + n.unexcused ? `<small>출석 ${n.present} 인정결석 ${n.excused} 미인정결석 ${n.unexcused}</small>` : ''
// 오늘 경기 탭 맨 위: 이 탭에서 할 일은 결국 시작 버튼 하나라 가로 띠로 먼저 보여 준다
function startBand({ name = '', meta, ready, hint, fix }) {
  return `<section class="start-band"><div class="sb-text"><h2>오늘 경기 열기</h2>${meta}<p class="sb-hint">${hint}</p></div>
    <div class="sb-act"><button class="btn big" data-act="startRoom" ${ready ? '' : 'disabled'}>${e(name)}오늘 경기 시작</button>${!ready && fix ? `<a href="#/l/${e(cur.id)}/${fix[0]}">${fix[1]}</a>` : ''}</div></section>`
}
function fixedRefsPart(pool) {
  return `<section class="part"><div class="part-h"><h2>고정 심판</h2></div>
    <p class="lead">다쳤거나 오늘 경기가 어려운 학생을 누르면<br>그 학생이 먼저 심판을 봐요</p>
    <ul style="list-style:none;padding:0;margin:0;display:flex;flex-wrap:wrap;gap:6px">${pool.map((st) => `<li class="chip${cur.fixedRefs.includes(st.id) ? ' pick' : ''}" data-act="fixedRef" data-v="${e(st.id)}" role="button">${e(st.name)}</li>`).join('') || '<li class="hint">명단을 먼저 넣어 주세요</li>'}</ul></section>`
}
function drawPairToday() {
  const cls = curClass()
  if (!cls) return '<p class="blank">반과 명단에서 반을 먼저 만들어 주세요</p>'
  const { n, html } = attendanceGrid(cls, todayDate())
  const ready = n.present >= 4
  return `${classBar('todayCls')}
    ${startBand({ name: cls.name + ' ', meta: `<div class="sb-prog">${progressLine(cls)}</div>`, ready, hint: ready ? '시작하면 심판 코드가 생겨요<br>전광판을 열어 두면 빈 코트에 다음 짝 경기가 저절로 들어가요' : '출석한 학생이 4명은 있어야 복식 경기를 할 수 있어요', fix: cls.students.length < 4 && ['roster', '반과 명단 넣기'] })}
    <div class="today-grid"><section class="part"><div class="part-h"><h2>${e(cls.name)} 오늘 출석</h2>${attCount(n)}</div>${html}</section>
    <div>${fixedRefsPart(cls.students)}</div></div>`
}

function drawToday() {
  if (!isLive() && isPairs()) return drawPairToday()
  if (!isLive()) {
    const ready = cur.teams.length >= 2 && (cur.settings.mode === 'free' || cur.matches.length > 0)
    const left = cur.matches.filter((m) => !cur.results.some((r) => r.matchId === m.id)).length
    const att = drawTeamAttendance('part')
    return `${startBand({ meta: `<p class="sb-meta">${MODE_NAME[cur.settings.mode]} ${cur.settings.courts}코트${cur.settings.mode === 'free' || !cur.matches.length ? '' : ` <b>남은 경기 ${left}</b>`}</p>`, ready,
        hint: ready ? '시작하면 심판 코드가 생겨요<br>전광판을 열어 두면 빈 코트에 다음 경기가 저절로 들어가요' : cur.students.length < 2 ? '명단을 넣고 팀을 두 팀 이상 짜야 시작할 수 있어요' : '팀을 두 팀 이상 짜야 시작할 수 있어요',
        fix: cur.students.length < 2 ? ['roster', '명단 넣기'] : ['teams', '팀 짜기'] })}
      ${drawBracketPart()}
      <div class="today-grid${att ? '' : ' solo'}">${att}<div>${fixedRefsPart(cur.students)}${drawResults()}</div></div>`
  }
  const code = cur.room
  const n = room.settings.courts
  const courtRows = []
  for (let c = 1; c <= n; c++) courtRows.push(drawCourtStatus(c, room.courts[c]))
  // 순위 칸이 있으면 엑셀 버튼은 순위 제목 옆에 하나만 둔다
  const side = isPairs() ? drawLiveAttendance() : drawTeamAttendance() + drawStandings()
  return `<div class="cols live">
    <section class="part first">
      ${L.boardAsleep(room) ? `<div class="asleep" role="alert"><p><strong>전광판이 꺼져 있어요</strong>다음 경기가 들어가지 않아요</p>
        <a class="btn" href="${withMode('board.html?code=' + code)}" target="_blank" rel="noopener">전광판 열기</a></div>` : ''}
      <div class="live-code"><div><span>심판 코드</span><b>${code.slice(0, 3)} ${code.slice(3)}</b></div>
        <div class="btns"><a class="btn" href="${withMode('board.html?code=' + code)}" target="_blank" rel="noopener">전광판 열기</a>
        <button class="btn line" data-act="copyRef">심판 주소 복사</button></div></div>
      <p class="lead">전광판은 이 계정으로 로그인한 기기에서 열어 주세요. 아이들은 태블릿에서 심판 주소를 열고 코드를 넣으면 돼요</p>
      <div class="close-row"><button class="btn line" data-act="closeRoom">오늘 경기 닫기</button><span>${Object.values(room.courts).some((m) => m && !m.ended) ? '하던 경기는 다음 시간에 처음부터 다시 해요. 점수를 살리려면 코트 ⋯에서 경기 끝내기' : '끝난 경기는 리그에 남고 다음 시간에 이어서 해요'}</span></div>
    </section>
    ${side}
    <section class="part second">
      <div class="part-h"><h2>코트 상황</h2><small>${new Date().getHours()}:${String(new Date().getMinutes()).padStart(2, '0')}</small></div>
      <ol class="status">${courtRows.join('')}</ol>
      ${drawHeld()}
    </section>
    ${drawBracketPart()}
    ${drawResults(!side)}</div>`
}

function ago(t) {
  const s = Math.max(0, Math.round((Date.now() - t) / 1000))
  return s < 60 ? `${s}초 전` : `${Math.floor(s / 60)}분 전`
}

// 미룬 경기는 다른 경기가 다 끝나면 저절로 들어간다
function drawHeld() {
  const ms = L.heldMatches(cur, room)
  if (!ms.length) return ''
  return `<div class="held"><h3>잠깐 미룬 경기</h3><ul>${ms.map((m) => `<li><span>${e(labelOf(m.a))} : ${e(labelOf(m.b))}</span><button class="btn" data-act="unhold" data-v="${e(m.id)}">돌아왔어요</button></li>`).join('')}</ul>
    <p class="lead">누르면 바로 다음 순서로 들어가요. 안 눌러도 다른 경기가 다 끝나면 저절로 들어가요</p></div>`
}

let menuCourt = null
// 팀 리그는 대진에서 팀을 찾아 짧은 이름으로, 짝 리그는 전광판 이름 그대로
const sideName = (m, k) => { const x = !isPairs() && cur.matches.find((y) => y.id === m.matchId); return x?.[k] ? labelOf(x[k]) : m[k].label }

const refName = (c, m) => { const r = !isPairs() && cur.courtRefs?.[c]; return r?.kind === 'team' ? labelOf(r.id) : m.ref }

function drawCourtStatus(c, m) {
  const no = `<span class="no">${c}<small>코트</small></span>`
  if (!m) {
    if (cur.settings.mode !== 'free') return `<li>${no}<span class="vs idle">다음 경기 준비 중. 전광판을 열어 두면 저절로 들어가요</span><span></span></li>`
    const opts = `<option value="">청</option>` + cur.teams.map((t) => `<option value="${e(t.id)}">${e(labelOf(t.id))}</option>`).join('')
    return `<li>${no}<span class="vs"><select id="fa${c}" aria-label="청 팀">${opts}</select><select id="fb${c}" aria-label="홍 팀">${opts.replace('>청<', '>홍<')}</select></span>
      <button class="btn" data-act="freeAssign" data-v="${c}">경기 넣기</button></li>`
  }
  const tap = m.lastTap ? m.lastTap.at : m.startedAt
  const stale = !m.ended && Date.now() - tap > 180000
  const fix = fixing === c ? `<div class="fix"><input type="number" min="0" max="999" id="fixA" value="${m.a.sa}" aria-label="청 점수"> : <input type="number" min="0" max="999" id="fixB" value="${m.b.sb}" aria-label="홍 점수">
      <button class="btn" data-act="fixSave" data-v="${c}">저장</button><button class="btn line" data-act="fixCancel">그만두기</button></div>` : ''
  return `<li>${no}
    <span class="vs"><span><i style="background:var(--blue)"></i>${e(sideName(m, 'a'))}</span><span><i style="background:var(--red)"></i>${e(sideName(m, 'b'))}</span></span>
    <span class="sc">${m.a.sa} : ${m.b.sb}</span>
    <span class="meta">${m.ended ? '<span>경기 끝. 결과를 순위에 넣는 중이에요</span>' : `<span>${m.ref ? '심판 ' + e(refName(c, m)) : '심판 자유'}</span><span class="${stale ? 'stale' : ''}">${m.lastTap ? '마지막 입력 ' + ago(tap) : '아직 입력 없음'}</span>
      <button class="dots" data-act="cmenu" data-v="${c}" aria-expanded="${menuCourt === c}" aria-label="${c}코트 경기 관리">⋯</button>`}</span>
    ${menuCourt === c && !m.ended ? `<div class="cmenu"><button data-act="fix" data-v="${c}">점수 고치기</button><button data-act="endCourt" data-v="${c}">경기 끝내기</button>${isPairs() || cur.settings.mode === 'free' ? `<button data-act="skipCourt" data-v="${c}">경기 빼기</button>` : `<button data-act="holdCourt" data-v="${c}">다음 경기 먼저</button>`}</div>` : ''}
    ${fix}</li>`
}

function drawLiveAttendance() {
  const cls = cur.classes.find((c) => c.id === cur.today?.classId)
  if (!cls) return ''
  const { n, html } = attendanceGrid(cls, cur.today.date)
  return `<section class="part side"><div class="part-h"><h2>${e(cls.name)} 출석</h2><small>출석 ${n.present} 인정결석 ${n.excused} 미인정결석 ${n.unexcused}</small></div>${html}
    <p class="lead">조퇴하는 학생은 인정결석으로 바꾸면 다음 경기부터 빠져요. 지금 뛰는 경기는 끝까지 기록돼요</p></section>
    <section class="part side rank"><div class="part-h"><h2>${e(cls.name)} 순위</h2>${xlButton('모든 반 순위')}</div>${rankTable(cls)}</section>`
}

const TEAM_ATT_NOTE = '미인정결석한 날은 팀 경기 승점이 0점이에요<br>인정결석은 팀 결과를 그대로 받아요'
function drawTeamAttendance(cls = 'part side') {
  if (!L.personalOn(cur)) return ''
  const { n, html } = attendanceGrid(cur, todayDate(), TEAM_ATT_NOTE)
  return `<section class="${cls}"><div class="part-h"><h2>오늘 출석</h2>${attCount(n)}</div>${html}</section>`
}

function drawStandings(xl = true) {
  const leagueIds = new Set(cur.matches.filter((m) => m.stage === 'league').map((m) => m.id))
  if (!leagueIds.size || cur.settings.mode === 'free') return ''
  const rows = L.standings(cur.teams.map((t) => t.id), cur.results.filter((r) => leagueIds.has(r.matchId)))
  return `<section class="part side"><div class="part-h"><h2>팀 순위</h2>${xl ? xlButton('순위·경기 결과') : ''}</div>
    <ol class="stand"><li class="hd"><span></span><span>팀</span><span>승패</span><span>득실</span></li>${rows.map((r) => `<li><span class="rk">${r.rank}</span><span>${e(labelOf(r.team))}</span><span class="wl">${r.win}승 ${r.draw ? r.draw + '무 ' : ''}${r.loss}패</span><span class="df">${r.diff > 0 ? '+' : ''}${r.diff}</span></li>`).join('')}</ol></section>`
}

const xlButton = (label) => `<button class="xl-btn" data-act="exportCsv" title="엑셀 파일로 받기"><svg viewBox="0 0 16 16" aria-hidden="true"><rect x="1" y="1" width="14" height="14" rx="2.5" fill="#1d6f42"/><path d="M5 4.5l6 7M11 4.5l-6 7" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/></svg>${label}</button>`

// 경기가 쌓여도 화면이 길어지지 않게 최근 3경기만 펼쳐 두고 나머지는 눌러야 보인다
let allResults = false
function drawResults(xlHere = true) {
  if (!cur.results.length) return ''
  const list = [...cur.results].reverse()
  const shown = allResults ? list : list.slice(0, 3)
  const rows = shown.map((r) => `<li>
    <span class="${r.sa < r.sb ? 'lose' : ''}">${e(labelOf(r.a))}</span><span class="sc">${r.sa} : ${r.sb}</span><span class="${r.sb < r.sa ? 'lose' : ''}">${e(labelOf(r.b))}</span></li>`).join('')
  const more = list.length > 3 ? `<button class="more" data-act="allResults" aria-expanded="${allResults}">${allResults ? '최근 3경기만 보기' : `나머지 ${list.length - 3}경기 보기`}<i aria-hidden="true">${allResults ? '▲' : '▼'}</i></button>` : ''
  const xl = xlHere ? xlButton('순위·경기 결과') : ''
  return `<section class="part res"><div class="part-h"><h2>끝난 경기 <small>${list.length}경기</small></h2>${xl}</div><ol class="results">${rows}</ol>${more}</section>`
}

// ---------- 누르기 ----------
app.addEventListener('click', async (ev) => {
  const el = ev.target.closest('[data-act]')
  if (!el || el.disabled) return
  const [act, arg] = el.dataset.act.split(':')
  const v = el.dataset.v
  const tab = location.hash.split('/')[3] || 'roster'

  if (act === 'signin') return store.signIn().catch(() => toast('로그인하지 못했어요. 다시 눌러 주세요'))
  if (act === 'newLeague') return newLeague()
  if (act === 'allResults') { allResults = !allResults; return redraw() }
  if (act === 'exportCsv') {
    downloadCsv((cur.title || '리그') + ' ' + todayDate(), leagueCsv(cur))
    return toast('엑셀 파일을 받았어요')
  }
  if (act === 'quickOpen') {
    const [lid, cid] = v.split('|')
    openCls = cid || null
    location.hash = `#/l/${lid}/today`
    return
  }
  if (act === 'delCard') {
    if (el.dataset.armed !== '1') {
      el.dataset.armed = '1'; el.textContent = '한 번 더 누르면 지워져요'
      setTimeout(() => { if (el.isConnected) { el.dataset.armed = ''; el.textContent = '지우기' } }, 3000)
      return
    }
    await store.deleteLeague(user.uid, v)
    return drawList()
  }
  if (!cur) return
  if (isLive() && tab !== 'today') return
  if (!isPairs() && (act === 'att' || act === 'attPast')) {
    const [date, id] = act === 'att' ? [todayDate(), v] : v.split('|')
    return store.changeLeague(user.uid, cur.id, (lg) => cycleAttendance(lg, date, id))
  }
  if (isPairs()) {
    switch (act) {
      case 'clsTab': case 'todayCls': clsTab = v; stopEdit(); return drawLeague(tab)
      case 'addClass': {
        const c = emptyClass(`${cur.classes.length + 1}반`)
        clsTab = c.id
        return save({ ...cur, classes: [...cur.classes, c] })
      }
      case 'delClass':
        if (el.dataset.armed !== '1') { el.dataset.armed = '1'; el.textContent = '한 번 더 누르면 이 반 명단이 지워져요'; return }
        if (curClass().games.length) return
        await save({ ...cur, classes: cur.classes.filter((c) => c.id !== curClass().id) })
        clsTab = null
        return
      case 'att': {
        // 진행 중이면 오늘 경기를 연 반과 날짜에 적는다
        const k = isLive() && cur.today ? cur.today : { classId: curClass().id, date: todayDate() }
        // 경기 중에는 전광판도 리그를 쓰므로 트랜잭션으로 출석만 바꾼다
        return store.changeLeague(user.uid, cur.id, (lg) => ({ ...lg, classes: lg.classes.map((c) => (c.id === k.classId ? cycleAttendance(c, k.date, v) : c)) }))
      }
      case 'attPast': {
        const [date, id] = v.split('|')
        const k = curClass().id
        return store.changeLeague(user.uid, cur.id, (lg) => ({ ...lg, classes: lg.classes.map((c) => (c.id === k ? cycleAttendance(c, date, id) : c)) }))
      }
    }
  }

  switch (act) {
    case 'entryG': case 'entryS': {
      if (act === 'entryG') entry.gender = v; else entry.skill = Number(v)
      el.parentElement.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === el)))
      return
    }
    case 'addOne': return addOne()
    case 'addRoster': {
      const add = L.parseRoster($('paste').value).map((s) => ({ ...s, id: newId('s') }))
      if (!add.length) return toast('이름을 한 줄에 하나씩 넣어 주세요')
      await saveRoster([...roster(), ...add])
      toast(`${add.length}명을 넣었어요`)
      break
    }
    case 'editStudent': {
      if (editing === v) { stopEdit(); drawLeague('roster'); return }
      const st = roster().find((x) => x.id === v)
      if (!editing) entrySaved = { ...entry }
      editing = v; entry = { gender: st.gender, skill: st.skill }
      drawLeague('roster')
      const n = $('newName'); n.focus({ preventScroll: true }); n.select()
      if (matchMedia('(max-width: 959px)').matches) n.scrollIntoView({ block: 'center', behavior: 'smooth' })
      return
    }
    case 'delStudent':
      if (isPairs()) await saveClass((c) => ({ ...c, students: c.students.filter((s) => s.id !== v) }))
      else await save({ ...cur, students: cur.students.filter((s) => s.id !== v), fixedRefs: cur.fixedRefs.filter((x) => x !== v) })
      break
    case 'teamBy': teamOpts.by = v; drawLeague(tab); break
    case 'teamN': teamOpts[teamOpts.by] = Math.min(30, Math.max(1, teamOpts[teamOpts.by] + Number(v))); drawLeague(tab); break
    case 'teamMode': teamOpts.mode = v; drawLeague(tab); break
    case 'teamMix': teamOpts.mixGender = v === '1'; drawLeague(tab); break
    case 'makeTeams': {
      if (cur.results.length) return
      const n = teamOpts[teamOpts.by]
      const teams = L.makeTeams(cur.students, { [teamOpts.by]: n, mode: teamOpts.mode, mixGender: teamOpts.mixGender })
      await save({ ...cur, teams, matches: L.buildMatches(cur.settings.mode, teams.map((t) => t.id)), lastPlayed: {}, refCount: {}, courtRefs: {}, held: [], front: [] })
      toast(`${teams.length}팀으로 짰어요`)
      break
    }
    case 'pick': ev.stopPropagation(); picked = picked === v ? null : v; drawLeague(tab); break
    case 'moveTo': {
      if (!picked) return
      const teams = cur.teams.map((t) => ({ ...t, members: t.members.filter((m) => m !== picked) }))
      teams.find((t) => t.id === v)?.members.push(picked)
      picked = null
      await save({ ...cur, teams })
      break
    }
    case 'mode':
      if (cur.results.length || hasPairGames()) return
      // 팀 리그 카드는 지금 방식이 팀 리그 어느 것이든 그대로 둔다
      if (v === cur.settings.mode || (el.classList.contains('kind') && v !== 'pairs' && !isPairs())) return
      if (v === 'pairs') {
        // 지금 명단을 1반으로 옮기고 팀과 대진은 비운다
        const classes = cur.classes.length ? cur.classes : [emptyClass('1반', cur.students)]
        await save({ ...cur, settings: { ...cur.settings, mode: v, refUnit: 'student' }, classes, students: [], teams: [], matches: [], fixedRefs: [] })
      } else if (isPairs()) {
        // 반 명단은 지우지 않고 남겨 둔다. 다시 짝 바꾸기로 오면 그대로 쓴다
        await save({ ...cur, settings: { ...cur.settings, mode: v }, students: cur.students.length ? cur.students : cur.classes[0]?.students || [], teams: [], matches: [], fixedRefs: [] })
      } else await save({ ...cur, settings: { ...cur.settings, mode: v }, matches: L.buildMatches(v, cur.teams.map((t) => t.id)), held: [], front: [] })
      break
    case 'redraw': await save({ ...cur, matches: L.buildMatches('cup', cur.teams.map((t) => t.id)), lastPlayed: {}, held: [], front: [] }); break
    case 'buttons': await save({ ...cur, settings: { ...cur.settings, buttons: v.split(',').map(Number) } }); break
    case 'courts': await save({ ...cur, settings: { ...cur.settings, courts: Number(v) } }); break
    case 'personal': await save({ ...cur, settings: { ...cur.settings, personal: v === '1' } }); break
    case 'refUnit': await save({ ...cur, settings: { ...cur.settings, refUnit: v } }); break
    case 'fixedRef':
      if (isLive()) return
      await save({ ...cur, fixedRefs: cur.fixedRefs.includes(v) ? cur.fixedRefs.filter((x) => x !== v) : [...cur.fixedRefs, v] })
      break
    case 'delLeague':
      if (el.dataset.armed !== '1') { el.dataset.armed = '1'; el.textContent = '한 번 더 누르면 명단과 결과까지 지워져요'; return }
      await store.deleteLeague(user.uid, cur.id)
      location.hash = '#/'
      break
    case 'startRoom': {
      await startAndOpen(cur, isPairs() ? curClass().id : null)
      watchRoomOf(cur)
      break
    }
    case 'copyRef': {
      const url = new URL(withMode('ref.html?code=' + cur.room), location.href).href
      await navigator.clipboard?.writeText(url).then(() => toast('심판 주소를 복사했어요'), () => toast(url))
      break
    }
    case 'cmenu': menuCourt = menuCourt === Number(v) ? null : Number(v); drawLeague(tab); break
    case 'fix': fixing = Number(v); menuCourt = null; drawLeague(tab); break
    case 'fixCancel': fixing = null; drawLeague(tab); break
    case 'fixSave': {
      const sa = Number($('fixA').value), sb = Number($('fixB').value)
      if (![sa, sb].every((x) => Number.isInteger(x) && x >= 0 && x <= 999)) return toast('점수는 0부터 999까지 넣어 주세요')
      fixing = null
      await store.setScore(cur.room, Number(v), sa, sb)
      toast('점수를 고쳤어요')
      break
    }
    case 'endCourt': await store.endMatch(cur.room, Number(v)); break
    case 'holdCourt': {
      const c = Number(v), m = room.courts[c]
      if (!m || m.ended) return
      if (!L.holdMatch(cur, room, c)) return toast('지금 먼저 할 수 있는 경기가 없어요')
      if (m.a.sa + m.b.sb > 0 && el.dataset.armed !== '1') { el.dataset.armed = '1'; el.textContent = '점수가 지워져요. 한 번 더 누르면 미뤄요'; return }
      // 리그에 먼저 적어야 전광판이 빈 코트에 같은 경기를 다시 넣지 않는다
      const now = room
      menuCourt = null
      if (!(await store.changeLeague(user.uid, cur.id, (lg) => L.holdMatch(lg, now, c)))) return toast('지금 먼저 할 수 있는 경기가 없어요')
      await store.clearCourt(now.__code, c, m.matchId)
      toast('경기를 미뤘어요. 다음 경기가 먼저 들어가요')
      break
    }
    case 'unhold':
      await store.changeLeague(user.uid, cur.id, (lg) => L.unholdMatch(lg, v))
      toast('바로 다음 순서로 넣었어요')
      break
    case 'skipCourt':
      if (el.dataset.armed !== '1') { el.dataset.armed = '1'; el.textContent = '한 번 더 누르면 이 경기를 빼요'; return }
      await store.clearCourt(cur.room, Number(v))
      toast('경기를 뺐어요. 이 경기는 다음 순서로 돌아가요')
      break
    case 'freeAssign': {
      const c = Number(v), a = $('fa' + c).value, b = $('fb' + c).value
      if (a && a === b) return toast('서로 다른 팀을 골라 주세요')
      const id = 'F' + (cur.matches.length + 1) + Date.now().toString(36).slice(-3)
      if (a && b) await store.changeLeague(user.uid, cur.id, (lg) => ({ ...lg, matches: [...lg.matches, { id, a, b, round: 1, stage: 'league' }] }))
      await store.assign(cur.room, { court: c, matchId: id }, { a: a ? membersOf(a) : '청', b: b ? membersOf(b) : '홍', ref: null })
      break
    }
    case 'closeRoom': {
      if (el.dataset.armed !== '1') { el.dataset.armed = '1'; el.textContent = '한 번 더 누르면 닫혀요'; return }
      el.disabled = true
      await closeToday(store, user.uid, cur.room)
      toast('오늘 경기를 닫았어요')
      break
    }
  }
})

function stopEdit() { if (entrySaved) entry = entrySaved; editing = null; entrySaved = null }
const levelDots = (n) => `<small class="lv" aria-label="수준 ${n}">${'<u></u>'.repeat(n)}${'<s></s>'.repeat(5 - n)}</small>`
async function addOne() {
  const name = $('newName').value.trim().slice(0, 20)
  if (!name) { $('newName').focus(); return toast('이름을 써 주세요') }
  if (editing) {
    const id = editing, pick = { ...entry }
    stopEdit()
    await saveRoster(roster().map((s) => (s.id === id ? { ...s, name, gender: pick.gender, skill: pick.skill } : s)))
    drawLeague('roster')
    return toast(name + ' 고쳤어요')
  }
  await saveRoster([...roster(), { id: newId('s'), name, gender: entry.gender, skill: entry.skill }])
  drawLeague('roster')
  $('newName').focus()
  toast(name + ' 넣었어요')
}
// 오늘 경기 열기. 짝 리그는 반을 골라 연다
async function startToday(l, classId) {
  const cls = classId ? l.classes.find((c) => c.id === classId) : null
  // 반이 여러 개일 때만 제목에 반 이름을 붙인다
  const title = cls && l.classes.length > 1 ? `${l.title || '오늘 경기'} ${cls.name}` : l.title || '오늘 경기'
  const code = await store.createRoom(user.uid, { title, leagueId: l.id, settings: l.settings })
  const next = { ...l, room: code, courtRefs: {}, held: [], front: [], today: cls ? { classId: cls.id, date: todayDate() } : null }
  await store.saveLeague(user.uid, next)
  if (cur?.id === l.id) cur = next
  return code
}
// 노트북처럼 넓은 화면에서만 전광판을 바로 띄운다. 폰에서 띄우면 전광판이 둘이 되기 쉽다
const opensBoard = () => matchMedia('(min-width: 900px) and (hover: hover)').matches
async function startAndOpen(l, classId) {
  // 팝업 차단을 피하려고 누른 순간 창부터 연다
  const w = opensBoard() ? window.open('', '_blank') : null
  const code = await startToday(l, classId)
  if (w) { w.location.href = withMode('board.html?code=' + code); toast('전광판을 새 탭으로 열었어요') }
  else toast(opensBoard() ? '시작했어요. 전광판 열기를 눌러 주세요' : '시작했어요. 프로젝터에 연결한 기기에서 전광판을 열어 주세요')
}
async function newLeague() {
  const used = new Set(leagues.map((l) => l.title))
  let n = 1
  while (used.has(n === 1 ? '새 리그' : `새 리그 ${n}`)) n++
  const title = n === 1 ? '새 리그' : `새 리그 ${n}`
  const l = L.sanitizeLeague({ id: newId('g'), title, settings: { courts: 2, mode: 'league', buttons: [1], target: 11 } })
  await store.saveLeague(user.uid, l)
  renameNext = true
  location.hash = `#/l/${l.id}/setup`
}
app.addEventListener('toggle', (ev) => { if (ev.target.classList?.contains("sfold")) moreOpen = ev.target.open }, true)
app.addEventListener('keydown', (ev) => { if (ev.target.id === 'newName' && ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); addOne() } })

// 글자 입력은 칸을 벗어날 때 저장한다
app.addEventListener('change', async (ev) => {
  const t = ev.target
  if (!cur || (isLive() && !t.closest('.fix'))) { if (t.dataset.field !== 'title') return }
  if (t.dataset.field === 'clsName') {
    if (!t.value.trim()) { t.value = curClass().name; return toast('반 이름은 비워 둘 수 없어요') }
    return saveClass((c) => ({ ...c, name: t.value.trim().slice(0, 20) }))
  }
  if (t.dataset.field === 'teamName') {
    const name = t.value.trim().slice(0, 12)
    return save({ ...cur, teams: cur.teams.map((x) => { if (x.id !== t.dataset.v) return x; const { name: _, ...rest } = x; return name ? { ...rest, name } : rest }) })
  }
  if (t.dataset.field === 'title') {
    if (!t.value.trim()) { t.value = cur.title; return toast('리그 이름은 비워 둘 수 없어요') }
    return save({ ...cur, title: t.value.trim() })
  }
  if (t.dataset.set) {
    const n = Number(t.value)
    return save({ ...cur, settings: { ...cur.settings, [t.dataset.set]: t.value === '' ? null : n } })
  }
})
app.addEventListener('focusout', () => setTimeout(() => { if (cur && !app.contains(document.activeElement)) redraw() }, 0))

// 오늘 경기 화면의 "몇 초 전"을 살려 둔다
setInterval(() => { if (cur && location.hash.endsWith('/today') && room) redraw('today') }, 5000)

// ---------- 시작 ----------
// 7일 지난 방은 닫기와 똑같이 끝난 결과를 리그에 넣고 닫는다 (깜빡 안 닫은 방이 쌓이지 않게)
async function cleanupRooms() {
  const old = (await store.myRooms(user.uid)).filter((r) => Date.now() - r.createdAt > 7 * 864e5)
  for (const { code } of old) await closeToday(store, user.uid, code)
}

// 끝난 결과는 선생님 화면도 리그로 옮긴다. 전광판을 안 켜도 순위에 들어가게
let syncing = false
setInterval(async () => {
  if (syncing || !user || !liveRoom || liveRoom.room.closing) return
  syncing = true
  try { await saveResults(store, user.uid, liveRoom.room, liveRoom.code) } catch (err) { console.error('sync', err) } finally { syncing = false }
}, 1000)

store.onConnection((ok) => { $('offline').hidden = ok })
store.onUser((u) => {
  user = u
  // 실명이 화면 캡처에 찍히지 않게 계정 이름 대신 선생님
  $('me').innerHTML = u ? `<span>선생님</span><button id="out">로그아웃</button>` : ''
  $('out')?.addEventListener('click', () => store.signOut())
  if (u) cleanupRooms().catch(() => {})
  route()
})
if (new URLSearchParams(location.search).has('fake')) store.signIn()
