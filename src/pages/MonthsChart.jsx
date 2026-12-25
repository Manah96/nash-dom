import { useState } from 'react'
import { BLOCKS, currentMonth, money, monthLabel, monthlyTotals } from '../data'
import { Sheet } from '../components/ui'

const numFmt = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 })
const compact = (n) => (n >= 1e6 ? `${numFmt.format(n / 1e6)} млн` : n >= 1000 ? `${numFmt.format(n / 1000)} тыс.` : numFmt.format(n))
const shortMonth = (month) => monthLabel(month).slice(0, 3).toLowerCase()

/** Круглые отметки шкалы: 0 и ещё 2–4 до верха. */
export function scale(max) {
  if (!(max > 0)) return [0, 1]
  const raw = max / 3
  const pow = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].find((s) => s * pow >= raw) * pow
  return Array.from({ length: Math.ceil(max / step - 1e-9) + 1 }, (_, i) => i * step)
}

/** График трат за последний год: столбик — месяц. Нажатие на столбик или строку показывает его сумму. */
export default function MonthsChart({ all, rates, month, onOpenMonth, onClose }) {
  const [field, setField] = useState('done')
  const [block, setBlock] = useState(null) // null — все блоки
  const rows = monthlyTotals(all, rates, field, block)
  const [picked, setPicked] = useState(month)
  const selected = rows.find((r) => r.month === picked) || rows[rows.length - 1]
  const ticks = scale(Math.max(...rows.map((r) => r.sum)))
  const top = ticks[ticks.length - 1]
  const now = currentMonth()
  // когда столбиков много, названия не помещаются: подписываем через один, выбранный — всегда
  const at = rows.indexOf(selected)
  const named = (i) => rows.length <= 8 || i === at || ((rows.length - 1 - i) % 2 === 0 && Math.abs(i - at) > 1)
  // среднее — без текущего месяца: он ещё не закончился
  const finished = rows.filter((r) => r.month < now && !r.empty)
  const average = finished.length > 1 ? finished.reduce((s, r) => s + r.sum, 0) / finished.length : 0

  return (
    <Sheet title="Траты по месяцам" onClose={onClose}>
      <div className="segmented">
        <button className={field === 'done' ? 'on' : ''} onClick={() => setField('done')}>Потрачено</button>
        <button className={field === 'total' ? 'on' : ''} onClick={() => setField('total')}>Запланировано</button>
      </div>
      <div className="chart-blocks">
        {[{ key: null, title: 'Всё' }, ...BLOCKS].map((b) => (
          <button key={b.key ?? 'all'} className={`tab-chip ${block === b.key ? 'on' : ''}`} aria-pressed={block === b.key} onClick={() => setBlock(b.key)}>{b.title}</button>
        ))}
      </div>

      <section className="card pad">
        <div className="chart-lead">
          <span className="hint">{monthLabel(selected.month)}{selected.month === now && ' · ещё идёт'}</span>
          <strong>{money(Math.round(selected.sum))}</strong>
          {average > 0 && <span className="hint">В среднем за месяц: {money(Math.round(average))}</span>}
        </div>
        <div className="chart">
          <div className="chart-grid" aria-hidden="true">
            {ticks.map((t) => <span key={t} style={{ bottom: `${(t / top) * 100}%` }}><i>{rows.some((r) => r.sum) || !t ? compact(t) : ''}</i></span>)}
          </div>
          <div className="chart-bars">
            {rows.map((r) => (
              <button key={r.month} className={r === selected ? 'on' : ''} onClick={() => setPicked(r.month)} aria-pressed={r === selected}
                aria-label={`${monthLabel(r.month)}: ${money(Math.round(r.sum))}`}>
                <span style={{ height: `${(r.sum / top) * 100}%` }} />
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
              <span>{monthLabel(r.month)}</span><span>{r.empty ? 'нет трат' : money(Math.round(r.sum))}</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="hint">Нажмите на месяц в списке, чтобы открыть его. Исключённые позиции не считаются. Тенге — по курсу своего месяца.</p>
    </Sheet>
  )
}
