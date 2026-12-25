// Приложение целиком: каждая страница открывается, главные кнопки работают.
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../src/App'
import { getCollection, put } from '../src/store'
import { C, addListItem, createList, currentMonth, monthLabel, shiftMonth } from '../src/data'
import { addDish, today } from '../src/menu'
import { clean } from './helpers'

let root
let errors
beforeEach(async () => {
  localStorage.clear(); sessionStorage.clear()
  await clean()
  errors = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(async () => {
  await act(async () => root?.unmount())
  document.body.innerHTML = ''
  errors.mockRestore()
})

async function open() {
  const el = document.body.appendChild(document.createElement('div'))
  root = createRoot(el)
  await act(async () => root.render(<App />))
}
const buttons = () => [...document.querySelectorAll('button')]
async function click(text) {
  const b = buttons().find((x) => x.textContent.trim().startsWith(text) || (x.getAttribute('aria-label') || '').startsWith(text))
  if (!b) throw new Error(`Нет кнопки «${text}»`)
  await act(async () => b.click())
}
const tab = (name) => act(async () => [...document.querySelectorAll('.tabbar button')].find((b) => b.textContent === name).click())
const text = () => document.body.textContent

describe('Страницы', () => {
  it('все открываются без ошибок — и пустые', async () => {
    await open()
    for (const [name, sign] of [['Покупки', 'Не забыть'], ['Рецепты', 'Моя книга'], ['Траты', 'Необходимая сумма'], ['Настройки', 'Синхронизация']]) {
      await tab(name)
      expect(text()).toContain(sign)
    }
    expect(errors).not.toHaveBeenCalled()
  })
  it('покупка отмечается, «Все продукты» работает', async () => {
    const list = createList('Ашан')
    const dish = addListItem({ listId: list, name: 'Салат' })
    addListItem({ listId: list, parentId: dish, name: 'Огурцы' })
    await open()
    await click('Все продукты')
    await click('Отметить «Огурцы»')
    expect(getCollection(C.listItems).every((i) => i.done)).toBe(true)
  })
  it('траты показывают позицию и срок', async () => {
    put(C.expenses, { month: currentMonth(), block: 'required', name: 'Квартплата', amount: 5000, currency: 'RUB', done: false, excluded: false, order: 1, dueDay: new Date().getDate() })
    await open()
    await tab('Траты')
    expect(text()).toContain('Квартплата')
    expect(text()).toContain('оплатить сегодня')
  })
  it('график трат: открывается и ведёт в выбранный месяц', async () => {
    const past = shiftMonth(currentMonth(), -1)
    for (const month of [past, currentMonth()]) put(C.expenses, { month, block: 'required', name: `Аренда ${month}`, amount: 5000, currency: 'RUB', done: true, order: 1 })
    await open()
    await tab('Траты')
    await click('Статистика по месяцам')
    expect(document.querySelectorAll('.chart-bars button')).toHaveLength(2)
    await act(async () => [...document.querySelectorAll('.chart-row')].find((b) => b.textContent.startsWith(monthLabel(past))).click())
    expect(text()).toContain(`Аренда ${past}`)
  })
  it('доход вводится в «Тратах», начальная сумма — в «Настройках»', async () => {
    const type = async (value) => {
      const el = document.querySelector('.sheet input')
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value)
      await act(async () => el.dispatchEvent(new Event('input', { bubbles: true })))
    }
    put(C.expenses, { month: currentMonth(), block: 'required', name: 'Аренда', amount: 5000, currency: 'RUB', done: false, order: 1 })
    await open()
    await tab('Настройки')
    await click('Начальная сумма')
    await type('300 000')
    await act(async () => document.querySelector('.sheet .btn.primary').click())
    await tab('Траты')
    await click('Доход')
    await type('12 000')
    await act(async () => document.querySelector('.sheet .btn.primary').click())
    const page = text().replace(/[\u00a0\u202f]/g, ' ')
    expect(page).toContain('+7 000 ₽')
    expect(page).toContain('307 000 ₽') // накопленное вместе с прогнозом
  })
  it('меню: продукты дня уходят в покупки', async () => {
    const id = put(C.recipes, { title: 'Омлет', servings: 2, ingredients: ['Яйца - 4 шт.', 'Молоко - 100 мл'], steps: [{ text: 'Смешать' }] })
    addDish(today(), { recipe: getCollection(C.recipes).find((r) => r.id === id) })
    await open()
    await tab('Рецепты')
    await click('Меню')
    await click('Продукты в покупки: Сегодня')
    await click('Добавить 2')
    expect(getCollection(C.listItems).map((i) => i.name)).toEqual(['Омлет', 'Яйца', 'Молоко'])
    expect(text()).toContain('✓ в покупках')
  })
  it('рецепт из книги открывается', async () => {
    put(C.recipes, { title: 'Борщ', servings: 4, ingredients: ['Свёкла - 2 шт.'], steps: [{ text: 'Варить час' }], createdAt: 1 })
    await open()
    await tab('Рецепты')
    await click('Моя книга')
    await click('Борщ')
    expect(text()).toContain('Варить час')
  })
})
