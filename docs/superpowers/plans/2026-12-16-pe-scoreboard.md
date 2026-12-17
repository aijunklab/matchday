# 체육 수업 전광판 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 학생 심판이 태블릿으로 올린 점수가 프로젝터 전광판에 뜨고, 다음 경기와 심판이 자동 배정되며, 선생님은 구글 로그인으로 노트북·폰에서 리그를 관리하는 웹 도구를 만든다.

**Architecture:**
- 빌드 없는 정적 페이지(ES 모듈). GitHub Pages에 올린다.
- `logic.mjs`: DOM과 서버가 없는 순수 로직(팀 짜기, 대진, 배정, 순위, 데이터 검사). `node --test`로 검사한다.
- `store.mjs`: 저장소 인터페이스. 구현은 두 개다.
  - `store-fake.mjs`: 같은 브라우저 탭끼리 BroadcastChannel과 localStorage로 주고받는다. Firebase 없이 화면 개발과 시연에 쓴다.
  - `store-firebase.mjs`: Firebase Realtime Database와 구글 로그인.
  - 주소에 `?fake`가 있으면 가짜 저장소를 쓴다.
- 화면 3개는 각각 HTML 하나다.
  - `admin.html`: 선생님. 로그인 필요.
  - `board.html`: 전광판. 선생님 계정으로 로그인한 기기에서 연다. **다음 경기·심판 배정과 결과를 리그로 옮기는 일은 전광판이 맡는다(호스트).**
  - `ref.html`: 심판. 로그인 없이 방 코드로 들어온다.
  - `index.html`: 세 화면으로 가는 첫 화면.

**Tech Stack:**
- 순수 HTML/CSS/JS(ES 모듈).
- Firebase JS SDK v11 모듈 CDN(`https://www.gstatic.com/firebasejs/11.x.x/…`): app, auth(Google), database.
- 글꼴: Bahnschrift(숫자, 윈도 기본, 없으면 'Segoe UI'), Pretendard(글자, 파일로 내장).
- 테스트: `node --test`(Node 24).

**Spec:** `docs/superpowers/specs/2026-12-16-pe-scoreboard-design.md` / 시안: `.superpowers/brainstorm/90-1797406060/content/board-style.html`(A), `referee-v2.html`

## Global Constraints

- **디자인:** 전광판은 시안 A "흰 기록판" 톤이고, 관리자와 심판 화면도 같은 톤이다.
  - 미니멀하되 성의 있게 만든다. 완성도는 숫자 대비, 정렬, 여백, 상태 변화 움직임으로 낸다.
  - 심판 화면은 설명 없이 쓸 수 있어야 한다.
  - AI 티 장식은 금지한다(그라데이션, 카드 나열, 이모지, 의미 없는 라벨).
  - 화면을 만드는 Task는 시작할 때 frontend-design 스킬을 부른다. 실제 크기로 캡처해 점검한다.
- **색:** 청 `#1f5fd6`, 홍 `#d63a3a`, 글자 `#111`, 보조 글자 `#888`, 선 `#e3e3e3`, 바탕 `#fff`.
- **이긴 쪽과 진 쪽:** 이긴 쪽(앞선 쪽) 점수는 `#111`, 진 쪽은 `#b5b5b5`로 쓴다.
- **실력과 성별은 `rooms/`에 절대 쓰지 않는다.** 전광판과 심판 화면 어디에도 나오면 안 된다.
- **문구:** 화면 문구에 쉼표를 쓰지 않는다. 예시와 시연 이름은 가짜로 쓰고, 학교 이름은 어디에도 넣지 않는다.
- **코트:** 1~6개.
- **실력:** 1~5. 성별은 `'m' | 'f'`.
- **경기 설정:** `{ target: number|null, minutes: number|null, buttons: [1] | [1,2] | [1,2,3] }`
- **경기 끝:** 심판만 누른다. target이나 minutes에 닿으면 "경기 끝" 버튼을 강조할 뿐 자동으로 끝내지 않는다.
- **방 코드:** 숫자 6자리다. ruling: 스펙의 "4자리"는 내 기본값이었고, 이름이 오가는 방이라 추측을 어렵게 6자리로 올린다.

## Review Focus

