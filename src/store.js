// Локальное хранилище с синхронизацией через Supabase.
//
// Все данные — это записи { id, collection, data, updated_at, deleted } в одной таблице `records`.
// Записи сначала сохраняются на устройстве (localStorage), затем отправляются в облако.
// Конфликты решаются по правилу «побеждает более поздняя правка» (updated_at).
// Удаление — мягкое (deleted = true), чтобы оно доходило до второго телефона.

import { useSyncExternalStore } from 'react'
import { createClient } from '@supabase/supabase-js'
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config'

const LS_RECORDS = 'nd.records.v1'
const LS_PENDING = 'nd.pending.v1'
const LS_CURSOR = 'nd.cursor.v1'

// VITE_LOCAL_ONLY=1 — режим для проверки на компьютере без облака (npm run dev:local)
export const cloudEnabled = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY) && !import.meta.env.VITE_LOCAL_ONLY
export const supabase = cloudEnabled
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } })
  : null

/** @type {Map<string, {id:string, collection:string, data:object, updated_at:number, deleted:boolean}>} */
let records = new Map()
let pending = new Set()
const listeners = new Set()
const collectionCache = new Map()
let batchDepth = 0
let batchDirty = false
let lastStamp = 0

let status = {
  state: cloudEnabled ? 'starting' : 'local', // local | starting | signed-out | syncing | synced | offline | error
  user: null,
  error: null,
  lastSync: null,
}

// ---------- загрузка / сохранение на устройстве ----------

function loadLocal() {
  try {
    const arr = JSON.parse(localStorage.getItem(LS_RECORDS) || '[]')
    records = new Map(arr.map((r) => [r.id, r]))
    pending = new Set(JSON.parse(localStorage.getItem(LS_PENDING) || '[]'))
  } catch (e) {
    console.error('Не удалось прочитать локальные данные', e)
  }
}

function persist() {
  try {
    localStorage.setItem(LS_RECORDS, JSON.stringify([...records.values()]))
    localStorage.setItem(LS_PENDING, JSON.stringify([...pending]))
  } catch (e) {
    console.error('Не удалось сохранить данные', e)
  }
}

function emit() {
  collectionCache.clear()
  if (batchDepth > 0) {
    batchDirty = true
    return
  }
  persist()
  listeners.forEach((l) => l())
}

function setStatus(patch) {
  status = { ...status, ...patch }
  listeners.forEach((l) => l())
}

function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// ---------- чтение ----------

export function getCollection(name) {
  let arr = collectionCache.get(name)
  if (!arr) {
    arr = []
    for (const r of records.values()) {
      if (r.collection === name && !r.deleted) arr.push({ ...r.data, id: r.id })
    }
    collectionCache.set(name, arr)
  }
  return arr
}

export function getRecord(id) {
  const r = records.get(id)
  return r && !r.deleted ? { ...r.data, id: r.id } : null
}

export function useCollection(name) {
  return useSyncExternalStore(subscribe, () => getCollection(name))
}

export function useStatus() {
  return useSyncExternalStore(subscribe, () => status)
}

// ---------- запись ----------

export function newId() {
  try {
    if (crypto.randomUUID) return crypto.randomUUID()
  } catch {
    /* небезопасный контекст (http по локальной сети) */
  }
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12)
}

function stamp() {
  lastStamp = Math.max(Date.now(), lastStamp + 1)
  return lastStamp
}

function write(id, collection, data, deleted = false, updatedAt = stamp()) {
  records.set(id, { id, collection, data, updated_at: updatedAt, deleted })
  pending.add(id)
  emit()
  schedulePush()
}

/** Создать или полностью заменить запись. Возвращает id. */
export function put(collection, data, id = newId()) {
  const { id: _ignored, ...clean } = data
  write(id, collection, clean)
  return id
}

/** Изменить часть полей записи. */
export function update(id, patch) {
  const r = records.get(id)
  if (!r || r.deleted) return
  const { id: _ignored, ...clean } = patch
  write(id, r.collection, { ...r.data, ...clean })
}

export function remove(id) {
  const r = records.get(id)
  if (!r || r.deleted) return
  write(id, r.collection, r.data, true)
}

/** Сгруппировать несколько изменений в одно обновление интерфейса. */
export function batch(fn) {
  batchDepth++
  try {
    fn()
  } finally {
    batchDepth--
    if (batchDepth === 0 && batchDirty) {
      batchDirty = false
      emit()
    }
  }
}

/** Начальные данные с фиксированными id и «нулевой» датой: любая правка из облака их перекроет. */
export function seed(collection, id, data) {
  if (records.has(id)) return
  write(id, collection, data, false, 1)
}

// ---------- экспорт / импорт ----------

export function exportData() {
  const items = [...records.values()].filter((r) => !r.deleted).map(({ id, collection, data }) => ({ id, collection, data }))
  return JSON.stringify({ app: 'nash-dom', version: 1, exportedAt: new Date().toISOString(), records: items }, null, 2)
}

export function importData(json) {
  const parsed = JSON.parse(json)
  if (!parsed || !Array.isArray(parsed.records)) throw new Error('Неверный формат файла')
  batch(() => {
    for (const r of parsed.records) {
      if (r && typeof r.id === 'string' && typeof r.collection === 'string' && r.data) write(r.id, r.collection, r.data)
    }
  })
  return parsed.records.length
}

