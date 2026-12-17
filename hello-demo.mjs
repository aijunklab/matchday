// 로그인 첫 화면의 움직이는 작은 전광판 (가짜 경기). 실제 전광판(board.html)과 같은 모양을 작게 그린다
// 실제 짝 바꾸기 리그처럼 두 명씩 짝을 지어 코트에 들어간다
const TEAMS = [['호날두·메시', '벨링엄·음바페'], ['손흥민·케인', '홀란·살라'], ['야말·페드리', '이강인·김민재'], ['박지성·앙리', '지단·베컴'],
  ['메시·손흥민', '호날두·홀란'], ['음바페·야말', '케인·김민재'], ['살라·지단', '벨링엄·페드리'], ['이강인·앙리', '베컴·박지성']]
const REFS = ['네이마르', '모드리치', '황희찬', '카카']

// QR처럼 보이는 작은 무늬 (실제 주소는 담지 않는다)
function fakeQr() {
  let seed = 7, cells = ''
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let y = 0; y < 21; y++) for (let x = 0; x < 21; x++) {
    const corner = (x < 7 && y < 7) || (x > 13 && y < 7) || (x < 7 && y > 13)
    if (corner) continue
    if (rnd() < 0.45) cells += `<rect x="${x}" y="${y}" width="1" height="1"/>`
  }
  const eye = (x, y) => `<rect x="${x}" y="${y}" width="7" height="7"/><rect x="${x + 1}" y="${y + 1}" width="5" height="5" fill="#fff"/><rect x="${x + 2}" y="${y + 2}" width="3" height="3"/>`
  return `<svg viewBox="0 0 21 21" shape-rendering="crispEdges">${eye(0, 0)}${eye(14, 0)}${eye(0, 14)}${cells}</svg>`
}

export function demoBoard() {
  const court = (i) => `<div class="dc"><div class="h"><b>${i + 1}코트</b><em>11점까지</em></div>
    <div class="bd"><div class="rw a"><i></i><span class="nm"></span><span class="num"></span></div>
      <div class="rw b"><i></i><span class="nm"></span><span class="num"></span></div></div>
    <div class="ft">심판 ${REFS[i]}</div></div>`
  return `<div class="demo" aria-hidden="true"><div class="in">
    <div class="dgrid">${court(0)}${court(1)}${court(2)}${court(3)}</div>
    <div class="dside"><b class="tt">배드민턴 리그</b>
      <div class="code"><div><small>심판 코드</small><span class="num">990 130</span></div>${fakeQr()}</div>
      <div class="blk prg"><small>1반 진행</small><p><b class="num">28</b><span class="num">/ 45</span></p><div class="bar"><i></i></div></div>
      <div class="blk nx"><small>다음 순서</small><ol><li><span>VS</span><p>메시·손흥민<br>호날두·홀란</p></li><li><span>VS</span><p>음바페·야말<br>케인·김민재</p></li></ol></div>
      <span class="clk num">10:30</span></div>
  </div></div>`
}

// 점수를 올리다 11점이면 경기 끝을 보여 주고 다음 팀을 들인다. 멈추는 함수를 돌려준다
export function runDemo(root) {
  const courts = [...root.querySelectorAll('.dc')].map((el, i) => ({ el, a: [3, 7, 10, 0][i], b: [5, 6, 8, 2][i], t: TEAMS[i], end: false }))
  let next = 4
  const draw = (c) => {
    const [ra, rb] = c.el.querySelectorAll('.rw')
    ra.querySelector('.num').textContent = c.a; rb.querySelector('.num').textContent = c.b
    ra.querySelector('.nm').textContent = c.t[0]; rb.querySelector('.nm').textContent = c.t[1]
    ra.classList.toggle('behind', c.a < c.b); rb.classList.toggle('behind', c.b < c.a)
    ra.classList.toggle('win', c.end && c.a > c.b); rb.classList.toggle('win', c.end && c.b > c.a)
    c.el.classList.toggle('ended', c.end)
    c.el.querySelector('.h em').textContent = c.end ? '경기 끝' : '11점까지'
  }
  courts.forEach(draw)
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {}
  const timer = setInterval(() => {
    const live = courts.filter((c) => !c.end)
    const c = live[Math.floor(Math.random() * live.length)]
    if (!c) return
    const side = Math.random() < 0.5 ? 'a' : 'b'
    c[side]++
    if (c[side] >= 11) c.end = true
    draw(c)
    const el = c.el.querySelectorAll('.rw .num')[side === 'a' ? 0 : 1]
    el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop')
    if (c.end) {
      setTimeout(() => {
        Object.assign(c, { a: 0, b: 0, t: TEAMS[next++ % TEAMS.length], end: false })
        draw(c)
        c.el.classList.remove('fresh'); void c.el.offsetWidth; c.el.classList.add('fresh')
      }, 2600)
    }
  }, 700)
  return () => clearInterval(timer)
}
