// 대진표 그리기: 전광판 팝업과 선생님 화면이 같이 쓴다. 칸은 HTML, 칸 사이 선은 SVG
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const cellsOf = (rounds) => rounds.flatMap((r) => r.matches)

// 이전엔 안 끝났고 지금 끝난 첫 칸. 처음 받은 상태(prev 빈 배열)는 기준일 뿐이라 null
export function newlyDone(prev, next) {
  if (!prev?.length) return null
  const was = new Set(cellsOf(prev).filter((c) => c.done).map((c) => c.id))
  return cellsOf(next).find((c) => c.done && !was.has(c.id)) ?? null
}

// 끝난 칸이 이긴 팀을 보내는 다음 칸과 그 줄(a/b)
export function nextSlot(rounds, id) {
  for (const c of cellsOf(rounds)) {
    const i = c.from?.indexOf(id) ?? -1
    if (i >= 0) return { cell: c, side: i ? 'b' : 'a' }
  }
  return null
}

function sideHtml(s, k) {
  const cls = s.wait ? 'wait' : s.bye ? 'bye' : s.win ? 'win' : s.score !== null ? 'lose' : ''
  return `<div class="bk-t ${cls}" data-side="${k}"><span>${esc(s.label)}${s.bye ? '<small>부전승</small>' : ''}</span><b class="num">${s.score ?? ''}</b></div>`
}

// 칸의 세로 자리: 결승부터 거꾸로, 올라갈 칸 자리 × 2 + 줄(a 0, b 1). 부전승으로 빈 자리는 비워 둬서 칸이 자기 다음 칸 옆에 선다
export function slotsOf(rounds) {
  const slot = {}
  for (let r = rounds.length - 1; r >= 0; r--) {
    rounds[r].matches.forEach((c, i) => {
      const to = nextSlot(rounds, c.id)
      slot[c.id] = to && slot[to.cell.id] !== undefined ? slot[to.cell.id] * 2 + (to.side === 'b' ? 1 : 0) : i
    })
  }
  return slot
}

export function renderBracket(el, rounds, champion) {
  const slot = slotsOf(rounds)
  // 지금 라운드: 안 끝난 칸이 있는 첫 라운드
  const now = rounds.findIndex((r) => r.matches.some((c) => !c.done))
  const most = Math.max(...rounds.map((r) => r.matches.length))
  el.classList.add('bk')
  el.style.setProperty('--bk-scale', most <= 2 ? 1 : most <= 4 ? 0.85 : most <= 8 ? 0.58 : 0.4) // 16팀 넘으면 글씨만 더 줄인다
  el.innerHTML = `<svg aria-hidden="true"></svg>${rounds.map((r, i) => `<div class="bk-col${i === now ? ' now' : ''}"><h3>${esc(r.name)}</h3><div class="bk-slots" style="--rows:${2 ** (rounds.length - 1 - i)}">${r.matches.map((c) =>
    `<div class="bk-m${c.court ? ' live' : ''}" data-id="${esc(c.id)}" style="grid-row:${slot[c.id] + 1}">${c.court ? `<span class="bk-tag">${c.court}코트 경기 중</span>` : ''}${sideHtml(c.a, 'a')}${sideHtml(c.b, 'b')}</div>`).join('')}</div></div>`).join('')}
    <div class="bk-col champ${now < 0 ? ' now' : ''}"><h3>우승</h3><div class="bk-slots"><div class="bk-m"><div class="bk-t ${champion ? 'win' : 'wait'}"><span>${esc(champion || '결승 승자')}</span></div></div></div></div>`
  el.style.setProperty('--bk-cols', rounds.length + 1)
  wire(el, rounds)
  if (!el._bkRo) { el._bkRo = new ResizeObserver(() => wire(el, el._bkRounds)); el._bkRo.observe(el) }
  el._bkRounds = rounds
}

function wire(el, rounds) {
  const svg = el.querySelector('svg')
  if (!svg || !rounds) return
  const box = el.getBoundingClientRect()
  const q = (id) => el.querySelector(`.bk-m[data-id="${CSS.escape(id)}"]`)
  const paths = []
  for (const c of cellsOf(rounds)) {
    const from = q(c.id), to = nextSlot(rounds, c.id)
    if (!from) continue
    const a = from.getBoundingClientRect()
    const row = to ? q(to.cell.id)?.querySelector(`[data-side="${to.side}"]`) : el.querySelector('.champ .bk-m')
    if (!row) continue
    const b = row.getBoundingClientRect()
    const x1 = a.right - box.left, y1 = a.top + a.height / 2 - box.top
    const x2 = b.left - box.left, y2 = b.top + b.height / 2 - box.top
    const mx = (x1 + x2) / 2
    paths.push(`<path class="${c.done ? 'won' : ''}" d="M${x1} ${y1}H${mx}V${y2}H${x2}"/>`)
  }
  svg.innerHTML = paths.join('')
}

// 이긴 팀 줄을 복제해 다음 칸으로 옮긴다. 움직임 줄이기면 칸만 바뀐다
export function flyWinner(el, rounds, cell) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const to = nextSlot(rounds, cell.id)
  const src = el.querySelector(`.bk-m[data-id="${CSS.escape(cell.id)}"] .bk-t.win`)
  const dst = to ? el.querySelector(`.bk-m[data-id="${CSS.escape(to.cell.id)}"] [data-side="${to.side}"]`) : el.querySelector('.champ .bk-t')
  if (!src || !dst) return
  const host = el.getBoundingClientRect(), s = src.getBoundingClientRect(), t = dst.getBoundingClientRect()
  const chip = src.cloneNode(true)
  chip.classList.add('bk-fly')
  chip.style.cssText = `left:${s.left - host.left}px;top:${s.top - host.top}px;width:${s.width}px;height:${s.height}px`
  el.append(chip)
  dst.style.visibility = 'hidden'
  chip.animate([{ transform: 'none' }, { transform: `translate(${t.left - s.left}px, ${t.top - s.top}px)` }],
    { duration: 900, delay: 700, easing: 'cubic-bezier(.6,0,.2,1)', fill: 'forwards' })
    .onfinish = () => { chip.remove(); dst.style.visibility = ''; dst.classList.add('bk-land') }
}
