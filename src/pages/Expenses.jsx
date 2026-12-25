import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useCollection, useStatus, put, update, remove, getRecord, undoable } from '../store'
import {
  C, BLOCKS, CURRENCIES, money, parseAmount, currentMonth, shiftMonth, monthLabel, monthGenitive, monthInstrumental, monthPrepositional,
  copyExpensesFromMonth, copySource, markMonthCopy, previousMonth, compareMonths, dueInfo, expenseTotals, toRub, monthRate, ensureMonthRate, fetchCbrRate, setMonthRate, formatRate,
} from '../data'
import { carryIncome } from '../savings'
import MonthsChart from './MonthsChart'
import { SavingsCard } from './Savings'
import { Check, Field, Icon, Sheet, confirmAction, scrollContentTop } from '../components/ui'

const DAYS = Array.from({ length: 31 }, (_, i) => i + 1)
const LS_MONTH = 'nd.month'
const LS_CURRENCY = 'nd.currency' // валюта, выбранная в прошлый раз — по умолчанию для новой позиции

/** Месяц, который смотрели, пока ходили по вкладкам. С наступлением нового месяца — уже новый. */
function rememberedMonth() {
  const [month, openedIn] = (sessionStorage.getItem(LS_MONTH) || '').split('|')
  return openedIn === currentMonth() ? month : currentMonth()
}

export default function Expenses() {
  const all = useCollection(C.expenses)
  const months = useCollection(C.months)
  const rates = useCollection(C.rates)
  const status = useStatus()
  const [month, setMonthState] = useState(rememberedMonth)
  const [editing, setEditing] = useState(null) // { block } для новой позиции или { item }
  const [editingRate, setEditingRate] = useState(false)
  const [comparing, setComparing] = useState(false)
  const [charting, setCharting] = useState(false)

  const setMonth = (m) => {
    setMonthState(m)
    sessionStorage.setItem(LS_MONTH, `${m}|${currentMonth()}`)
  }

  const items = useMemo(() => all.filter((e) => e.month === month), [all, month])
  const byBlock = useMemo(() => {
    const m = Object.fromEntries(BLOCKS.map((b) => [b.key, []]))
    for (const e of items) (m[e.block] || m.other).push(e)
    for (const k in m) m[k].sort((a, b) => (a.order || 0) - (b.order || 0))
    return m
  }, [items])

  // курс месяца: при первом открытии текущего месяца подставляется курс ЦБ на сегодня
  const rate = monthRate(rates, month)
  const k = rate?.kztPerRub || 0
  const hasKzt = items.some((e) => e.currency === 'KZT')
  const ready = status.state === 'synced' || status.state === 'local' // ждём облако, чтобы не перебить курс второго телефона
  useEffect(() => {
    if (!ready || rate?.own) return
    if (month < currentMonth() && !hasKzt) return
    ensureMonthRate(month).catch(() => { /* нет сети — попробуем при следующем открытии */ })
  }, [ready, month, rate?.own, hasKzt])

  // доход прошлого месяца подставляется в новый, как только в нём появились траты
  useEffect(() => { if (ready) carryIncome(month > currentMonth() ? month : currentMonth()) }, [ready, month, all])

  // сводка (в рублях)
  // «Доп. траты» в необходимую сумму не входят, но в потраченное — да
  const plan = expenseTotals(items.filter((e) => e.block !== 'extra'), k)
  const extraSpent = expenseTotals(byBlock.extra, k).done
  const left = plan.total - plan.done

  const copyFrom = useMemo(() => copySource(all, months, month), [all, months, month])

  // график — когда есть что сравнивать: хотя бы один прошлый месяц
  const hasHistory = useMemo(() => all.some((e) => e.month < currentMonth()), [all])

  const before = useMemo(() => (items.length ? previousMonth(all, month) : null), [all, items.length, month])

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
          <strong>{money(plan.total)}</strong>
        </div>
        {plan.byCurrency.KZT > 0 && (
          <div className="summary-split">
            из них {money(plan.byCurrency.RUB)} + {money(plan.byCurrency.KZT, 'KZT')}
          </div>
        )}
        <div className="summary-row">
          <span>Потрачено</span>
          <strong>{money(plan.done + extraSpent)}</strong>
        </div>
        {extraSpent > 0 && <div className="summary-split extra">из них доп. траты: {money(extraSpent)}</div>}
        <div className="progress"><span style={{ width: `${plan.total ? Math.min(100, (plan.done / plan.total) * 100) : 0}%` }} /></div>
        <div className="summary-row left">
          <span>Осталось заплатить</span>
          <strong>{money(left)}</strong>
        </div>
        <button className={`rate-row ${hasKzt && !k ? 'warn' : ''}`} onClick={() => setEditingRate(true)}>
          <span>
            {k
              ? <>Курс месяца: 1 ₽ = {formatRate(k)} ₸{!rate.own && ' (прошлого месяца)'}</>
              : hasKzt ? 'Нет курса — тенге не посчитаны. Указать' : 'Курс месяца: не загружен'}
          </span>
          <span className="rate-edit" aria-hidden="true">✎</span>
        </button>
      </section>

      <SavingsCard all={all} rates={rates} month={month} onOpenMonth={(m) => { setMonth(m); scrollContentTop() }} />

      {copyFrom && (
        <div className="card copy-banner">
          <p>{items.length ? `Позиции из ${monthGenitive(copyFrom)} ещё не перенесены.` : 'В этом месяце пока нет позиций.'}</p>
          <div className="row-actions start no-top">
            <button className="btn primary" onClick={() => copyExpensesFromMonth(copyFrom, month)}>
              Перенести из {monthGenitive(copyFrom)}
            </button>
            <button className="btn" onClick={() => markMonthCopy(month, 'skip')}>Не нужно</button>
          </div>
          <span className="hint">Скопируются все блоки, кроме «Доп. траты», без отметок.{items.length > 0 && ' То, что вы уже добавили, не повторится.'}</span>
        </div>
      )}

      {BLOCKS.map((b) => (
        <ExpenseBlock key={b.key} block={b} items={byBlock[b.key]} kztPerRub={k}
          onAdd={() => setEditing({ block: b.key })} onEdit={(item) => setEditing({ item })} />
      ))}

      {before && <button className="btn wide compare-btn" onClick={() => setComparing(true)}>Сравнить с {monthInstrumental(before)}</button>}
      {hasHistory && <button className="btn wide compare-btn" onClick={() => setCharting(true)}>Статистика по месяцам</button>}

      <MonthNotes key={month} month={month} />

      {editing && (
        <ExpenseSheet month={month} editing={editing} kztPerRub={k} onClose={() => setEditing(null)}
          nextOrder={Math.max(0, ...items.map((e) => e.order || 0)) + 1} />
      )}
      {comparing && before && <CompareSheet all={all} rates={rates} from={before} to={month} onClose={() => setComparing(false)} />}
      {charting && <MonthsChart all={all} rates={rates} month={month} onClose={() => setCharting(false)}
        onOpenMonth={(m) => { setMonth(m); setCharting(false); scrollContentTop() }} />}
      {editingRate && <RateSheet month={month} rate={rate} onClose={() => setEditingRate(false)} />}
    </div>
  )
}

