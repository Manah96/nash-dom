import { beforeEach, describe, expect, it } from 'vitest'
import { canUndo, getCollection, getRecord, put, undoable, undoLast } from '../src/store'
import {
  C, addListItem, addTypedItem, createList, deleteDoneItems, deleteListItem, findProduct, flatProducts, mergeDuplicates, resolveGroup, setItemDone, setItemsDone, uncheckAll,
} from '../src/data'
import { addRecipeToList } from '../src/recipes'
import { clean } from './helpers'

let list
beforeEach(async () => { await clean(); list = createList('Покупки') })
const items = () => getCollection(C.listItems)
const add = (name, parentId = null) => addListItem({ listId: list, parentId, name })
const uses = (name) => findProduct(name)?.uses

describe('Список', () => {
  it('одно и то же дважды не добавляется, купленное — можно снова', () => {
    addTypedItem({ listId: list, name: 'Молоко' })
    expect(addTypedItem({ listId: list, name: ' молоко ' }).note).toContain('уже есть')
    expect(items()).toHaveLength(1)
    setItemDone(items()[0].id, true)
    expect(addTypedItem({ listId: list, name: 'Молоко' })).toBe(null)
    expect(items()).toHaveLength(2)
  })
  it('группа определяется по словарю и запоминается', () => {
    expect(resolveGroup('Молоко')).toBe('g-dairy')
    expect(resolveGroup('Штуковина')).toBe('g-other')
  })
  it('отметка блюда отмечает продукты и наоборот', () => {
    const dish = add('Салат'); const a = add('Огурцы', dish); const b = add('Помидоры', dish)
    setItemDone(dish, true)
    expect([getRecord(a).done, getRecord(b).done]).toEqual([true, true])
    setItemDone(a, false)
    expect(getRecord(dish).done).toBe(false)
    setItemDone(a, true)
    expect(getRecord(dish).done).toBe(true)
  })
  it('удаление блюда удаляет продукты, «Вернуть» возвращает всё', () => {
    const dish = add('Салат'); add('Огурцы', dish)
    undoable('удалено', () => deleteListItem(dish))
    expect(items()).toHaveLength(0)
    expect(canUndo(dish)).toBe(true)
    undoLast()
    expect(items()).toHaveLength(2)
  })
  it('удаление купленного не трогает остальное', () => {
    const a = add('Хлеб'); add('Соль')
    setItemDone(a, true)
    deleteDoneItems(list)
    expect(items().map((i) => i.name)).toEqual(['Соль'])
  })
})

describe('«Часто покупаю»', () => {
  it('считается купленное, а не добавленное; снятая отметка вычитается', () => {
    const id = add('Хлеб')
    expect(uses('Хлеб')).toBe(0)
    setItemDone(id, true)
    expect(uses('Хлеб')).toBe(1)
    setItemDone(id, false)
    expect(uses('Хлеб')).toBe(0)
  })
  it('повторное использование списка — новая покупка', () => {
    const id = add('Хлеб')
    setItemDone(id, true); uncheckAll(list); setItemDone(id, true)
    expect(uses('Хлеб')).toBe(2)
  })
  it('один продукт из двух блюд, купленный разом, — одна покупка', () => {
    const a = add('Морковь', add('Борщ')); const b = add('Морковь', add('Плов'))
    setItemsDone([a, b], true)
    expect(uses('Морковь')).toBe(1)
  })
})

describe('«Все продукты»', () => {
  it('одинаковые из разных блюд — одной строкой, порядок слов не важен', () => {
    addRecipeToList(list, 'Борщ', [{ name: 'Масло сливочное', qty: '10 г' }, { name: 'Свёкла', qty: '' }], 'на 4 порц.')
    addRecipeToList(list, 'Плов', [{ name: 'Сливочное масло', qty: '20 г' }], '')
    const rows = flatProducts(items())
    expect(rows).toHaveLength(2)
    expect(rows.find((r) => r.items.length === 2).items.map((x) => x.dish).sort()).toEqual(['Борщ', 'Плов'])
  })
})

it('двойники в каталоге объединяются, счётчики складываются', () => {
  put(C.products, { name: 'Кефир', groupId: 'g-other', uses: 2 })
  put(C.products, { name: 'кефир', groupId: 'g-dairy', uses: 3, pinned: true })
  mergeDuplicates(C.products)
  const left = getCollection(C.products).filter((p) => /кефир/i.test(p.name))
  expect(left).toHaveLength(1)
  expect(left[0]).toMatchObject({ uses: 5, groupId: 'g-dairy', pinned: true })
})
