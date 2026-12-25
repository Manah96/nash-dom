// Фото рецептов в своём хранилище Supabase.
// Сайт → серверная функция (браузер сам чужие картинки скачать не может) → телефон сжимает
// до 1280 px → хранилище «recipe-photos», папка = id рецепта. Ссылки в рецепте заменяются на свои.
// Очередь доделывает работу, если приложение закрыли посреди сохранения.
import { useSyncExternalStore } from 'react'
import { canUndo, cloudEnabled, getCollection, getRecord, supabase, update } from './store'
import { C } from './data'
import { RECIPE_FUNCTION, SUPABASE_URL } from './config'

export const PHOTO_BUCKET = 'recipe-photos'
const MAX_SIDE = 1280
const QUALITY = 0.82
const KEEP_AS_IS = 300_000 // JPEG меньше этого и не больше MAX_SIDE не пережимаем
const TAKEOVER_MS = 10 * 60_000 // чужой незаконченный рецепт подхватываем через 10 минут
const MAX_TRIES = 3

export const isStoredPhoto = (url) => typeof url === 'string' && url.startsWith(`${SUPABASE_URL}/storage/`)

/** id этого телефона — чтобы два телефона не сохраняли фото одного рецепта одновременно. */
export function deviceId() {
  let id = localStorage.getItem('nd.device')
  if (!id) {
    id = Math.random().toString(36).slice(2, 10)
    localStorage.setItem('nd.device', id)
  }
  return id
}

async function downloadImage(url) {
  const { data, error } = await supabase.functions.invoke(RECIPE_FUNCTION, { body: { action: 'image', url } })
  if (error) {
    // 410/415/413 — фото на сайте нет или это не картинка: ждать бессмысленно; остальное — повторим позже
    const status = error.context?.status
    throw Object.assign(new Error(error.message), {
      permanent: status === 410 || status === 413 || status === 415,
      site: status === 502, // сайт не отдал фото
    })
  }
  // старая версия функции отвечает JSON-ом с ошибкой — это не фото, повторим после её обновления
  if (!(data instanceof Blob)) throw new Error('Фото не получено')
  return data
}

/** Сжать фото: не больше MAX_SIDE по длинной стороне, JPEG. */
export async function compress(blob) {
  const bmp = await createImageBitmap(blob)
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height))
  const head = new Uint8Array(await blob.slice(0, 3).arrayBuffer())
  const isJpeg = head[0] === 0xff && head[1] === 0xd8
  if (scale === 1 && isJpeg && blob.size <= KEEP_AS_IS) {
    bmp.close?.()
    return new Blob([blob], { type: 'image/jpeg' })
  }
  const w = Math.round(bmp.width * scale)
  const h = Math.round(bmp.height * scale)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff' // у PNG бывает прозрачный фон
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(bmp, 0, 0, w, h)
  bmp.close?.()
  const out = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', QUALITY))
  if (!out) throw new Error('Не удалось сжать фото')
  return out
}

async function storePhoto(recipeId, url, n) {
  const blob = await compress(await downloadImage(url))
  const path = `${recipeId}/${Date.now().toString(36)}-${n}.jpg`
  const { error } = await supabase.storage.from(PHOTO_BUCKET).upload(path, blob, {
    contentType: 'image/jpeg', cacheControl: '31536000', upsert: true,
  })
  if (error) throw new Error(error.message)
  return { url: supabase.storage.from(PHOTO_BUCKET).getPublicUrl(path).data.publicUrl, bytes: blob.size }
}

