import { useEffect, useMemo, useRef, useState } from 'react'
import { useCollection, update, put, cloudEnabled } from '../store'
import { C, norm } from '../data'
import { splitIngredient, scaleQty } from '../quantity'
import { Field, Icon, Sheet, confirmAction, scrollContentTop, useSwipeBack } from '../components/ui'
import {
  isSection, fetchRecipe, saveRecipe, currentShoppingList, peekShoppingList, addRecipeToList,
  SOURCES, SOURCE_NAMES, browseCatalog, searchCatalog, deleteRecipe,
} from '../recipes'
import { RecipeImage, preloadRecipeImages } from '../components/RecipeImage'
import { addDish, dayLabel, isWater } from '../menu'
import WeekMenu, { PickDaySheet } from './WeekMenu'
import { deviceId, isStoredPhoto, runPhotoQueue, usePhotoQueue } from '../photos'

const SS_OPEN = 'nd.recipe' // открытый рецепт — чтобы вернуться к нему после «Покупок»
const SS_DISH = 'nd.recipeDish' // рецепт открыт из меню: { id, servings } блюда
const SS_TAB = 'nd.recipesTab'
const SS_PREVIEW = 'nd.recipePreview'
const SS_SCROLL = 'nd.recipeScroll' // где остановились в открытом рецепте

