# 짝 바꾸기 리그 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 매치데이에 "짝 바꾸기 리그" 방식을 더한다. 2:2 복식에서 모두가 모두와 한 번씩 짝이 되고 승점은 개인에게 쌓이며 한 리그 안에 여러 반이 들어간다.

**Architecture:** 짝 리그의 순수 로직(점수 계산·순위·대진 고르기)은 새 파일 `pairs.mjs`에 둔다. `logic.mjs`의 호스트 함수(`syncResults` `planAssignments` `applyAssignment` `boardSummary`)는 `settings.mode === 'pairs'`일 때 `pairs.mjs`로 갈라진다. 승점은 저장하지 않고 경기 기록과 출석 기록에서 매번 다시 계산한다. 화면은 기존 세 페이지에 이 방식일 때만 바뀌는 부분을 더한다.

**Tech Stack:** 순수 ES 모듈, `node --test`, Firebase Realtime Database(기존 그대로). 새 의존성 없음.

**Spec:** `docs/superpowers/specs/2026-12-17-pair-rotation-league-design.md` (기존 전체 설계 `docs/superpowers/specs/2026-12-16-pe-scoreboard-design.md`)

## Global Constraints

- 개인 승점: 승 3점 무 2.5점 패 2점 미인정결석 0점. 골든 포인트 없음.
- 실력·성별은 `rooms/`(전광판·심판이 읽는 곳)에 절대 쓰지 않는다. 전광판에는 이름과 승점만.
- 화면 문구에 쉼표 금지. 예시 이름은 가짜. 학교 이름 금지.
- 화면 작업 때 frontend-design 스킬. 전광판 시안 A "흰 기록판" 톤.
- 주석은 한국어로 WHY만.
- 저장소·가져오기에서 읽는 데이터는 `logic.mjs`의 sanitize 함수를 거친다.
- 기존 팀 리그·토너먼트·그냥 점수판의 동작과 기존 테스트 70개는 그대로 통과해야 한다.
- 배포는 하지 않는다 (선생님이 시점을 정한다).

## Review Focus

1. 오늘 반에 출석한 아이가 4명 미만이면 경기가 잡히지 않고 전광판·선생님 화면이 깨지지 않는다 → Task 2 테스트.
2. 선생님이 진행 중인 짝 경기를 "경기 빼기"하면 그 짝은 다시 남은 짝으로 돌아가고 유령 기록이 남지 않는다 → Task 3 테스트.
3. 명단·팀·결과가 있는 리그에서 방식을 짝 바꾸기로 바꾸려 할 때: 결과가 있으면 막고 없으면 명단을 1반으로 옮긴다 → Task 5 확인.
4. Firebase가 `classes`·`games`를 객체로 돌려주거나 `sa: null`을 빼고 돌려줘도 모양이 맞춰진다 → Task 3 테스트.
5. 리그 도중 학생을 명단에서 빼도 순위·남은 경기·진행률 계산이 깨지지 않고 그 학생과 치른 다른 아이 점수는 남는다 → Task 1 테스트.

---

## 데이터 모양 (모든 Task 공통)

```js
// league (teachers/{uid}/leagues/{id}) — settings.mode === 'pairs'일 때
{
  ...기존 필드,               // students teams matches results는 빈 배열로 둔다
  classes: [Class],
  today: { classId: 'c1', date: '2026-12-17' } | null,   // 오늘 경기를 연 반
}
// Class
{ id: 'c1', name: '1반', students: [{ id, name, gender, skill }],
  games: [Game],
  days: { '2026-12-17': { s3: 'excused', s7: 'unexcused' } },  // 적히지 않은 아이는 출석
  helperCount: { s1: 2 }, refCount: { 'student:s1': 1 }, lastPlayed: { s1: 4 } }
// Game — 경기 하나. side의 pair는 점수가 걸린 진짜 짝 (도우미 둘이면 null)
// players는 실제로 뛰는 두 명 (미인정결석생 자리에는 도우미가 들어간다)
{ id: 'p12', date: '2026-12-17',
  a: { pair: ['s1', 's2'] | null, players: ['s1', 's2'] },
  b: { pair: ['s3', 's4'], players: ['s3', 's9'] },   // s4 미인정결석 → s9가 도우미
  sa: 21 | null, sb: 18 | null }                      // 진행 중이면 null

// room 추가 필드 (짝 리그일 때만 채운다)
ranks: [{ name: '1반', rows: [{ label: '김민준', pts: 41.5, games: 15 }] }]   // 오늘 반이 맨 앞
progress: { done: 52, total: 138 } | null
```