/** Перенести фото одного рецепта к себе. */
async function savePhotos(recipeId) {
  const r = getRecord(recipeId)
  if (!r || r.photosSaved) return
  const urls = [...new Set([r.image, ...(r.steps || []).map((s) => s.image)].filter((u) => u && !isStoredPhoto(u)))]
  const done = new Map()
  let bytes = r.photoBytes || 0
  let failed = 0
  let permanent = 0
  let siteFailed = false // сбой на стороне сайта (а не у нас) — такие попытки считаем
  for (let i = 0; i < urls.length; i++) {
    try {
      const res = await storePhoto(recipeId, urls[i], i)
      done.set(urls[i], res.url)
      bytes += res.bytes
    } catch (e) {
      failed++
      if (e.permanent) permanent++
      if (e.site) siteFailed = true
    }
    progress.current = { id: recipeId, done: i + 1, total: urls.length }
    emit()
  }
  const cur = getRecord(recipeId)
  if (!cur) { // рецепт удалили, пока сохранялись фото
    if (!canUndo(recipeId)) deleteRecipePhotos(recipeId) // иначе фото уберёт deleteRecipe, если удаление не отменят
    return
  }
  // сайт трижды не отдал фото — оставляем ссылки на сайт и больше не пытаемся
  const tries = (cur.photoTries || 0) + (siteFailed ? 1 : 0)
  const giveUp = tries >= MAX_TRIES
  // нет связи — попробуем позже; фото, которых на сайте больше нет, не ждём
  if (failed > permanent && done.size === 0 && !giveUp) {
    if (siteFailed) update(recipeId, { photoTries: tries })
    throw new Error('Фото не сохранились')
  }
  update(recipeId, {
    image: done.get(cur.image) ?? cur.image,
    steps: (cur.steps || []).map((s) => (s.image && done.has(s.image) ? { ...s, image: done.get(s.image) } : s)),
    photoBytes: bytes,
    photoTries: tries,
    photosSaved: failed <= permanent || giveUp, // если часть не скачалась из-за связи — догрузим позже
  })
}

/** Удалить все фото рецепта из хранилища. */
export async function deleteRecipePhotos(recipeId) {
  if (!cloudEnabled) return
  const { data } = await supabase.storage.from(PHOTO_BUCKET).list(recipeId, { limit: 1000 })
  const paths = (data || []).map((f) => `${recipeId}/${f.name}`)
  if (paths.length) await supabase.storage.from(PHOTO_BUCKET).remove(paths)
}

// ---------- очередь ----------

const progress = { current: null, pending: 0, running: false }
let snapshot = { current: null, pending: 0 }
const listeners = new Set()
function emit() {
  snapshot = { current: progress.current, pending: progress.pending }
  listeners.forEach((l) => l())
}
const retryAfter = new Map() // id → когда можно пробовать снова

function pendingRecipes() {
  const me = deviceId()
  const now = Date.now()
  return getCollection(C.recipes).filter((r) => !r.photosSaved &&
    (r.photosBy === me || !r.photosBy || now - (r.createdAt || 0) > TAKEOVER_MS) &&
    (retryAfter.get(r.id) || 0) < now)
}

/** Запустить (или продолжить) сохранение фото всех рецептов, где они ещё не свои. */
export async function runPhotoQueue() {
  if (!cloudEnabled || progress.running) return
  progress.running = true
  try {
    for (let list = pendingRecipes(); list.length; list = pendingRecipes()) {
      progress.pending = list.length
      progress.current = { id: list[0].id, done: 0, total: 0 }
      emit()
      try {
        await savePhotos(list[0].id)
        retryAfter.delete(list[0].id)
      } catch {
        retryAfter.set(list[0].id, Date.now() + 5 * 60_000)
      }
    }
  } finally {
    progress.running = false
    progress.current = null
    progress.pending = 0
    emit()
  }
}

export function usePhotoQueue() {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => snapshot)
}

// ---------- место в облаке ----------

export const LIMITS = { db: 500 * 1024 * 1024, photos: 1024 * 1024 * 1024 }

export async function loadUsage() {
  const { data, error } = await supabase.rpc('storage_usage')
  if (error) throw new Error(/storage_usage/.test(error.message) ? 'Подсчёт места ещё не настроен в Supabase.' : error.message)
  return data
}

/** Удалить папки с фото, для которых рецепта уже нет. */
export async function deleteOrphanPhotos(byRecipe) {
  const ids = new Set(getCollection(C.recipes).map((r) => r.id))
  for (const folder of Object.keys(byRecipe || {})) if (!ids.has(folder) && !canUndo(folder)) await deleteRecipePhotos(folder)
}