/** Сравнение с прошлым месяцем: по блокам и в целом. */
function CompareSheet({ all, rates, from, to, onClose }) {
  const [field, setField] = useState('done')
  const rows = compareMonths(all, rates, from, to, field)
  const total = rows.reduce((t, r) => ({ before: t.before + r.before, now: t.now + r.now }), { before: 0, now: 0 })
  const short = (m) => monthLabel(m).split(' ')[0]
  const diff = Math.round(total.now - total.before)
  return (
    <Sheet title="Сравнение месяцев" onClose={onClose}>
      <div className="segmented">
        <button className={field === 'done' ? 'on' : ''} onClick={() => setField('done')}>Потрачено</button>
        <button className={field === 'total' ? 'on' : ''} onClick={() => setField('total')}>Запланировано</button>
      </div>
      <p className="compare-lead">
        {diff === 0 ? 'Столько же, сколько в прошлый раз' : <>На <b>{money(Math.abs(diff))}</b> {diff > 0 ? 'больше' : 'меньше'}, чем в {monthPrepositional(from)}</>}
        {diff !== 0 && total.before > 0 && ` (${Math.round((Math.abs(diff) / total.before) * 100)}%)`}
      </p>
      <div className="card compare">
        <div className="compare-row head"><span /><span>{short(from)}</span><span>{short(to)}</span></div>
        {[...rows, { key: 'sum', title: 'Всего', ...total }].map((r) => (
          <div key={r.key} className={`compare-row ${r.key === 'sum' ? 'sum' : ''}`}>
            <span>{r.title}</span><span>{money(Math.round(r.before))}</span>
            <span>{money(Math.round(r.now))}<Diff value={Math.round(r.now - r.before)} /></span>
          </div>
        ))}
      </div>
      <p className="hint">
        {field === 'done' && to === currentMonth() && 'Месяц ещё идёт: здесь только то, что уже отмечено. '}
        Исключённые позиции не считаются. Тенге — по курсу своего месяца.
      </p>
    </Sheet>
  )
}