**점수 규칙 ("credit")**: 아이 p는 짝 q에 대해 처음 credit을 받은 경기 하나로만 점수를 받는다. 경기 g의 한쪽 side에서 p ∈ side.pair이고 g가 끝났을 때(sa sb가 숫자):
- p ∈ side.players → 그 side 결과로 3 / 2.5 / 2점
- p ∉ side.players이고 그날 `days[g.date][p] === 'unexcused'` → 0점
- p ∉ side.players이고 그날 `'excused'`(나중에 바꾼 경우) → credit 없음 (보충 대상)
p가 이미 q에 대해 credit이 있으면 그 뒤 경기는 p에게 아무것도 주지 않는다. players에만 있고 pair에 없는 아이(도우미)는 아무것도 받지 않는다.

---

### Task 1: 짝 리그 점수와 순위

**Files:**
- Create: `pairs.mjs`
- Test: `tests/pairs.test.mjs`

**Interfaces:**
- Produces:
  - `pairPoints(own: number, other: number) -> 3 | 2.5 | 2`
  - `credits(cls: Class) -> Map<studentId, Map<partnerId, { gameId: string, pts: number, played: boolean }>>` — 끝난 경기만 배열 순서대로 본다. 명단에서 빠진 아이 쪽 credit도 계산은 하되 아래 함수들이 현재 명단 기준으로 거른다.
  - `classStandings(cls: Class) -> [{ id, name, pts, games, left, rank }]` — 현재 명단만. pts는 credit 합(빠진 짝과의 credit 포함). games는 played인 credit 수. left는 현재 명단 중 credit 없는 짝 수. 정렬: pts 내림차순 → 이름. 같은 pts는 같은 rank.
  - `classProgress(cls: Class) -> { done: number, total: number }` — total은 현재 명단 n의 n(n−1)/2. done은 두 사람이 서로 credit이 있는 짝 수.

- [ ] **Step 1: 실패하는 테스트 작성** `tests/pairs.test.mjs` — 학생은 가짜 이름 8명 `s0..s7`, 헬퍼 `game(id, date, [aPair, aPlayers], [bPair, bPlayers], sa, sb)`로 경기를 만든다.
  - `pairPoints`: `(21,18)→3` `(18,21)→2` `(5,5)→2.5`
  - 이긴 짝 두 명 각 3점 진 짝 두 명 각 2점, `games` 1 `left` 6
  - 무승부 네 명 모두 2.5점
  - 미인정결석: `b: { pair: ['s2','s3'], players: ['s2','s7'] }`, `days[date].s3 = 'unexcused'` → s3는 s2에 대해 0점 credit(`played: false`), s2는 정상 점수, 도우미 s7은 아무것도 없음
  - 같은 날을 `'excused'`로 바꾸면 s3는 s2 credit 없음(`left`에 남음), s2 점수는 그대로
  - 보충: 위 상태에서 두 번째 경기 `pair ['s2','s3'] players ['s2','s3']` → s3만 새 credit, s2 pts는 늘지 않음
  - 진행 중 경기(`sa: null`)는 credit 없음
  - 동점: pts가 같은 두 아이는 같은 rank, 다음 아이는 rank를 건너뛴다(1 1 3)
  - (Review Focus 5) 명단에서 s3를 빼면 `classStandings`에 s3가 없고 s2의 pts는 그대로, s2의 `left`는 6이 아니라 현재 명단 기준, `classProgress().total`은 7명 기준 21

