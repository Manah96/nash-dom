import { vi } from 'vitest'
import * as store from '../src/store'

/** Чистая база перед проверкой. */
export async function clean() {
  await store.ready
  const { C, seedDefaults } = await import('../src/data')
  store.batch(() => Object.values(C).forEach((c) => store.getCollection(c).forEach((r) => store.remove(r.id))))
  const { groups } = C
  if (!store.getCollection(groups).length) { // группы после удаления создаём заново
    seedDefaults()
    store.put(groups, { name: 'Молочное и яйца', color: '#007AFF', order: 1 }, 'g-dairy')
    store.put(groups, { name: 'Другое', color: '#8E8E93', order: 9 }, 'g-other')
  }
}

/** Подменить сегодняшнюю дату; таймеры остаются настоящими. */
export const setToday = (iso) => vi.useFakeTimers({ toFake: ['Date'], now: new Date(iso) })

export const wait = (ms) => new Promise((r) => { setTimeout(r, ms) })

export async function until(check, what = 'условие') {
  for (let i = 0; i < 100; i++) {
    if (await check()) return
    await wait(30)
  }
  throw new Error(`Не дождались: ${what}`)
}