1. **전광판 기기 두 대:** 전광판 탭이 두 개 열려도(노트북과 폰) 같은 코트에 경기가 두 번 배정되면 안 된다. 배정은 트랜잭션으로 하고, 호스트는 한 기기만 맡는다.
2. **심판 끊김:** 심판 태블릿이 와이파이를 잃은 동안 누른 점수가 재연결 후에 사라지면 안 된다. 기대 동작은 끊김 표시를 보여 주고, 다시 붙으면 서버 값에 맞추는 것이다.
3. **아이 수가 애매할 때:** 팀 수보다 학생이 적거나, 남녀 한쪽이 0명이거나, 팀 인원이 안 나눠떨어지는 명단에서도 팀 짜기가 멈추지 않아야 한다. 남는 아이는 고르게 퍼뜨린다.
4. **방에 들어오는 데이터:** 방은 코드만 알면 누구나 쓸 수 있어서 이상한 값이 들어올 수 있다. 점수 음수, 999 초과, 문자열 같은 값이 화면을 깨면 안 된다. 읽을 때 검사한다.
5. **결과 옮기기 실패:** 경기가 끝났는데 리그 반영 전에 방이 지워지면 결과가 날아간다. 옮기기가 끝나기 전에는 방을 지우지 않는다.

---

### Task 1: 뼈대와 팀 짜기 로직

**Files:**
- Create: `package.json`(`{"type":"module","scripts":{"test":"node --test \"tests/*.test.mjs\""}}`), `logic.mjs`, `tests/teams.test.mjs`, `CLAUDE.md`(프로젝트 안내, 아래 구조 요약)

**Interfaces:**
- Produces:
  - `makeTeams(students, { count?: number, size?: number, mode: 'random'|'balanced', mixGender: boolean }, rng = Math.random) -> Team[]`
  - `students`: `{ id, name, gender: 'm'|'f', skill: 1..5 }[]`
  - `Team`: `{ id: string, members: string[] /* student id */ }`
  - `teamStrength(team, studentsById) -> number`: 실력 합.
  - `teamLabel(team, studentsById) -> string`: `"김민준 · 이서연"`.

- [ ] **Step 1: 실패하는 테스트 작성** `tests/teams.test.mjs`
  - `random: 모든 학생이 정확히 한 번씩 들어간다`
  - `size 2로 7명이면 4팀이고 한 팀만 1명 차이`: 팀 크기는 2,2,2,1이다.
  - `balanced: 실력 [5,5,4,4,3,3,2,2,1,1] 4팀이면 팀 합 최대-최소 ≤ 2`
  - `mixGender: 남 4 여 4 를 4팀으로 나누면 팀마다 남1 여1`
  - `mixGender + balanced: 성비가 고르고 팀 합 차이 ≤ 3`
  - `여학생 0명이어도 mixGender가 멈추지 않는다`
  - `count가 학생 수보다 크면 빈 팀 없이 학생 수만큼만 만든다`
  - `rng를 고정하면 같은 결과`
- [ ] **Step 2: 실행해서 실패 확인** — Run: `npm test` / Expected: FAIL(`makeTeams` 없음)
- [ ] **Step 3: `makeTeams` 구현** — balanced는 실력 내림차순(같은 실력은 rng로 섞기) 뒤 지그재그(0,1,…,n-1,n-1,…,0)로 나눈다. mixGender는 성별별로 같은 방식으로 나누는데, 두 번째 성별은 팀 순서를 뒤집어 시작해 합을 맞춘다. random은 Fisher–Yates로 섞은 뒤 같은 배분을 쓴다.
- [ ] **Step 4: 실행해서 통과 확인** — Run: `npm test` / Expected: PASS
- [ ] **Step 5: 커밋** — `git add -A && git commit -m "feat: 팀 짜기(랜덤·실력 고르게·남녀 섞기)"`

### Task 2: 대진과 순위 로직

**Files:**
- Modify: `logic.mjs`
- Create: `tests/schedule.test.mjs`

**Interfaces:**
- Consumes: `Team`(Task 1)
- Produces:
  - `roundRobin(teamIds: string[]) -> Match[]`: 서클 방식이다. 라운드 순서대로 나오고, 홀수면 쉬는 팀을 둔다.
  - `Match`: `{ id, a: teamId|null, b: teamId|null, round: number, stage: 'league'|'cup', from?: [matchId, matchId] }`
  - `knockout(seeds: string[]) -> Match[]`: 단판 승부다. 2의 거듭제곱에 못 미치면 상위 시드부터 부전승이다. 다음 라운드 경기는 `a`/`b`가 null이고 `from`으로 앞 경기를 가리킨다.
  - `standings(teamIds, results: Result[]) -> Row[]`
    - `Result`: `{ matchId, a, b, sa, sb }`
    - `Row`: `{ team, played, win, draw, loss, diff, rank }`
    - 정렬은 승수, 득실차, 맞대결 순이다.
  - `advanceKnockout(matches, results) -> Match[]`: 끝난 경기의 승자를 다음 경기 a/b에 채운다. 비기면 채우지 않는다. 비긴 경기는 심판이 점수를 고쳐야 한다.

