// Меню на неделю: какие блюда на какой день и продукты для них.
import { batch, getCollection, put, remove, undoable, update } from './store'
import { C, productKey } from './data'
import { scaleQty, splitIngredient, sumQty } from './quantity'
import { addRecipeToList, isSection } from './recipes'

// ---------- дни ----------

const key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const toDate = (day, plus = 0) => {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d + plus)
}

export const today = () => key(new Date())
export const addDays = (day, n) => key(toDate(day, n))

/** Семь дней недели, с понедельника. shift: 0 — текущая, 1 — следующая, -1 — прошлая. */
export function weekDays(shift = 0, from = today()) {
  const monday = addDays(from, -((toDate(from).getDay() + 6) % 7) + shift * 7)
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i))
}

const weekdayFmt = new Intl.DateTimeFormat('ru-RU', { weekday: 'long' })
const dateFmt = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' })
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1)

export const weekday = (day) => capital(weekdayFmt.format(toDate(day)))
export const dayDate = (day) => dateFmt.format(toDate(day))
/** «Сегодня, 25 декабря», «Суббота, 26 декабря» */
export const dayLabel = (day) => `${day === today() ? 'Сегодня' : day === addDays(today(), 1) ? 'Завтра' : weekday(day)}, ${dayDate(day)}`
/** «21–27 декабря», «28 декабря – 3 января» */
export function weekLabel(days) {
  const [a, b] = [days[0], days[6]]
  return a.slice(0, 7) === b.slice(0, 7) ? `${toDate(a).getDate()}–${dayDate(b)}` : `${dayDate(a)} – ${dayDate(b)}`
}

// ---------- блюда ----------

export const sortDishes = (dishes) => [...dishes].sort((a, b) =>
  (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) || (a.order || 0) - (b.order || 0))

/** Добавить блюдо: по рецепту из книги или просто названием. inList — продукты уже отправлены в покупки. */
export function addDish(date, { recipe = null, title = '', servings = null, inList = false }) {
  return put(C.menu, {
    date, recipeId: recipe?.id || null, title: (recipe?.title || title).trim(),
    servings: recipe ? servings || recipe.servings || null : null, inList, order: Date.now(),
  })
}

export const deleteDish = (dish, title) => undoable(`«${title}» убрано из меню`, () => remove(dish.id))

// ---------- продукты ----------

/** Вода и прочее, что обычно не покупают. */
export const isWater = (name) => /^(вода|кипяток|лёд|лед)(?![а-яё])/i.test(name)

/** Продукты блюда с количеством на выбранные порции. */
function dishProducts(dish, recipe) {
  const factor = recipe.servings && dish.servings ? dish.servings / recipe.servings : 1
  return (recipe.ingredients || []).filter((line) => !isSection(line)).map((line) => {
    const { name, qty } = splitIngredient(line)
    return { name, qty: scaleQty(qty, factor), key: productKey(name) }
  })
}

/** Общий список продуктов на несколько блюд: одинаковые сложены. [{ key, name, qty, dishes }] */
export function mergeProducts(pairs) {
  const rows = new Map()
  for (const { dish, recipe } of pairs) {
    for (const p of dishProducts(dish, recipe)) {
      if (!rows.has(p.key)) rows.set(p.key, { key: p.key, name: p.name, qtys: [], dishes: new Set() })
      rows.get(p.key).qtys.push(p.qty)
      rows.get(p.key).dishes.add(dish.id)
    }
  }
  return [...rows.values()]
    .map((r) => ({ key: r.key, name: r.name, qty: sumQty(r.qtys), dishes: r.dishes.size }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'))
}

/** Отправить продукты в покупки: каждое блюдо — отдельной позицией, как из рецепта. wanted(key) — покупаем ли продукт. */
export function sendToList(listId, pairs, wanted) {
  batch(() => {
    for (const { dish, recipe } of pairs) {
      const products = dishProducts(dish, recipe).filter((p) => wanted(p.key))
      const servings = dish.servings || recipe.servings
      if (products.length) addRecipeToList(listId, recipe.title, products, servings ? `на ${servings} порц.` : '')
      update(dish.id, { inList: true })
    }
  })
}

export const dishesOn = (day) => sortDishes(getCollection(C.menu).filter((d) => d.date === day))