- [ ] **Step 2: 실행해서 실패 확인** — Run: `npm test` / Expected: FAIL(`pairs.mjs` 없음)
- [ ] **Step 3: `pairs.mjs`에 위 네 함수 구현**
- [ ] **Step 4: 통과 확인** — Run: `npm test` / Expected: 기존 70개 + 새 테스트 모두 PASS
- [ ] **Step 5: 커밋** — `git add pairs.mjs tests/pairs.test.mjs && git commit -m "feat: 짝 바꾸기 리그 개인 승점과 순위"`

### Task 2: 짝 리그 대진 고르기

**Files:**
- Modify: `pairs.mjs`
- Test: `tests/pairs.test.mjs`

**Interfaces:**
- Consumes: Task 1의 `credits`
- Produces:
  - `pickGames(cls: Class, { date: string, count: number, busy: Set<studentId> }) -> [{ a: Side, b: Side, helpers: studentId[] }]` — 빈 코트 `count`개만큼 최대한 고른다. 한 번 부를 때 같은 아이가 두 경기에 들어가지 않는다. 못 고르면 짧은 배열.
  - `pickRef(cls: Class, { date, busy: Set<studentId>, used: Set<string>, fixedRefs: studentId[] }) -> { kind: 'student', id } | null` — 고정 심판 먼저, 아니면 출석했고 뛰지 않는 아이 중 `refCount`가 가장 적은 아이.

**고르는 규칙** (구현자가 그대로 따른다):

```
status(p)  = days[date]?.[p] ?? 'present'
free(p)    = status(p) === 'present' && !busy.has(p) && 이번 호출에서 아직 안 뽑힘
needs(p,q) = p와 q가 현재 명단에 있고 credits(p)에 q가 없음
짝 {p,q} 후보 조건:
  - 두 사람 다 free 이거나 'unexcused' (unexcused는 도우미가 대신 뛴다). 'excused'가 하나라도 있으면 안 됨. 둘 다 unexcused면 안 됨
  - free인 사람 중 적어도 한 명이 상대를 needs
짝 점수 = Σ(free이고 needs인 사람의 left) − (방금 뛴 사람이 있으면 1000)
  "방금 뛴" = lastPlayed 값이 반 전체 최댓값인 아이 (기존 nextAssignments의 recent와 같은 뜻)
  보충이 필요한 아이는 left가 커서 자연히 먼저 잡힌다
1) 첫 짝 = 점수 최대 (같으면 id 사전순으로 고정)
2) 둘째 짝 = 첫 짝의 실제 선수와 겹치지 않는 후보 중 점수 최대, 같으면 상대로 만난 횟수 합이 적은 쪽
   (만난 횟수 = 끝난 경기에서 반대 side players로 만난 수)
3) 둘째 짝이 없으면 도우미 두 명이 b side(pair: null)가 된다
   도우미 두 명은 실력 합이 첫 짝 실력 합에 가장 가깝게
4) unexcused 자리마다 도우미 한 명: 그 아이와 실력 차가 가장 작은 아이
도우미 후보 = free인 아이 중 이번 경기에 안 들어간 아이. 같은 조건이면
  left가 0인 아이 → left가 적은 아이 → helperCount가 적은 아이 → 방금 안 뛴 아이 → id 순
실제 선수 4명을 못 채우면 그 경기는 고르지 않는다
```