- [ ] **Step 1: 실패하는 테스트**
  - `roundRobin 4팀 = 6경기 모든 쌍 한 번`
  - `roundRobin 5팀 = 10경기 같은 라운드에 같은 팀 두 번 없음`
  - `knockout 8팀 = 7경기 결승 1개`
  - `knockout 6팀 = 상위 2시드 부전승 첫 라운드 2경기`
  - `standings: 승수 같으면 득실차`
  - `standings: 승수·득실차 같으면 맞대결 승자 위`
  - `advanceKnockout: 1라운드 결과가 다음 경기에 채워진다`
- [ ] **Step 2: 실패 확인** — Run: `npm test` / Expected: FAIL
- [ ] **Step 3: 구현** — 위 Interfaces 그대로 만든다.
- [ ] **Step 4: 통과 확인** — Run: `npm test` / Expected: PASS
- [ ] **Step 5: 커밋** — `feat: 리그전·토너먼트 대진과 순위`

### Task 3: 코트 배정과 심판 배정 로직

**Files:**
- Modify: `logic.mjs`
- Create: `tests/assign.test.mjs`

**Interfaces:**
- Consumes: `Match`, `Team`
- Produces:
  - `nextAssignments(state) -> Assignment[]`: 빈 코트마다 다음 경기와 심판을 고른다. 순수 함수다.
  - `state`: `{ courts: number, live: { [court]: matchId|null }, matches: Match[], done: Set<matchId>, lastPlayed: { [teamId]: number /* 끝난 순서 */ }, refCount: { [refKey]: number }, fixedRefs: string[] /* student id */, refUnit: 'team'|'student', teams: Team[] }`
  - `Assignment`: `{ court, matchId, ref: { kind: 'team'|'student', id } | null }`
  - 규칙:
    - 아직 안 끝났고, 코트에 없고, a·b가 모두 정해졌고, 두 팀이 지금 다른 코트에서 뛰지 않는 경기만 고른다. 그중 Match 순서가 가장 앞선 것을 고른다.
    - 방금 끝난 팀(`lastPlayed` 최댓값)이 들어간 경기는 다른 후보가 있으면 뒤로 미룬다.
    - 심판은 고정 심판 중 지금 심판을 안 보는 사람이 먼저다. 없으면 쉬는 팀(refUnit 'team')이나 쉬는 팀의 학생('student') 중 `refCount`가 가장 적은 쪽이다. 동률이면 앞 순서로 정한다.
    - 쉬는 쪽이 없으면 `ref: null`(전광판에 "심판 자유")이다.

- [ ] **Step 1: 실패하는 테스트**
  - `빈 코트 2개면 겹치지 않는 경기 2개를 배정`
  - `같은 팀이 두 코트에 동시에 들어가지 않는다`
  - `방금 끝난 팀은 다른 후보가 있으면 쉰다`
  - `심판은 쉬는 팀 중 심판 횟수가 적은 팀`
  - `고정 심판이 있으면 우선`
  - `쉬는 팀이 없으면 ref null`
  - `a나 b가 비어 있는 토너먼트 경기는 배정하지 않는다`
- [ ] **Step 2: 실패 확인** — Run: `npm test` / Expected: FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — Run: `npm test` / Expected: PASS
- [ ] **Step 5: 커밋** — `feat: 빈 코트 자동 경기 배정과 심판 순환`

### Task 4: 방 데이터 검사

**Files:**
- Modify: `logic.mjs`
- Create: `tests/sanitize.test.mjs`

**Interfaces:**
- Produces:
  - `sanitizeRoom(raw) -> Room`: 방에서 읽은 값을 검사한다(신뢰 경계).
    - 점수는 0~999의 정수만 받는다. 아니면 0이다.
    - 이름은 문자열을 20자에서 자른다.
    - 코트 번호는 1~6이다.
    - 모르는 키는 버린다.
  - `Room`: `{ owner, createdAt, settings, courts: { [1..6]: { matchId, a: { label, sa }, b: { label, sb }, ref: string|null, startedAt, lastTap: { side, delta, at }|null, ended: boolean }|null }, queue: { matchId, aLabel, bLabel }[], standings: { label, win, loss, diff }[], results: { [matchId]: { sa, sb, endedAt, synced: boolean } } }`
  - `sanitizeLeague(raw) -> League`: 리그 데이터 검사다. 실력은 1~5, 성별은 'm'|'f'만 받는다.

