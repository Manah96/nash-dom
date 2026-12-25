import { beforeEach, describe, expect, it } from 'vitest'
import { getCollection, put, update } from '../src/store'
import { C, currentMonth, markMonthCopy, shiftMonth } from '../src/data'
import {
  carryIncome, getSavings, incomeOf, markChecked, monthSaving, monthlySavings, savingsTotal, setIncome, setSavings, uncheckedMonth,
} from '../src/savings'
import { scale } from '../src/pages/MonthsChart'
import { clean, setToday } from './helpers'

beforeEach(async () => { await clean(); setToday('2027-02-15T12:00:00') })
const get = (c) => getCollection(c)
const add = (month, amount, x = {}) => put(C.expenses, { month, block: 'required', name: 'П', amount, currency: 'RUB', done: true, excluded: false, order: 1, ...x })
const saving = (month) => monthSaving(get(C.expenses), get(C.incomes), get(C.rates), month)
const total = (upTo) => savingsTotal(get(C.expenses), get(C.incomes), get(C.rates), getSavings(get(C.savings)), upTo)
const unchecked = () => uncheckedMonth(get(C.expenses), get(C.incomes), get(C.rates), get(C.months), getSavings(get(C.savings)))

describe('Отложено за месяц', () => {
  it('прошлый месяц — по отмеченному, вместе с доп. тратами, без исключённого', () => {
    setIncome('2027-01', 200000)
    add('2027-01', 100000); add('2027-01', 20000, { block: 'extra' }); add('2027-01', 5000, { done: false }); add('2027-01', 9000, { excluded: true })
    expect(saving('2027-01')).toEqual({ income: 200000, spent: 120000, saved: 80000, forecast: false })
  })
  it('текущий — прогноз по всему записанному', () => {
    setIncome('2027-02', 200000)
    add('2027-02', 100000); add('2027-02', 50000, { done: false })
    expect(saving('2027-02')).toMatchObject({ saved: 50000, forecast: true })
  })
  it('без дохода не считается, тенге переводятся', () => {
    add('2027-01', 500, { currency: 'KZT' })
    expect(saving('2027-01')).toBe(null)
    put(C.rates, { month: '2027-01', kztPerRub: 5 }, 'rate-2027-01')
    setIncome('2027-01', 1000)
    expect(saving('2027-01').saved).toBe(900)
  })
})

describe('Накоплено всего', () => {
  beforeEach(() => {
    setSavings(300000, '2026-12')
    setIncome('2026-12', 200000); add('2026-12', 160000)
    setIncome('2027-01', 200000); add('2027-01', 230000)
    setIncome('2027-02', 200000); add('2027-02', 1)
  })
  it('начальная сумма плюс все месяцы, текущий — по прогнозу', () => {
    add('2027-02', 49999, { done: false })
    expect(total().total).toBe(460000)
    expect(total().rows.at(-1)).toMatchObject({ month: '2027-02', saved: 150000, forecast: true })
  })
  it('в прошлом месяце — сколько было к его концу', () => {
    expect(total(shiftMonth(currentMonth(), -1)).rows.map((r) => [r.month, r.saved, r.total])).toEqual([['2026-12', 40000, 340000], ['2027-01', -30000, 310000]])
    expect(total('2027-01').total).toBe(310000)
    expect(total('2026-12').total).toBe(340000)
  })
  it('в первый день нового месяца прогноз сменяется отмеченным', () => {
    add('2027-02', 49999, { done: false })
    setToday('2027-02-28T23:59:00'); expect(total().rows.at(-1)).toMatchObject({ forecast: true, saved: 150000 })
    setToday('2027-03-01T00:01:00'); expect(total().rows.at(-1)).toMatchObject({ forecast: false, saved: 199999 })
  })
  it('правка прошлого пересчитывает всё', () => {
    add('2026-12', 10000)
    expect(total('2027-01').total).toBe(300000)
  })
  it('новая начальная сумма не считает прошлое дважды', () => {
    setSavings(500000, '2027-02')
    expect(total().total).toBe(699999)
  })
  it('без начальной суммы — с нуля от первого дохода; месяц без дохода пропускается', () => {
    setIncome('2027-01', null)
    expect(savingsTotal(get(C.expenses), get(C.incomes), [], null)).toMatchObject({ start: '2026-12', total: 239999 })
  })
})

describe('Доход переносится сам', () => {
  // свои месяцы: след удалённой записи от других проверок не даёт подставить доход
  beforeEach(() => setToday('2024-02-15T12:00:00'))
  it('в месяцы с тратами, не меняя введённое и убранное', () => {
    setIncome('2023-12', 100); add('2024-01', 1); add('2024-02', 1)
    carryIncome()
    expect(incomeOf(get(C.incomes), '2024-02')).toBe(100)
    setIncome('2024-01', 150); setIncome('2023-12', 90)
    carryIncome()
    expect(['2023-12', '2024-01', '2024-02'].map((m) => incomeOf(get(C.incomes), m))).toEqual([90, 150, 100])
    setIncome('2024-02', null)
    carryIncome()
    expect(incomeOf(get(C.incomes), '2024-02')).toBe(null)
  })
  it('в пустой месяц не подставляется', () => {
    setIncome('2022-08', 100); add('2022-10', 1)
    carryIncome()
    expect(incomeOf(get(C.incomes), '2022-09')).toBe(null)
    expect(incomeOf(get(C.incomes), '2022-10')).toBe(100)
  })
})

it('напоминание о неотмеченном: есть, гаснет после отметки или «Всё верно»', () => {
  setIncome('2027-01', 100)
  const id = add('2027-01', 7000, { done: false }); add('2027-01', 5, { done: false, excluded: true })
  expect(unchecked()).toEqual({ month: '2027-01', count: 1, sum: 7000 })
  update(id, { done: true }); expect(unchecked()).toBe(null)
  update(id, { done: false }); markMonthCopy('2027-01', 'done'); markChecked('2027-01')
  expect(unchecked()).toBe(null)
  markMonthCopy('2027-01', 'skip') // отметка о проверке не теряется
  expect(get(C.months).find((m) => m.month === '2027-01')).toMatchObject({ copy: 'skip', checked: true })
})

it('график: отложенное с минусом и шкала ниже нуля', () => {
  setIncome('2027-01', 100); add('2027-01', 150); add('2027-02', 1)
  expect(monthlySavings(get(C.expenses), get(C.incomes), [], 'saved').map((r) => [r.sum, r.empty])).toEqual([[-50, false], [0, true]])
  expect(scale(40000, -30000)).toEqual([-50000, -25000, 0, 25000, 50000])
  expect(scale(0, -30)).toEqual([-30, -20, -10, 0])
})
