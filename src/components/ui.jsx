import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { C, norm, resolveGroup, sortedGroups } from '../data'
import { useCollection, undoLast, useUndo } from '../store'

// ---------- иконки ----------

const PATHS = {
  cart: 'M3 4h2l2.4 10.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6.2M10 20.5a1 1 0 1 1-2 0 1 1 0 0 1 2 0Zm9 0a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z',
  wallet: 'M4 7.5A2.5 2.5 0 0 1 6.5 5H18a1 1 0 0 1 1 1v2M4 7.5v10A2.5 2.5 0 0 0 6.5 20H19a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1H6.5A2.5 2.5 0 0 1 4 7.5ZM16 14.5h.01',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1.3l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-2.2-1.3L14.4 3h-4l-.4 2.4a7.6 7.6 0 0 0-2.2 1.3l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.6l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 0 0 2.2 1.3l.4 2.4h4l.4-2.4a7.6 7.6 0 0 0 2.2-1.3l2.4 1 2-3.4-2-1.6c.1-.4.1-.9.1-1.3Z',
  plus: 'M12 5v14M5 12h14',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  chevronRight: 'M9 5l7 7-7 7',
  chevronLeft: 'M15 5l-7 7 7 7',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3',
  close: 'M6 6l12 12M18 6L6 18',
  sort: 'M4 6h16M7 12h10M10 18h4',
  book: 'M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5m0-15v15m0 0A1.5 1.5 0 0 0 6.5 21H19v-3M9 7.5h6',
  home: 'M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1v-8.5Z',
  calendar: 'M5 6h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1ZM4 10.5h16M8.5 3.5V8M15.5 3.5V8',
  cloud: 'M7 18a4.5 4.5 0 0 1-.6-9A6 6 0 0 1 18 9.5 4.3 4.3 0 0 1 17.5 18H7Z',
}

export function Icon({ name, size = 22, stroke = 2, className = '' }) {
  return (
    <svg className={`icon ${className}`} width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth={name === 'more' ? 3.2 : stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  )
}

// ---------- кружок-галочка ----------

export function Check({ checked, onChange, color, label }) {
  return (
    <button type="button" className={`check ${checked ? 'on' : ''}`} style={color ? { '--c': color } : undefined}
      onClick={(e) => { e.stopPropagation(); onChange(!checked) }} aria-pressed={checked} aria-label={label || 'Отметить'}>
      {checked && <Icon name="check" size={16} stroke={3} />}
    </button>
  )
}

// ---------- нижний лист ----------

export function Sheet({ title, onClose, children, footer }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    document.body.classList.add('noscroll')
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.classList.remove('noscroll')
    }
  }, [onClose])
  // рисуем прямо в <body>, поверх всего приложения: внутри прокручиваемой области Safari
  // показывал нижнюю панель вкладок поверх окна
  return createPortal(
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <span className="sheet-title">{title}</span>
          <button className="icon-btn" onClick={onClose} aria-label="Закрыть"><Icon name="close" size={20} /></button>
        </div>
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}

// ---------- выбор группы ----------

export function useGroups() {
  const groups = useCollection(C.groups)
  return useMemo(() => {
    const sorted = sortedGroups(groups)
    return { groups: sorted, byId: new Map(sorted.map((g) => [g.id, g])) }
  }, [groups])
}

const PICKER_ROWS = 2