- [ ] **Step 1: 실패하는 테스트**
  - `음수·소수·문자열 점수는 0`
  - `1000점은 0`
  - `코트 7은 버린다`
  - `이름 30자는 20자로`
  - `rooms에 skill 키가 와도 결과에 없다`
- [ ] **Step 2: 실패 확인** — Run: `npm test` / Expected: FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — Run: `npm test` / Expected: PASS
- [ ] **Step 5: 커밋** — `feat: 방·리그 데이터 검사`

### Task 5: 저장소 인터페이스와 가짜 저장소

**Files:**
- Create: `store.mjs`, `store-fake.mjs`, `tests/store-fake.test.mjs`

**Interfaces:**
- Produces(두 구현 공통, `store.mjs`의 `openStore()`가 `?fake` 여부로 고른다):
  - `signIn() / signOut() / onUser(cb) -> unsubscribe`: `cb({ uid, name } | null)`
  - `listLeagues(uid) -> League[]` / `saveLeague(uid, league)` / `deleteLeague(uid, leagueId)`
  - `createRoom(uid, roomInit) -> code: string`: 숫자 6자리다. 이미 있으면 다시 뽑는다.
  - `watchRoom(code, cb) -> unsubscribe`: `cb(Room|null)`. 값은 sanitizeRoom을 거쳐서 넘긴다.
  - `tap(code, court, side: 'a'|'b', delta: 1|2|3|-1)`: 트랜잭션으로 점수를 더한다. 0 밑으로는 내려가지 않는다.
  - `endMatch(code, court)` / `assign(code, assignment, labels) -> boolean`: 트랜잭션이다. 코트가 이미 차 있으면 false다.
  - `markSynced(code, matchId)` / `closeRoom(code)`
  - `onConnection(cb)`: `cb(true|false)`
- 가짜 저장소는 localStorage 키 `pesb:*`에 저장하고, BroadcastChannel `pesb`로 다른 탭에 알린다. 로그인은 `{ uid: 'demo', name: '시연' }`이다.

- [ ] **Step 1: 실패하는 테스트**(node에는 localStorage가 없으므로 테스트용 메모리 백엔드를 주입한다. `createFakeStore({ storage, channel })`)
  - `tap +1 두 번이면 2`
  - `tap -1은 0 밑으로 안 내려간다`
  - `같은 코트에 assign 두 번이면 두 번째는 false`
  - `watchRoom 콜백이 tap 뒤에 새 값을 받는다`
- [ ] **Step 2: 실패 확인** — Run: `npm test` / Expected: FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — Run: `npm test` / Expected: PASS
- [ ] **Step 5: 커밋** — `feat: 저장소 인터페이스와 탭 간 가짜 저장소`

### Task 6: 심판 화면

**Files:**
- Create: `ref.html`, `ref.mjs`, `style.css`(공통 변수와 글꼴), `fonts/`(Pretendard)

**Interfaces:**
- Consumes: `openStore`, `watchRoom`, `tap`, `endMatch`, `onConnection`
- 흐름:
  1. 코드 6자리를 입력한다. 큰 숫자 키패드를 쓴다.
  2. 코트를 고른다. 지금 코트별 경기와 배정된 심판 이름을 보여 준다.
  3. 점수 화면이 뜬다. 시안 `referee-v2.html`이다.
     - 반쪽 누르면 +1이다. +2·+3이 켜져 있으면 반쪽 안에 작은 +2·+3 버튼이 생긴다.
     - −1을 누를 때 +1이 같이 올라가면 안 된다. stopPropagation과 버튼 영역을 따로 잡아 막는다.
     - 누를 때마다 숫자가 살짝 튀는 움직임과 짧은 진동(`navigator.vibrate(15)`)을 준다.
     - 맨 아래에 "마지막: 청 +1 · 3초 전"이 뜬다.
     - target이나 minutes에 닿으면 "경기 끝" 버튼을 강조한다. 색과 크기로 키운다.
     - "경기 끝"은 한 번 더 확인한다. 같은 버튼을 2초 안에 다시 누르면 확정이다(모달 없음).
     - 끊기면 위쪽 띠에 "연결 끊김 · 누른 점수는 다시 연결되면 올라가요"가 뜬다.
  4. 경기가 끝나면 그 코트의 다음 경기를 기다린다. 새 경기가 배정되면 자동으로 넘어간다.
