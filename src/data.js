// Модель данных приложения и общие помощники.
import { batch, emptyDeleted, getCollection, getRecord, put, remove, seed, update, newId } from './store'
import { guessGroup } from './dictionary'

// Коллекции
export const C = {
  groups: 'groups', // { name, color, order }
  products: 'products', // каталог: { name, groupId, uses, pinned }
  reminders: 'reminders', // «не забыть»: { name, groupId, order }
  staples: 'staples', // «всегда дома» — что должно быть дома всегда: { name, groupId, order }
  recipes: 'recipes', // { title, url, source, image, servings, time, description, ingredients: [строки], steps: [{ text, image }], notes, favorite, createdAt }
  lists: 'lists', // { name, order, sort: 'added' | 'group' }
  listItems: 'listItems', // { listId, parentId, name, groupId, note, done, order }
  expenses: 'expenses', // { month: 'YYYY-MM', block, name, amount, currency: 'RUB' | 'KZT', done, excluded, order }
  monthNotes: 'monthNotes', // заметки к месяцу в «Тратах», id note-YYYY-MM: { month, text }
  months: 'months', // служебное про месяц в «Тратах», id month-YYYY-MM: { month, copy: 'done' | 'skip' }
  rates: 'rates', // курс месяца, id rate-YYYY-MM: { month, kztPerRub, source: 'cbr' | 'manual', date }
}

export const PALETTE = [
  '#34C759', '#00C7BE', '#30B0C7', '#007AFF', '#5856D6', '#AF52DE',
  '#FF2D55', '#FF3B30', '#FF9500', '#FFCC00', '#A2845E', '#8E8E93',
]

export const NO_GROUP_COLOR = '#8E8E93'

const DEFAULT_GROUPS = [
  ['g-veg', 'Овощи и фрукты', '#34C759'],
  ['g-dairy', 'Молочное и яйца', '#007AFF'],
  ['g-meat', 'Мясо и рыба', '#FF3B30'],
  ['g-bread', 'Хлеб и выпечка', '#FF9500'],
  ['g-grocery', 'Бакалея', '#A2845E'],
  ['g-frozen', 'Заморозка', '#30B0C7'],
  ['g-drinks', 'Напитки', '#5856D6'],
  ['g-sweets', 'Сладкое', '#FF2D55'],
  ['g-house', 'Бытовая химия', '#00C7BE'],
  ['g-other', 'Другое', '#8E8E93'],
]

export function seedDefaults() {
  batch(() => {
    DEFAULT_GROUPS.forEach(([id, name, color], i) => seed(C.groups, id, { name, color, order: i }))
  })
}

export const BLOCKS = [
  { key: 'required', title: 'Обязательные траты' },
  { key: 'natasha', title: 'Наташа' },
  { key: 'other', title: 'Остальное' },
  { key: 'extra', title: 'Доп. траты', extra: true },
]

// ---------- форматирование ----------

const moneyFmt = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 })
export const CURRENCIES = { RUB: '₽', KZT: '₸' }
export const money = (n, currency = 'RUB') => `${moneyFmt.format(Math.round((Number(n) || 0) * 100) / 100)} ${CURRENCIES[currency] || '₽'}`

export function parseAmount(s) {
  const n = Number(String(s ?? '').replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : 0
}

const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь']
// родительный падеж для кнопки «Перенести из октября 2026»
const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']

export const currentMonth = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}
export function shiftMonth(month, delta) {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(y, m - 1 + delta, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}
export function monthLabel(month) {
  const [y, m] = month.split('-').map(Number)
  return `${MONTHS[m - 1]} ${y}`
}
export function monthGenitive(month) {
  const [y, m] = month.split('-').map(Number)
  return `${MONTHS_GEN[m - 1]} ${y}`
}

export const norm = (s) => String(s || '').trim().toLowerCase().replace(/ё/g, 'е')

// ---------- группы и каталог ----------

export function sortedGroups(groups) {
  return [...groups].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name, 'ru'))
}

export function groupColor(groupsById, groupId) {
  return groupsById.get(groupId)?.color || NO_GROUP_COLOR
}

export function findProduct(name) {
  const n = norm(name)
  return getCollection(C.products).find((p) => norm(p.name) === n) || null
}

/** Учесть покупку товара в каталоге (для карусели «Часто покупаю»). */
export function touchProduct(name, groupId, explicitGroup) {
  const p = findProduct(name)
  if (p) {
    update(p.id, { uses: (p.uses || 0) + 1, ...(explicitGroup && groupId ? { groupId } : {}) })
  } else {
    put(C.products, { name: name.trim(), groupId: groupId || 'g-other', uses: 1, pinned: false })
  }
}