- [ ] **Step 1: 실패하는 테스트 작성** — 경기를 끝까지 돌리는 헬퍼 `runLeague(cls, { courts, date, result })`: `pickGames`로 고르고 Game으로 넣고 `result`로 점수를 채우기를 고를 게 없을 때까지 반복(안전장치 2000바퀴).
  - 8명 2코트: 끝나면 모든 아이 `left` 0, `classProgress` done === total === 28, 어떤 아이도 같은 짝 credit이 두 번 생기지 않음(credits 크기 7)
  - 7명·10명·5명도 끝까지 간다 (4의 배수가 아니어도 도우미로 끝난다)
  - 한 번의 `pickGames(count: 3)` 결과에서 실제 선수 12명이 모두 다르다
  - excused인 아이는 그날 어떤 경기의 players에도 pair에도 없다
  - unexcused인 아이 s3(실력 5): 그날 s3가 든 경기에서 s3 자리 도우미는 실력 5인 아이(명단에 실력 5가 있게 만든다)
  - unexcused 아이가 있던 날 뒤 남은 날을 다 돌리면 짝이었던 아이들의 credit은 모두 `played: true` (결석생 때문에 손해 보는 아이가 없다)
  - 첫날 excused였던 아이가 둘째 날 출석하면 그날 첫 `pickGames` 결과에 그 아이가 들어간다
  - (Review Focus 1) 출석이 3명이면 `pickGames` → `[]`
  - `pickRef`: busy인 아이와 excused인 아이는 고르지 않는다, 고정 심판이 먼저

- [ ] **Step 2: 실패 확인** — Run: `npm test` / Expected: FAIL
- [ ] **Step 3: `pairs.mjs`에 `pickGames` `pickRef` 구현**
- [ ] **Step 4: 통과 확인** — Run: `npm test` / Expected: PASS
- [ ] **Step 5: 커밋** — `feat: 짝 바꾸기 리그 대진 고르기와 같은 실력 도우미`

### Task 3: 호스트 흐름과 데이터 검사에 짝 리그 연결

**Files:**
- Modify: `logic.mjs` (`MODES` `sanitizeLeague` `sanitizeRoom` `syncResults` `planAssignments` `applyAssignment` `boardSummary`)
- Test: `tests/host.test.mjs` `tests/sanitize.test.mjs`

**Interfaces:**
- Consumes: Task 1·2의 모든 함수
- Produces (기존 시그니처 유지, 짝 리그일 때 동작):
  - `MODES`에 `'pairs'` 추가
  - `sanitizeLeague(raw)` → `classes` `today` 포함. 학생 검사는 기존과 같다. Game은 side마다 `pair`(현재 반 id 두 개 또는 null) `players`(id 두 개), `sa`/`sb`는 `score()` 또는 null(없으면 null). 반 최대 12개 반당 학생 60명
  - `sanitizeRoom(raw)` → `ranks` (반 최대 12 행 최대 60, `pts`는 0~999 사이 0.5 단위 숫자 아니면 0, label 60자) `progress` (`{done,total}` 정수 또는 null)
  - `planAssignments(league, room)` → 짝 리그면 `[{ court, matchId, ref, game, labels: { a, b, ref } }]`. `matchId`는 `'p' + (리그 전체 games 중 가장 큰 번호 + 순번)`. label은 players 이름을 `·`로 잇고 도우미 이름 뒤에 ` 도우미`를 붙인다(예: `서연·하준 도우미`)
  - `applyAssignment(league, a)` → 짝 리그면 오늘 반 games에 `{ id: matchId, date: league.today.date, ...game, sa: null, sb: null }`를 넣고 helperCount refCount courtRefs를 올린다
  - `syncResults(league, room, now)` → 짝 리그면 결과를 해당 Game의 sa sb에 쓰고 그 경기 players의 lastPlayed를 올린다. 결과가 없고 room의 어느 코트에도 없는 Game(`sa === null`)은 지운다
  - `boardSummary(league, room)` → 짝 리그면 `{ queue, standings: [], ranks, progress }`. queue는 지금 뛰는 아이를 busy로 두고 `pickGames(count: 3)`로 미리 본 다음 순서. ranks는 모든 반 `classStandings`를 오늘 반 먼저

