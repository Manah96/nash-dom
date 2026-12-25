// Локальное хранилище с синхронизацией через Supabase.
//
// Все данные — это записи { id, collection, data, updated_at, deleted } в одной таблице `records`.
// Записи сначала сохраняются на устройстве (IndexedDB, см. localdb.js), затем отправляются в облако.
// Конфликты решаются по правилу «побеждает более поздняя правка» (updated_at).
// Удаление — мягкое (deleted = true), чтобы оно доходило до второго телефона.

import { useSyncExternalStore } from 'react'
import { createClient } from '@supabase/supabase-js'
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config'
import { readAll, writeRows } from './localdb'

// Прежнее место хранения. Нужно для переноса данных и как запасной вариант, если IndexedDB недоступна.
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
let cursor = null // до какого момента получены изменения из облака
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
  saveError: null, // не удалось сохранить на телефоне: 'full' (нет места) | 'other'
}

// ---------- загрузка / сохранение на устройстве ----------

const dirty = new Set() // записи, изменённые после последнего сохранения
let cursorDirty = false
let useFallback = false // IndexedDB недоступна — работаем по-старому, через localStorage
let saving = false
let retryTimer = null

/** Данные из прежнего хранилища или null, если их там нет / они не читаются. */
function readLegacy() {
  try {
    const raw = localStorage.getItem(LS_RECORDS)
    if (!raw) return null
    return {
      rows: JSON.parse(raw),
      pending: new Set(JSON.parse(localStorage.getItem(LS_PENDING) || '[]')),
      cursor: localStorage.getItem(LS_CURSOR),
    }
  } catch (e) {
    console.error('Не удалось прочитать прежние данные', e)
    return null
  }
}

async function loadLocal() {
  let stored = { rows: [], cursor: null }
  try {
    stored = await readAll()
  } catch (e) {
    console.error('IndexedDB недоступна', e)
    useFallback = true
  }
  for (const { pending: isPending, ...r } of stored.rows) {
    records.set(r.id, r)
    if (isPending) pending.add(r.id)
  }
  cursor = stored.cursor

  // Перенос из прежнего хранилища: берём всё, чего в новом нет или что там старее.
  // Старую копию удаляем лишь при следующем запуске, когда из нового хранилища прочиталось всё до единой записи.
  const legacy = readLegacy()
  if (legacy) {
    for (const r of legacy.rows) {
      const own = records.get(r.id)
      if (own && own.updated_at >= r.updated_at) continue
      records.set(r.id, r)
      if (legacy.pending.has(r.id)) pending.add(r.id)
      else pending.delete(r.id)
      dirty.add(r.id)
    }
    if (!cursor && legacy.cursor) {
      cursor = legacy.cursor
      cursorDirty = true
    }
    if (!useFallback) {
      if (dirty.size || cursorDirty) await persist()
      else [LS_RECORDS, LS_PENDING, LS_CURSOR].forEach((k) => localStorage.removeItem(k))
    }
  }
}

function saveFallback() {
  localStorage.setItem(LS_RECORDS, JSON.stringify([...records.values()]))
  localStorage.setItem(LS_PENDING, JSON.stringify([...pending]))
  if (cursor) localStorage.setItem(LS_CURSOR, cursor)
}

/** Сохранить изменения на телефоне. Одновременно идёт только одна запись, остальное ждёт следующей. */
async function persist() {
  if (saving) return
  saving = true
  clearTimeout(retryTimer)
  let failure = null
  while (!failure && (dirty.size || cursorDirty)) {
    const ids = [...dirty]
    dirty.clear()
    cursorDirty = false
    try {
      if (useFallback) saveFallback()
      else await writeRows(ids.map((id) => ({ ...records.get(id), pending: pending.has(id) })), cursor)
    } catch (e) {
      console.error('Не удалось сохранить данные', e)
      failure = e
      ids.forEach((id) => dirty.add(id))
      cursorDirty = true
    }
  }
  saving = false
  const saveError = !failure ? null : /quota/i.test(`${failure.name} ${failure.message}`) ? 'full' : 'other'
  if (saveError !== status.saveError) setStatus({ saveError })
  if (failure) retryTimer = setTimeout(persist, 10_000)
}