function Diff({ value }) {
  if (!value) return null
  return <span className={`diff ${value > 0 ? 'more' : 'less'}`}>{value > 0 ? '+' : '−'}{money(Math.abs(value))}</span>
}

/** Заметки к месяцу: свободный текст, сохраняется сам (через секунду после ввода и при выходе из поля). */
function MonthNotes({ month }) {
  const id = `note-${month}`
  const notes = useCollection(C.monthNotes)
  const saved = notes.find((n) => n.id === id)?.text || ''
  const [text, setText] = useState(saved)
  const [focused, setFocused] = useState(false)
  const ref = useRef(null)
  const timer = useRef(null)

  // пока не печатаете — показываем то, что пришло с другого телефона
  useEffect(() => { if (!focused) setText(saved) }, [saved, focused])

  // поле растёт вместе с текстом
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [text])

  const pending = useRef(null) // ещё не сохранённый текст
  const save = (value) => {
    clearTimeout(timer.current)
    pending.current = null
    if (value === (getRecord(id)?.text || '')) return
    put(C.monthNotes, { month, text: value }, id)
  }
  // переключили месяц или вкладку сразу после ввода — сохраняем то, что успели написать
  useEffect(() => () => { if (pending.current !== null) save(pending.current) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <h2 className="section-title">Заметки на {monthLabel(month).toLowerCase()}</h2>
      <section className="card notes-card">
        <textarea ref={ref} className="notes month-notes" value={text} rows={3}
          placeholder="Что не забыть в этом месяце: оплатить страховку, вернуть долг, отложить на отпуск…"
          onFocus={() => setFocused(true)}
          onChange={(e) => {
            const v = e.target.value
            setText(v)
            pending.current = v
            clearTimeout(timer.current)
            timer.current = setTimeout(() => save(v), 1000)
          }}
          onBlur={() => { setFocused(false); save(text) }} />
      </section>
    </>
  )
}

function Due({ expense }) {
  const due = dueInfo(expense)
  return due && <span className={`tag due ${due.level}`}>{due.text}</span>
}

function ExpenseBlock({ block, items, kztPerRub, onAdd, onEdit }) {
  const { total, done } = expenseTotals(items, kztPerRub)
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
              <Due expense={e} />
            </span>
            <span className="expense-amount">
              {money(e.amount, e.currency)}
              {e.currency === 'KZT' && kztPerRub > 0 && <span className="expense-conv">≈ {money(Math.round(toRub(e, kztPerRub)))}</span>}
            </span>
          </li>
        ))}
      </ul>
      <button className="add-row" onClick={onAdd}><Icon name="plus" size={18} stroke={2.5} /> Добавить</button>
    </section>
  )
}