/** Отменить подсчёт покупки (продукт убрали из списка сразу после добавления). */
export function untouchProduct(name) {
  const p = findProduct(name)
  if (p && (p.uses || 0) > 0) update(p.id, { uses: p.uses - 1 })
}

/** Группа по словарю, если такая группа существует (её могли удалить). */
function dictionaryGroup(name) {
  const g = guessGroup(name)
  return g && getRecord(g) ? g : null
}

/** Группа для нового элемента: выбранная → из каталога → из «Не забыть» → по словарю → «Другое». */
export function resolveGroup(name, chosenGroupId) {
  if (chosenGroupId) return chosenGroupId
  return findProduct(name)?.groupId || findReminder(name)?.groupId || dictionaryGroup(name) || 'g-other'
}

/** Сменить группу элемента списка и запомнить её для этого продукта в каталоге. */
export function setItemGroup(itemId, groupId) {
  const item = getRecord(itemId)
  if (!item) return
  batch(() => {
    update(itemId, { groupId })
    const p = findProduct(item.name)
    if (p) update(p.id, { groupId })
    else put(C.products, { name: item.name, groupId, uses: 0, pinned: false })
  })
}

/**
 * Один раз перекрасить то, что раньше без выбора группы попало в «Другое»,
 * если словарь теперь узнаёт продукт.
 */
export function recolorUnknown() {
  batch(() => {
    for (const col of [C.products, C.reminders, C.listItems]) {
      for (const r of getCollection(col)) {
        if (r.groupId && r.groupId !== 'g-other' && getRecord(r.groupId)) continue
        const g = dictionaryGroup(r.name)
        if (g) update(r.id, { groupId: g })
      }
    }
  })
}

/** Порядок в списке: невыполненные группы с подпунктами → продукты по цвету → выполненные. */
export function sortItems(items, allItems, groupsById) {
  const hasKids = new Set(allItems.filter((i) => i.parentId).map((i) => i.parentId))
  const groupOrder = (i) => groupsById.get(i.groupId)?.order ?? 999
  return [...items].sort((a, b) =>
    Number(a.done) - Number(b.done) ||
    Number(hasKids.has(b.id)) - Number(hasKids.has(a.id)) ||
    groupOrder(a) - groupOrder(b) ||
    (a.order || 0) - (b.order || 0))
}

/**
 * Объединить одинаковые названия («Молоко» и «молоко») в каталоге, «Не забыть» или «Всегда дома».
 * Остаётся запись keepId, иначе самая ранняя — на обоих телефонах одна и та же.
 */
export function mergeDuplicates(collection, keepId = null) {
  const byName = new Map()
  for (const r of getCollection(collection)) {
    const n = norm(r.name)
    if (!byName.has(n)) byName.set(n, [])
    byName.get(n).push(r)
  }
  batch(() => {
    for (const same of byName.values()) {
      if (same.length < 2) continue
      same.sort((a, b) => Number(b.id === keepId) - Number(a.id === keepId) || (a.order || 0) - (b.order || 0) || (a.id < b.id ? -1 : 1))
      const [keep, ...extra] = same
      const patch = {}
      if (collection === C.products) {
        patch.uses = same.reduce((n, r) => n + (r.uses || 0), 0)
        if (keep.id !== keepId) patch.pinned = same.some((r) => r.pinned)
      }
      if (keep.id !== keepId && (!keep.groupId || keep.groupId === 'g-other')) {
        patch.groupId = extra.find((r) => r.groupId && r.groupId !== 'g-other')?.groupId || 'g-other'
      }
      if (Object.keys(patch).length) update(keep.id, patch)
      extra.forEach((r) => remove(r.id))
    }
  })
}

/** Порядок в данных: убрать двойников и содержимое удалённых рецептов. Если всё в порядке, ничего не пишет. */
export function tidyUp() {
  batch(() => {
    for (const col of [C.products, C.reminders, C.staples]) mergeDuplicates(col)
    emptyDeleted(C.recipes)
  })
}

function findReminder(name) {
  const n = norm(name)
  return getCollection(C.reminders).find((r) => norm(r.name) === n) || null
}

// ---------- списки покупок ----------

export function createList(name) {
  const lists = getCollection(C.lists)
  const order = Math.max(0, ...lists.map((l) => l.order || 0)) + 1
  return put(C.lists, { name: name.trim(), order, sort: 'added' })
}

