import { beforeEach, describe, expect, it } from 'vitest'
import { getCollection, getRecord, put } from '../src/store'
import { C, createList } from '../src/data'
import { addDish, dayLabel, isWater, mergeProducts, sendToList, weekDays, weekLabel } from '../src/menu'
import { clean, setToday } from './helpers'

beforeEach(clean)

describe('Недели', () => {
  it('начинаются с понедельника, в том числе в воскресенье и через год', () => {
    expect(weekDays(0, '2026-12-27')[0]).toBe('2026-12-21')
    expect(weekDays(0, '2026-12-28')[0]).toBe('2026-12-28')
    expect(weekDays(1, '2026-12-25')[6]).toBe('2027-01-03')
  })
  it('подписи', () => {
    setToday('2026-12-25T12:00:00')
    expect(weekLabel(weekDays(0))).toBe('21–27 декабря')
    expect(weekLabel(weekDays(1))).toBe('28 декабря – 3 января')
    expect(dayLabel('2026-12-26')).toBe('Завтра, 26 декабря')
  })
})

it('вода не покупается, а водоросли — да', () => {
  expect(isWater('Вода')).toBe(true)
  expect(isWater('Водоросли нори')).toBe(false)
})

it('продукты дня складываются с учётом порций и уходят в список по блюдам', () => {
  const list = createList('Покупки')
  const pancakes = getRecord(put(C.recipes, { title: 'Блины', servings: 4, ingredients: ['Мука - 200 г', 'Молоко - 500 мл', 'Для подачи:', 'Вода - 100 мл'] }))
  const omelette = getRecord(put(C.recipes, { title: 'Омлет', servings: 2, ingredients: ['Молоко - 100 мл'] }))
  const pairs = [
    { dish: getRecord(addDish('2026-12-26', { recipe: pancakes, servings: 8 })), recipe: pancakes },
    { dish: getRecord(addDish('2026-12-26', { recipe: omelette })), recipe: omelette },
  ]
  expect(mergeProducts(pairs).map((p) => [p.name, p.qty])).toEqual([['Вода', '200 мл'], ['Молоко', '1,1 л'], ['Мука', '400 г']])
  sendToList(list, pairs, (key) => key !== 'вода')
  const items = getCollection(C.listItems)
  expect(items.filter((i) => !i.parentId).map((i) => [i.name, i.note])).toEqual([['Блины', 'на 8 порц.'], ['Омлет', 'на 2 порц.']])
  expect(items.some((i) => i.name === 'Вода')).toBe(false)
  expect(getCollection(C.menu).every((d) => d.inList)).toBe(true)
})