/** Повторить сохранение (кнопка в сообщении об ошибке). */
export function retrySave() {
  return persist()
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

/** Дата правки всегда позже той версии, которую правят: иначе при отстающих часах сервер её молча отбросит. */
function nextStamp(id) {
  return Math.max(stamp(), (records.get(id)?.updated_at || 0) + 1)
}

function write(id, collection, data, deleted = false, updatedAt = nextStamp(id)) {
  if (recording && !recording.has(id)) recording.set(id, records.get(id) || null)
  records.set(id, { id, collection, data, updated_at: updatedAt, deleted })
  pending.add(id)
  dirty.add(id)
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

/** Удалить вместе с содержимым: остаётся лишь пометка «удалено» для второго телефона, место освобождается. */
export function removeFully(id) {
  const r = records.get(id)
  if (!r || r.deleted) return
  write(id, r.collection, {}, true)
}

/** Стереть содержимое у записей, удалённых раньше. */
export function emptyDeleted(collection) {
  batch(() => {
    for (const r of [...records.values()]) {
      if (r.collection === collection && r.deleted && Object.keys(r.data).length) write(r.id, collection, {}, true)
    }
  })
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

// ---------- отмена удаления ----------

export const UNDO_MS = 7000
let recording = null // пока выполняется undoable: id → какой была запись до изменения
let undo = null // { text, before, after, timer, onExpire }

/** Выполнить удаление так, чтобы его можно было отменить. onExpire — когда отменить уже нельзя. */
export function undoable(text, fn, onExpire) {
  dropUndo()
  const before = new Map()
  recording = before
  try {
    batch(fn)
  } finally {
    recording = null
  }
  if (!before.size) return
  const after = new Map([...before.keys()].map((id) => [id, records.get(id).updated_at]))
  undo = { text, before, after, onExpire, timer: setTimeout(dropUndo, UNDO_MS) }
  listeners.forEach((l) => l())
}

function dropUndo() {
  if (!undo) return
  const { timer, onExpire } = undo
  clearTimeout(timer)
  undo = null
  listeners.forEach((l) => l())
  onExpire?.()
}

export function undoLast() {
  if (!undo) return
  const { before, after, timer } = undo
  clearTimeout(timer)
  undo = null
  batch(() => {
    for (const [id, old] of before) {
      if (records.get(id)?.updated_at !== after.get(id)) continue // за это время запись изменил второй телефон
      if (old) write(id, old.collection, old.data, old.deleted)
      else remove(id)
    }
  })
  listeners.forEach((l) => l())
}

/** Запись только что удалили, и её ещё можно вернуть. */
export const canUndo = (id) => Boolean(undo?.before.has(id))

export const useUndo = () => useSyncExternalStore(subscribe, () => undo)

// ---------- экспорт / импорт ----------

export function exportData(indent = 2) {
  const items = [...records.values()].filter((r) => !r.deleted).map(({ id, collection, data }) => ({ id, collection, data }))
  return JSON.stringify({ app: 'nash-dom', version: 1, exportedAt: new Date().toISOString(), records: items }, null, indent)
}

// Одинаковы ли данные; порядок полей не важен (облако хранит их в своём порядке)
function canonical(v) {
  if (Array.isArray(v)) return v.map(canonical)
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])]))
  return v
}
const sameData = (a, b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b))

/** Сравнить файл с тем, что есть сейчас. Ничего не меняет. */
export function readBackup(json) {
  let parsed
  try {
    parsed = JSON.parse(json)
  } catch {
    throw new Error('это не файл резервной копии')
  }
  if (!parsed || !Array.isArray(parsed.records)) throw new Error('это не файл резервной копии')
  const result = { exportedAt: parsed.exportedAt || null, missing: [], deleted: [], changed: [], same: 0 }
  for (const r of parsed.records) {
    if (!r || typeof r.id !== 'string' || typeof r.collection !== 'string' || !r.data || typeof r.data !== 'object') continue
    const own = records.get(r.id)
    if (!own) result.missing.push(r)
    else if (own.deleted) result.deleted.push(r)
    else if (sameData(own.data, r.data)) result.same++
    else result.changed.push(r)
  }
  return result
}

/** Записать выбранные записи из файла. */
export function restoreRecords(rows) {
  batch(() => rows.forEach((r) => write(r.id, r.collection, r.data)))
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
  dirty.add(row.id)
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
    if (records.get(id)?.updated_at === ts) {
      pending.delete(id)
      dirty.add(id)
    }
  }
  persist()
}

async function pull() {
  const since = cursor || '1970-01-01T00:00:00Z'
  let maxTs = since
  let changed = false
  const PAGE = 1000
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('records')
      .select('id, collection, data, updated_at, deleted, server_ts')
      .gte('server_ts', since)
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
  if (maxTs !== cursor) {
    cursor = maxTs
    cursorDirty = true
  }
  if (changed) emit()
  else persist()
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

function start() {
  for (const r of records.values()) lastStamp = Math.max(lastStamp, r.updated_at)
  document.addEventListener('visibilitychange', () => { if (status.saveError) persist() })
  navigator.storage?.persist?.().catch(() => {}) // просим телефон не удалять данные при нехватке места

  if (!cloudEnabled) return
  supabase.auth.getSession().then(({ data }) => onUser(data.session?.user))
  supabase.auth.onAuthStateChange((_event, session) => onUser(session?.user))
  window.addEventListener('online', () => syncNow())
  window.addEventListener('offline', () => setStatus({ state: 'offline' }))
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') syncNow()
  })
  setInterval(() => syncNow(), 60_000)
}

/** Данные прочитаны с телефона — можно показывать приложение. */
export const ready = loadLocal().catch((e) => console.error(e)).then(start)