export function addListItem({ listId, parentId = null, name, groupId, explicitGroup }) {
  const clean = name.trim()
  if (!clean) return null
  let id
  batch(() => {
    const gid = resolveGroup(clean, groupId)
    id = put(C.listItems, { listId, parentId, name: clean, groupId: gid, note: '', done: false, order: Date.now() })
    touchProduct(clean, gid, explicitGroup)
    if (parentId) refreshParentDone(parentId)
  })
  return id
}

/** Добавить то, что ввели вручную. Если такое уже есть здесь и ещё не куплено — не повторяем, а говорим об этом. */
export function addTypedItem({ listId, parentId = null, name, groupId, explicitGroup }) {
  const n = norm(name)
  const same = getCollection(C.listItems)
    .find((i) => i.listId === listId && (i.parentId || null) === parentId && !i.done && norm(i.name) === n)
  if (!same) {
    addListItem({ listId, parentId, name, groupId, explicitGroup })
    return null
  }
  if (explicitGroup && groupId && groupId !== same.groupId) setItemGroup(same.id, groupId)
  return { note: `«${same.name}» здесь уже есть` }
}

export function childrenOf(items, parentId) {
  return items.filter((i) => (i.parentId || null) === parentId)
}

function descendants(allItems, id) {
  const out = []
  const stack = [id]
  while (stack.length) {
    const cur = stack.pop()
    for (const i of allItems) {
      if (i.parentId === cur) {
        out.push(i)
        stack.push(i.id)
      }
    }
  }
  return out
}

/** Отметить/снять отметку; для группы — вместе со всеми подпунктами. */
export function setItemDone(id, done) {
  const all = getCollection(C.listItems)
  const item = all.find((i) => i.id === id)
  if (!item) return
  // купленное больше не нужно держать в «Не забыть»
  const patch = (it) => (done && it.remind ? { done, remind: false } : { done })
  batch(() => {
    update(id, patch(item))
    for (const d of descendants(all, id)) if (d.done !== done || (done && d.remind)) update(d.id, patch(d))
    if (item.parentId) refreshParentDone(item.parentId)
  })
}

/** Группа считается купленной, когда куплены все её подпункты. */
function refreshParentDone(parentId) {
  const all = getCollection(C.listItems)
  const parent = getRecord(parentId)
  if (!parent) return
  const kids = all.filter((i) => i.parentId === parentId)
  const done = kids.length > 0 && kids.every((k) => k.done)
  if (parent.done !== done) update(parentId, done && parent.remind ? { done, remind: false } : { done })
  if (parent.parentId) refreshParentDone(parent.parentId)
}

export function deleteListItem(id) {
  const all = getCollection(C.listItems)
  const item = all.find((i) => i.id === id)
  batch(() => {
    for (const d of descendants(all, id)) remove(d.id)
    remove(id)
    if (item?.parentId) refreshParentDone(item.parentId)
  })
}

export function deleteList(listId) {
  batch(() => {
    for (const i of getCollection(C.listItems)) if (i.listId === listId) remove(i.id)
    remove(listId)
  })
}

export function deleteDoneItems(listId) {
  const all = getCollection(C.listItems)
  batch(() => {
    for (const i of all) if (i.listId === listId && i.done && !i.parentId) deleteListItem(i.id)
  })
}

export function uncheckAll(listId) {
  batch(() => {
    for (const i of getCollection(C.listItems)) if (i.listId === listId && i.done) update(i.id, { done: false })
  })
}

export function progress(allItems, id) {
  const kids = allItems.filter((i) => i.parentId === id)
  return { total: kids.length, done: kids.filter((k) => k.done).length }
}

// ---------- траты ----------

const expenseKey = (e) => `${e.block}|${norm(e.name)}`

/** Позиции месяца from, которых ещё нет в месяце to (сравниваем блок и название, с учётом повторов). */
function notCopied(all, from, to) {
  const have = new Map()
  for (const e of all) if (e.month === to) have.set(expenseKey(e), (have.get(expenseKey(e)) || 0) + 1)
  return all.filter((e) => {
    if (e.month !== from || e.block === 'extra') return false
    const n = have.get(expenseKey(e)) || 0
    if (n > 0) have.set(expenseKey(e), n - 1)
    return n === 0
  })
}

const monthId = (month) => `month-${month}`

/** Из какого месяца предложить перенос позиций или null, если предлагать не нужно. */
export function copySource(all, months, month) {
  const from = all.reduce((best, e) => (e.month < month && e.block !== 'extra' && e.month > best ? e.month : best), '')
  if (!from) return null
  const mark = months.find((m) => m.id === monthId(month))?.copy
  if (mark === 'skip') return null
  if (!all.some((e) => e.month === month && e.block !== 'extra')) return from // «Доп. траты» не считаются
  if (mark || month < currentMonth()) return null
  // месяц уже начали заполнять: предлагаем, пока в нём нет большей части прошлого месяца
  const total = all.filter((e) => e.month === from && e.block !== 'extra').length
  return notCopied(all, from, month).length > total / 2 ? from : null
}

