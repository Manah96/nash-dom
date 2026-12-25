import { useState } from 'react'
import { useCollection } from '../store'
import { C, currentMonth, money, monthGenitive, monthLabel, monthPrepositional, parseAmount, shiftMonth } from '../data'
import { getSavings, markChecked, monthSaving, savingsTotal, setIncome, setSavings, uncheckedMonth } from '../savings'
import { Field, Sheet } from '../components/ui'

const signed = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${money(Math.abs(Math.round(n)))}`
const Signed = ({ value }) => <strong className={value < 0 ? 'minus' : ''}>{signed(value)}</strong>

/** Доход месяца и сколько получается отложить — в «Тратах» под сводкой. */
export function SavingsCard({ all, rates, month, onOpenMonth }) {
  const incomes = useCollection(C.incomes)
  const months = useCollection(C.months)
  const savings = getSavings(useCollection(C.savings))
  const [sheet, setSheet] = useState(null) // 'income' | 'savings'
  const m = monthSaving(all, incomes, rates, month)
  const { total, start } = savingsTotal(all, incomes, rates, savings, month)
  const unchecked = uncheckedMonth(all, incomes, rates, months, savings)
  const showUnchecked = unchecked && (month === unchecked.month || month === currentMonth())

  return (
    <>
      {showUnchecked && (
        <div className="card copy-banner">
          <p>В {monthPrepositional(unchecked.month)} не отмечено позиций: {unchecked.count}, на {money(unchecked.sum)}. Они считаются неоплаченными.</p>
          <div className="row-actions start no-top">
            {month !== unchecked.month && <button className="btn primary" onClick={() => onOpenMonth(unchecked.month)}>Проверить</button>}
            <button className="btn" onClick={() => markChecked(unchecked.month)}>Всё верно</button>
          </div>
        </div>
      )}
      <section className="card savings">
        {m ? (
          <>
            <button className="savings-row" onClick={() => setSheet('income')}>
              <span>Доход <span className="rate-edit" aria-hidden="true">✎</span></span><strong>{money(m.income)}</strong>
            </button>
            <div className="savings-row">
              <span>{m.forecast ? 'Получится отложить' : 'Отложено'}
                <span className="hint">{m.forecast ? 'если оплатить всё, что записано' : 'доход минус потраченное'}</span></span>
              <Signed value={m.saved} />
            </div>
          </>
        ) : (
          <button className="savings-row" onClick={() => setSheet('income')}>
            <span>Доход<span className="hint">Укажите, чтобы видеть, сколько получается отложить</span></span><span className="link">Указать</span>
          </button>
        )}
        {(m || savings) && month >= start && (
          <button className="savings-row" onClick={() => setSheet('savings')}>
            <span>Накоплено всего<span className="hint">
              {!m ? 'доход за этот месяц не указан' : m.forecast ? 'вместе с тем, что получится отложить' : `к концу ${monthGenitive(month)}`}
            </span></span><Signed2 value={total} />
          </button>
        )}
      </section>
      {sheet === 'income' && <IncomeSheet month={month} income={m?.income} onClose={() => setSheet(null)} />}
      {sheet === 'savings' && <SavingsSheet all={all} rates={rates} onClose={() => setSheet(null)}
        onOpenMonth={(x) => { setSheet(null); onOpenMonth(x) }} />}
    </>
  )
}

/** Общая сумма: без плюса, но с минусом, если ушли в долг. */
const Signed2 = ({ value }) => <strong className={value < 0 ? 'minus' : ''}>{value < 0 ? signed(value) : money(Math.round(value))}</strong>

function IncomeSheet({ month, income, onClose }) {
  const [value, setValue] = useState(income ? String(income).replace('.', ',') : '')
  const amount = parseAmount(value)
  return (
    <Sheet title={`Доход: ${monthLabel(month).toLowerCase()}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); if (amount > 0) { setIncome(month, amount); onClose() } }}>
        <Field label="Общий доход за месяц, ₽">
          <input className="input" value={value} onChange={(e) => setValue(e.target.value)} inputMode="decimal" placeholder="Например, 200 000" />
        </Field>
        <p className="hint">Указывайте деньги, на которые живёте в этом месяце, даже если они пришли раньше. В следующий месяц сумма перенесётся сама, прошлые месяцы не изменятся.</p>
        <div className="row-actions">
          {income > 0 && <button type="button" className="btn danger" onClick={() => { setIncome(month, null); onClose() }}>Убрать</button>}
          <button type="button" className="btn" onClick={onClose}>Отмена</button>
          <button className="btn primary" disabled={!(amount > 0)}>Сохранить</button>
        </div>
      </form>
    </Sheet>
  )
}

