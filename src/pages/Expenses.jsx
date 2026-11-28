import { useMemo, useState } from 'react'
import { useCollection, put, update, remove } from '../store'
import {
  C, BLOCKS, money, parseAmount, currentMonth, shiftMonth, monthLabel, monthGenitive,
  copyExpensesFromMonth, expenseTotals,
} from '../data'
import { Check, Field, Icon, Sheet, confirmAction } from '../components/ui'

const LS_MONTH = 'nd.month'

export default function Expenses() {
  const all = useCollection(C.expenses)
  const [month, setMonthState] = useState(() => sessionStorage.getItem(LS_MONTH) || currentMonth())
  const [editing, setEditing] = useState(null) // { block } для новой позиции или { item }

  const setMonth = (m) => {
    setMonthState(m)
    sessionStorage.setItem(LS_MONTH, m)
  }

  const items = useMemo(() => all.filter((e) => e.month === month), [all, month])
  const byBlock = useMemo(() => {
    const m = Object.fromEntries(BLOCKS.map((b) => [b.key, []]))
    for (const e of items) (m[e.block] || m.other).push(e)
    for (const k in m) m[k].sort((a, b) => (a.order || 0) - (b.order || 0))
    return m
  }, [items])

  // сводка
  const needed = expenseTotals(items).total
  const spent = expenseTotals(items.filter((e) => e.block !== 'extra')).done
  const extraSpent = expenseTotals(byBlock.extra).done

  // последний месяц с данными до текущего — чтобы предложить перенос
  const prevWithData = useMemo(() => {
    if (items.length) return null
    const months = [...new Set(all.filter((e) => e.month < month && e.block !== 'extra').map((e) => e.month))].sort()
    return months[months.length - 1] || null
  }, [all, items.length, month])

  return (
    <div className="page">
      <header className="page-head">
        <h1>Траты</h1>
      </header>

      <div className="month-switch">
        <button className="icon-btn" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Предыдущий месяц"><Icon name="chevronLeft" /></button>
        <button className="month-label" onClick={() => setMonth(currentMonth())} title="К текущему месяцу">{monthLabel(month)}</button>
        <button className="icon-btn" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Следующий месяц"><Icon name="chevronRight" /></button>
      </div>

      <section className="card summary">
        <div className="summary-row">
          <span>Необходимая сумма</span>
          <strong>{money(needed)}</strong>
        </div>
        <div className="summary-row">
          <span>Потрачено</span>
          <strong>{money(spent)}</strong>
        </div>
        <div className="progress"><span style={{ width: `${needed ? Math.min(100, (spent / needed) * 100) : 0}%` }} /></div>
        <div className="summary-row extra">
          <span>Доп. траты</span>
          <strong>{money(extraSpent)}</strong>
        </div>
      </section>

      {prevWithData && (
        <div className="card copy-banner">
          <p>В этом месяце пока нет позиций.</p>
          <button className="btn primary" onClick={() => copyExpensesFromMonth(prevWithData, month)}>
            Перенести из {monthGenitive(prevWithData)}
          </button>
          <span className="hint">Скопируются все блоки, кроме «Доп. траты», без отметок.</span>
        </div>
      )}

      {BLOCKS.map((b) => (
        <ExpenseBlock key={b.key} block={b} items={byBlock[b.key]}
          onAdd={() => setEditing({ block: b.key })} onEdit={(item) => setEditing({ item })} />
      ))}

      {editing && (
        <ExpenseSheet month={month} editing={editing} onClose={() => setEditing(null)}
          nextOrder={Math.max(0, ...items.map((e) => e.order || 0)) + 1} />
      )}
    </div>
  )
}

function ExpenseBlock({ block, items, onAdd, onEdit }) {
  const { total, done } = expenseTotals(items)
  return (
    <section className={`card block ${block.extra ? 'block-extra' : ''}`}>
      <div className="block-head">
        <h2>{block.title}</h2>
        <div className="block-sums">
          <span className="sum-done">{money(done)}</span>
          <span className="sum-total">из {money(total)}</span>
        </div>
      </div>
      <ul className="expenses">
        {items.map((e) => (
          <li key={e.id} className={`expense ${e.done ? 'done' : ''} ${e.excluded ? 'excluded' : ''}`} onClick={() => onEdit(e)}>
            <Check checked={e.done} onChange={(v) => update(e.id, { done: v })} color={block.extra ? 'var(--red)' : undefined}
              label={`Отметить «${e.name}»`} />
            <span className="expense-name">
              {e.name}
              {e.excluded && <span className="tag">не учитывается</span>}
            </span>
            <span className="expense-amount">{money(e.amount)}</span>
          </li>
        ))}
      </ul>
      <button className="add-row" onClick={onAdd}><Icon name="plus" size={18} stroke={2.5} /> Добавить</button>
    </section>
  )
}

function ExpenseSheet({ month, editing, onClose, nextOrder }) {
  const item = editing.item
  const [name, setName] = useState(item?.name || '')
  const [amount, setAmount] = useState(item ? String(item.amount ?? '') : '')
  const [excluded, setExcluded] = useState(!!item?.excluded)
  const [block, setBlock] = useState(item?.block || editing.block)
  const valid = name.trim() && amount.trim() !== '' && Number.isFinite(Number(amount.replace(/\s/g, '').replace(',', '.')))

  const save = () => {
    if (!valid) return
    const data = { name: name.trim(), amount: parseAmount(amount), excluded, block }
    if (item) update(item.id, data)
    else put(C.expenses, { ...data, month, done: false, order: nextOrder })
    onClose()
  }

  return (
    <Sheet title={item ? 'Позиция' : 'Новая позиция'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save() }}>
        <Field label="Название">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Например, квартплата" autoFocus={!item} />
        </Field>
        <Field label="Сумма, ₽">
          <input className="input" value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="0" />
        </Field>
        <Field label="Блок">
          <select className="input" value={block} onChange={(e) => setBlock(e.target.value)}>
            {BLOCKS.map((b) => <option key={b.key} value={b.key}>{b.title}</option>)}
          </select>
        </Field>
        <label className="toggle-row">
          <input type="checkbox" checked={excluded} onChange={(e) => setExcluded(e.target.checked)} />
          Исключить из подсчёта
        </label>
        <div className="row-actions">
          {item && (
            <button type="button" className="btn danger" onClick={() => {
              if (confirmAction(`Удалить «${item.name}»?`)) { remove(item.id); onClose() }
            }}><Icon name="trash" size={18} /></button>
          )}
          <button type="button" className="btn" onClick={onClose}>Отмена</button>
          <button className="btn primary" disabled={!valid}>Сохранить</button>
        </div>
      </form>
    </Sheet>
  )
}
