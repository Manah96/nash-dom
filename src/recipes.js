// Рецепты: загрузка по ссылке, пересчёт порций, перенос ингредиентов в покупки.
import { cloudEnabled, getCollection, put, update, removeFully, supabase, batch } from './store'
import { C, addListItem, createList } from './data'
import { RECIPE_FUNCTION } from './config'
import { deleteRecipePhotos, deviceId, runPhotoQueue } from './photos'

/** Строка-подзаголовок вроде «Для подачи (по желанию):». */
export const isSection = (line) => /:\s*$/.test(line)

/** «Сыр твёрдый (или пармезан) - 100 г» → { name: 'Сыр твёрдый', full: 'Сыр твёрдый (или пармезан)', qty: '100 г' } */
export function splitIngredient(line) {
  const m = /^(.*?)\s+[-–—]\s+(.*)$/.exec(line)
  const full = (m ? m[1] : line).trim()
  const qty = m ? m[2].trim() : ''
  let name = full.replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim() || full
  name = name.charAt(0).toUpperCase() + name.slice(1)
  return { name, full: full.charAt(0).toUpperCase() + full.slice(1), qty }
}

const numFmt = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 })

function formatNum(n) {
  if (n >= 50) return numFmt.format(Math.round(n / 5) * 5)
  if (n >= 10) return numFmt.format(Math.round(n))
  if (n >= 1) return numFmt.format(Math.round(n * 10) / 10)
  // мелкие доли — понятнее дробью
  const fracs = [[0.25, '1/4'], [0.33, '1/3'], [0.5, '1/2'], [0.67, '2/3'], [0.75, '3/4']]
  const near = fracs.find(([v]) => Math.abs(n - v) < 0.04)
  return near ? near[1] : numFmt.format(Math.round(n * 10) / 10 || 0.1)
}

/** Умножить все числа в количестве: «180 г (1 шт.)» × 2 → «360 г (2 шт.)». */
export function scaleQty(qty, factor) {
  if (!qty || factor === 1) return qty
  return qty.replace(/(\d+)\s*\/\s*(\d+)|\d+(?:[.,]\d+)?/g, (m, a, b) => {
    const n = a ? Number(a) / Number(b) : Number(m.replace(',', '.'))
    return Number.isFinite(n) ? formatNum(n * factor) : m
  })
}

/** Загрузить рецепт по ссылке через серверную функцию. */
export async function fetchRecipe(url) {
  if (import.meta.env.DEV && !cloudEnabled) {
    const all = await fetch('/__fixtures/recipes.json').then((r) => (r.ok ? r.json() : {}))
    if (all[url]) return all[url]
  }
  if (!cloudEnabled) throw new Error('Загрузка по ссылке работает, только когда приложение подключено к облаку.')
  const { data, error } = await supabase.functions.invoke(RECIPE_FUNCTION, { body: { url } })
  if (error) {
    let msg = error.message
    if (error.context?.status === 404) throw new Error('Функция загрузки рецептов ещё не настроена в Supabase.')
    if (error.context?.status === 401) throw new Error('Нет доступа к функции загрузки: войдите в приложение заново.')
    try {
      const body = await error.context?.json?.()
      if (body?.error) msg = body.error
    } catch { /* оставляем общее сообщение */ }
    if (/Failed to send|NetworkError|Load failed/i.test(msg)) msg = 'Нет связи с сервером. Проверьте интернет.'
    if (/not found|404/i.test(msg)) msg = 'Функция загрузки рецептов ещё не настроена в Supabase.'
    throw new Error(msg)
  }
  if (!data?.recipe) throw new Error(data?.error || 'Не удалось прочитать рецепт')
  return data.recipe
}

// ---------- «Обзор»: каталоги сайтов ----------

export const SOURCES = [
  {
    key: 'russianfood', name: 'RussianFood', sections: [
      ['791', 'Для начинающих'], ['928', 'Ужин'], ['926', 'Завтрак'], ['2', 'Супы'], ['3', 'Вторые блюда'],
      ['933', 'Курица'], ['14', 'Мясо'], ['16', 'Рыба'], ['35', 'Салаты'], ['6', 'Закуски'], ['5', 'Выпечка'],
      ['28', 'Пироги'], ['27', 'Блины'], ['96', 'Паста'], ['45', 'Десерты'], ['39', 'Торты'],
    ],
  },
  {
    key: 'povarenok', name: 'Поварёнок', sections: [
      ['new', 'Новые'], ['2', 'Супы'], ['6', 'На горячее'], ['7', 'Мясо'], ['9', 'Птица'], ['8', 'Рыба'],
      ['33', 'Овощи и грибы'], ['12', 'Салаты'], ['15', 'Закуски'], ['25', 'Выпечка'], ['30', 'Десерты'], ['23', 'Соусы'],
    ],
  },
  {
    key: 'eda', name: 'Еда.ру', sections: [
      ['popular', 'Популярные'], ['zavtraki', 'Завтраки'], ['supy', 'Супы'], ['osnovnye-blyuda', 'Основные блюда'],
      ['salaty', 'Салаты'], ['zakuski', 'Закуски'], ['pasta-picca', 'Паста и пицца'], ['vypechka-deserty', 'Выпечка и десерты'],
      ['russkaya-kuhnya', 'Русская кухня'],
    ],
  },
]

