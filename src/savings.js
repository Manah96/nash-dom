// Доход и накопления. Отложено за месяц = доход − всё потраченное (вместе с доп. тратами).
// Ничего не «закрывается»: суммы всегда считаются заново, поэтому правки в прошлых месяцах сразу видны.
import { batch, getCollection, getRecord, put, seed, update } from './store'
import { C, currentMonth, expenseTotals, monthRateOrNear, monthlyTotals, shiftMonth } from './data'

const incomeId = (month) => `income-${month}`
const SAVINGS_ID = 'savings'

export const incomeOf = (incomes, month) => {
  const amount = incomes.find((i) => i.month === month)?.amount
  return amount > 0 ? amount : null
}

/** amount: null — дохода нет (и сам он больше не подставится). */
export function setIncome(month, amount) {
  put(C.incomes, { month, amount: amount > 0 ? amount : null, currency: 'RUB' }, incomeId(month))
}

/**
 * Подставить доход прошлого месяца туда, где уже есть траты, а доход ещё не указывали.
 * Пишется с минимальной датой: сумма, введённая вручную на любом из телефонов, важнее.
 */
export function carryIncome(upTo = currentMonth()) {
  const incomes = getCollection(C.incomes)
  const first = incomes.reduce((min, i) => (!min || i.month < min ? i.month : min), '')
  if (!first) return
  const withExpenses = new Set(getCollection(C.expenses).map((e) => e.month))
  batch(() => {
    let last = null
    for (let month = first; month <= upTo; month = shiftMonth(month, 1)) {
      const own = getRecord(incomeId(month))
      if (own) last = own.amount
      else if (last && withExpenses.has(month)) seed(C.incomes, incomeId(month), { month, amount: last, currency: 'RUB' })
    }
  })
}

/** { income, spent, saved, forecast } или null, если доход не указан. Пока месяц не кончился, spent — всё запланированное. */
export function monthSaving(all, incomes, rates, month) {
  const income = incomeOf(incomes, month)
  if (!income) return null
  const forecast = month >= currentMonth()
  const totals = expenseTotals(all.filter((e) => e.month === month), monthRateOrNear(rates, month)?.kztPerRub)
  const spent = forecast ? totals.total : totals.done
  return { income, spent, saved: income - spent, forecast }
}

export const getSavings = (list) => list.find((s) => s.id === SAVINGS_ID) || null
/** Сколько было накоплено на начало месяца month. */
export const setSavings = (amount, month) => put(C.savings, { amount, month, currency: 'RUB' }, SAVINGS_ID)

/**
 * Накоплено к концу месяца upTo: начальная сумма + все месяцы с доходом; текущий и будущие — по прогнозу (forecast).
 * rows — от старых к новым.
 * Начальную сумму не указали — отсчёт с нуля от первого месяца с доходом.
 */
export function savingsTotal(all, incomes, rates, savings, upTo = currentMonth()) {
  const first = incomes.reduce((min, i) => (i.amount > 0 && (!min || i.month < min) ? i.month : min), '')
  const start = savings?.month || first || currentMonth()
  const base = savings?.amount || 0
  let total = base
  const rows = []
  for (let month = start; month <= upTo; month = shiftMonth(month, 1)) {
    const m = monthSaving(all, incomes, rates, month)
    if (!m) continue
    total += m.saved
    rows.push({ month, ...m, total })
  }
  return { start, base, total, rows }
}

/** Для графика: доходы ('income') или отложенное ('saved') по месяцам. */
export function monthlySavings(all, incomes, rates, field) {
  return monthlyTotals(all, rates, 'done').map(({ month }) => {
    const m = monthSaving(all, incomes, rates, month)
    return { month, sum: m ? m[field] : 0, empty: !m, income: m?.income }
  })
}

/** Последний закончившийся месяц, где остались неотмеченные позиции: { month, count, sum } или null. */
export function uncheckedMonth(all, incomes, rates, months, savings) {
  const now = currentMonth()
  const { start } = savingsTotal(all, incomes, rates, savings)
  for (let month = shiftMonth(now, -1); month >= start; month = shiftMonth(month, -1)) {
    if (!incomeOf(incomes, month)) continue
    if (months.find((m) => m.month === month)?.checked) return null
    const items = all.filter((e) => e.month === month && !e.done && !e.excluded)
    return items.length ? { month, count: items.length, sum: expenseTotals(items, monthRateOrNear(rates, month)?.kztPerRub).total } : null
  }
  return null
}

/** «Всё верно»: про неотмеченное в этом месяце больше не напоминать. */
export function markChecked(month) {
  const id = `month-${month}`
  if (getRecord(id)) update(id, { checked: true })
  else put(C.months, { month, checked: true }, id)
}
