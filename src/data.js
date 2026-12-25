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
  menu: 'menu', // меню на неделю: { date: 'YYYY-MM-DD', recipeId | null, title, servings, inList, order }; inList — продукты уже отправлены в покупки
  lists: 'lists', // { name, order, sort: 'added' | 'group' }
  listItems: 'listItems', // { listId, parentId, name, groupId, note, done, order, cnt }; cnt = 1 — эта покупка уже засчитана в «Часто покупаю», 0 — ещё нет
  expenses: 'expenses', // { month: 'YYYY-MM', block, name, amount, currency: 'RUB' | 'KZT', done, excluded, order, dueDay }; dueDay — оплатить до этого числа (1–31) или null
  monthNotes: 'monthNotes', // заметки к месяцу в «Тратах», id note-YYYY-MM: { month, text }
  months: 'months', // служебное про месяц в «Тратах», id month-YYYY-MM: { month, copy: 'done' | 'skip', checked }; checked — неотмеченное проверили
  incomes: 'incomes', // общий доход месяца, id income-YYYY-MM: { month, amount | null, currency }
  savings: 'savings', // одна запись savings: { amount, month, currency } — сколько было накоплено на начало month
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

const moneyFmt = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })
const kopecksFmt = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const CURRENCIES = { RUB: '₽', KZT: '₸' }
/** «45 250 ₽», «45 250,50 ₽»; пробел перед знаком неразрывный, чтобы «₽» не уезжал на другую строку. */
export const money = (n, currency = 'RUB') => {
  const v = Math.round((Number(n) || 0) * 100) / 100
  return `${(Number.isInteger(v) ? moneyFmt : kopecksFmt).format(v)}\u00a0${CURRENCIES[currency] || '₽'}`
}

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
/** «ноябрём 2026» — для «Сравнить с …» */
export function monthInstrumental(month) {
  const [y, m] = month.split('-').map(Number)
  const stem = MONTHS_GEN[m - 1].slice(0, -1)
  return `${stem}${m === 3 || m === 8 ? 'ом' : m === 1 || m === 2 || m >= 9 ? 'ём' : 'ем'} ${y}`
}
/** «ноябре 2026» — для «чем в …» */
export function monthPrepositional(month) {
  const [y, m] = month.split('-').map(Number)
  return `${MONTHS_GEN[m - 1].slice(0, -1)}е ${y}`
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

/** Запомнить товар в каталоге (подсказки, группа). Покупкой это ещё не считается. */
function rememberProduct(name, groupId, explicitGroup) {
  const p = findProduct(name)
  if (!p) put(C.products, { name: name.trim(), groupId: groupId || 'g-other', uses: 0, pinned: false })
  else if (explicitGroup && groupId && p.groupId !== groupId) update(p.id, { groupId })
}

function addUses(name, groupId, delta) {
  const p = findProduct(name)
  if (p) update(p.id, { uses: Math.max(0, (p.uses || 0) + delta) })
  else if (delta > 0) put(C.products, { name: name.trim(), groupId: groupId || 'g-other', uses: delta, pinned: false })
}

/** Снять покупку, засчитанную по старому правилу — ещё при добавлении в список. */
export const untouchProduct = (name) => addUses(name, null, -1)

/** Ключ продукта без учёта порядка слов: «Сливочное масло» и «Масло сливочное» — одно и то же. */
export const productKey = (name) => norm(name).split(/\s+/).sort().join(' ')

/**
 * Засчитать покупку при отметке и снять при её отмене. Возвращает новое значение cnt.
 * У записей без cnt (добавлены раньше) покупка была засчитана ещё при добавлении.
 * seen — что уже засчитали за это нажатие: морковь из двух рецептов — одна покупка.
 */
function countPurchase(item, done, seen) {
  if (!done) {
    if (item.cnt !== 0) addUses(item.name, item.groupId, -1)
    return 0
  }
  const n = productKey(item.name)
  const first = !seen.has(n)
  seen.add(n)
  if (item.cnt === undefined) return 1
  if (!first) return 0
  addUses(item.name, item.groupId, 1)
  return 1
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
    id = put(C.listItems, { listId, parentId, name: clean, groupId: gid, note: '', done: false, cnt: 0, order: Date.now() })
    rememberProduct(clean, gid, explicitGroup)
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
export function setItemDone(id, done, seen = new Set()) {
  const all = getCollection(C.listItems)
  const item = all.find((i) => i.id === id)
  if (!item) return
  const groups = new Set(all.map((i) => i.parentId).filter(Boolean)) // у кого есть подпункты — не продукт
  const apply = (it) => {
    const patch = { done }
    if (done && it.remind) patch.remind = false // купленное больше не нужно держать в «Не забыть»
    if (it.done !== done && !groups.has(it.id)) patch.cnt = countPurchase(it, done, seen)
    update(it.id, patch)
  }
  batch(() => {
    apply(item)
    for (const d of descendants(all, id)) if (d.done !== done || (done && d.remind)) apply(d)
    if (item.parentId) refreshParentDone(item.parentId)
  })
}

/** Отметить одно и то же сразу в нескольких блюдах. */
export function setItemsDone(ids, done) {
  const seen = new Set()
  batch(() => ids.forEach((id) => setItemDone(id, done, seen)))
}

/**
 * Все продукты списка без деления на блюда: одинаковые — одной строкой.
 * [{ key, name, groupId, order, done, remind, items: [{ item, dish }] }]; если часть уже куплена, показываем остальное.
 */
export function flatProducts(items) {
  const byId = new Map(items.map((i) => [i.id, i]))
  const groups = new Set(items.map((i) => i.parentId).filter(Boolean))
  const rows = new Map()
  for (const item of items) {
    if (groups.has(item.id)) continue
    const key = productKey(item.name)
    if (!rows.has(key)) rows.set(key, [])
    rows.get(key).push({ item, dish: byId.get(item.parentId)?.name || '' })
  }
  return [...rows].map(([key, all]) => {
    const left = all.filter((x) => !x.item.done)
    const shown = left.length ? left : all
    const first = shown[0].item
    return {
      key, name: first.name, groupId: first.groupId, order: first.order, done: !left.length,
      remind: shown.some((x) => x.item.remind), items: shown,
    }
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
    for (const i of getCollection(C.listItems)) if (i.listId === listId && i.done) update(i.id, { done: false, cnt: 0 })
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

/**
 * Срок оплаты неоплаченной позиции: { text, level } или null. level: 'late' — просрочено, 'soon' — сегодня-послезавтра.
 * Если в месяце нет такого числа (31-е в ноябре), срок — последний день. Так же считает push_due в supabase/push-due.sql.
 */
export function dueInfo(e, now = new Date()) {
  if (!e.dueDay || e.done || e.excluded) return null
  const [y, m] = e.month.split('-').map(Number)
  const day = Math.min(e.dueDay, new Date(y, m, 0).getDate())
  const left = Math.round((Date.UTC(y, m - 1, day) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400_000)
  if (left < 0) return { text: `просрочено, надо было до ${day}-го`, level: 'late' }
  if (left <= 2) return { text: `оплатить ${['сегодня', 'завтра', 'послезавтра'][left]}`, level: 'soon' }
  return { text: `до ${day}-го`, level: '' }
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
  const id = monthId(month)
  if (getRecord(id)) update(id, { copy })
  else put(C.months, { month, copy }, id)
}

/** Последний месяц с позициями до указанного. */
export function previousMonth(all, month) {
  return all.reduce((best, e) => (e.month < month && e.month > best ? e.month : best), '') || null
}

/** Суммы двух месяцев по блокам: [{ key, title, before, now }]; field — 'done' (потрачено) или 'total' (запланировано). */
export function compareMonths(all, rates, from, to, field) {
  const kTo = monthRate(rates, to)?.kztPerRub
  const kFrom = monthRate(rates, from)?.kztPerRub || kTo
  const known = new Set(BLOCKS.map((b) => b.key))
  const sum = (month, block, k) => expenseTotals(
    all.filter((e) => e.month === month && (known.has(e.block) ? e.block : 'other') === block), k)[field]
  return BLOCKS.map((b) => ({ key: b.key, title: b.title, before: sum(from, b.key, kFrom), now: sum(to, b.key, kTo) }))
}

/**
 * Суммы по месяцам подряд, от старых к новым: [{ month, sum, empty }] — не больше count и не позже текущего месяца.
 * block: null — все блоки. empty — в месяце нет ни одной позиции (для выбранного блока).
 */
export function monthlyTotals(all, rates, field, block = null, count = 12) {
  const last = currentMonth()
  const first = all.reduce((min, e) => (e.month < min ? e.month : min), last)
  const known = new Set(BLOCKS.map((b) => b.key))
  const out = []
  for (let month = last; month >= first && out.length < count; month = shiftMonth(month, -1)) {
    const items = all.filter((e) => e.month === month && (!block || (known.has(e.block) ? e.block : 'other') === block))
    const k = monthRateOrNear(rates, month)?.kztPerRub
    out.unshift({ month, sum: expenseTotals(items, k)[field], empty: !items.length })
  }
  return out
}

export function copyExpensesFromMonth(from, to) {
  const src = notCopied(getCollection(C.expenses), from, to)
  batch(() => {
    for (const e of src) {
      put(C.expenses, {
        month: to, block: e.block, name: e.name, amount: e.amount, currency: e.currency || 'RUB',
        done: false, excluded: !!e.excluded, order: e.order, dueDay: e.dueDay || null,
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

/** То же, но если курса ещё не было — ближайший более поздний. */
export function monthRateOrNear(rates, month) {
  return monthRate(rates, month)
    || rates.filter((r) => r.month > month && r.kztPerRub > 0).sort((a, b) => (a.month < b.month ? -1 : 1))[0] || null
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
