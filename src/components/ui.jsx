import { useEffect, useMemo, useRef, useState } from 'react'
import { C, norm, resolveGroup, sortedGroups } from '../data'
import { useCollection } from '../store'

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
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <span className="sheet-title">{title}</span>
          <button className="icon-btn" onClick={onClose} aria-label="Закрыть"><Icon name="close" size={20} /></button>
        </div>
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-foot">{footer}</div>}
      </div>
    </div>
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

export function GroupPicker({ value, onChange, allowNone = false }) {
  const { groups } = useGroups()
  return (
    <div className="group-picker">
      {allowNone && (
        <button type="button" className={`gchip ${!value ? 'on' : ''}`} style={{ '--c': '#8E8E93' }} onClick={() => onChange(null)}>
          Авто
        </button>
      )}
      {groups.map((g) => (
        <button type="button" key={g.id} className={`gchip ${value === g.id ? 'on' : ''}`} style={{ '--c': g.color }}
          onClick={() => onChange(g.id)}>
          <span className="dot" />{g.name}
        </button>
      ))}
    </div>
  )
}

// ---------- строка добавления с подсказками ----------

export function AddBar({ placeholder, onAdd }) {
  const [text, setText] = useState('')
  const [groupId, setGroupId] = useState(null)
  const [showGroups, setShowGroups] = useState(false)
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
    onAdd(name, gid, Boolean(gid))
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
        <input ref={inputRef} value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder}
          enterKeyHint="done" autoComplete="off" autoCorrect="on" />
        <button type="submit" className="add-btn" disabled={!text.trim()} aria-label="Добавить"><Icon name="plus" size={20} stroke={2.5} /></button>
      </form>
      {showGroups && <GroupPicker value={groupId} onChange={(g) => { setGroupId(g); setShowGroups(false); inputRef.current?.focus() }} allowNone />}
      {suggestions.length > 0 && (
        <div className="suggest">
          {suggestions.map((p) => (
            <button type="button" key={p.id} className="chip" style={{ '--c': byId.get(p.groupId)?.color || '#8E8E93' }}
              onMouseDown={(e) => e.preventDefault()} onClick={() => submit(p.name, groupId || p.groupId)}>
              <span className="dot" />{p.name}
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

export function confirmAction(text) {
  return window.confirm(text)
}
