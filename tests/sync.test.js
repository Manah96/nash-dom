// Два телефона и подменённое облако. Настоящий Supabase не участвует.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { until } from './helpers'

const cloud = vi.hoisted(() => ({ rows: new Map(), clock: 0, down: false }))

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => {
    const channel = { on: () => channel, subscribe: () => channel }
    const query = (since = '') => {
      const q = {
        select: () => q, order: () => q, gte: (_, v) => { since = v; return q },
        range: async (from, to) => (cloud.down ? { error: new Error('Failed to fetch') } : {
          data: [...cloud.rows.values()].filter((r) => r.server_ts >= new Date(since).toISOString())
            .sort((a, b) => (a.server_ts < b.server_ts ? -1 : 1)).slice(from, to + 1).map((r) => structuredClone(r)),
        }),
        // как триггер в базе: более старая правка не перекрывает новую
        upsert: async (rows) => {
          if (cloud.down) return { error: new Error('Failed to fetch') }
          for (const r of rows) {
            const own = cloud.rows.get(r.id)
            if (own && own.updated_at > r.updated_at) continue
            cloud.rows.set(r.id, { ...structuredClone(r), server_ts: new Date(Date.UTC(2026, 0, 1) + ++cloud.clock * 1000).toISOString() })
          }
          return {}
        },
      }
      return q
    }
    return {
      from: () => query(), channel: () => channel, removeChannel: () => {},
      auth: { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }), onAuthStateChange: () => {} },
    }
  },
}))

/** Включить «телефон»: свой экземпляр приложения и своё хранилище. */
async function phone(db = new IDBFactory()) {
  vi.resetModules()
  globalThis.indexedDB = db
  const store = await import('../src/store')
  await store.ready
  await store.syncNow()
  // при закрытии приложения данные остаются в db
  return { ...store, db, sync: async () => { await store.syncNow(); await store.syncNow() } }
}

beforeEach(() => {
  vi.stubEnv('VITE_LOCAL_ONLY', '')
  cloud.rows.clear(); cloud.clock = 0; cloud.down = false
  localStorage.clear()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('Синхронизация двух телефонов', () => {
  it('облако в проверке действительно подключено', async () => {
    expect((await phone()).cloudEnabled).toBe(true)
  })
  it('добавленное, изменённое и удалённое доходит до второго', async () => {
    const a = await phone(); const b = await phone()
    await until(async () => { await a.sync(); return true })
    const x = a.put('lists', { name: 'Ашан' }); const y = a.put('lists', { name: 'Лента' })
    await a.sync(); await b.sync()
    expect(b.getCollection('lists')).toHaveLength(2)
    b.update(x, { name: 'Ашан, суббота' }); b.remove(y)
    await b.sync(); await a.sync()
    expect(a.getCollection('lists').map((l) => l.name)).toEqual(['Ашан, суббота'])
  })
  it('при одновременной правке побеждает более поздняя — на обоих одинаково', async () => {
    const a = await phone(); const b = await phone()
    const x = a.put('lists', { name: 'Старое' })
    await a.sync(); await b.sync()
    a.update(x, { name: 'Раньше' })
    await new Promise((r) => { setTimeout(r, 20) })
    b.update(x, { name: 'Позже' })
    await b.sync(); await a.sync(); await b.sync()
    expect([a.getRecord(x).name, b.getRecord(x).name]).toEqual(['Позже', 'Позже'])
  })
  it('без связи правки не теряются и уходят позже', async () => {
    const a = await phone(); const b = await phone()
    await a.sync()
    cloud.down = true
    a.put('lists', { name: 'Без связи' })
    await a.sync()
    expect(cloud.rows.size).toBe(0)
    cloud.down = false
    await a.sync(); await b.sync()
    expect(b.getCollection('lists')[0].name).toBe('Без связи')
  })
  it('неотправленное переживает закрытие приложения', async () => {
    const a = await phone()
    await a.sync()
    cloud.down = true
    a.put('lists', { name: 'Не успело' })
    await a.sync()
    // данные записались на телефон, а первый экземпляр уже попытался их отправить и сам больше не попробует
    await new Promise((r) => { setTimeout(r, 800) })
    cloud.down = false
    const again = await phone(a.db)
    await until(() => again.getCollection('lists').length === 1, 'данные после перезапуска')
    await until(() => cloud.rows.size === 1, 'отправка в облако')
  })
})
