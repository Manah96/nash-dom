import { useEffect, useMemo, useRef, useState } from 'react'
import { useCollection, update, remove, put } from '../store'
import { C, norm } from '../data'
import { Field, Icon, Sheet, confirmAction, scrollContentTop } from '../components/ui'
import {
  isSection, splitIngredient, scaleQty, fetchRecipe, saveRecipe, currentShoppingList, peekShoppingList, addRecipeToList,
} from '../recipes'

const SS_OPEN = 'nd.recipe' // открытый рецепт — чтобы вернуться к нему после «Покупок»

export default function Recipes() {
  const recipes = useCollection(C.recipes)
  const [openId, setOpenIdState] = useState(() => sessionStorage.getItem(SS_OPEN))
  const [query, setQuery] = useState('')
  const [onlyFav, setOnlyFav] = useState(false)
  const [sheet, setSheet] = useState(null) // 'add' | { edit: recipe | null }
  const listScroll = useRef(0)

  const setOpenId = (id) => {
    if (id) {
      listScroll.current = document.querySelector('.content')?.scrollTop || 0
      sessionStorage.setItem(SS_OPEN, id)
    } else sessionStorage.removeItem(SS_OPEN)
    setOpenIdState(id)
  }
  useEffect(() => {
    if (openId) scrollContentTop()
    else document.querySelector('.content')?.scrollTo(0, listScroll.current)
  }, [openId])

  const open = recipes.find((r) => r.id === openId)

  const shown = useMemo(() => {
    const q = norm(query)
    return recipes
      .filter((r) => !onlyFav || r.favorite)
      .filter((r) => !q || norm(r.title).includes(q) || (r.ingredients || []).some((i) => norm(i).includes(q)))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
  }, [recipes, query, onlyFav])

  if (open) {
    return (
      <>
        <RecipeDetail key={open.id} recipe={open} onBack={() => setOpenId(null)} onEdit={() => setSheet({ edit: open })} />
        {sheet?.edit && <RecipeEditor recipe={sheet.edit} onClose={() => setSheet(null)} onSaved={() => setSheet(null)} />}
      </>
    )
  }

  return (
    <div className="page">
      <header className="page-head">
        <h1>Рецепты</h1>
        <button className="icon-btn" onClick={() => setSheet('add')} aria-label="Добавить рецепт"><Icon name="plus" size={24} stroke={2.2} /></button>
      </header>

      {recipes.length > 0 && (
        <div className="recipe-filters">
          <input className="input search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Блюдо или продукт"
            type="search" enterKeyHint="search" />
          <button className={`tab-chip ${onlyFav ? 'on' : ''}`} onClick={() => setOnlyFav((v) => !v)} aria-pressed={onlyFav}>♥ Избранное</button>
        </div>
      )}

      {recipes.length === 0 ? (
        <div className="empty-state">
          <p>Сохраняйте сюда рецепты с сайтов: без рекламы, с пересчётом порций и кнопкой «В покупки».</p>
          <button className="btn primary" onClick={() => setSheet('add')}>Добавить рецепт</button>
        </div>
      ) : shown.length === 0 ? (
        <p className="hint pad">Ничего не найдено.</p>
      ) : (
        <div className="recipe-grid">
          {shown.map((r) => (
            <button key={r.id} className="recipe-card" onClick={() => setOpenId(r.id)}>
              <RecipeImage src={r.image} className="recipe-card-img" />
              <span className="recipe-card-body">
                <span className="recipe-card-title">{r.title}</span>
                <span className="recipe-card-meta">
                  {r.favorite && <span className="fav">♥</span>}
                  {[r.time, r.servings && `${r.servings} порц.`].filter(Boolean).join(' · ')}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}

      {sheet === 'add' && (
        <AddRecipeSheet onClose={() => setSheet(null)} onManual={() => setSheet({ edit: null })}
          onAdded={(id) => { setSheet(null); setOpenId(id) }} />
      )}
      {sheet?.edit === null && (
        <RecipeEditor recipe={null} onClose={() => setSheet(null)} onSaved={(id) => { setSheet(null); setOpenId(id) }} />
      )}
    </div>
  )
}

/** Фото с сайта. no-referrer — чтобы сайт не отказывал в показе картинки чужому приложению. */
function RecipeImage({ src, className, onClick }) {
  const [failed, setFailed] = useState(false)
  if (!src || failed) return <span className={`${className} no-img`}><Icon name="book" size={28} stroke={1.6} /></span>
  return <img className={className} src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} onClick={onClick} />
}

// ---------- добавление по ссылке ----------

function AddRecipeSheet({ onClose, onManual, onAdded }) {
  const [url, setUrl] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const canPaste = Boolean(navigator.clipboard?.readText)

  const load = async (value = url) => {
    const link = value.trim().match(/https?:\/\/\S+/)?.[0]
    if (!link) { setError('Вставьте ссылку на страницу рецепта — она начинается с https://'); return }
    setLoading(true)
    setError('')
    try {
      const recipe = await fetchRecipe(link)
      onAdded(saveRecipe(recipe))
    } catch (e) {
      setError(e.message || 'Не удалось загрузить рецепт')
      setLoading(false)
    }
  }

  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText()
      setUrl(text)
      if (/https?:\/\//.test(text)) load(text)
    } catch { /* пользователь не разрешил вставку */ }
  }

  return (
    <Sheet title="Новый рецепт" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); load() }}>
        <p className="hint">Откройте рецепт на сайте, скопируйте ссылку (Поделиться → Скопировать) и вставьте сюда.</p>
        <Field label="Ссылка на рецепт">
          <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.russianfood.com/recipes/…"
            inputMode="url" autoCapitalize="off" autoCorrect="off" disabled={loading} />
        </Field>
        {error && <p className="error">{error}</p>}
        <div className="row-actions">
          {canPaste && <button type="button" className="btn" onClick={paste} disabled={loading}>Вставить ссылку</button>}
          <button className="btn primary" disabled={loading || !url.trim()}>{loading ? 'Загружаю…' : 'Загрузить'}</button>
        </div>
        <button type="button" className="link-btn manual-link" onClick={onManual}>Ввести рецепт вручную</button>
      </form>
    </Sheet>
  )
}