function ExpenseSheet({ month, editing, kztPerRub, onClose, nextOrder }) {
  const item = editing.item
  const [name, setName] = useState(item?.name || '')
  const [amount, setAmount] = useState(item ? String(item.amount ?? '').replace('.', ',') : '')
  const [currency, setCurrency] = useState(item?.currency || localStorage.getItem(LS_CURRENCY) || 'RUB')
  const [excluded, setExcluded] = useState(!!item?.excluded)
  const [block, setBlock] = useState(item?.block || editing.block)
  const [dueDay, setDueDay] = useState(item?.dueDay || 0) // 0 — без срока
  const valid = name.trim() && amount.trim() !== '' && Number.isFinite(Number(amount.replace(/\s/g, '').replace(',', '.')))

  const save = () => {
    if (!valid) return
    const data = { name: name.trim(), amount: parseAmount(amount), currency, excluded, block, dueDay: dueDay || null }
    if (item) update(item.id, data)
    else put(C.expenses, { ...data, month, done: false, order: nextOrder })
    localStorage.setItem(LS_CURRENCY, currency)
    onClose()
  }

  const preview = currency === 'KZT' && amount.trim() && kztPerRub > 0
    ? toRub({ amount: parseAmount(amount), currency }, kztPerRub) : null

  return (
    <Sheet title={item ? 'Позиция' : 'Новая позиция'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save() }}>
        <Field label="Название">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Например, квартплата" autoFocus={!item} />
        </Field>
        <div className="field">
          <span className="field-label">Сумма</span>
          <div className="amount-row">
            <input className="input" value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="0"
              aria-label="Сумма" />
            <div className="segmented currency-switch" role="group" aria-label="Валюта">
              {Object.entries(CURRENCIES).map(([code, sign]) => (
                <button type="button" key={code} className={currency === code ? 'on' : ''} onClick={() => setCurrency(code)}
                  aria-pressed={currency === code} aria-label={code === 'RUB' ? 'Рубли' : 'Тенге'}>{sign}</button>
              ))}
            </div>
          </div>
          {preview !== null && <span className="hint amount-hint">≈ {money(Math.round(preview))} по курсу месяца</span>}
        </div>
        <Field label="Блок">
          <select className="input" value={block} onChange={(e) => setBlock(e.target.value)}>
            {BLOCKS.map((b) => <option key={b.key} value={b.key}>{b.title}</option>)}
          </select>
        </Field>
        <Field label="Оплатить до">
          <select className="input" value={dueDay} onChange={(e) => setDueDay(Number(e.target.value))}>
            <option value={0}>Без срока</option>
            {DAYS.map((d) => <option key={d} value={d}>{d}-го числа</option>)}
          </select>
        </Field>
        <label className="toggle-row">
          <input type="checkbox" checked={excluded} onChange={(e) => setExcluded(e.target.checked)} />
          Исключить из подсчёта
        </label>
        <div className="row-actions">
          {item && (
            <button type="button" className="btn danger" onClick={() => {
              if (confirmAction(`Удалить «${item.name}»?`)) { undoable(`«${item.name}» удалено`, () => remove(item.id)); onClose() }
            }}><Icon name="trash" size={18} /></button>
          )}
          <button type="button" className="btn" onClick={onClose}>Отмена</button>
          <button className="btn primary" disabled={!valid}>Сохранить</button>
        </div>
      </form>
    </Sheet>
  )
}

function RateSheet({ month, rate, onClose }) {
  const [value, setValue] = useState(rate?.kztPerRub ? formatRate(rate.kztPerRub) : '')
  const [cbr, setCbr] = useState(null) // точный курс ЦБ, если подставили кнопкой
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  // в поле курс округлён до сотых; если его не меняли — сохраняем точное значение
  const exact = cbr && value === formatRate(cbr.kztPerRub) ? cbr.kztPerRub
    : rate?.kztPerRub && value === formatRate(rate.kztPerRub) ? rate.kztPerRub : null
  const k = exact ?? parseAmount(value)
  const valid = k > 0

  const save = () => {
    if (!valid) return
    if (cbr && exact === cbr.kztPerRub) setMonthRate(month, cbr.kztPerRub, 'cbr', cbr.date)
    else if (!(rate?.own && exact === rate.kztPerRub)) setMonthRate(month, k)
    onClose()
  }

  const loadCbr = async () => {
    setLoading(true)
    setError('')
    try {
      const r = await fetchCbrRate()
      setCbr(r)
      setValue(formatRate(r.kztPerRub))
    } catch {
      setError('Не удалось получить курс — проверьте интернет или введите вручную.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <Sheet title={`Курс: ${monthLabel(month).toLowerCase()}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save() }}>
        <Field label="Сколько тенге в 1 рубле">
          <input className="input" value={value} onChange={(e) => setValue(e.target.value)} inputMode="decimal" placeholder="Например, 6,5" />
        </Field>
        <div className="rate-info">
          {valid && <span className="hint">10 000 ₸ ≈ {money(Math.round(10000 / k))}</span>}
          {rate?.own && rate.date && (
            <span className="hint">Сейчас: {rate.source === 'manual' ? 'введён вручную' : 'курс ЦБ'} от {rate.date.split('-').reverse().join('.')}</span>
          )}
          {error && <span className="hint error">{error}</span>}
        </div>
        <button type="button" className="btn wide" onClick={loadCbr} disabled={loading}>
          {loading ? 'Загружаю…' : 'Подставить курс ЦБ на сегодня'}
        </button>
        <p className="hint rate-note">Курс общий для всего месяца, поэтому итоги прошлых месяцев не меняются.</p>
        <div className="row-actions">
          <button type="button" className="btn" onClick={onClose}>Отмена</button>
          <button className="btn primary" disabled={!valid}>Сохранить</button>
        </div>
      </form>
    </Sheet>
  )
}