export function markMonthCopy(month, copy) {
  put(C.months, { month, copy }, monthId(month))
}

export function copyExpensesFromMonth(from, to) {
  const src = notCopied(getCollection(C.expenses), from, to)
  batch(() => {
    for (const e of src) {
      put(C.expenses, {
        month: to, block: e.block, name: e.name, amount: e.amount, currency: e.currency || 'RUB',
        done: false, excluded: !!e.excluded, order: e.order,
      })
    }
    markMonthCopy(to, 'done')
  })
  return src.length
}

/** Сумма позиции в рублях по курсу месяца (kztPerRub — сколько тенге в 1 рубле). Без курса тенге не считаются. */
export function toRub(e, kztPerRub) {
  const amount = Number(e.amount) || 0
  if ((e.currency || 'RUB') === 'RUB') return amount
  return kztPerRub > 0 ? amount / kztPerRub : 0
}

/** Итоги в рублях, плюс разбивка по валютам (в исходных деньгах) — для строки «из них … ₽ + … ₸». */
export function expenseTotals(items, kztPerRub) {
  const counted = items.filter((e) => !e.excluded)
  const sum = (arr) => arr.reduce((s, e) => s + toRub(e, kztPerRub), 0)
  const byCurrency = { RUB: 0, KZT: 0 }
  for (const e of counted) byCurrency[e.currency || 'RUB'] += Number(e.amount) || 0
  // после пересчёта тенге копейки ничего не значат — округляем до рубля
  const round = byCurrency.KZT ? Math.round : (n) => n
  return { total: round(sum(counted)), done: round(sum(counted.filter((e) => e.done))), byCurrency }
}

// ---------- курс месяца ----------

export const rateId = (month) => `rate-${month}`

/** Курс ЦБ, взятый ещё до начала месяца: временный, с началом месяца обновится. Введённый вручную не трогаем. */
const isEarlyRate = (r) => r.source === 'cbr' && Boolean(r.date) && r.date.slice(0, 7) < r.month

/** Курс месяца: свой, иначе ближайший более ранний (как временный). */
export function monthRate(rates, month) {
  const own = rates.find((r) => r.month === month && r.kztPerRub > 0)
  if (own) return { ...own, own: !isEarlyRate(own) }
  const earlier = rates.filter((r) => r.month < month && r.kztPerRub > 0).sort((a, b) => (a.month < b.month ? 1 : -1))[0]
  return earlier ? { ...earlier, own: false } : null
}

/** Курс тенге по Центробанку: сколько тенге в 1 рубле. Запасной источник — open.er-api.com. */
export async function fetchCbrRate() {
  try {
    const r = await fetch('https://www.cbr-xml-daily.ru/daily_json.js', { cache: 'no-store' })
    const j = await r.json()
    const v = j?.Valute?.KZT
    if (v?.Value > 0) return { kztPerRub: v.Nominal / v.Value, date: String(j.Date || '').slice(0, 10), source: 'cbr' }
  } catch { /* пробуем запасной */ }
  const r = await fetch('https://open.er-api.com/v6/latest/RUB', { cache: 'no-store' })
  const j = await r.json()
  const k = j?.rates?.KZT
  if (!(k > 0)) throw new Error('Курс не получен')
  return { kztPerRub: k, date: new Date((j.time_last_update_unix || Date.now() / 1000) * 1000).toISOString().slice(0, 10), source: 'cbr' }
}

/** Подставить курс месяца автоматически. Пишется с минимальной датой — ручная правка всегда важнее. */
export async function ensureMonthRate(month) {
  if (month > currentMonth()) return // месяц ещё не начался — его курс пока неизвестен
  const fits = () => { const r = getRecord(rateId(month)); return r && !isEarlyRate(r) }
  if (fits()) return
  const rate = await fetchCbrRate()
  if (fits()) return // пока загружали, курс уже появился
  const early = getRecord(rateId(month))
  if (!early) seed(C.rates, rateId(month), { month, ...rate })
  else if (early.date !== rate.date) put(C.rates, { month, ...rate }, rateId(month))
}

/** Сохранить курс вручную (или обновить по ЦБ по кнопке). */
export function setMonthRate(month, kztPerRub, source = 'manual', date = new Date().toISOString().slice(0, 10)) {
  put(C.rates, { month, kztPerRub, source, date }, rateId(month))
}

const rateFmt = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 })
export const formatRate = (k) => rateFmt.format(k)

export { newId }
