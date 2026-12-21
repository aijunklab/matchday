# 토너먼트 대진표 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 토너먼트 경기가 있는 리그에서 전광판(평소 라운드 진행 + 경기 끝 팝업)과 선생님 화면에 대진표를 보여 준다.

**Architecture:** `logic.mjs`에 대진표 모양을 만드는 순수 함수 `bracketView`를 두고, 전광판 호스트가 `boardSummary`를 통해 이름표만 담아 방에 올린다. 그리기는 새 파일 `bracket.mjs` 하나가 맡고 `board.mjs`와 `admin.mjs`가 같이 쓴다. 칸은 HTML, 칸 사이 선은 SVG.

**Tech Stack:** 빌드 없는 ES 모듈, `node --test`, Firebase / 가짜 저장소(`?fake`).

**Spec:** `docs/superpowers/specs/2026-12-21-tournament-bracket-design.md`
시안: `.superpowers/brainstorm/4478-1797823561/content/bracket-options.html` (가). 칸·선·팝업 모양과 CSS 값은 이 시안을 그대로 옮긴다.

## Global Constraints

- 화면 문구에 쉼표 금지. 예시 이름은 가짜. 학교 이름 금지.
- 실력·성별은 `rooms/`에 절대 쓰지 않는다 (이름표 문자열만).
- 방·리그에서 읽는 데이터는 `logic.mjs`의 sanitize 함수를 거친다. Firebase는 null이 낀 배열을 객체로 돌려준다.
- 디자인은 시안 A "흰 기록판" 톤(`style.css` 변수). 화면 작업 때 frontend-design 스킬.
- 주석은 한국어로 WHY만.
- 기존 테스트는 모두 그대로 통과. 배포는 하지 않는다.

## Review Focus

1. 부전승이 있는 토너먼트(5·6·7팀): 2라운드 칸에 `from`이 없는 쪽 팀이 있다. 그 칸에 "부전승"이 붙고 선이 엉뚱한 칸으로 가지 않아야 한다. → Task 1 테스트.
2. 리그 후 결선(`leagueCup`)에서 리그가 끝나기 전: 토너먼트 경기가 아직 없으니 대진표·라운드 칸·버튼이 모두 숨고 지금처럼 순위가 보여야 한다. → Task 1 테스트(`bracket` 빈 배열).
3. 전광판을 새로 열거나 새로고침할 때 이미 끝난 경기로 팝업이 뜨면 안 된다. 처음 받은 방 상태는 기준으로만 삼는다. → Task 2 확인 단계.
4. 결승이 끝난 뒤: 라운드 칸은 "우승 3팀"을 보여 주고 다음 순서는 "남은 경기가 없어요"로 나와야 한다. → Task 1 테스트(`champion`).
5. 경기 다시 하기·점수 고치기로 결과가 바뀌어도 대진표가 다시 그려져야 한다(끝난 수가 같아도 내용이 바뀌면). → Task 2 팝업 기준은 "새로 끝난 경기 id"로 잡는다.

---

### Task 1: 대진표 데이터와 방에 올리기

**Files:**
- Modify: `logic.mjs` (`boardSummary` 근처에 `bracketView`·`roundName` 추가, `sanitizeRoom`에 `bracket`·`champion`, queue 항목 `wait`)
- Modify: `store-fake.mjs:140`, `store-firebase.mjs:125` (`publish`가 `bracket`·`champion`도 쓴다)
- Modify: `board.mjs:261` (호스트 비교 키에 `bracket`·`champion` 추가)
- Test: `tests/bracket.test.mjs` (새 파일), `tests/sanitize.test.mjs`

**Interfaces:**
- Produces:
  - `roundName(teamsInRound: number) => string` — 2 `'결승'`, 4 `'4강'`, 그 밖 `` `${n}강` ``.
  - `bracketView(league, room = null) => { rounds: Round[], champion: string | null }`
    - `Round = { name: string, matches: Cell[] }`, 라운드 순서대로. 토너먼트 경기(`stage === 'cup'`)가 없으면 `rounds: []`.
    - `Cell = { id, from: [string|null, string|null] | null, a: Side, b: Side, court: number | null, done: boolean }`
    - `Side = { label: string, score: number | null, win: boolean, bye: boolean, wait: boolean }`
      - 팀이 정해졌으면 `label`은 `teamLabel`. 아직이면 `wait: true`이고 `label`은 앞 경기 두 팀 이름이 다 정해졌을 때 `` `${x} ${y} 승자` ``, 아니면 `'앞 경기 승자'`.
      - `bye`: 2라운드 이상에서 팀은 있는데 그쪽 `from`이 없을 때 true.
      - `score`는 `league.results`의 끝난 결과만. 경기 중 점수는 넣지 않는다(점수가 바뀔 때마다 방을 다시 쓰지 않으려고).
      - `court`: `room.courts`에서 이 경기를 하고 있는 코트 번호.
    - 라운드의 팀 수 = `2 ** (maxRound - round + 1)`로 `roundName`에 넘긴다.
    - `champion`: 마지막 라운드 경기에 결과가 있으면 이긴 팀 이름표.
  - `boardSummary`가 `{ queue, standings, bracket: Round[], champion }`를 낸다(짝 리그는 `bracket: []`, `champion: null`). 큐가 비었고 대진에 `wait`가 낀 다음 경기가 있으면 그 경기를 `{ matchId, aLabel, bLabel, wait: true }`로 하나 넣는다.
  - `sanitizeRoom`: `bracket`(라운드 최대 8개, 라운드당 경기 최대 64개, 이름표 60자)와 `champion`(60자 또는 null), queue 항목의 `wait` boolean. `from`은 `sanitizeLeague:402`와 같은 방식으로 null 낀 객체를 배열로 되돌린다.
  - `store.publish(code, { queue, standings, ranks, progress, bracket = [], champion = null })`

