// Хранилище на самом телефоне (IndexedDB) — вмещает намного больше, чем localStorage (~5 МБ).
//
// records — записи приложения; поле pending = true у тех, что ещё не отправлены в облако.
// meta    — служебное: cursor (до какого момента получены изменения из облака).
//
// Записи и cursor сохраняются одной транзакцией: либо всё, либо ничего.

const DB_NAME = 'nash-dom'
const TIMEOUT = 10_000 // iOS иногда «подвешивает» базу; не ждём вечно

let dbPromise = null

function open() {
  if (!dbPromise) {
    const p = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1)
      req.onupgradeneeded = () => {
        req.result.createObjectStore('records', { keyPath: 'id' })
        req.result.createObjectStore('meta')
      }
      req.onerror = () => reject(req.error)
      req.onsuccess = () => {
        const db = req.result
        const forget = () => { if (dbPromise === p) dbPromise = null }
        db.onclose = forget
        db.onversionchange = () => { db.close(); forget() }
        resolve(db)
      }
    })
    dbPromise = p
  }
  return dbPromise
}

/** Закрыть соединение: следующее обращение откроет базу заново. */
function reset() {
  const p = dbPromise
  dbPromise = null
  p?.then((db) => db.close()).catch(() => {})
}

function withTimeout(promise) {
  let timer
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('Хранилище телефона не отвечает')), TIMEOUT)
  })
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer))
}

/** iOS может оборвать соединение с базой, пока приложение в фоне, — поэтому одна повторная попытка. */
async function attempt(fn) {
  try {
    return await withTimeout(open().then(fn))
  } catch {
    reset()
    try {
      return await withTimeout(open().then(fn))
    } catch (e) {
      reset()
      throw e
    }
  }
}

function finished(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error || new Error('Запись прервана'))
    tx.onerror = () => reject(tx.error)
  })
}

/** Прочитать всё: { rows, cursor }. */
export function readAll() {
  return attempt(async (db) => {
    const tx = db.transaction(['records', 'meta'], 'readonly')
    const rows = tx.objectStore('records').getAll()
    const cursor = tx.objectStore('meta').get('cursor')
    await finished(tx)
    return { rows: rows.result, cursor: cursor.result || null }
  })
}

/** Сохранить изменённые записи и cursor. Успех — только когда телефон подтвердил запись. */
export function writeRows(rows, cursor) {
  return attempt(async (db) => {
    const tx = db.transaction(['records', 'meta'], 'readwrite')
    const done = finished(tx)
    try {
      const store = tx.objectStore('records')
      for (const row of rows) store.put(row)
      if (cursor) tx.objectStore('meta').put(cursor, 'cursor')
    } catch (e) {
      done.catch(() => {})
      try { tx.abort() } catch { /* уже прервана */ }
      throw e
    }
    await done
  })
}