// ---------- карточка рецепта ----------

function RecipeDetail({ recipe, onBack, onEdit }) {
  const base = recipe.servings || 0
  const [servings, setServings] = useState(base || 0)
  const factor = base && servings ? servings / base : 1
  const [checked, setChecked] = useState(() => new Set()) // отмеченные ингредиенты (пока готовите)
  const [doneSteps, setDoneSteps] = useState(() => new Set())
  const [menu, setMenu] = useState(false)
  const [toList, setToList] = useState(false)
  const [added, setAdded] = useState('')
  const [notes, setNotes] = useState(recipe.notes || '')
  const [zoom, setZoom] = useState(null)
  const awake = useWakeLock()

  const lines = (recipe.ingredients || []).map((line) => (isSection(line) ? { section: line } : splitIngredient(line)))
  const toggle = (setter) => (key) => setter((s) => { const n = new Set(s); n.has(key) ? n.delete(key) : n.add(key); return n })

  return (
    <div className="page detail recipe-detail">
      <header className="nav-bar">
        <button className="back-btn" onClick={onBack}><Icon name="chevronLeft" size={22} stroke={2.5} /><span>Рецепты</span></button>
        <div className="nav-actions">
          <button className={`icon-btn fav-btn ${recipe.favorite ? 'on' : ''}`} onClick={() => update(recipe.id, { favorite: !recipe.favorite })}
            aria-label={recipe.favorite ? 'Убрать из избранного' : 'В избранное'} aria-pressed={!!recipe.favorite}>{recipe.favorite ? '♥' : '♡'}</button>
          <button className="icon-btn" onClick={() => setMenu(true)} aria-label="Меню рецепта"><Icon name="more" /></button>
        </div>
      </header>

      {recipe.image && <RecipeImage src={recipe.image} className="recipe-hero" onClick={() => setZoom(recipe.image)} />}
      <h1 className="recipe-title">{recipe.title}</h1>
      <div className="recipe-meta">
        {recipe.time && <span>⏱ {recipe.time}</span>}
        {recipe.source && recipe.url && <a href={recipe.url} target="_blank" rel="noreferrer">{recipe.source} ↗</a>}
      </div>
      {recipe.description && <p className="recipe-desc">{recipe.description}</p>}

      {lines.length > 0 && (
        <>
          <div className="section-head">
            <h2 className="section-title">Ингредиенты</h2>
            {base > 0 && (
              <div className="stepper" aria-label="Порции">
                <button onClick={() => setServings((s) => Math.max(1, s - 1))} aria-label="Меньше порций">−</button>
                <span>{servings} порц.</span>
                <button onClick={() => setServings((s) => s + 1)} aria-label="Больше порций">+</button>
              </div>
            )}
          </div>
          <section className="card">
            <ul className="ingredients">
              {lines.map((l, i) => l.section ? (
                <li key={i} className="ing-section">{l.section}</li>
              ) : (
                <li key={i} className={`ing ${checked.has(i) ? 'done' : ''}`} onClick={() => toggle(setChecked)(i)}>
                  <span className={`check small ${checked.has(i) ? 'on' : ''}`}>{checked.has(i) && <Icon name="check" size={13} stroke={3} />}</span>
                  <span className="ing-name">{l.full}</span>
                  {l.qty && <span className="ing-qty">{scaleQty(l.qty, factor)}</span>}
                </li>
              ))}
            </ul>
          </section>
          {added ? (
            <p className="added-note"><Icon name="check" size={16} stroke={3} /> Добавлено в список «{added}»</p>
          ) : (
            <button className="btn primary wide" onClick={() => setToList(true)}><Icon name="cart" size={19} /> Добавить в покупки</button>
          )}
        </>
      )}

      {recipe.steps?.length > 0 && (
        <>
          <div className="section-head">
            <h2 className="section-title">Приготовление</h2>
            {awake.supported && (
              <label className="awake-toggle">
                <span>Не гасить экран</span>
                <input type="checkbox" className="switch" checked={awake.on} onChange={(e) => awake.set(e.target.checked)} />
              </label>
            )}
          </div>
          <ol className="steps">
            {recipe.steps.map((s, i) => (
              <li key={i} className={`step card ${doneSteps.has(i) ? 'done' : ''}`}>
                {s.image && <RecipeImage src={s.image} className="step-img" onClick={() => setZoom(s.image)} />}
                <div className="step-body" onClick={() => toggle(setDoneSteps)(i)}>
                  <span className="step-num">{doneSteps.has(i) ? <Icon name="check" size={15} stroke={3} /> : i + 1}</span>
                  {s.text && <p className="step-text">{s.text}</p>}
                </div>
              </li>
            ))}
          </ol>
        </>
      )}

      <h2 className="section-title">Мои заметки</h2>
      <section className="card notes-card">
        <textarea className="notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3}
          onBlur={() => notes !== (recipe.notes || '') && update(recipe.id, { notes })}
          placeholder="Например: соли меньше, запекать на 10 минут дольше" />
      </section>

      {menu && (
        <Sheet title={recipe.title} onClose={() => setMenu(false)}>
          <div className="menu">
            <button onClick={() => { setMenu(false); onEdit() }}>Изменить рецепт</button>
            {recipe.url && <a className="menu-link" href={recipe.url} target="_blank" rel="noreferrer" onClick={() => setMenu(false)}>Открыть на сайте ↗</a>}
            <button className="danger" onClick={() => {
              if (confirmAction(`Удалить рецепт «${recipe.title}»?`)) { setMenu(false); remove(recipe.id); onBack() }
            }}>Удалить рецепт</button>
          </div>
        </Sheet>
      )}
      {toList && (
        <ToListSheet recipe={recipe} lines={lines} factor={factor} servings={base ? servings : 0}
          onClose={() => setToList(false)} onDone={(listName) => { setToList(false); setAdded(listName) }} />
      )}
      {zoom && (
        <div className="zoom" onClick={() => setZoom(null)} role="dialog" aria-label="Фото">
          <img src={zoom} alt="" referrerPolicy="no-referrer" />
        </div>
      )}
    </div>
  )
}