/** Страница каталога: { items: [{ title, url, image }], hasMore }. */
export async function browseCatalog(source, section, page) {
  // только при разработке без облака: заранее сохранённые ответы функции (в сборку не попадает)
  if (import.meta.env.DEV && !cloudEnabled) {
    const r = await fetch(`/__fixtures/browse-${source}-${section}-${page}.json`)
    if (r.ok) return r.json()
    return { items: [], hasMore: false }
  }
  if (!cloudEnabled) throw new Error('«Обзор» работает, только когда приложение подключено к облаку.')
  const { data, error } = await supabase.functions.invoke(RECIPE_FUNCTION, { body: { action: 'browse', source, section, page } })
  if (error) {
    if (error.context?.status === 404) throw new Error('Функция загрузки рецептов ещё не настроена в Supabase.')
    let msg = error.message
    try { msg = (await error.context?.json?.())?.error || msg } catch { /* общее сообщение */ }
    // старая версия функции не знает про «Обзор»
    if (/не похоже на ссылку/.test(msg)) msg = 'Функцию recipe в Supabase нужно обновить до новой версии.'
    if (/Failed to send|NetworkError|Load failed/i.test(msg)) msg = 'Нет связи с сервером. Проверьте интернет.'
    throw new Error(msg)
  }
  return data
}

export const SOURCE_NAMES = Object.fromEntries(SOURCES.map((s) => [s.key, s.name]))

/** Поиск сразу по трём сайтам: { items: [{ title, url, image, source }], hasMore }. */
export async function searchCatalog(query, page) {
  if (import.meta.env.DEV && !cloudEnabled) {
    const r = await fetch(`/__fixtures/search-${page}.json`)
    return r.ok ? r.json() : { items: [], hasMore: false }
  }
  if (!cloudEnabled) throw new Error('Поиск работает, только когда приложение подключено к облаку.')
  const { data, error } = await supabase.functions.invoke(RECIPE_FUNCTION, { body: { action: 'search', query, page } })
  if (error) {
    let msg = error.message
    try { msg = (await error.context?.json?.())?.error || msg } catch { /* общее сообщение */ }
    if (/не похоже на ссылку/.test(msg)) msg = 'Функцию recipe в Supabase нужно обновить до новой версии.'
    if (/Failed to send|NetworkError|Load failed/i.test(msg)) msg = 'Нет связи с сервером. Проверьте интернет.'
    throw new Error(msg)
  }
  return data
}

export function findSavedByUrl(url) {
  return url ? getCollection(C.recipes).find((r) => r.url === url) : null
}

export function deleteRecipe(id) {
  removeFully(id)
  deleteRecipePhotos(id).catch(() => { /* лишние фото можно убрать в настройках */ })
}

export function saveRecipe(recipe) {
  const existing = findSavedByUrl(recipe.url)
  if (existing) return existing.id
  const id = put(C.recipes, {
    title: recipe.title || 'Рецепт',
    url: recipe.url || '',
    source: recipe.source || '',
    image: recipe.image || '',
    servings: recipe.servings || null,
    time: recipe.time || '',
    description: recipe.description || '',
    ingredients: recipe.ingredients || [],
    steps: recipe.steps || [],
    notes: '',
    favorite: false,
    createdAt: Date.now(),
    photosSaved: false,
    photosBy: deviceId(),
  })
  runPhotoQueue()
  return id
}

/** Текущий список покупок (тот, что открыт на странице «Покупки»), при необходимости создаётся. */
export function peekShoppingList() {
  const lists = [...getCollection(C.lists)].sort((a, b) => (a.order || 0) - (b.order || 0))
  const saved = localStorage.getItem('nd.currentList')
  return lists.find((l) => l.id === saved) || lists[0] || null
}

export function currentShoppingList() {
  const list = peekShoppingList()
  if (list) return list
  const id = createList('Покупки')
  return getCollection(C.lists).find((l) => l.id === id)
}

/** Положить рецепт в список одной позицией с ингредиентами-подпунктами. */
export function addRecipeToList(listId, title, ingredients, servingsNote) {
  batch(() => {
    // само блюдо — не продукт, поэтому в «Часто покупаю» его не засчитываем
    const parentId = put(C.listItems, {
      listId, parentId: null, name: title, groupId: 'g-other', note: servingsNote || '', done: false, order: Date.now(),
    })
    for (const ing of ingredients) {
      const id = addListItem({ listId, parentId, name: ing.name, groupId: null, explicitGroup: false })
      if (id && ing.qty) update(id, { note: ing.qty })
    }
  })
}