- [ ] **Step 1: 실패하는 테스트 작성**
  - `sanitizeLeague`: Firebase 모양(`classes`가 `{0: {...}}` 객체, `games` 안에 `sa` 없음)을 넣으면 배열과 `sa: null`로 나온다 (Review Focus 4). 명단에 없는 id가 든 pair는 null이 된다
  - `sanitizeRoom`: `ranks`의 `pts: 41.5` 유지 `pts: 41.3` → 0 `pts: 'x'` → 0
  - 짝 리그 한 바퀴: `planAssignments` → `applyAssignment` → 방에 결과 → `syncResults` → `classStandings`에 점수가 들어간다
  - (Review Focus 2) Game이 들어간 뒤 그 코트를 비우고(결과 없음) `syncResults`를 부르면 그 Game이 지워지고 다음 `planAssignments`에서 같은 짝이 다시 나올 수 있다
  - `planAssignments` label·`boardSummary` 결과를 `JSON.stringify` 해도 학생 `skill`·`gender` 값이나 키가 없다
  - 기존 모드 테스트는 그대로 통과

- [ ] **Step 2: 실패 확인** — Run: `npm test` / Expected: FAIL
- [ ] **Step 3: 구현** — 짝 리그 분기는 각 함수 맨 위에서 `if (league.settings.mode === 'pairs') return pairsXxx(...)`처럼 갈라서 기존 코드를 건드리지 않는다. 분기 본문은 `pairs.mjs`에 둔다
- [ ] **Step 4: 통과 확인** — Run: `npm test` / Expected: PASS
- [ ] **Step 5: 커밋** — `feat: 짝 바꾸기 리그를 전광판 호스트 흐름에 연결`

### Task 4: 저장소와 전광판

**Files:**
- Modify: `store-fake.mjs` `store-firebase.mjs` (`publish`), `board.mjs` `board.html` `board.css`
- Test: `tests/store-fake.test.mjs`

**Interfaces:**
- Consumes: Task 3의 room `ranks` `progress`, `boardSummary` 결과
- Produces: `store.publish(code, { queue, standings, ranks, progress })` — 두 저장소 모두. `board.mjs` `host()`의 비교·publish에 `ranks` `progress`를 넣는다

- [ ] **Step 1: 실패하는 테스트** — `store-fake`: `publish`로 `ranks` `progress`를 넣으면 `watchRoom`으로 그대로 읽힌다
- [ ] **Step 2: 실패 확인** — Run: `npm test` / Expected: FAIL
- [ ] **Step 3: 두 저장소 `publish` 고치기**
- [ ] **Step 4: 통과 확인** — Run: `npm test` / Expected: PASS
- [ ] **Step 5: frontend-design 스킬을 부르고 전광판 화면 구현**
  - 짝 리그일 때(`room.ranks.length > 0`) 옆 칸의 순위 블록 대신 진행 블록: `52 / 138 경기` 와 얇은 막대
  - "순위" 버튼(기존 `전체 화면` 버튼 옆): 누르면 화면 가득 순위판. 위쪽에 반 탭(첫 탭이 오늘 반) 표에는 순위 이름 승점 치른 경기. 승점은 `41.5`처럼 소수 한 자리는 있을 때만. 다시 누르거나 30초 지나면 닫힌다. 떠 있는 동안 코트 점수는 계속 바뀐다
  - 행이 많으면 두 단으로 나눠 프로젝터에서 한 화면에 다 들어가게 한다 (스크롤 없음)
  - 코트 카드의 팀 이름 자리에 짝 label이 그대로 나온다. ` 도우미`는 작은 회색 글씨로
- [ ] **Step 6: 확인** — `?fake`로 선생님 화면에서 짝 리그를 만들 수 있게 되는 Task 5 전이므로 테스트용 리그를 fake 저장소에 직접 넣어 `board.html?code=…&fake`로 연다. 확인: 진행 블록, 순위 팝업 열고 닫기, 반 탭 바꾸기, 30초 자동 닫힘, 1920×1080에서 잘리지 않음
- [ ] **Step 7: 커밋** — `feat: 전광판 짝 리그 진행률과 반별 순위 팝업`