function ToListSheet({ recipe, lines, factor, servings, onClose, onDone }) {
  const items = lines.map((l, i) => ({ ...l, i })).filter((l) => !l.section)
  // вода и прочее, что обычно не покупают, — сразу без отметки
  const skip = (n) => /^(вода|вода кипяч|кипяток|лёд|лед)\b/i.test(n)
  const [picked, setPicked] = useState(() => new Set(items.filter((l) => !skip(l.name)).map((l) => l.i)))
  const listName = peekShoppingList()?.name || 'Покупки'
  const toggle = (i) => setPicked((s) => { const n = new Set(s); n.has(i) ? n.delete(i) : n.add(i); return n })

  const add = () => {
    const list = currentShoppingList()
    const chosen = items.filter((l) => picked.has(l.i)).map((l) => ({ name: l.name, qty: scaleQty(l.qty, factor) }))
    addRecipeToList(list.id, recipe.title, chosen, servings ? `на ${servings} порц.` : '')
    onDone(list.name)
  }

  return (
    <Sheet title="В покупки" onClose={onClose}
      footer={<button className="btn primary wide no-top" disabled={!picked.size} onClick={add}>Добавить {picked.size} в «{listName}»</button>}>
      <p className="hint">Снимите отметки с того, что уже есть дома. В списке появится «{recipe.title}» с продуктами внутри.</p>
      <ul className="entries to-list">
        {items.map((l) => (
          <li key={l.i}>
            <button className={`stock-row ${picked.has(l.i) ? 'on' : ''}`} onClick={() => toggle(l.i)} aria-pressed={picked.has(l.i)}>
              <span className={`check ${picked.has(l.i) ? 'on' : ''}`}>{picked.has(l.i) && <Icon name="check" size={16} stroke={3} />}</span>
              <span className="entry-name">{l.name}</span>
              <span className="entry-meta">{scaleQty(l.qty, factor)}</span>
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  )
}

/** Не давать экрану гаснуть, пока готовите (iPhone с iOS 18.4 и новее). */
function useWakeLock() {
  const supported = typeof navigator !== 'undefined' && 'wakeLock' in navigator
  const [on, setOn] = useState(false)
  const lock = useRef(null)
  useEffect(() => {
    if (!on || !supported) return
    let cancelled = false
    const acquire = async () => {
      try {
        lock.current = await navigator.wakeLock.request('screen')
        if (cancelled) lock.current.release()
      } catch { setOn(false) }
    }
    const onVisible = () => document.visibilityState === 'visible' && acquire()
    acquire()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisible)
      lock.current?.release().catch(() => {})
      lock.current = null
    }
  }, [on, supported])
  return { supported, on, set: setOn }
}

// ---------- редактор ----------

function RecipeEditor({ recipe, onClose, onSaved }) {
  const [title, setTitle] = useState(recipe?.title || '')
  const [image, setImage] = useState(recipe?.image || '')
  const [servings, setServings] = useState(recipe?.servings ? String(recipe.servings) : '')
  const [time, setTime] = useState(recipe?.time || '')
  const [ingredients, setIngredients] = useState((recipe?.ingredients || []).join('\n'))
  const [steps, setSteps] = useState((recipe?.steps || []).map((s) => s.text).join('\n\n'))

  const save = () => {
    if (!title.trim()) return
    // фото шагов сохраняются по порядку: текст правится, картинки остаются у своих шагов
    const old = recipe?.steps || []
    const texts = steps.split(/\n\s*\n/).map((t) => t.trim())
    const newSteps = texts.map((text, i) => ({ text, ...(old[i]?.image ? { image: old[i].image } : {}) })).filter((s) => s.text || s.image)
    const data = {
      title: title.trim(),
      image: image.trim(),
      servings: Number(servings) || null,
      time: time.trim(),
      ingredients: ingredients.split('\n').map((l) => l.trim()).filter(Boolean),
      steps: newSteps,
    }
    if (recipe) { update(recipe.id, data); onSaved(recipe.id) } else {
      onSaved(put(C.recipes, { ...data, url: '', source: '', description: '', notes: '', favorite: false, createdAt: Date.now() }))
    }
  }

  return (
    <Sheet title={recipe ? 'Изменить рецепт' : 'Новый рецепт'} onClose={onClose}
      footer={<button className="btn primary wide no-top" disabled={!title.trim()} onClick={save}>Сохранить</button>}>
      <Field label="Название"><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Например, борщ" /></Field>
      <div className="two-cols">
        <Field label="Порций"><input className="input" value={servings} onChange={(e) => setServings(e.target.value.replace(/\D/g, ''))} inputMode="numeric" placeholder="4" /></Field>
        <Field label="Время"><input className="input" value={time} onChange={(e) => setTime(e.target.value)} placeholder="1 ч 30 мин" /></Field>
      </div>
      <Field label="Ингредиенты — каждый с новой строки, «Название - количество»">
        <textarea className="input" rows={7} value={ingredients} onChange={(e) => setIngredients(e.target.value)}
          placeholder={'Свёкла - 2 шт.\nКартофель - 300 г\nДля подачи:\nСметана - по вкусу'} />
      </Field>
      <Field label="Шаги — между шагами пустая строка">
        <textarea className="input" rows={8} value={steps} onChange={(e) => setSteps(e.target.value)}
          placeholder={'Нарежьте овощи.\n\nОбжарьте лук и морковь.'} />
      </Field>
      <Field label="Ссылка на фото (необязательно)">
        <input className="input" value={image} onChange={(e) => setImage(e.target.value)} inputMode="url" autoCapitalize="off" placeholder="https://…" />
      </Field>
    </Sheet>
  )
}