/** Выбор группы: в свёрнутом виде видно не больше двух строк, остальное — за кнопкой «…». */
export function GroupPicker({ value, onChange, allowNone = false }) {
  const { groups } = useGroups()
  const [expanded, setExpanded] = useState(false)
  const [measured, setMeasured] = useState(null) // { len, count }: сколько вариантов помещается при len вариантах
  const boxRef = useRef(null)
  const initialValue = useRef(value)

  // варианты: «Авто», затем выбранная при открытии группа (чтобы её было видно), затем остальные
  const options = useMemo(() => {
    const sel = groups.find((g) => g.id === initialValue.current)
    const rest = groups.filter((g) => g !== sel)
    return [...(allowNone ? [{ id: null, name: 'Авто', color: '#8E8E93' }] : []), ...(sel ? [sel] : []), ...rest]
  }, [groups, allowNone])

  // замер устаревает, если изменилось число групп; null — нужно замерить
  const visible = measured && measured.len === options.length ? measured.count : null

  // замеряем, сколько чипов влезает в PICKER_ROWS строк, оставляя место для «…»
  useLayoutEffect(() => {
    if (expanded || visible !== null || !boxRef.current) return
    const chips = [...boxRef.current.children]
    const tops = [...new Set(chips.map((c) => c.offsetTop))].sort((a, b) => a - b)
    const len = options.length
    if (tops.length <= PICKER_ROWS) { setMeasured({ len, count: len }); return }
    const limitTop = tops[PICKER_ROWS - 1]
    const fit = chips.filter((c) => c.offsetTop <= limitTop).length
    setMeasured({ len, count: Math.max(1, fit - 1) })
  }, [expanded, visible, options.length])

  const collapsed = !expanded && visible !== null && visible < options.length
  let shown = expanded || visible === null ? options : options.slice(0, visible)
  // выбранная группа всегда на виду, даже если в свёрнутом виде она за «…»
  if (!shown.some((g) => g.id === (value ?? null))) {
    const sel = options.find((g) => g.id === (value ?? null))
    if (sel) shown = [...shown.slice(0, -1), sel]
  }

  return (
    <div className="group-picker" ref={boxRef}>
      {shown.map((g) => (
        <button type="button" key={g.id ?? 'auto'} className={`gchip ${(value ?? null) === g.id ? 'on' : ''}`} style={{ '--c': g.color }}
          onClick={() => onChange(g.id)}>
          {g.id && <span className="dot" />}{g.name}
        </button>
      ))}
      {collapsed && (
        <button type="button" className="gchip more" onClick={() => setExpanded(true)} aria-label="Показать все группы">…</button>
      )}
      {expanded && visible !== null && visible < options.length && (
        <button type="button" className="gchip more" onClick={() => setExpanded(false)} aria-label="Свернуть">Свернуть</button>
      )}
    </div>
  )
}

// ---------- строка добавления с подсказками ----------