// ---------- синхронизация ----------

let pushTimer = null
let syncing = null
let channel = null

function schedulePush() {
  if (!cloudEnabled || !status.user) return
  clearTimeout(pushTimer)
  pushTimer = setTimeout(() => syncNow(), 500)
}

function mergeRemote(row) {
  const remoteTs = Date.parse(row.updated_at)
  const local = records.get(row.id)
  if (local && local.updated_at >= remoteTs) return false
  records.set(row.id, {
    id: row.id,
    collection: row.collection,
    data: row.data || {},
    updated_at: remoteTs,
    deleted: Boolean(row.deleted),
  })
  pending.delete(row.id)
  return true
}

async function push() {
  if (!pending.size) return
  const ids = [...pending].filter((id) => records.has(id))
  const sent = new Map()
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500).map((id) => {
      const r = records.get(id)
      sent.set(id, r.updated_at)
      return {
        id: r.id,
        collection: r.collection,
        data: r.data,
        updated_at: new Date(r.updated_at).toISOString(),
        deleted: r.deleted,
      }
    })
    const { error } = await supabase.from('records').upsert(chunk)
    if (error) throw error
  }
  for (const [id, ts] of sent) {
    if (records.get(id)?.updated_at === ts) pending.delete(id)
  }
  persist()
}

async function pull() {
  const cursor = localStorage.getItem(LS_CURSOR) || '1970-01-01T00:00:00Z'
  let maxTs = cursor
  let changed = false
  const PAGE = 1000
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('records')
      .select('id, collection, data, updated_at, deleted, server_ts')
      .gte('server_ts', cursor)
      .order('server_ts', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + PAGE - 1)
    if (error) throw error
    for (const row of data) {
      if (mergeRemote(row)) changed = true
      if (Date.parse(row.server_ts) > Date.parse(maxTs)) maxTs = row.server_ts
    }
    if (data.length < PAGE) break
  }
  localStorage.setItem(LS_CURSOR, maxTs)
  if (changed) emit()
}

function describeError(e) {
  const msg = String(e?.message || e)
  if (/row-level security/i.test(msg)) return 'Нет доступа: этот email не добавлен в список разрешённых (таблица allowed_emails).'
  if (/fetch|network|Load failed/i.test(msg)) return 'Нет связи с сервером.'
  return msg
}

export function syncNow() {
  if (!cloudEnabled || !status.user) return Promise.resolve()
  if (syncing) return syncing
  if (!navigator.onLine) {
    setStatus({ state: 'offline' })
    return Promise.resolve()
  }
  setStatus({ state: 'syncing', error: null })
  syncing = (async () => {
    try {
      await push()
      await pull()
      setStatus({ state: pending.size ? 'syncing' : 'synced', lastSync: Date.now(), error: null })
      if (pending.size) schedulePush()
    } catch (e) {
      console.error(e)
      setStatus({ state: navigator.onLine ? 'error' : 'offline', error: describeError(e) })
    } finally {
      syncing = null
    }
  })()
  return syncing
}

function startRealtime() {
  stopRealtime()
  channel = supabase
    .channel('records-changes')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'records' }, (payload) => {
      if (payload.new && payload.new.id && mergeRemote(payload.new)) emit()
    })
    .subscribe()
}

function stopRealtime() {
  if (channel) supabase.removeChannel(channel)
  channel = null
}

function onUser(user) {
  const prevId = status.user?.id
  setStatus({ user: user || null, state: user ? status.state : 'signed-out' })
  if (user && user.id !== prevId) {
    startRealtime()
    syncNow()
  }
  if (!user) stopRealtime()
}

// ---------- вход ----------

export async function signIn(email, password) {
  const { error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) throw new Error(translateAuthError(error.message))
}

export async function signUp(email, password) {
  const { data, error } = await supabase.auth.signUp({ email, password })
  if (error) throw new Error(translateAuthError(error.message))
  return { needsConfirmation: !data.session }
}

export async function signOut() {
  await supabase.auth.signOut()
}

function translateAuthError(msg) {
  if (/Invalid login credentials/i.test(msg)) return 'Неверный email или пароль.'
  if (/Email not confirmed/i.test(msg)) return 'Email не подтверждён. Откройте письмо от Supabase и перейдите по ссылке.'
  if (/already registered/i.test(msg)) return 'Этот email уже зарегистрирован. Войдите.'
  if (/Password should be/i.test(msg)) return 'Пароль слишком короткий (минимум 6 символов).'
  if (/Signups not allowed/i.test(msg)) return 'Регистрация отключена в настройках Supabase.'
  return msg
}

// ---------- запуск ----------

loadLocal()
lastStamp = Math.max(0, ...[...records.values()].map((r) => r.updated_at))

if (cloudEnabled) {
  supabase.auth.getSession().then(({ data }) => onUser(data.session?.user))
  supabase.auth.onAuthStateChange((_event, session) => onUser(session?.user))
  window.addEventListener('online', () => syncNow())
  window.addEventListener('offline', () => setStatus({ state: 'offline' }))
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') syncNow()
  })
  setInterval(() => syncNow(), 60_000)
}
