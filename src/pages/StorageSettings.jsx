import { useCallback, useEffect, useMemo, useState } from 'react'
import { useCollection, useStatus } from '../store'
import { C } from '../data'
import { Icon, Sheet, confirmAction } from '../components/ui'
import { LIMITS, deleteOrphanPhotos, loadUsage, usePhotoQueue } from '../photos'
import { deleteRecipe } from '../recipes'

export function formatBytes(n) {
  const mb = n / 1024 / 1024
  if (mb < 1) return `${Math.max(1, Math.round(n / 1024))} КБ`
  if (mb < 1024) return `${mb < 10 ? mb.toFixed(1).replace('.', ',') : Math.round(mb)} МБ`
  return `${(mb / 1024).toFixed(2).replace(/\.?0+$/, '').replace('.', ',')} ГБ`
}

const textBytes = (r) => new Blob([JSON.stringify(r)]).size

/** Раздел настроек «Место в облаке». demo — для проверки без облака (выдуманные размеры). */
export default function StorageSettings({ demo = false }) {
  const recipes = useCollection(C.recipes)
  const status = useStatus()
  const queue = usePhotoQueue()
  const [usage, setUsage] = useState(null)
  const [error, setError] = useState('')
  const [cleanup, setCleanup] = useState(false)

  const load = useCallback(async () => {
    try {
      setUsage(demo ? demoUsage() : await loadUsage())
      setError('')
    } catch (e) {
      setError(e.message)
    }
  }, [demo])
  useEffect(() => { load() }, [load])

  const pending = recipes.filter((r) => !r.photosSaved).length

  return (
    <>
      <h2 className="section-title">Место в облаке</h2>
      <section className="card pad">
        {error ? <p className="error">{error}</p> : !usage ? <p className="hint">Считаю…</p> : (
          <>
            <Meter label="База данных" used={usage.db_bytes} limit={LIMITS.db} note="списки, траты, тексты рецептов" />
            <Meter label="Фото рецептов" used={usage.photo_bytes} limit={LIMITS.photos} note={`${usage.photo_count} фото`} />
          </>
        )}
        {pending > 0 && (
          <p className="hint">Ещё сохраняются фото: {pending} {plural(pending, 'рецепт', 'рецепта', 'рецептов')}{queue.current ? '…' : ' — продолжится при следующем открытии приложения'}</p>
        )}
        <div className="row-actions start">
          <button className="btn" onClick={() => setCleanup(true)} disabled={!usage}>Освободить место</button>
          <button className="btn" onClick={load}>Обновить</button>
        </div>
      </section>
      {cleanup && usage && (
        <CleanupSheet recipes={recipes} usage={usage} canCleanOrphans={demo || status.state === 'synced'}
          onClose={() => setCleanup(false)} onChanged={() => setTimeout(load, 800)} />
      )}
    </>
  )

  function demoUsage() {
    const byRecipe = Object.fromEntries(recipes.map((r, i) => [r.id, 300_000 + ((i * 7919) % 17) * 150_000]))
    const photos = Object.values(byRecipe).reduce((s, n) => s + n, 0)
    return { db_bytes: 14_500_000, photo_bytes: photos, photo_count: recipes.length * 6, by_recipe: byRecipe }
  }
}

function Meter({ label, used, limit, note }) {
  const pct = Math.min(100, (used / limit) * 100)
  const level = pct >= 95 ? 'danger' : pct >= 80 ? 'warn' : ''
  return (
    <div className={`meter ${level}`}>
      <div className="meter-head">
        <span>{label}</span>
        <strong>{formatBytes(used)} <span className="meter-limit">из {formatBytes(limit)}</span></strong>
      </div>
      <div className="meter-bar"><span style={{ width: `${Math.max(pct, 1)}%` }} /></div>
      <div className="meter-note">
        <span>{note}</span>
        <span>{pct < 1 ? 'меньше 1%' : `${Math.round(pct)}%`}</span>
      </div>
      {level && <p className={level === 'danger' ? 'error' : 'warn-text'}>Место почти закончилось — удалите ненужные рецепты.</p>}
    </div>
  )
}

const dateFmt = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' })

const plural = (n, one, few, many) => {
  const m10 = n % 10, m100 = n % 100
  if (m10 === 1 && m100 !== 11) return one
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few
  return many
}

function CleanupSheet({ recipes, usage, canCleanOrphans, onClose, onChanged }) {
  const [sort, setSort] = useState('size')
  const [gone, setGone] = useState(() => new Set()) // удалённые за этот раз — сразу убираем из списка
  const [orphansDone, setOrphansDone] = useState(false)

  const rows = useMemo(() => {
    const list = recipes.filter((r) => !gone.has(r.id)).map((r) => {
      const photos = usage.by_recipe?.[r.id] || 0
      return { r, photos, size: photos + textBytes(r), opened: r.openedAt || 0 }
    })
    return list.sort(sort === 'size' ? (a, b) => b.size - a.size : (a, b) => a.opened - b.opened || b.size - a.size)
  }, [recipes, usage, sort, gone])

  const ids = new Set(recipes.map((r) => r.id))
  const orphanBytes = Object.entries(usage.by_recipe || {}).filter(([id]) => !ids.has(id)).reduce((s, [, n]) => s + n, 0)

  const del = (row) => {
    if (!confirmAction(`Удалить рецепт «${row.r.title}» вместе с фото? Вернуть его можно будет, только сохранив заново.`)) return
    deleteRecipe(row.r.id)
    setGone((s) => new Set(s).add(row.r.id))
    onChanged()
  }

  return (
    <Sheet title="Освободить место" onClose={onClose}>
      <div className="segmented">
        <button className={sort === 'size' ? 'on' : ''} onClick={() => setSort('size')}>Самые тяжёлые</button>
        <button className={sort === 'old' ? 'on' : ''} onClick={() => setSort('old')}>Давно не открывали</button>
      </div>

      {orphanBytes > 0 && canCleanOrphans && !orphansDone && (
        <div className="card pad orphan-box">
          <p>Фото от уже удалённых рецептов: <b>{formatBytes(orphanBytes)}</b></p>
          <button className="btn" onClick={async () => { await deleteOrphanPhotos(usage.by_recipe); setOrphansDone(true); onChanged() }}>Удалить</button>
        </div>
      )}

      {rows.length === 0 ? <p className="hint pad">Рецептов пока нет.</p> : (
        <ul className="entries cleanup-list">
          {rows.map((row) => (
            <li key={row.r.id} className="cleanup-row">
              {row.r.image
                ? <img src={row.r.image} alt="" loading="lazy" referrerPolicy="no-referrer" className="cleanup-thumb" />
                : <span className="cleanup-thumb no-img"><Icon name="book" size={18} stroke={1.6} /></span>}
              <span className="cleanup-text">
                <span className="cleanup-title">{row.r.title}</span>
                <span className="entry-meta">
                  {formatBytes(row.size)} · {row.opened ? `открывали ${dateFmt.format(row.opened)}` : 'ещё не открывали'}
                </span>
              </span>
              <button className="icon-btn danger-icon" onClick={() => del(row)} aria-label={`Удалить «${row.r.title}»`}><Icon name="trash" size={20} /></button>
            </li>
          ))}
        </ul>
      )}
      <p className="hint cleanup-note">Размер — фото плюс текст рецепта. Удалённый рецепт исчезает у обоих, вернуть его можно только из файла с копией.</p>
    </Sheet>
  )
}
