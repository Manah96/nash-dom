import { beforeEach, describe, expect, it } from 'vitest'
import { getCollection, getRecord, put, update } from '../src/store'
import {
  C, compareMonths, copyExpensesFromMonth, copySource, dueInfo, expenseTotals, markMonthCopy, monthInstrumental, monthPrepositional,
  monthRate, parseAmount, shiftMonth, ensureMonthRate, monthlyTotals,
} from '../src/data'
import { money } from '../src/data'
import { scale } from '../src/pages/MonthsChart'
import { clean, setToday } from './helpers'

beforeEach(async () => { await clean(); setToday('2026-12-25T12:00:00') })
const all = () => getCollection(C.expenses)
const add = (name, x = {}) => put(C.expenses, { month: '2026-12', block: 'required', name, amount: 1000, currency: 'RUB', done: false, excluded: false, order: 1, ...x })

describe('Итоги', () => {
  it('исключённое не считается, тенге переводятся по курсу месяца', () => {
    const items = [{ amount: 1000, done: true }, { amount: 5000, currency: 'KZT' }, { amount: 700, excluded: true }]
    expect(expenseTotals(items, 5)).toEqual({ total: 2000, done: 1000, byCurrency: { RUB: 1000, KZT: 5000 } })
  })
  it('вид суммы: копейки двумя цифрами, «₽» не отрывается от числа', () => {
    expect([money(45250.5), money(1000), money(5, 'KZT')]).toEqual(['45\u00a0250,50\u00a0₽', '1\u00a0000\u00a0₽', '5\u00a0₸'])
  })
  it('сумма с пробелом и запятой', () => {
    expect(parseAmount('12 500,50')).toBe(12500.5)
    expect(parseAmount('')).toBe(0)
  })
  it('сравнение месяцев по блокам', () => {
    add('Квартира', { month: '2026-11', done: true, amount: 100 })
    add('Квартира', { done: true, amount: 150 })
    add('Не оплачено', { amount: 999 })
    const row = compareMonths(all(), [], '2026-11', '2026-12', 'done').find((b) => b.key === 'required')
    expect(row).toMatchObject({ before: 100, now: 150 })
  })
})

describe('График по месяцам', () => {
  it('месяцы подряд, пропуски — нули, будущее не показывается', () => {
    add('А', { month: '2026-10', done: true, amount: 100 })
    add('Б', { done: true, amount: 300 }); add('В', { amount: 50 }); add('Г', { block: 'extra', done: true, amount: 7 })
    add('Д', { month: '2027-01', done: true })
    expect(monthlyTotals(all(), [], 'done').map((r) => [r.month, r.sum, r.empty]))
      .toEqual([['2026-10', 100, false], ['2026-11', 0, true], ['2026-12', 307, false]])
    expect(monthlyTotals(all(), [], 'total').at(-1).sum).toBe(357)
    expect(monthlyTotals(all(), [], 'done', 'extra').at(-1).sum).toBe(7)
  })
  it('не больше года; тенге без своего курса — по ближайшему', () => {
    add('Давно', { month: '2024-01' }); add('Тенге', { month: '2026-11', currency: 'KZT', amount: 500, done: true })
    const rows = monthlyTotals(all(), [{ month: '2026-12', kztPerRub: 5 }], 'done')
    expect(rows).toHaveLength(12)
    expect(rows.at(-2).sum).toBe(100)
  })
  it('шкала из круглых чисел накрывает максимум', () => {
    expect(scale(87000)).toEqual([0, 50000, 100000])
    expect(scale(300)).toEqual([0, 100, 200, 300])
    expect(scale(0)).toEqual([0, 1])
  })
})

describe('Месяцы', () => {
  it('переход через год и названия', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2027-01', -1)).toBe('2026-12')
    expect(monthInstrumental('2026-03')).toBe('мартом 2026')
    expect(monthInstrumental('2026-05')).toBe('маем 2026')
    expect(monthPrepositional('2026-08')).toBe('августе 2026')
  })
  it('перенос: без оплаты, со сроком, без доп. трат', () => {
    add('Квартира', { done: true, dueDay: 10 })
    add('Подарок', { block: 'extra' })
    expect(copyExpensesFromMonth('2026-12', '2027-01')).toBe(1)
    const jan = all().filter((e) => e.month === '2027-01')
    expect(jan).toHaveLength(1)
    expect(jan[0]).toMatchObject({ name: 'Квартира', done: false, dueDay: 10, amount: 1000 })
  })
  it('повторный перенос не создаёт двойников', () => {
    add('Квартира'); add('Связь')
    copyExpensesFromMonth('2026-12', '2027-01')
    expect(copyExpensesFromMonth('2026-12', '2027-01')).toBe(0)
  })
  it('предложение перенести: есть в пустом месяце, нет после отказа', () => {
    add('Квартира')
    expect(copySource(all(), [], '2027-01')).toBe('2026-12')
    markMonthCopy('2027-01', 'skip')
    expect(copySource(all(), getCollection(C.months), '2027-01')).toBe(null)
  })
})

describe('Срок оплаты', () => {
  const due = (dueDay, x = {}) => dueInfo({ month: '2026-12', dueDay, ...x }, new Date(2026, 11, 25, 23, 50))
  it('просрочено, сегодня, завтра, позже', () => {
    expect(due(24).level).toBe('late')
    expect(due(25).text).toBe('оплатить сегодня')
    expect(due(26).text).toBe('оплатить завтра')
    expect(due(31)).toEqual({ text: 'до 31-го', level: '' })
  })
  it('оплаченное, исключённое и без срока молчат', () => {
    expect(due(24, { done: true })).toBe(null)
    expect(due(24, { excluded: true })).toBe(null)
    expect(due(null)).toBe(null)
  })
  it('31-е в коротком месяце — последний день', () => {
    expect(dueInfo({ month: '2027-02', dueDay: 31 }, new Date(2027, 1, 28)).text).toBe('оплатить сегодня')
  })
})

describe('Курс', () => {
  it('нет своего — берётся более ранний, как временный', () => {
    const rates = [{ month: '2026-11', kztPerRub: 5, source: 'cbr', date: '2026-11-03' }]
    expect(monthRate(rates, '2026-12')).toMatchObject({ kztPerRub: 5, own: false })
    expect(monthRate(rates, '2026-10')).toBe(null)
  })
  it('курс будущего месяца не запрашивается, введённый вручную не меняется', async () => {
    await ensureMonthRate('2027-01')
    expect(getRecord('rate-2027-01')).toBe(null)
    put(C.rates, { month: '2026-12', kztPerRub: 6, source: 'manual', date: '2026-11-01' }, 'rate-2026-12')
    await ensureMonthRate('2026-12')
    expect(getRecord('rate-2026-12').kztPerRub).toBe(6)
    update('rate-2026-12', { kztPerRub: 7 })
    expect(monthRate(getCollection(C.rates), '2026-12')).toMatchObject({ kztPerRub: 7, own: true })
  })
})
