import { useState } from 'react'
import { Icon } from './ui'

// Уже показанные фото держим в памяти, пока приложение открыто: при возврате на вкладку или в «Обзор»
// iPhone рисует их сразу, а не загружает и распаковывает заново.
const keptImages = new Map() // ссылка → Image
const KEEP_MAX = 250

function keepImage(src) {
  if (!src) return
  const img = keptImages.get(src)
  if (img) { keptImages.delete(src); keptImages.set(src, img); return } // свежее — в конец очереди
  const el = new Image()
  el.referrerPolicy = 'no-referrer'
  el.src = src
  keptImages.set(src, el)
  if (keptImages.size > KEEP_MAX) keptImages.delete(keptImages.keys().next().value)
}

/** Загрузить фото рецепта заранее — пока читаете начало, дальние шаги уже готовы. */
export function preloadRecipeImages(recipe) {
  ;[recipe.image, ...(recipe.steps || []).map((s) => s.image)].forEach(keepImage)
}

/**
 * Фото с сайта. no-referrer — чтобы сайт не отказывал в показе картинки чужому приложению.
 * lazy (грузить, когда долистали) — только для ещё не виденных фото в длинных списках.
 */
export function RecipeImage({ src, className, onClick, eager = false }) {
  const [failed, setFailed] = useState(false)
  if (!src || failed) return <span className={`${className} no-img`}><Icon name="book" size={28} stroke={1.6} /></span>
  return (
    <img className={className} src={src} alt="" loading={eager || keptImages.has(src) ? 'eager' : 'lazy'} referrerPolicy="no-referrer"
      onLoad={() => keepImage(src)} onError={() => setFailed(true)} onClick={onClick} />
  )
}
