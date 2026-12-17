// 주소에 ?fake가 있으면 탭끼리 도는 가짜 저장소, 아니면 Firebase
export async function openStore() {
  if (new URLSearchParams(location.search).has('fake')) {
    const { createFakeStore } = await import('./store-fake.mjs')
    return createFakeStore()
  }
  const { createFirebaseStore } = await import('./store-firebase.mjs')
  return createFirebaseStore()
}

// 다른 화면으로 갈 때 ?fake를 이어 붙인다
export const withMode = (url) => (new URLSearchParams(location.search).has('fake') ? url + (url.includes('?') ? '&' : '?') + 'fake' : url)