- 화면을 세로로 들어도 반쪽이 위아래로 나뉘어 쓸 수 있다.

- [ ] **Step 1:** frontend-design 스킬을 부르고 시안 `referee-v2.html`에서 시작한다.
- [ ] **Step 2: 구현** — `?fake`로 연다.
- [ ] **Step 3: 확인**
  - 탭 2개(`board.html?fake`가 아직 없으면 `ref.html?fake` 두 개와 콘솔에서 `createRoom`)로 한쪽 점수가 다른 쪽에 뜨는지 본다.
  - 태블릿 크기(1024×768, 768×1024)로 캡처해 점검한다.
  - −1을 눌러도 +1이 안 오르는지 확인한다.
- [ ] **Step 4: 커밋** — `feat: 심판 화면`

### Task 7: 전광판과 호스트

**Files:**
- Create: `board.html`, `board.mjs`

**Interfaces:**
- Consumes: `watchRoom`, `assign`, `nextAssignments`, `standings`, `advanceKnockout`, `saveLeague`, `markSynced`
- 화면(시안 A):
  - 코트 칸 배치는 1~2코트 가로, 3~4코트 2×2, 5~6코트 3×2다.
  - 오른쪽 칸에 리그 이름, 방 코드(심판이 보고 들어오도록 크게), 순위, 다음 순서, 심판 배정을 둔다.
  - 점수가 바뀌면 숫자를 짧게 넘기고, 경기가 끝나면 그 칸에 "끝"을 띄운 뒤 다음 경기로 바꾼다.
  - 남은 시간이 있으면 코트 칸에 남은 시간을 보여 준다.
- 호스트 일(로그인한 선생님 기기에서만, 1초마다):
  1. 끝난 경기 결과를 리그에 넣고 `saveLeague`한 뒤 `markSynced`한다. 토너먼트면 `advanceKnockout`을 부른다.
  2. `nextAssignments`로 빈 코트를 채운다. `assign`이 false면 넘어간다.
  3. 순위와 대기 순서를 방에 쓴다.
- 전광판 탭이 둘이면 둘 다 호스트로 돌아도 트랜잭션 덕에 겹치지 않아야 한다(Review Focus 1).

- [ ] **Step 1:** frontend-design 스킬을 부르고 시안 `board-style.html` A에서 시작한다.
- [ ] **Step 2: 구현**
- [ ] **Step 3: 확인**
  - `board.html?fake`와 `ref.html?fake` 탭 두세 개로 한 차시를 끝까지 돌린다. 경기가 끝나면 다음 경기와 심판이 자동으로 바뀌고, 순위가 쌓여야 한다.
  - 1280×720과 1920×1080 크기로 코트 2, 4, 6개를 캡처해 점검한다.
  - 전광판 탭을 두 개 열어도 같은 코트에 두 번 배정되지 않는지 확인한다.
- [ ] **Step 4: 커밋** — `feat: 전광판과 자동 배정 호스트`

### Task 8: 관리자 화면

**Files:**
- Create: `admin.html`, `admin.mjs`, `index.html`

**Interfaces:**
- Consumes: `signIn`, `listLeagues`, `saveLeague`, `makeTeams`, `roundRobin`, `knockout`, `standings`, `createRoom`, `watchRoom`, `tap`, `closeRoom`
- 화면(같은 톤, 폰 너비 360px에서도 쓸 수 있게 한 열로 접힌다):
  1. **리그 목록:** 새 리그, 이어 하기, 지우기.
  2. **명단:** 이름, 성별, 실력 1~5를 한 줄씩 넣는다. 붙여넣기로 여러 줄 넣기도 된다.
  3. **팀 짜기:** 팀 수나 인원, 랜덤/실력 고르게, 남녀 섞기를 정한다.
     - 결과에서 학생을 누르고 다른 팀을 누르면 옮겨진다. 팀별 실력 합을 보여 준다(선생님 화면에만).
  4. **경기 설정:** 목표 점수, 시간, 점수 버튼, 코트 수, 방식(리그전/토너먼트/리그 후 결선/그냥 점수판), 심판 단위(팀/학생), 고정 심판을 정한다.
  5. **오늘 경기:** "오늘 경기 시작"을 누르면 방 코드와 전광판 열기 버튼이 나온다.
     - 상황판에는 코트별 연결, 심판, 마지막 입력 시각, 점수 고치기, 경기 다시 하기와 건너뛰기가 있다.
     - "오늘 경기 끝"은 옮기지 않은 결과가 있으면 막고 이유를 보여 준다.
     - 그냥 점수판 방식은 자동 배정이 없다. 상황판에서 코트마다 두 팀을 골라 넣는다.
  6. 로그인할 때 7일 지난 내 방을 정리한다. 옮겨진 것만 지운다.
