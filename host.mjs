// 끝난 결과 옮기기와 오늘 경기 닫기. 선생님 화면이 부른다 (저장소는 store-fake/store-firebase 어느 쪽이든)
import { syncResults, finishToday } from './logic.mjs'

export const readRoom = (store, code) => new Promise((res) => { const off = store.watchRoom(code, (x) => { queueMicrotask(() => off()); res(x) }) })

// 리그 트랜잭션 안에서 다시 계산하므로 전광판과 동시에 옮겨도 같은 경기가 두 번 들어가지 않는다
export async function saveResults(store, uid, room, code, now = Date.now()) {
  if (!room?.leagueId || !Object.values(room.results).some((r) => !r.synced)) return []
  let done = []
  const ok = await store.changeLeague(uid, room.leagueId, (L) => { const r = syncResults(L, room, now); done = r.syncs; return done.length ? r.league : false })
  if (!ok) return []
  for (const id of done) await store.markSynced(code, id)
  return done
}

// 배정을 먼저 멈춘 뒤 방을 읽어야 그사이 새 경기가 끼어들지 않는다
export async function closeToday(store, uid, code) {
  await store.setClosing(code)
  const room = await readRoom(store, code)
  if (room?.leagueId) await store.changeLeague(uid, room.leagueId, (L) => finishToday(L, room, code))
  await store.closeRoom(code)
}
