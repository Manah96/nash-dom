// Еженедельные копии данных в облаке (закрытое хранилище backups, см. supabase/backups.sql).
// Это сжатый текст без фото. Чтобы место не заканчивалось, старые копии удаляются:
// остаётся не больше KEEP штук и не больше MAX_TOTAL на все вместе.
import { cloudEnabled, exportData, supabase } from './store'

const BUCKET = 'backups'
const EVERY = 7 * 24 * 3600_000
const KEEP = 5
export const MAX_TOTAL = 10 * 1024 * 1024
const RECHECK = 3 * 3600_000 // как часто проверять, не пора ли, пока приложение открыто

const bucket = () => supabase.storage.from(BUCKET)

function explain(error) {
  const msg = String(error?.message || error)
  if (/bucket not found|row-level security/i.test(msg)) return new Error('Копии в облаке ещё не настроены в Supabase.')
  if (/fetch|network|Load failed/i.test(msg)) return new Error('Нет связи с сервером.')
  return new Error(msg)
}

/** Копии от новых к старым: [{ name, size, createdAt }]. */
export async function listBackups() {
  const { data, error } = await bucket().list('', { limit: 100, sortBy: { column: 'created_at', order: 'desc' } })
  if (error) throw explain(error)
  return (data || [])
    .filter((f) => /\.json(\.gz)?$/.test(f.name))
    .map((f) => ({ name: f.name, size: Number(f.metadata?.size) || 0, createdAt: Date.parse(f.created_at) }))
    .sort((a, b) => b.createdAt - a.createdAt)
}

async function pack(text) {
  if (typeof CompressionStream === 'undefined') return new Blob([text], { type: 'application/json' })
  const packed = await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()
  return new Blob([packed], { type: 'application/gzip' })
}

/** Текст копии — в том же виде, что и «Сохранить в файл». */
export async function readCloudBackup(name) {
  const { data, error } = await bucket().download(name)
  if (error) throw explain(error)
  if (!name.endsWith('.gz')) return data.text()
  return new Response(data.stream().pipeThrough(new DecompressionStream('gzip'))).text()
}

/** Что удалить: всё после KEEP-й копии и то, что не помещается в MAX_TOTAL. Самая новая остаётся всегда. */
export function surplus(list) {
  let total = 0
  return list.filter((b, i) => {
    total += b.size
    return i > 0 && (i >= KEEP || total > MAX_TOTAL)
  })
}

async function backupIfDue() {
  let list = await listBackups()
  if (!list.length || Date.now() - list[0].createdAt >= EVERY) {
    const blob = await pack(exportData(0))
    const d = new Date()
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    const name = `${day}.json${blob.type === 'application/gzip' ? '.gz' : ''}`
    const { error } = await bucket().upload(name, blob, { contentType: blob.type, upsert: false })
    // копию за сегодня только что сделал второй телефон — это не ошибка
    if (error && !/already exists|duplicate/i.test(error.message)) throw explain(error)
    list = await listBackups()
  }
  const extra = surplus(list)
  if (extra.length) {
    const { error } = await bucket().remove(extra.map((b) => b.name))
    if (error) throw explain(error)
    list = list.filter((b) => !extra.includes(b))
  }
  return list
}

let running = null
let checkedAt = 0

/** Сделать копию, если прошла неделя, и убрать лишние. Возвращает список копий. */
export function ensureBackup() {
  running ??= backupIfDue().finally(() => { running = null; checkedAt = Date.now() })
  return running
}

/** То же, но тихо и не чаще раза в RECHECK — вызывается после синхронизации. */
export function autoBackup() {
  if (!cloudEnabled || Date.now() - checkedAt < RECHECK) return
  ensureBackup().catch((e) => console.warn('Копия в облако не сохранена:', e.message))
}