- [ ] **Step 1: 실패하는 테스트 쓰기** — `tests/bracket.test.mjs` (리그·방 만들기는 `tests/host.test.mjs`의 `league()`·`room()` 도우미 방식을 따른다)
  - `roundName: 2는 결승 4는 4강 8은 8강 16은 16강`
  - `bracketView: 4팀이면 4강 결승 두 라운드이고 결승 칸은 앞 경기 두 팀 승자를 기다린다` — `rounds.map(r => r.name)`이 `['4강','결승']`, 결승 `a.wait === true`, `a.label`이 `'<1경기 a> <1경기 b> 승자'`.
  - `bracketView: 4강 하나가 끝나면 이긴 팀이 결승 칸에 들어가고 점수와 win이 붙는다`
  - `bracketView: 5팀이면 2라운드에 부전승 칸이 있다` — `knockout(['t1'..'t5'])`, 4강 라운드에서 `bye: true`인 Side가 3개, 1라운드 경기는 1개.
  - `bracketView: 경기 중인 코트 번호가 붙는다` — `room.courts[2] = { matchId }` → 그 칸 `court === 2`.
  - `bracketView: 결승 결과가 있으면 champion이 이긴 팀 이름표다`
  - `bracketView: 리그 후 결선에서 리그가 끝나기 전에는 rounds가 비어 있다`
  - `boardSummary: 남은 경기가 승자를 기다리면 다음 순서에 wait 항목 하나가 들어간다`
  - `boardSummary: bracket 이름표에 실력·성별이 없다` — `JSON.stringify(s.bracket)`에 학생 `skill`·`gender` 값 문자열이 없다(`host.test.mjs:74` 방식).
  - `tests/sanitize.test.mjs`: `sanitizeRoom: Firebase가 bracket from을 객체로 돌려줘도 배열로 지킨다`, `sanitizeRoom: bracket이 없으면 빈 배열 champion은 null`
- [ ] **Step 2: 실패 확인** — Run: `npm test` / Expected: 새 테스트 FAIL, 기존 PASS
- [ ] **Step 3: 구현** — 위 Interfaces 그대로. `publish` 두 곳과 `board.mjs:261`의 `key`에 `bracket`·`champion` 추가.
- [ ] **Step 4: 통과 확인** — Run: `npm test` / Expected: 모두 PASS
- [ ] **Step 5: 커밋** — `feat: 토너먼트 대진표 데이터를 방에 올린다`

### Task 2: 전광판 — 라운드 칸과 대진표 팝업

**Files:**
- Create: `bracket.mjs` (그리기), `bracket.css`
- Modify: `board.html` (`#cupBlock` 칸, `#bracketOpen` 버튼, `#bracket` 팝업 섹션), `board.mjs` (`drawSide`, 팝업 열기·닫기·애니메이션), `board.css` 필요한 만큼

**Interfaces:**
- Consumes: Task 1의 `room.bracket: Round[]`, `room.champion`, queue `wait`.
- Produces (Task 3도 씀):
  - `renderBracket(el: HTMLElement, rounds: Round[], champion: string | null) => void` — `el` 안을 지우고 다시 그린다. 칸마다 `data-id`, Side 줄마다 `data-side="a|b"`. 맨 끝에 "우승" 열. 선은 칸 위치를 읽어 SVG로 그리고, `el`이 크기가 바뀌면(`ResizeObserver`) 다시 그린다.
  - `newlyDone(prev: Round[], next: Round[]) => Cell | null` — 이전엔 `done`이 아니던 칸 중 지금 `done`인 첫 칸.

