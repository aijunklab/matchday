# CLAUDE.md

## 프로젝트 개요

매치데이(체육 수업 리그·전광판 도구, 2026-12-17 이름 확정). 학생 심판이 태블릿으로 점수를 올리면 체육관 프로젝터 전광판에 코트별 점수·다음 경기·순위가 뜨고 다음 경기와 심판은 자동 배정된다. 선생님은 구글 로그인으로 노트북·폰에서 리그를 관리한다. ai.junklab 교사 도구. 설계 `docs/superpowers/specs/2026-12-16-pe-scoreboard-design.md`, 계획 `docs/superpowers/plans/2026-12-16-pe-scoreboard.md`.

## 명령

- `npm test` — `node --test "tests/*.test.mjs"`
- 빌드 없음. 정적 페이지(ES 모듈). 주소에 `?fake`를 붙이면 Firebase 없이 탭끼리 주고받는 가짜 저장소로 돈다.

## 구조

- `logic.mjs`: 순수 로직(팀 짜기·대진·배정·순위·데이터 검사). 테스트는 `tests/`.
- `pairs.mjs`: 짝 바꾸기 리그 점수·순위·대진(승점은 저장하지 않고 경기·출석 기록에서 다시 계산). 설계 `docs/superpowers/specs/2026-12-17-pair-rotation-league-design.md`.
- `host.mjs`: 끝난 결과를 리그로 옮기기(saveResults)와 오늘 경기 닫기(closeToday). 선생님 화면이 쓴다. 닫으면 끝난 경기는 저장하고 안 끝난 경기는 기록 없이 대진으로 돌린다.
- `store.mjs` → `store-fake.mjs` / `store-firebase.mjs`: 같은 인터페이스의 저장소.
- `admin.html`(선생님) · `board.html`(전광판, 배정 호스트) · `ref.html`(심판).

## 지킬 것

- 실력·성별은 `rooms/`(전광판·심판이 읽는 곳)에 절대 쓰지 않는다.
- 디자인: 전광판 시안 A "흰 기록판" 톤. 미니멀하되 성의 있게, 심판 화면은 설명 없이 쓸 수 있게. 화면 작업 때 frontend-design 스킬.
- 화면 문구에 쉼표 금지, 예시 이름은 가짜, 학교 이름 금지.
- 배포·사이트 등록은 사용자가 시점을 정한다.