- `index.html`: 도구 이름, 선생님 / 전광판 / 심판으로 가는 세 버튼.

- [ ] **Step 1:** frontend-design 스킬을 부른다.
- [ ] **Step 2: 구현**
- [ ] **Step 3: 확인**
  - `?fake`로 명단 넣기부터 팀 짜기, 리그 만들기, 오늘 경기 시작, 전광판·심판 탭으로 경기, 오늘 경기 끝까지 한 번에 돌린다.
  - 360×740(폰)과 1280×800(노트북)으로 캡처해 점검한다.
  - 전광판과 심판 화면 어디에도 실력과 성별이 안 보이는지 확인한다(DOM 검색).
- [ ] **Step 4: 커밋** — `feat: 관리자 화면`

### Task 9: Firebase 연결 (사용자 단계 포함)

**Files:**
- Create: `store-firebase.mjs`, `firebase-config.mjs`, `database.rules.json`, `docs/firebase-setup.md`

**Interfaces:**
- Consumes: Task 5 인터페이스 그대로 구현한다.
- 저장 구조:
  - `teachers/{uid}/leagues/{leagueId}`
  - `rooms/{code}`
  - `rooms/{code}/owner`
- `database.rules.json`:
  - `teachers/$uid`: `auth.uid === $uid`일 때만 읽고 쓴다.
  - `rooms`: 목록 읽기 금지(`.read` 없음).
  - `rooms/$code`: 누구나 읽는다.
    - 새로 만들 때는 `auth != null`이고 `owner === auth.uid`여야 한다.
    - `owner`, `settings`, `queue`, `standings`, `courts/$c/matchId|a/label|b/label|ref`, `results/*/synced`는 owner만 쓴다.
  - `rooms/$code/courts/$c/a/sa`, `b/sb`, `lastTap`, `ended`, `results/$m/{sa,sb,endedAt}`: 누구나 쓰되 검사한다. 점수는 0~999 숫자, ended는 불리언이다.
- 연결 끊김: `.info/connected`를 보고, 트랜잭션은 SDK가 재연결 뒤에 다시 보낸다.

- [ ] **Step 1: `docs/firebase-setup.md` 작성** — 선생님이 따라 할 순서를 적는다.
  1. Firebase 콘솔에서 프로젝트를 만든다.
  2. Realtime Database를 만든다(아시아 지역).
  3. Authentication에서 Google을 켠다.
  4. 승인된 도메인에 `aijunklab.github.io`를 추가한다.
  5. 웹 앱을 등록하고 설정 값을 복사한다.
  6. 규칙 탭에 `database.rules.json`을 붙여 넣는다.
- [ ] **Step 2: 사용자에게 설정 요청 — 여기서 멈추고 사용자가 설정 값을 줄 때까지 기다린다.** 계정 생성은 대신하지 않는다.
- [ ] **Step 3: `store-firebase.mjs` 구현** — Task 5 테스트와 같은 시나리오를 브라우저 콘솔 점검 스크립트로 돌린다.
- [ ] **Step 4: 실제 기기 확인** — 노트북(전광판), 폰(관리자와 심판)으로 한 경기를 돌린다. 폰 와이파이를 껐다 켰을 때 점수가 맞는지 본다.
- [ ] **Step 5: 커밋** — `feat: Firebase 저장소와 보안 규칙`

### Task 10: 배포 준비

**Files:**
- Create: `README.md`(쓰는 법, 가짜 이름 캡처)
- Modify: `CLAUDE.md`

- [ ] **Step 1:** 시연용 캡처를 찍는다. 가짜 이름만 쓰고, `제작과정/체육점수판/`에 첫 화면과 큰 변화를 담는다.
- [ ] **Step 2:** 저장소 만들기와 GitHub Pages 배포, ai.junklab 사이트 등록은 **사용자가 시점을 정한다. 묻고 기다린다.**
- [ ] **Step 3: 커밋** — `docs: README`