- [ ] **Step 1: 테스트** — `tests/bracket.test.mjs`에 `newlyDone: 새로 끝난 칸을 찾고 처음 받은 상태(prev 빈 배열)면 null` 추가. Run: `npm test` / Expected: FAIL → 구현 후 PASS.
- [ ] **Step 2: `bracket.mjs`·`bracket.css` 구현** — 시안의 `.bracket .col .slots .m .t` 구조와 값을 옮긴다. 진 쪽 `.lose`, 경기 중 `.live`(굵은 테두리 + "N코트 경기 중"), `wait`은 흐린 글씨, `bye`는 흐린 "부전승". 16팀을 넘으면 글씨 크기 변수(`--fs`)를 줄인다.
- [ ] **Step 3: 전광판 옆 칸** — `room.bracket.length > 0`이면 `#rankBlock` 대신 `#cupBlock`: 지금 라운드 = `done`이 아닌 칸이 있는 첫 라운드. 제목은 라운드 이름, 큰 숫자 "끝난 수 / 경기 수" + 칸 막대. 다 끝났으면 제목 "우승"과 `champion`. 다음 순서의 `wait` 항목은 흐린 글씨. `#bracketOpen` 버튼은 대진이 있을 때만.
- [ ] **Step 4: 팝업** — 순위판(`#ranks`)과 같은 틀(위쪽 줄어드는 선, 닫기 버튼, Esc). 버튼으로 열면 30초, 결과로 열리면 10초. 방을 받을 때마다 `newlyDone(이전 room.bracket, 새 room.bracket)`; 처음 받은 방이면 기준만 저장한다. 찾으면 머리 줄 "N코트 끝 진팀 점수 : 점수 이긴팀"과 다음 라운드 칸이 있으면 "결승 진출"/"4강 진출" 딱지(결승이면 "우승"). 이긴 Side 줄을 복제해 다음 칸(그 칸 `from`에 이 id가 든 쪽)으로 0.9초 동안 옮기는 애니메이션. `prefers-reduced-motion`이면 옮기지 않는다. 코트 번호는 끝나기 직전 방의 `court`에서 가져온다.
- [ ] **Step 5: 브라우저 확인** — `board.html?fake`와 `admin.html?fake`를 탭 두 개로 열어 6팀 토너먼트를 진행한다. 확인: 옆 칸 라운드·막대, 부전승 칸, 경기 끝날 때 팝업과 칩 이동, 새로고침 때 팝업이 안 뜸, 결승 뒤 "우승". 1코트·4코트 화면 크기 두 가지에서 스크린샷 한 번씩.
- [ ] **Step 6: 커밋** — `feat: 전광판 토너먼트 라운드와 대진표 팝업`

### Task 3: 선생님 화면 대진표

**Files:**
- Modify: `admin.mjs` (`drawToday` 진행 중 화면, `drawLeagueRank`), `admin.css`
- Modify: `admin.html` (`bracket.css` 링크)

**Interfaces:**
- Consumes: Task 1 `L.bracketView(cur, room)`, Task 2 `renderBracket`.

- [ ] **Step 1: 구현** — `bracketView(cur, room).rounds`가 비어 있지 않으면 진행 중 오늘 경기 화면의 코트 상황 아래, 그리고 순위 탭 맨 위에 `<section class="part"><div class="part-h"><h2>대진표</h2></div><div class="bracket-host"></div></section>`를 넣고, HTML을 그린 뒤 `renderBracket`을 부른다(선생님 화면은 문자열로 그리고 나서 DOM을 붙이는 방식이라 그린 직후에 호출). 눌러도 아무 일이 없다.
- [ ] **Step 2: 브라우저 확인** — Task 2의 가짜 진행 상태에서 선생님 화면 오늘 경기·순위 탭 확인, 폰 폭(390px)에서 대진표가 가로로 스크롤되는지 확인.
- [ ] **Step 3: 커밋** — `feat: 선생님 화면 대진표`

### Task 0 (추가): 토너먼트 대진 무작위

**Files:** Modify `logic.mjs:528` (`buildMatches`), Test `tests/host.test.mjs`
**Interfaces:** Produces `buildMatches(mode, teamIds, rand = Math.random)` — `cup`이면 `teamIds`를 Fisher–Yates로 섞은 뒤 `knockout`. 다른 방식은 그대로.

- [ ] 테스트 `buildMatches: 토너먼트는 rand로 팀 순서를 섞는다` — rand를 고정값 함수로 넘기면 1라운드 팀 순서가 입력과 다르고, 모든 팀이 한 번씩 들어 있다. → FAIL → 구현 → `npm test` PASS → 커밋 `feat: 토너먼트 대진을 무작위로 뽑는다`
- Task 3에 추가: 대진표 머리에 안내 문구(`cup`이면 "대진과 부전승은 무작위로 뽑았어요", 결선이면 "리그 순위로 짰어요"), `cup`이고 `results`가 비었으면 "대진 다시 뽑기" 버튼(`buildMatches`로 다시 저장). 전광판 팝업 머리에도 같은 안내 문구(Task 2).