export default function Recipes() {
  const recipes = useCollection(C.recipes)
  // вкладка открывается на «Обзоре»; если читали рецепт — возвращаемся к нему (и к вкладке, откуда он открыт)
  const [openId, setOpenIdState] = useState(() => sessionStorage.getItem(SS_OPEN))
  const [preview, setPreviewState] = useState(() => { // карточка из «Обзора»: рецепт ещё не сохранён
    try { return JSON.parse(sessionStorage.getItem(SS_PREVIEW)) } catch { return null }
  })
  const [tab, setTabState] = useState(() => ((openId || preview) && sessionStorage.getItem(SS_TAB)) || 'browse')
  const setPreview = (card) => {
    if (card) sessionStorage.setItem(SS_PREVIEW, JSON.stringify(card)); else sessionStorage.removeItem(SS_PREVIEW)
    setPreviewState(card)
  }
  const [dish, setDishState] = useState(() => { // блюдо меню, из которого открыт рецепт
    try { return JSON.parse(sessionStorage.getItem(SS_DISH)) } catch { return null }
  })
  const setDish = (d) => {
    if (d) sessionStorage.setItem(SS_DISH, JSON.stringify(d)); else sessionStorage.removeItem(SS_DISH)
    setDishState(d)
  }
  const [week, setWeek] = useState(0) // неделя меню: 0 — текущая
  const [sheet, setSheet] = useState(null) // 'add' | { edit: recipe | null }
  const scrolls = useRef({ book: 0, menu: 0, browse: 0 })

  const content = () => document.querySelector('.content')
  const rememberScroll = () => { scrolls.current[tab] = content()?.scrollTop || 0 }
  const setTab = (t) => { rememberScroll(); sessionStorage.setItem(SS_TAB, t); setTabState(t) }
  const setOpenId = (id, fromDish = null) => {
    setDish(fromDish && { id: fromDish.id, servings: fromDish.servings })
    if (id) {
      if (!openId && !preview) rememberScroll()
      sessionStorage.setItem(SS_OPEN, id)
      sessionStorage.setItem(SS_TAB, tab)
    } else {
      sessionStorage.removeItem(SS_OPEN)
      sessionStorage.removeItem(SS_SCROLL)
    }
    setOpenIdState(id)
  }
  const openPreview = (card) => { rememberScroll(); sessionStorage.setItem(SS_TAB, tab); setPreview(card) }
  const closePreview = () => { sessionStorage.removeItem(SS_SCROLL); setPreview(null) }

  const open = recipes.find((r) => r.id === openId)
  useEffect(() => {
    if (open || preview) scrollContentTop()
    else content()?.scrollTo(0, scrolls.current[tab])
  }, [open?.id, preview, tab]) // eslint-disable-line react-hooks/exhaustive-deps

  if (open) {
    return (
      <>
        <RecipeDetail key={open.id} recipe={open} dish={dish} backTo={tab === 'menu' ? 'Меню' : 'Рецепты'} onBack={() => setOpenId(null)} onEdit={() => setSheet({ edit: open })} />
        {sheet?.edit && <RecipeEditor recipe={sheet.edit} onClose={() => setSheet(null)} onSaved={() => setSheet(null)} />}
      </>
    )
  }
  if (preview) {
    return <PreviewRecipe key={preview.url} card={preview} onBack={closePreview}
      onSaved={(id) => { setPreview(null); setOpenId(id) }} />
  }

  return (
    <div className="page">
      <header className="page-head">
        <h1>Рецепты</h1>
        <button className="icon-btn" onClick={() => setSheet('add')} aria-label="Добавить рецепт по ссылке"><Icon name="plus" size={24} stroke={2.2} /></button>
      </header>

      <div className="segmented">
        <button className={tab === 'book' ? 'on' : ''} onClick={() => setTab('book')}>Моя книга{recipes.length ? ` · ${recipes.length}` : ''}</button>
        <button className={tab === 'menu' ? 'on' : ''} onClick={() => setTab('menu')}>Меню</button>
        <button className={tab === 'browse' ? 'on' : ''} onClick={() => setTab('browse')}>Обзор</button>
      </div>

      {tab === 'book' && <BookView recipes={recipes} onOpen={setOpenId} onAdd={() => setSheet('add')} onBrowse={() => setTab('browse')} />}
      {tab === 'menu' && <WeekMenu recipes={recipes} week={week} setWeek={setWeek} onOpen={setOpenId} />}
      {tab === 'browse' && <BrowseView recipes={recipes} onOpenSaved={setOpenId} onPreview={openPreview} />}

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

// ---------- моя книга ----------

function BookView({ recipes, onOpen, onAdd, onBrowse }) {
  const [query, setQuery] = useState('')
  const [onlyFav, setOnlyFav] = useState(false)
  const shown = useMemo(() => {
    const q = norm(query)
    return recipes
      .filter((r) => !onlyFav || r.favorite)
      .filter((r) => !q || norm(r.title).includes(q) || (r.ingredients || []).some((i) => norm(i).includes(q)))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
  }, [recipes, query, onlyFav])

  if (!recipes.length) {
    return (
      <div className="empty-state">
        <p>Здесь будут ваши рецепты. Найдите что-нибудь в «Обзоре» или добавьте по ссылке с любого кулинарного сайта.</p>
        <button className="btn primary" onClick={onBrowse}>Открыть обзор</button>
        <button className="link-btn manual-link" onClick={onAdd}>Добавить по ссылке</button>
      </div>
    )
  }
  return (
    <>
      <div className="recipe-filters">
        <input className="input search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Блюдо или продукт"
          type="search" enterKeyHint="search" />
        <button className={`tab-chip ${onlyFav ? 'on' : ''}`} onClick={() => setOnlyFav((v) => !v)} aria-pressed={onlyFav}>♥ Избранное</button>
      </div>
      {shown.length === 0 ? <p className="hint pad">Ничего не найдено.</p> : (
        <div className="recipe-grid">
          {shown.map((r) => (
            <button key={r.id} className="recipe-card" onClick={() => onOpen(r.id)}>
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
    </>
  )
}

// ---------- обзор сайтов ----------

const LS_SOURCE = 'nd.browse.source'
const SS_QUERY = 'nd.browse.query'
const browseCache = new Map() // «сайт|раздел» → { items, page, hasMore } — чтобы после рецепта список был на месте

function BrowseView({ recipes, onOpenSaved, onPreview }) {
  const [source, setSourceState] = useState(() => localStorage.getItem(LS_SOURCE) || SOURCES[0].key)
  const src = SOURCES.find((s) => s.key === source) || SOURCES[0]
  const [section, setSectionState] = useState(() => localStorage.getItem(`nd.browse.${src.key}`) || src.sections[0][0])
  // поиск по всем трём сайтам; запрос помним, пока открыт рецепт из результатов
  const [query, setQuery] = useState(() => sessionStorage.getItem(SS_QUERY) || '')
  const [activeQuery, setActiveQueryState] = useState(() => sessionStorage.getItem(SS_QUERY) || '')
  const setActiveQuery = (q) => {
    if (q) sessionStorage.setItem(SS_QUERY, q); else sessionStorage.removeItem(SS_QUERY)
    setActiveQueryState(q)
  }
  const key = activeQuery ? `search|${activeQuery.toLowerCase()}` : `${src.key}|${section}`
  const [data, setData] = useState(() => browseCache.get(key) || { items: [], page: 0, hasMore: true })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const keyRef = useRef(key)
  const busy = useRef(null) // раздел, который сейчас грузится
  const sentinel = useRef(null)
  const savedByUrl = useMemo(() => new Map(recipes.filter((r) => r.url).map((r) => [r.url, r.id])), [recipes])

  const setSource = (s) => {
    const next = SOURCES.find((x) => x.key === s)
    localStorage.setItem(LS_SOURCE, s)
    setSourceState(s)
    setSectionState(localStorage.getItem(`nd.browse.${s}`) || next.sections[0][0])
  }
  const setSection = (sec) => { localStorage.setItem(`nd.browse.${src.key}`, sec); setSectionState(sec) }

  const loadMore = async (from = data) => {
    const myKey = key
    if (busy.current === myKey || !from.hasMore) return
    busy.current = myKey
    setLoading(true)
    setError('')
    try {
      const res = activeQuery
        ? await searchCatalog(activeQuery, from.page + 1)
        : await browseCatalog(src.key, section, from.page + 1)
      if (keyRef.current !== myKey) return
      const seen = new Set(from.items.map((i) => i.url))
      const next = { items: [...from.items, ...res.items.filter((i) => !seen.has(i.url))], page: from.page + 1, hasMore: res.hasMore }
      browseCache.set(myKey, next)
      setData(next)
    } catch (e) {
      if (keyRef.current === myKey) setError(e.message || 'Не удалось загрузить')
    } finally {
      if (busy.current === myKey) busy.current = null
      if (keyRef.current === myKey) setLoading(false)
    }
  }

  // сменили сайт или раздел — показываем сохранённое или грузим первую страницу
  useEffect(() => {
    keyRef.current = key
    const cached = browseCache.get(key) || { items: [], page: 0, hasMore: true }
    setData(cached)
    setLoading(false)
    setError('')
    if (!cached.page) loadMore(cached)
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps

  // догружаем, когда долистали до конца
  useEffect(() => {
    const el = sentinel.current
    if (!el) return
    const io = new IntersectionObserver((entries) => entries[0].isIntersecting && loadMore(),
      { root: document.querySelector('.content'), rootMargin: '600px 0px' })
    io.observe(el)
    return () => io.disconnect()
  })

  const submitSearch = () => {
    const q = query.replace(/\s+/g, ' ').trim()
    if (q.length === 1) return
    document.activeElement?.blur() // убрать клавиатуру
    setActiveQuery(q)
  }
  const clearSearch = () => { setQuery(''); setActiveQuery('') }

  return (
    <>
      <form className="browse-search" onSubmit={(e) => { e.preventDefault(); submitSearch() }} role="search">
        <input className="input search" value={query} onChange={(e) => { setQuery(e.target.value); if (!e.target.value) setActiveQuery('') }}
          placeholder="Поиск на всех трёх сайтах" type="search" enterKeyHint="search" />
        {activeQuery && <button type="button" className="link-btn" onClick={clearSearch}>Отмена</button>}
      </form>

      {activeQuery ? (
        <p className="hint search-head">Найдено на RussianFood, Поварёнке и Еде.ру по запросу «{activeQuery}»</p>
      ) : (
        <>
          <div className="segmented source-switch">
            {SOURCES.map((s) => (
              <button key={s.key} className={s.key === src.key ? 'on' : ''} onClick={() => setSource(s.key)}>{s.name}</button>
            ))}
          </div>
          <div className="scroller section-chips">
            {src.sections.map(([k, title]) => (
              <button key={k} className={`tab-chip ${k === section ? 'on' : ''}`} onClick={() => setSection(k)}>{title}</button>
            ))}
          </div>
        </>
      )}

      <div className="recipe-grid">
        {data.items.map((c) => {
          const savedId = savedByUrl.get(c.url)
          return (
            <button key={c.url} className="recipe-card" onClick={() => (savedId ? onOpenSaved(savedId) : onPreview(c))}>
              <RecipeImage src={c.image} className="recipe-card-img" />
              <span className="recipe-card-body">
                <span className="recipe-card-title">{c.title}</span>
                {(savedId || c.source) && (
                  <span className="recipe-card-meta">
                    {savedId && <span className="saved-mark">✓ в книге </span>}
                    {c.source && !savedId && SOURCE_NAMES[c.source]}
                  </span>
                )}
              </span>
            </button>
          )
        })}
      </div>

      <div ref={sentinel} className="browse-foot">
        {loading && <span className="hint">Загружаю…</span>}
        {error && (
          <>
            <p className="error">{error}</p>
            <button className="btn" onClick={() => loadMore()}>Повторить</button>
          </>
        )}
        {!loading && !error && !data.hasMore && data.items.length > 0 && <span className="hint">{activeQuery ? 'Больше ничего не нашлось' : 'Это всё в разделе'}</span>}
        {!loading && !error && data.page > 0 && data.items.length === 0 && <span className="hint">Ничего не нашлось. Попробуйте написать короче, например «борщ» вместо «борщ с говядиной».</span>}
        {!loading && !error && data.hasMore && data.page > 0 && <button className="btn" onClick={() => loadMore()}>Ещё рецепты</button>}
      </div>
      <p className="hint browse-note">
        {activeQuery ? 'Рецепты загружаются с сайтов.' : `Рецепты загружаются с сайта ${src.name}.`} В вашу книгу попадает только то, что вы сохраните.
      </p>
    </>
  )
}

// Загруженные рецепты из «Обзора» помним, пока приложение не закрыто: вернулись на вкладку
// или снова открыли ту же карточку — рецепт показывается сразу, без повторной загрузки.
const previewCache = new Map() // ссылка → рецепт
const SS_PREVIEW_DATA = 'nd.recipePreviewData' // открытый рецепт — на случай, если iPhone выгрузит страницу из памяти

function cachedPreview(url) {
  if (previewCache.has(url)) return previewCache.get(url)
  try {
    const saved = JSON.parse(sessionStorage.getItem(SS_PREVIEW_DATA))
    if (saved?.url === url) return saved.recipe
  } catch { /* нет сохранённого */ }
  return null
}

function rememberPreview(url, recipe) {
  preloadRecipeImages(recipe)
  previewCache.set(url, recipe)
  if (previewCache.size > 30) previewCache.delete(previewCache.keys().next().value) // старые забываем
  try { sessionStorage.setItem(SS_PREVIEW_DATA, JSON.stringify({ url, recipe })) } catch { /* мало места — не страшно */ }
}

/** Рецепт из «Обзора»: загружается с сайта, сохраняется в книгу по кнопке. */
function PreviewRecipe({ card, onBack, onSaved }) {
  const [recipe, setRecipe] = useState(() => cachedPreview(card.url))
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const swipeRef = useSwipeBack(onBack)
  useEffect(() => {
    if (recipe) return // уже загружен
    let alive = true
    setError('')
    fetchRecipe(card.url).then((r) => {
      rememberPreview(card.url, r)
      if (alive) setRecipe(r)
    }, (e) => alive && setError(e.message || 'Не удалось загрузить рецепт'))
    return () => { alive = false }
  }, [card.url, attempt]) // eslint-disable-line react-hooks/exhaustive-deps

  if (recipe) return <RecipeDetail recipe={recipe} preview onBack={onBack} onSave={() => onSaved(saveRecipe(recipe))} />
  return (
    <div className="page detail recipe-detail" ref={swipeRef}>
      <header className="nav-bar">
        <button className="back-btn" onClick={onBack}><Icon name="chevronLeft" size={22} stroke={2.5} /><span>Обзор</span></button>
      </header>
      {card.image && <RecipeImage src={card.image} className="recipe-hero" eager />}
      <h1 className="recipe-title">{card.title}</h1>
      {error ? (
        <>
          <p className="error">{error}</p>
          <div className="row-actions start">
            <button className="btn" onClick={() => setAttempt((a) => a + 1)}>Повторить</button>
            <a className="btn" href={card.url} target="_blank" rel="noreferrer">Открыть на сайте ↗</a>
          </div>
        </>
      ) : <p className="hint loading-note">Загружаю рецепт…</p>}
    </div>
  )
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

function RecipeDetail({ recipe, dish = null, backTo = 'Рецепты', onBack, onEdit, preview = false, onSave }) {
  const base = recipe.servings || 0
  const [servings, setServings] = useState((base && dish?.servings) || base)
  const factor = base && servings ? servings / base : 1
  const [checked, setChecked] = useState(() => new Set()) // отмеченные ингредиенты (пока готовите)
  const [doneSteps, setDoneSteps] = useState(() => new Set())
  const [menu, setMenu] = useState(false)
  const [toList, setToList] = useState(false)
  const [added, setAdded] = useState('')
  const [toMenu, setToMenu] = useState(false)
  const [planned, setPlanned] = useState('') // день, на который добавили в меню
  const [notes, setNotes] = useState(recipe.notes || '')
  const [zoom, setZoom] = useState(null)
  const awake = useWakeLock()
  const swipeRef = useSwipeBack(onBack)
  const queue = usePhotoQueue()

  // вернулись к рецепту с другой вкладки — открываем там же, где читали
  const scrollKey = recipe.id || recipe.url
  useEffect(() => { preloadRecipeImages(recipe) }, [scrollKey]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const c = document.querySelector('.content')
    if (!c) return
    let saved = null
    try { saved = JSON.parse(sessionStorage.getItem(SS_SCROLL)) } catch { /* нет сохранённого места */ }
    if (saved?.key === scrollKey) requestAnimationFrame(() => c.scrollTo(0, saved.y))
    let timer
    const onScroll = () => {
      clearTimeout(timer)
      timer = setTimeout(() => sessionStorage.setItem(SS_SCROLL, JSON.stringify({ key: scrollKey, y: c.scrollTop })), 150)
    }
    c.addEventListener('scroll', onScroll, { passive: true })
    return () => { clearTimeout(timer); c.removeEventListener('scroll', onScroll) }
  }, [scrollKey])
  const savingPhotos = !preview && cloudEnabled && !recipe.photosSaved
  const photoProgress = recipe.id && queue.current && queue.current.id === recipe.id && queue.current.total ? ` ${queue.current.done} из ${queue.current.total}` : ''

  // когда открывали — чтобы в настройках было видно, какие рецепты давно не нужны (не чаще раза в час)
  useEffect(() => {
    if (!preview && recipe.id && Date.now() - (recipe.openedAt || 0) > 3600_000) update(recipe.id, { openedAt: Date.now() })
  }, [recipe.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const lines = (recipe.ingredients || []).map((line) => (isSection(line) ? { section: line } : splitIngredient(line)))
  const toggle = (setter) => (key) => setter((s) => { const n = new Set(s); n.has(key) ? n.delete(key) : n.add(key); return n })

  return (
    <div className="page detail recipe-detail" ref={swipeRef}>
      <header className="nav-bar">
        <button className="back-btn" onClick={onBack}><Icon name="chevronLeft" size={22} stroke={2.5} /><span>{preview ? 'Обзор' : backTo}</span></button>
        {preview ? (
          <button className="btn primary save-btn" onClick={onSave}><Icon name="book" size={18} /> Сохранить</button>
        ) : (
        <div className="nav-actions">
          <button className={`icon-btn fav-btn ${recipe.favorite ? 'on' : ''}`} onClick={() => update(recipe.id, { favorite: !recipe.favorite })}
            aria-label={recipe.favorite ? 'Убрать из избранного' : 'В избранное'} aria-pressed={!!recipe.favorite}>{recipe.favorite ? '♥' : '♡'}</button>
          <button className="icon-btn" onClick={() => setMenu(true)} aria-label="Меню рецепта"><Icon name="more" /></button>
        </div>
        )}
      </header>

      {recipe.image && <RecipeImage src={recipe.image} className="recipe-hero" eager onClick={() => setZoom(recipe.image)} />}
      <h1 className="recipe-title">{recipe.title}</h1>
      <div className="recipe-meta">
        {recipe.time && <span>⏱ {recipe.time}</span>}
        {recipe.source && recipe.url && <a href={recipe.url} target="_blank" rel="noreferrer">{recipe.source} ↗</a>}
      </div>
      {recipe.description && <p className="recipe-desc">{recipe.description}</p>}
      {savingPhotos && <p className="hint photo-note">Фото сохраняются в облако{photoProgress}…</p>}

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
      {!preview && (planned ? (
        <p className="added-note"><Icon name="check" size={16} stroke={3} /> В меню: {planned}</p>
      ) : (
        <button className="btn wide to-menu" onClick={() => setToMenu(true)}><Icon name="calendar" size={19} /> Добавить в меню</button>
      ))}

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
                {s.image && <RecipeImage src={s.image} className="step-img" eager onClick={() => setZoom(s.image)} />}
                <div className="step-body" onClick={() => toggle(setDoneSteps)(i)}>
                  <span className="step-num">{doneSteps.has(i) ? <Icon name="check" size={15} stroke={3} /> : i + 1}</span>
                  {s.text && <p className="step-text">{s.text}</p>}
                </div>
              </li>
            ))}
          </ol>
        </>
      )}

      {preview ? (
        <button className="btn primary wide" onClick={onSave}><Icon name="book" size={19} /> Сохранить в мою книгу</button>
      ) : (
        <>
          <h2 className="section-title">Мои заметки</h2>
          <section className="card notes-card">
            <textarea className="notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3}
              onBlur={() => notes !== (recipe.notes || '') && update(recipe.id, { notes })}
              placeholder="Например: соли меньше, запекать на 10 минут дольше" />
          </section>
        </>
      )}

      {menu && (
        <Sheet title={recipe.title} onClose={() => setMenu(false)}>
          <div className="menu">
            <button onClick={() => { setMenu(false); onEdit() }}>Изменить рецепт</button>
            {recipe.url && <a className="menu-link" href={recipe.url} target="_blank" rel="noreferrer" onClick={() => setMenu(false)}>Открыть на сайте ↗</a>}
            <button className="danger" onClick={() => {
              if (confirmAction(`Удалить рецепт «${recipe.title}»?`)) { setMenu(false); deleteRecipe(recipe.id, recipe.title); onBack() }
            }}>Удалить рецепт</button>
          </div>
        </Sheet>
      )}
      {toList && (
        <ToListSheet recipe={recipe} lines={lines} factor={factor} servings={base ? servings : 0}
          onClose={() => setToList(false)} onDone={(listName) => { setToList(false); setAdded(listName); if (dish) update(dish.id, { inList: true }) }} />
      )}
      {toMenu && (
        <PickDaySheet onClose={() => setToMenu(false)} onPick={(day) => {
          // продукты только что отправили в покупки — второй раз из меню их предлагать не нужно
          addDish(day, { recipe, servings, inList: Boolean(added) && !dish })
          setToMenu(false)
          setPlanned(dayLabel(day))
        }} />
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
  // воду обычно не покупают — сразу без отметки
  const [picked, setPicked] = useState(() => new Set(items.filter((l) => !isWater(l.name)).map((l) => l.i)))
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
    // новая ссылка на фото — его тоже нужно перенести к себе
    const photos = data.image && !isStoredPhoto(data.image) && data.image !== recipe?.image
      ? { photosSaved: false, photosBy: deviceId() } : {}
    if (recipe) { update(recipe.id, { ...data, ...photos }); onSaved(recipe.id) } else {
      onSaved(put(C.recipes, {
        ...data, url: '', source: '', description: '', notes: '', favorite: false, createdAt: Date.now(),
        photosSaved: !photos.photosBy, photosBy: deviceId(),
      }))
    }
    if (photos.photosBy) runPhotoQueue()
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