export function AddBar({ placeholder, onAdd }) {
  const [text, setText] = useState('')
  const [groupId, setGroupId] = useState(null)
  const [showGroups, setShowGroups] = useState(false)
  const [note, setNote] = useState('') // например, «Молоко» здесь уже есть
  const inputRef = useRef(null)
  const products = useCollection(C.products)
  const { byId } = useGroups()

  const suggestions = useMemo(() => {
    const q = norm(text)
    if (!q) return []
    return products
      .filter((p) => norm(p.name).includes(q) && norm(p.name) !== q)
      .sort((a, b) => (norm(a.name).startsWith(q) ? 0 : 1) - (norm(b.name).startsWith(q) ? 0 : 1) || (b.uses || 0) - (a.uses || 0))
      .slice(0, 8)
  }, [text, products])

  const submit = (name = text, gid = groupId) => {
    if (!name.trim()) return
    setNote(onAdd(name, gid, Boolean(gid))?.note || '')
    setText('')
    setGroupId(null)
    setShowGroups(false)
    inputRef.current?.focus()
  }

  const chosen = groupId ? byId.get(groupId) : null
  // пока печатаете, кружок показывает цвет, который получит продукт
  const predicted = useMemo(() => (!groupId && text.trim() ? byId.get(resolveGroup(text, null)) : null), [groupId, text, byId, products])
  const shown = chosen || predicted

  return (
    <div className="addbar">
      <form className="addbar-row" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <button type="button" className="group-dot-btn" style={{ '--c': shown?.color || 'var(--muted)' }}
          onClick={() => setShowGroups((v) => !v)} aria-label="Выбрать группу" title={shown ? `${shown.name}${chosen ? '' : ' (авто)'}` : 'Группа: авто'}>
          <span className={`dot ${shown ? '' : 'hollow'}`} />
        </button>
        <input ref={inputRef} value={text} onChange={(e) => { setText(e.target.value); setNote('') }} placeholder={placeholder}
          enterKeyHint="done" autoComplete="off" autoCorrect="on" />
        <button type="submit" className="add-btn" disabled={!text.trim()} aria-label="Добавить"><Icon name="plus" size={20} stroke={2.5} /></button>
      </form>
      {showGroups && <GroupPicker value={groupId} onChange={(g) => { setGroupId(g); setShowGroups(false); inputRef.current?.focus() }} allowNone />}
      {note && <p className="hint addbar-note" role="status">{note}</p>}
      {suggestions.length > 0 && (
        <div className="suggest">
          {suggestions.map((p) => (
            <button type="button" key={p.id} className="chip" style={{ '--c': byId.get(p.groupId)?.color || '#8E8E93' }}
              onMouseDown={(e) => e.preventDefault()} onClick={() => submit(p.name, groupId || p.groupId)}>
              <span className="dot" /><span className="chip-name">{p.name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ---------- поле ввода в листе ----------

export function Field({ label, children }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
    </label>
  )
}

/**
 * Свайп слева направо — «Назад», как в iPhone: страница едет за пальцем.
 * Возвращает ref, который нужно повесить на корневой элемент страницы.
 * Не срабатывает на горизонтальных каруселях, в полях ввода и на увеличенном фото.
 */
export function useSwipeBack(onBack) {
  const ref = useRef(null)
  const backRef = useRef(onBack)
  backRef.current = onBack

  useEffect(() => {
    const el = ref.current
    if (!el) return
    // слушаем всю область экрана (у страницы по бокам отступы — касание у самого края попадает в них),
    // а двигаем саму страницу
    const area = el.closest('.content') || el
    let start = null // { x, y, t }
    let mode = null // null — ещё не ясно, 'swipe' — тянем страницу, 'skip' — обычная прокрутка
    let dx = 0

    const setX = (x, animate) => {
      el.style.transition = animate ? 'transform 0.22s ease-out' : 'none'
      el.style.transform = x ? `translateX(${x}px)` : ''
    }
    const onStart = (e) => {
      if (e.touches.length !== 1) return
      const t = e.target
      if (t.closest('.scroller, .segment-chips, input, textarea, select, .zoom, .stepper')) { start = null; return }
      start = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() }
      mode = null
      dx = 0
    }
    const onMove = (e) => {
      if (!start) return
      const x = e.touches[0].clientX - start.x
      const y = e.touches[0].clientY - start.y
      if (!mode) {
        if (Math.abs(x) < 10 && Math.abs(y) < 10) return
        mode = x > 0 && Math.abs(x) > Math.abs(y) * 1.3 ? 'swipe' : 'skip'
      }
      if (mode !== 'swipe') return
      e.preventDefault() // не прокручивать страницу, пока тянем вбок
      dx = Math.max(0, x)
      setX(dx, false)
    }
    const onEnd = () => {
      if (!start || mode !== 'swipe') { start = null; return }
      const speed = dx / Math.max(1, Date.now() - start.t) // px/мс
      start = null
      if (dx > el.offsetWidth * 0.3 || (speed > 0.5 && dx > 40)) {
        setX(el.offsetWidth, true)
        setTimeout(() => { backRef.current(); setX(0, false) }, 200)
      } else setX(0, true)
    }
    area.addEventListener('touchstart', onStart, { passive: true })
    area.addEventListener('touchmove', onMove, { passive: false })
    area.addEventListener('touchend', onEnd)
    area.addEventListener('touchcancel', onEnd)
    return () => {
      area.removeEventListener('touchstart', onStart)
      area.removeEventListener('touchmove', onMove)
      area.removeEventListener('touchend', onEnd)
      area.removeEventListener('touchcancel', onEnd)
      el.style.transform = ''
    }
  }, [])
  return ref
}

/** Прокрутить область содержимого к началу (сама страница не прокручивается — см. .content в styles.css). */
export function scrollContentTop() {
  document.querySelector('.content')?.scrollTo(0, 0)
}

export function confirmAction(text) {
  return window.confirm(text)
}

/** Полоска «Удалено · Вернуть» внизу экрана. Поверх окон, чтобы работала и в них. */
export function UndoBar() {
  const undo = useUndo()
  if (!undo) return null
  return createPortal(
    <div className="undo-bar" role="status">
      <span>{undo.text}</span>
      <button onClick={undoLast}>Вернуть</button>
    </div>,
    document.body,
  )
}