### Task 5: 선생님 화면

**Files:**
- Modify: `admin.mjs` `admin.css`

**Interfaces:**
- Consumes: Task 1의 `classStandings` `classProgress`, Task 3의 데이터 모양
- Produces: 화면만 (다른 Task가 쓰지 않는다)

- [ ] **Step 1: frontend-design 스킬을 부르고 구현**
  - `MODE_NAME`에 `pairs: '짝 바꾸기 리그'`, 설명 `모두가 모두와 한 번씩 짝이 돼요. 승점은 개인에게 쌓여요`
  - 방식을 짝 바꾸기로 바꿀 때: 결과가 있으면 기존처럼 막는다. 없으면 `classes`가 비었을 때 지금 명단을 `1반`으로 옮기고 팀·대진을 비운다 (Review Focus 3)
  - 짝 리그의 탭: `반과 명단` · `경기 설정` · `오늘 경기` · `순위`. 팀 탭은 없다
  - 반과 명단: 위에 반 탭(1반 2반 … `+ 반 추가`), 반 이름 고치기, 경기가 없는 반만 지우기. 아래는 기존 명단 화면을 그 반 기준으로 재사용 (`drawRoster`를 학생 배열과 저장 함수를 받게 바꾼다)
  - 경기 설정: 기존 화면에서 "심판은 누가"는 `쉬는 학생 한 명이`로 고정하고 숨긴다. 시간과 목표 점수 설명에 "시간이 끝나 비기면 둘 다 2.5점" 한 줄
  - 오늘 경기(닫힘): 오늘 반 고르기 → 그 반 출석 체크(아이 칸을 누를 때마다 출석 → 인정결석 → 미인정결석 순서로 바뀜, 오늘 날짜 `days`에 저장) → `오늘 경기 시작`. 시작하면 `today: { classId, date }` 저장. 출석이 4명 미만이면 시작 버튼을 막고 이유를 보여 준다
  - 오늘 경기(진행 중): 기존 코트 상황 + 출석 칸을 그대로 고칠 수 있다(조퇴는 인정결석으로 바꾸면 다음 배정부터 빠진다)
  - 순위: 반 탭, 표(순위 이름 승점 치른 경기 남은 경기), 진행률. 아래에 "출석 기록"으로 날짜별 결석생을 보여 주고 인정·미인정을 바꿀 수 있다 (승점이 바로 다시 계산된다)
  - 리그 목록 카드의 방식 칩에 `짝 바꾸기 리그`
- [ ] **Step 2: 확인** — `npm test` PASS. `admin.html?fake`로 새 리그 → 짝 바꾸기 → 1반 8명 2반 6명 → 1반 출석(1명 인정결석 1명 미인정결석) → 오늘 경기 시작 → `board.html?code=…&fake`와 `ref.html?fake`로 점수 넣기 → 결과가 순위 탭과 전광판 팝업에 반영 → 인정결석을 미인정으로 바꾸면 점수가 바뀜. 모바일 폭(390px)에서도 탭과 출석 칸이 깨지지 않음
- [ ] **Step 3: 커밋** — `feat: 선생님 화면 짝 바꾸기 리그 반 출석 순위`

### Task 6: 마무리 확인

- [ ] **Step 1:** `npm test` 전체 PASS 확인
- [ ] **Step 2:** feedback-office 에이전트에 선생님 눈으로 세 화면 검사를 맡기고 결과를 사용자에게 보여 준다 (고치는 것은 사용자가 고른 것만)
- [ ] **Step 3:** `CLAUDE.md` 구조 줄에 `pairs.mjs: 짝 바꾸기 리그 점수·순위·대진` 추가 후 커밋 `docs: 짝 바꾸기 리그 구조 메모`
