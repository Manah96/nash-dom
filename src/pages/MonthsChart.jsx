import { useState } from 'react'
import { useCollection } from '../store'
import { BLOCKS, C, currentMonth, money, monthLabel, monthlyTotals } from '../data'
import { monthlySavings } from '../savings'
import { Sheet } from '../components/ui'

const numFmt = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 })
const compact = (n) => (n < 0 ? `−${compact(-n)}` : n >= 1e6 ? `${numFmt.format(n / 1e6)} млн` : n >= 1000 ? `${numFmt.format(n / 1000)} тыс.` : numFmt.format(n))
const shortMonth = (month) => monthLabel(month).slice(0, 3).toLowerCase()

/** Круглые отметки шкалы, среди них всегда есть 0; min — если бывают суммы меньше нуля. */
export function scale(max, min = 0) {
  max = Math.max(max, 0)
  if (!(max - min > 0)) return [0, 1]
  const raw = (max - min) / 3
  const pow = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].find((s) => s * pow >= raw) * pow
  const from = Math.floor(min / step + 1e-9)
  return Array.from({ length: Math.ceil(max / step - 1e-9) - from + 1 }, (_, i) => (i + from) * step)
}

/** График трат за последний год: столбик — месяц. Нажатие на столбик или строку показывает его сумму. */
export default function MonthsChart({ all, rates, month, onOpenMonth, onClose }) {
  const [field, setField] = useState('done')
  const [block, setBlock] = useState(null) // null — все блоки
  const incomes = useCollection(C.incomes)
  const own = field === 'income' || field === 'saved' // считается по всему месяцу, без деления на блоки
  const rows = own ? monthlySavings(all, incomes, rates, field) : monthlyTotals(all, rates, field, block)
  const [picked, setPicked] = useState(month)
  const selected = rows.find((r) => r.month === picked) || rows[rows.length - 1]
  const ticks = scale(Math.max(...rows.map((r) => r.sum)), Math.min(0, ...rows.map((r) => r.sum)))
  const low = ticks[0]
  const pct = (n) => (n / (ticks[ticks.length - 1] - low)) * 100 // доля высоты графика
  const amount = (n) => `${n < 0 ? '−' : ''}${money(Math.abs(Math.round(n)))}`
  const percent = field === 'saved' && selected.income ? Math.round((selected.sum / selected.income) * 100) : null
  const now = currentMonth()
  // когда столбиков много, названия не помещаются: подписываем через один, выбранный — всегда
  const at = rows.indexOf(selected)
  const named = (i) => rows.length <= 8 || i === at || ((rows.length - 1 - i) % 2 === 0 && Math.abs(i - at) > 1)
  // среднее — без текущего месяца: он ещё не закончился
  const finished = rows.filter((r) => r.month < now && !r.empty)
  const average = finished.length > 1 ? finished.reduce((s, r) => s + r.sum, 0) / finished.length : 0

  return (
    <Sheet title="Статистика по месяцам" onClose={onClose}>
      <div className="segmented">
        {[['done', 'Потрачено'], ['total', 'План'], ['income', 'Доход'], ['saved', 'Отложено']].map(([key, title]) => (
          <button key={key} className={field === key ? 'on' : ''} onClick={() => setField(key)}>{title}</button>
        ))}
      </div>
      {!own && <div className="chart-blocks">
        {[{ key: null, title: 'Всё' }, ...BLOCKS].map((b) => (
          <button key={b.key ?? 'all'} className={`tab-chip ${block === b.key ? 'on' : ''}`} aria-pressed={block === b.key} onClick={() => setBlock(b.key)}>{b.title}</button>
        ))}
      </div>}

      <section className="card pad">
        <div className="chart-lead">
          <span className="hint">{monthLabel(selected.month)}{selected.month === now && (field === 'saved' ? ' · прогноз' : field === 'income' ? '' : ' · ещё идёт')}</span>
          <strong className={selected.sum < 0 ? 'minus' : ''}>{own && selected.empty ? 'доход не указан' : amount(selected.sum)}</strong>
          {percent !== null && <span className="hint">{percent < 0 ? `−${-percent}` : percent}% от дохода</span>}
          {finished.length > 1 && average !== 0 && <span className="hint">В среднем за месяц: {amount(average)}</span>}
        </div>
        <div className="chart">
          <div className="chart-grid" aria-hidden="true">
            {ticks.map((t) => <span key={t} style={{ bottom: `${pct(t - low)}%` }}><i>{rows.some((r) => r.sum) || !t ? compact(t) : ''}</i></span>)}
          </div>
          <div className="chart-bars">
            {rows.map((r) => (
              <button key={r.month} className={r === selected ? 'on' : ''} onClick={() => setPicked(r.month)} aria-pressed={r === selected}
                aria-label={`${monthLabel(r.month)}: ${amount(r.sum)}`}>
                <span className={r.sum < 0 ? 'below' : ''} style={{ height: `${pct(Math.abs(r.sum))}%`, bottom: `${pct(Math.min(r.sum, 0) - low)}%` }} />
              </button>
            ))}
          </div>
        </div>
        <div className="chart-months" aria-hidden="true">
          {rows.map((r, i) => (
            <span key={r.month} className={r === selected ? 'on' : ''}>{named(i) ? shortMonth(r.month) : '\u00a0'}{(i === 0 || r.month.endsWith('-01')) && <i>{r.month.slice(0, 4)}</i>}</span>
          ))}
        </div>
      </section>

      <ul className="entries chart-table">
        {[...rows].reverse().map((r) => (
          <li key={r.month}>
            <button className="chart-row" onClick={() => onOpenMonth(r.month)}>
              <span>{monthLabel(r.month)}</span><span>{r.empty ? (own ? 'доход не указан' : 'нет трат') : amount(r.sum)}</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="hint">Нажмите на месяц в списке, чтобы открыть его. {field === 'saved' && 'Отложено — это доход минус всё потраченное. '}Исключённые позиции не считаются. Тенге — по курсу своего месяца.</p>
    </Sheet>
  )
}