function SavingsSheet({ all, rates, onOpenMonth, onClose }) {
  const incomes = useCollection(C.incomes)
  const savings = getSavings(useCollection(C.savings))
  const [editing, setEditing] = useState(false)
  const { start, base, total, rows } = savingsTotal(all, incomes, rates, savings)
  const forecast = rows.at(-1)?.forecast
  if (editing) return <SavingsEditSheet onClose={() => setEditing(false)} />
  return (
    <Sheet title="Накопления" onClose={onClose}>
      <section className="card pad chart-lead">
        <span className="hint">{forecast ? `К концу ${monthGenitive(currentMonth())} — прогноз` : `Накоплено на начало ${monthGenitive(currentMonth())}`}</span>
        <Signed2 value={total} />
      </section>
      <ul className="entries savings-table">
        {[...rows].reverse().map((r) => (
          <li key={r.month}>
            <button className="chart-row" onClick={() => onOpenMonth(r.month)}>
              <span>{monthLabel(r.month)}{r.forecast && ' · прогноз'}<span className="hint">{money(r.income)} − {money(Math.round(r.spent))}</span></span>
              <span><Signed value={r.saved} /><span className="hint">всего {r.total < 0 ? signed(r.total) : money(Math.round(r.total))}</span></span>
            </button>
          </li>
        ))}
        <li>
          <button className="chart-row" onClick={() => setEditing(true)}>
            <span>Было на начало {monthGenitive(start)}<span className="hint">нажмите, чтобы изменить</span></span><span><strong>{money(base)}</strong></span>
          </button>
        </li>
      </ul>
      <p className="hint">{forecast ? 'Текущий месяц посчитан так, как будто оплачено всё, что записано. Когда он закончится, останется только отмеченное.' : 'Текущий месяц добавится, когда вы укажете его доход.'} Если исправить прошлый месяц, всё пересчитается само.</p>
    </Sheet>
  )
}

/** Начальная сумма накоплений и месяц, с которого идёт отсчёт. */
export function SavingsEditSheet({ onClose }) {
  const savings = getSavings(useCollection(C.savings))
  const [value, setValue] = useState(savings?.amount ? String(savings.amount).replace('.', ',') : '')
  const [month, setMonth] = useState(savings?.month || currentMonth())
  const months = [...new Set([month, ...Array.from({ length: 13 }, (_, i) => shiftMonth(currentMonth(), -i))])].sort().reverse()
  return (
    <Sheet title="Накопления" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); setSavings(parseAmount(value), month); onClose() }}>
        <Field label="Сколько было накоплено, ₽">
          <input className="input" value={value} onChange={(e) => setValue(e.target.value)} inputMode="decimal" placeholder="Например, 300 000" />
        </Field>
        <Field label="На начало месяца">
          <select className="input" value={month} onChange={(e) => setMonth(e.target.value)}>
            {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
          </select>
        </Field>
        <p className="hint">Дальше приложение само прибавляет то, что осталось от дохода в каждом месяце. Если сумма разойдётся с настоящей, введите новую и выберите текущий месяц.</p>
        <div className="row-actions">
          <button type="button" className="btn" onClick={onClose}>Отмена</button>
          <button className="btn primary">Сохранить</button>
        </div>
      </form>
    </Sheet>
  )
}

/** Раздел в «Настройках». */
export function SavingsSettings() {
  const savings = getSavings(useCollection(C.savings))
  const [editing, setEditing] = useState(false)
  return (
    <>
      <h2 className="section-title">Накопления</h2>
      <section className="card savings">
        <button className="savings-row" onClick={() => setEditing(true)}>
          <span>Начальная сумма<span className="hint">{savings ? `на начало ${monthGenitive(savings.month)}` : 'сколько у вас уже накоплено'}</span></span>
          {savings ? <strong>{money(savings.amount)}</strong> : <span className="link">Указать</span>}
        </button>
      </section>
      {editing && <SavingsEditSheet onClose={() => setEditing(false)} />}
    </>
  )
}
