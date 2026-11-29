// Модель данных приложения и общие помощники.
import { batch, getCollection, getRecord, put, remove, seed, update, newId } from './store'
import { guessGroup } from './dictionary'

// Коллекции
export const C = {
  groups: 'groups', // { name, color, order }
  products: 'products', // каталог: { name, groupId, uses, pinned }
  reminders: 'reminders', // «не забыть»: { name, groupId, order }
  lists: 'lists', // { name, order, sort: 'added' | 'group' }
  listItems: 'listItems', // { listId, parentId, name, groupId, note, done, order }
  expenses: 'expenses', // { month: 'YYYY-MM', block, name, amount, done, excluded, order }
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
export const money = (n) => `${moneyFmt.format(Math.round((Number(n) || 0) * 100) / 100)} ₽`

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

export function copyExpensesFromMonth(from, to) {
  const src = getCollection(C.expenses).filter((e) => e.month === from && e.block !== 'extra')
  batch(() => {
    for (const e of src) {
      put(C.expenses, { month: to, block: e.block, name: e.name, amount: e.amount, done: false, excluded: !!e.excluded, order: e.order })
    }
  })
  return src.length
}

export function expenseTotals(items) {
  const counted = items.filter((e) => !e.excluded)
  const sum = (arr) => arr.reduce((s, e) => s + (Number(e.amount) || 0), 0)
  return { total: sum(counted), done: sum(counted.filter((e) => e.done)) }
}

export { newId }
