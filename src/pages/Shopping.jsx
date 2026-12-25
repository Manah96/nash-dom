import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useCollection, put, update, remove, getCollection, undoable } from '../store'
import {
  C, PALETTE, NO_GROUP_COLOR, norm, groupColor, createList, addListItem, addTypedItem, mergeDuplicates, setItemDone, setItemsDone, flatProducts, deleteListItem,
  deleteList, deleteDoneItems, uncheckAll, childrenOf, progress, findProduct, resolveGroup, setItemGroup, sortItems, untouchProduct,
} from '../data'
import { sumQty } from '../quantity'
import { AddBar, Check, Field, GroupPicker, Icon, Sheet, confirmAction, scrollContentTop, useGroups, useSwipeBack } from '../components/ui'

const LS_LIST = 'nd.currentList'
const LS_FLAT = 'nd.flatList' // показывать список по продуктам, а не по блюдам
const FREQUENT_LIMIT = 10 // сколько продуктов показывать в «Часто покупаю»
const MIN_USES = 2 // купленное один раз туда не попадает

export default function Shopping() {
  const lists = useCollection(C.lists)
  const items = useCollection(C.listItems)
  const { byId: groupsById } = useGroups()
  const [listId, setListId] = useState(() => localStorage.getItem(LS_LIST))
  const [path, setPath] = useState([]) // стек id элементов, в которые «провалились»
  const [flat, setFlatState] = useState(() => localStorage.getItem(LS_FLAT) === '1')
  const setFlat = (v) => { setFlatState(v); localStorage.setItem(LS_FLAT, v ? '1' : '0') }
  const [sheet, setSheet] = useState(null) // 'new-list' | 'list-menu' | 'rename' | 'reminders' | 'catalog'

  const sortedLists = useMemo(() => [...lists].sort((a, b) => (a.order || 0) - (b.order || 0)), [lists])
  const list = sortedLists.find((l) => l.id === listId) || sortedLists[0] || null

  useEffect(() => {
    if (list && list.id !== listId) setListId(list.id)
  }, [list, listId])
  useEffect(() => {
    if (listId) localStorage.setItem(LS_LIST, listId)
  }, [listId])

  // если открытый элемент удалили (в том числе на другом телефоне) — возвращаемся назад
  const validPath = path.filter((id) => items.some((i) => i.id === id))
  useEffect(() => {
    if (validPath.length !== path.length) setPath(validPath)
  }, [validPath.length, path.length]) // eslint-disable-line react-hooks/exhaustive-deps

  const openId = validPath[validPath.length - 1]
  // карточка открывается с начала, а при возврате список встаёт туда, где был
  const listScroll = useRef(0)
  useEffect(() => {
    if (openId) scrollContentTop()
    else document.querySelector('.content')?.scrollTo(0, listScroll.current)
  }, [openId])
  const openFromList = (newPath) => {
    if (!validPath.length) listScroll.current = document.querySelector('.content')?.scrollTop || 0
    setPath(newPath)
  }

  if (openId && list) {
    return (
      <ItemDetail
        key={openId}
        itemId={openId}
        items={items}
        groupsById={groupsById}
        backLabel={validPath.length > 1 ? items.find((i) => i.id === validPath[validPath.length - 2])?.name : list.name}
        onBack={() => setPath(validPath.slice(0, -1))}
        onOpen={(id) => setPath([...validPath, id])}
      />
    )
  }

  // открыть элемент из карусели «Не забыть» (он может лежать в другом списке и быть подпунктом)
  const openItem = (item) => {
    const chain = []
    for (let cur = item; cur; cur = cur.parentId ? items.find((i) => i.id === cur.parentId) : null) chain.unshift(cur.id)
    setListId(item.listId)
    openFromList(chain)
  }

  const ensureList = () => {
    if (list) return list.id
    const id = createList('Покупки')
    setListId(id)
    return id
  }

  const listItems = list ? items.filter((i) => i.listId === list.id) : []
  const rootItems = childrenOf(listItems, null)
  const hasDishes = rootItems.some((r) => listItems.some((i) => i.parentId === r.id))

  return (
    <div className="page">
      <header className="page-head">
        <h1>Покупки</h1>
        {list && (
          <button className="icon-btn" onClick={() => setSheet('list-menu')} aria-label="Меню списка"><Icon name="more" /></button>
        )}
      </header>

      <div className="list-tabs scroller">
        {sortedLists.map((l) => (
          <button key={l.id} className={`tab-chip ${list?.id === l.id ? 'on' : ''}`} onClick={() => setListId(l.id)}>
            {l.name}
            <span className="count">{items.filter((i) => i.listId === l.id && !i.parentId && !i.done).length || ''}</span>
          </button>
        ))}
        <button className="tab-chip add" onClick={() => setSheet('new-list')}><Icon name="plus" size={16} stroke={2.5} />Список</button>
      </div>

      <StockEntry rootItems={rootItems} onOpen={() => setSheet('stock')} />
      <Reminders rootItems={rootItems} allItems={items} groupsById={groupsById} ensureList={ensureList}
        onEdit={() => setSheet('reminders')} onOpenItem={openItem} />
      <Frequent rootItems={rootItems} groupsById={groupsById} ensureList={ensureList} onEdit={() => setSheet('catalog')} />

      {list ? (
        <section className="card list-card">
          <AddBar placeholder={`Добавить в «${list.name}»`}
            onAdd={(name, groupId, explicit) => addTypedItem({ listId: list.id, name, groupId, explicitGroup: explicit })} />
          {hasDishes && (
            <div className="segmented list-view">
              <button className={flat ? '' : 'on'} onClick={() => setFlat(false)}>По блюдам</button>
              <button className={flat ? 'on' : ''} onClick={() => setFlat(true)}>Все продукты</button>
            </div>
          )}
          {hasDishes && flat ? <FlatRows items={listItems} groupsById={groupsById} onOpen={openItem} /> : <ItemRows items={rootItems} all={listItems} groupsById={groupsById}
            onOpen={(id) => openFromList([id])} empty="Список пуст. Добавьте продукт выше или нажмите на продукт в карусели." />}
        </section>
      ) : (
        <div className="empty-state">
          <p>Здесь будут ваши списки покупок.</p>
          <button className="btn primary" onClick={() => setSheet('new-list')}>Создать список</button>
        </div>
      )}

      {sheet === 'new-list' && (
        <NameSheet title="Новый список" placeholder="Например, «Ашан на выходных»" submitLabel="Создать"
          onSubmit={(name) => { setListId(createList(name)); setSheet(null) }} onClose={() => setSheet(null)} />
      )}
      {sheet === 'rename' && list && (
        <NameSheet title="Переименовать список" initial={list.name} submitLabel="Сохранить"
          onSubmit={(name) => { update(list.id, { name }); setSheet(null) }} onClose={() => setSheet(null)} />
      )}
      {sheet === 'list-menu' && list && (
        <ListMenu list={list} hasDone={listItems.some((i) => i.done)} onClose={() => setSheet(null)} onRename={() => setSheet('rename')} />
      )}
      {sheet === 'reminders' && <RemindersSheet onClose={() => setSheet(null)} />}
      {sheet === 'catalog' && <CatalogSheet onClose={() => setSheet(null)} />}
      {sheet === 'stock' && (
        <StockSheet rootItems={rootItems} listName={list?.name || 'Покупки'} groupsById={groupsById} ensureList={ensureList}
          onClose={() => setSheet(null)} />
      )}
    </div>
  )
}

// ---------- строки списка ----------

function ItemRows({ items, all, groupsById, onOpen, empty }) {
  const sorted = useMemo(() => sortItems(items, all, groupsById), [items, all, groupsById])

  if (!sorted.length) return <p className="hint pad">{empty}</p>
  return (
    <ul className="items">
      {sorted.map((item) => {
        const color = groupColor(groupsById, item.groupId)
        const p = progress(all, item.id)
        return (
          <li key={item.id} className={`item ${item.done ? 'done' : ''}`} style={{ '--c': color }} onClick={() => onOpen(item.id)}>
            <Check checked={item.done} color={color} onChange={(v) => setItemDone(item.id, v)} label={`Отметить «${item.name}»`} />
            <div className="item-text">
              <span className="item-name">{item.name}</span>
              {item.note && <span className="item-note">{item.note}</span>}
              {item.remind && !item.done && <span className="remind-tag">не забыть</span>}
            </div>
            {p.total > 0 && <span className="badge">{p.done}/{p.total}</span>}
            <Icon name="chevronRight" size={18} className="chev" />
          </li>
        )
      })}
    </ul>
  )
}

/** Все продукты списка подряд: одинаковые из разных блюд — одной строкой с общим количеством. */
function FlatRows({ items, groupsById, onOpen }) {
  const rows = useMemo(() => sortItems(flatProducts(items), [], groupsById), [items, groupsById])
  return (
    <ul className="items">
      {rows.map((row) => {
        const color = groupColor(groupsById, row.groupId)
        const single = row.items.length === 1 ? row.items[0] : null
        const qty = sumQty(row.items.map((x) => x.item.note))
        // «Борщ: 2 шт. · Плов: 300 г»; у одного продукта хватает названия блюда
        const dishes = single ? single.dish
          : row.items.map((x) => `${x.dish || 'отдельно'}${x.item.note ? `: ${x.item.note}` : ''}`).join(' · ')
        return (
          <li key={row.key} className={`item ${row.done ? 'done' : ''} ${single ? '' : 'joined'}`} style={{ '--c': color }}
            onClick={single ? () => onOpen(single.item) : undefined}>
            <Check checked={row.done} color={color} onChange={(v) => setItemsDone(row.items.map((x) => x.item.id), v)} label={`Отметить «${row.name}»`} />
            <div className="item-text">
              <span className="item-name">{row.name}{qty && <span className="item-qty">{qty}</span>}</span>
              {dishes && <span className="item-note">{dishes}</span>}
              {row.remind && !row.done && <span className="remind-tag">не забыть</span>}
            </div>
            {single && <Icon name="chevronRight" size={18} className="chev" />}
          </li>
        )
      })}
    </ul>
  )
}

// ---------- карточка элемента (подпункты) ----------

function ItemDetail({ itemId, items, groupsById, backLabel, onBack, onOpen }) {
  const item = items.find((i) => i.id === itemId)
  const [name, setName] = useState(item?.name || '')
  const [note, setNote] = useState(item?.note || '')
  const back = useRef(onBack) // свайп «Назад» тоже сохраняет правки названия и заметки
  const swipeRef = useSwipeBack(() => back.current())
  // длинное название видно целиком: поле растёт вместе с текстом
  const titleRef = useRef(null)
  useLayoutEffect(() => {
    const el = titleRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [name])
  if (!item) return null
  const kids = childrenOf(items, item.id)
  const listItems = items.filter((i) => i.listId === item.listId)
  const color = groupColor(groupsById, item.groupId)

  const saveName = () => {
    const clean = name.trim()
    if (clean && clean !== item.name) update(item.id, { name: clean })
    else setName(item.name)
  }
  const saveNote = () => note !== (item.note || '') && update(item.id, { note: note.trim() })
  back.current = () => { saveName(); saveNote(); onBack() }

  return (
    <div className="page detail" style={{ '--c': color }} ref={swipeRef}>
      <header className="nav-bar">
        <button className="back-btn" onClick={() => back.current()}>
          <Icon name="chevronLeft" size={22} stroke={2.5} /><span>{backLabel}</span>
        </button>
      </header>

      <section className="card detail-card">
        <div className="detail-title">
          <Check checked={item.done} color={color} onChange={(v) => setItemDone(item.id, v)} />
          <textarea ref={titleRef} className="title-input" rows={1} value={name} enterKeyHint="done" onBlur={saveName}
            onChange={(e) => setName(e.target.value.replace(/\n/g, ' '))}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }} aria-label="Название" />
        </div>
        <Field label="Количество или заметка">
          <input value={note} onChange={(e) => setNote(e.target.value)} onBlur={saveNote} placeholder="Например, 2 шт, 1 кг, «по акции»" />
        </Field>
        <div className="field">
          <span className="field-label">Группа</span>
          <GroupPicker value={item.groupId} onChange={(g) => setItemGroup(item.id, g)} />
        </div>
        {!item.done && (
          <label className="switch-row">
            <span className="switch-text">
              <span>Не забыть</span>
              <span className="hint">Появится первым в карусели «Не забыть» и уйдёт оттуда, когда продукт купят</span>
            </span>
            <input type="checkbox" className="switch" checked={!!item.remind} onChange={(e) => update(item.id, { remind: e.target.checked })} />
          </label>
        )}
      </section>

      <h2 className="section-title">Подпункты</h2>
      <section className="card list-card">
        <AddBar placeholder={`Добавить в «${item.name}»`}
          onAdd={(n, groupId, explicit) => addTypedItem({ listId: item.listId, parentId: item.id, name: n, groupId, explicitGroup: explicit })} />
        <ItemRows items={kids} all={listItems} groupsById={groupsById} onOpen={onOpen}
          empty="Добавьте подпункты, если это группа продуктов. Например, ингредиенты для салата." />
      </section>

      <button className="btn danger wide" onClick={() => {
        const extra = kids.length ? ' вместе с подпунктами' : ''
        if (confirmAction(`Удалить «${item.name}»${extra}?`)) { undoable(`«${item.name}» удалено`, () => deleteListItem(item.id)); onBack() }
      }}>
        <Icon name="trash" size={18} /> Удалить
      </button>
    </div>
  )
}

// ---------- карусели ----------

function useInList(rootItems) {
  return useMemo(() => {
    const m = new Map()
    for (const i of rootItems) if (!i.done) m.set(norm(i.name), i)
    return m
  }, [rootItems])
}

function toggleFromCarousel(inList, ensureList, name, groupId) {
  const existing = inList.get(norm(name))
  if (existing) {
    const hasKids = getCollection(C.listItems).some((i) => i.parentId === existing.id)
    if (!hasKids) {
      // повторное нажатие отменяет добавление
      deleteListItem(existing.id)
      if (existing.cnt === undefined) untouchProduct(name) // раньше покупка засчитывалась уже при добавлении
    }
    return
  }
  addListItem({ listId: ensureList(), name, groupId, explicitGroup: false })
}

function Reminders({ rootItems, allItems, groupsById, ensureList, onEdit, onOpenItem }) {
  const reminders = useCollection(C.reminders)
  const inList = useInList(rootItems)
  const groupOrder = (r) => groupsById.get(r.groupId)?.order ?? 999
  // временные «Не забыть» из карточек продуктов — первыми; исчезают, когда продукт куплен
  const temp = allItems.filter((i) => i.remind && !i.done).sort((a, b) => (a.order || 0) - (b.order || 0))
  const tempNames = new Set(temp.map((i) => norm(i.name)))
  const sorted = reminders
    .filter((r) => !tempNames.has(norm(r.name)))
    .sort((a, b) => groupOrder(a) - groupOrder(b) || (a.order || 0) - (b.order || 0))
  return (
    <section className="carousel-block">
      <div className="carousel-head">
        <h2>Не забыть</h2>
        <button className="link-btn" onClick={onEdit}>Изменить</button>
      </div>
      <div className="scroller chips">
        {temp.map((i) => (
          <button key={i.id} className="chip big temp" style={{ '--c': groupColor(groupsById, i.groupId) }} onClick={() => onOpenItem(i)}>
            <span className="dot" /><span className="chip-name">{i.name}</span>
          </button>
        ))}
        {sorted.length === 0 && temp.length === 0 && (
          <button className="chip ghost" onClick={onEdit}><Icon name="plus" size={16} stroke={2.5} />Добавьте то, что часто забываете</button>
        )}
        {sorted.map((r) => {
          const on = inList.has(norm(r.name))
          return (
            <button key={r.id} className={`chip big ${on ? 'on' : ''}`} style={{ '--c': groupColor(groupsById, r.groupId) }}
              onClick={() => toggleFromCarousel(inList, ensureList, r.name, r.groupId)}>
              {on ? <Icon name="check" size={15} stroke={3} /> : <span className="dot" />}<span className="chip-name">{r.name}</span>
            </button>
          )
        })}
      </div>
    </section>
  )
}

function Frequent({ rootItems, groupsById, ensureList, onEdit }) {
  const products = useCollection(C.products)
  const { groups } = useGroups()
  const inList = useInList(rootItems)
  const segments = useMemo(() => {
    // закреплённые вручную + самые покупаемые, всего не больше FREQUENT_LIMIT
    const byUses = (a, b) => (b.uses || 0) - (a.uses || 0) || a.name.localeCompare(b.name, 'ru')
    const pinned = products.filter((p) => p.pinned).sort(byUses)
    const top = products.filter((p) => !p.pinned && (p.uses || 0) >= MIN_USES).sort(byUses)
    const shown = [...pinned, ...top].slice(0, FREQUENT_LIMIT)
    const byGroup = new Map()
    for (const p of shown) {
      const key = groupsById.has(p.groupId) ? p.groupId : '__none'
      if (!byGroup.has(key)) byGroup.set(key, [])
      byGroup.get(key).push(p)
    }
    const order = [...groups.map((g) => g.id), '__none']
    return order.filter((k) => byGroup.has(k)).map((k) => ({
      group: groupsById.get(k) || { id: '__none', name: 'Без группы', color: NO_GROUP_COLOR },
      products: byGroup.get(k).sort((a, b) => (b.uses || 0) - (a.uses || 0) || a.name.localeCompare(b.name, 'ru')),
    }))
  }, [products, groups, groupsById])

  return (
    <section className="carousel-block">
      <div className="carousel-head">
        <h2>Часто покупаю</h2>
        <button className="link-btn" onClick={onEdit}>Изменить</button>
      </div>
      <div className="scroller segments">
        {segments.length === 0 && (
          <p className="hint">Здесь появятся {FREQUENT_LIMIT} продуктов, которые вы покупаете чаще всего.</p>
        )}
        {segments.map(({ group, products: ps }) => (
          <div key={group.id} className="segment" style={{ '--c': group.color }}>
            <span className="segment-label">{group.name}</span>
            <div className="segment-chips">
              {ps.map((p) => {
                const on = inList.has(norm(p.name))
                return (
                  <button key={p.id} className={`chip ${on ? 'on' : ''}`} onClick={() => toggleFromCarousel(inList, ensureList, p.name, p.groupId)}>
                    {on && <Icon name="check" size={14} stroke={3} />}<span className="chip-name">{p.name}</span>
                  </button>
                )
              })}
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

// ---------- «Всегда дома»: сверка запасов ----------

function StockEntry({ rootItems, onOpen }) {
  const staples = useCollection(C.staples)
  const inList = useInList(rootItems)
  const missing = staples.filter((s) => inList.has(norm(s.name))).length
  return (
    <button className="card stock-entry" onClick={onOpen}>
      <span className="stock-icon"><Icon name="home" size={22} /></span>
      <span className="stock-text">
        <strong>Всегда дома</strong>
        <span className="hint">
          {staples.length
            ? `Проверить запасы · ${staples.length} ${plural(staples.length, 'товар', 'товара', 'товаров')}${missing ? ` · ${missing} в списке` : ''}`
            : 'Список того, что должно быть дома всегда'}
        </span>
      </span>
      <Icon name="chevronRight" size={18} className="chev" />
    </button>
  )
}

const plural = (n, one, few, many) => {
  const m10 = n % 10, m100 = n % 100
  if (m10 === 1 && m100 !== 11) return one
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few
  return many
}

function StockSheet({ rootItems, listName, groupsById, ensureList, onClose }) {
  const staples = useCollection(C.staples)
  const { groups } = useGroups()
  const inList = useInList(rootItems)
  const [mode, setMode] = useState(() => (staples.length ? 'check' : 'edit'))
  const [editing, setEditing] = useState(null)

  // по группам в порядке групп, внутри — по алфавиту
  const sections = useMemo(() => {
    const byGroup = new Map()
    for (const s of staples) {
      const key = groupsById.has(s.groupId) ? s.groupId : '__none'
      if (!byGroup.has(key)) byGroup.set(key, [])
      byGroup.get(key).push(s)
    }
    return [...groups.map((g) => g.id), '__none'].filter((k) => byGroup.has(k)).map((k) => ({
      group: groupsById.get(k) || { id: '__none', name: 'Без группы', color: NO_GROUP_COLOR },
      items: byGroup.get(k).sort((a, b) => a.name.localeCompare(b.name, 'ru')),
    }))
  }, [staples, groups, groupsById])

  const missing = staples.filter((s) => inList.has(norm(s.name))).length

  return (
    <Sheet title="Всегда дома" onClose={onClose}>
      <div className="segmented">
        <button className={mode === 'check' ? 'on' : ''} onClick={() => setMode('check')} disabled={!staples.length}>Проверить запасы</button>
        <button className={mode === 'edit' ? 'on' : ''} onClick={() => setMode('edit')}>Изменить список</button>
      </div>

      {mode === 'check' ? (
        <>
          <p className="hint">
            Нажмите на то, что закончилось, — оно сразу появится в списке «{listName}». Нажмите ещё раз, чтобы убрать.
            {missing > 0 && <> Сейчас в списке: <strong>{missing}</strong>.</>}
          </p>
          {sections.map(({ group, items }) => (
            <div key={group.id}>
              <h3 className="sub-title" style={{ '--c': group.color }}><span className="dot" />{group.name}</h3>
              <PackedChips items={items} render={(s) => {
                const on = inList.has(norm(s.name))
                return (
                  <button key={s.id} data-id={s.id} className={`chip big stock-chip ${on ? 'on' : ''}`} style={{ '--c': group.color }}
                    onClick={() => toggleFromCarousel(inList, ensureList, s.name, s.groupId)} aria-pressed={on}>
                    <span className="chip-mark">{on ? <Icon name="check" size={15} stroke={3} /> : <span className="dot" />}</span><span className="chip-name">{s.name}</span>
                  </button>
                )
              }} />
            </div>
          ))}
        </>
      ) : (
        <>
          <p className="hint">Добавьте то, что должно быть дома всегда. Потом в «Проверить запасы» пройдитесь по списку и отметьте, что закончилось.</p>
          <AddBar placeholder="Например, молоко" onAdd={(name, groupId) => {
            const clean = name.trim()
            const same = staples.find((s) => norm(s.name) === norm(clean))
            if (same) return { note: `«${same.name}» здесь уже есть` }
            put(C.staples, { name: clean, groupId: resolveGroup(clean, groupId), order: Date.now() })
          }} />
          {sections.map(({ group, items }) => (
            <div key={group.id}>
              <h3 className="sub-title" style={{ '--c': group.color }}><span className="dot" />{group.name}</h3>
              <ul className="entries">
                {items.map((s) => editing === s.id ? (
                  <li key={s.id}>
                    <EntryEditor entry={s} onClose={() => setEditing(null)}
                      onSave={(patch) => { update(s.id, patch); mergeDuplicates(C.staples, s.id); setEditing(null) }}
                      onDelete={() => { undoable(`«${s.name}» удалено`, () => remove(s.id)); setEditing(null) }} />
                  </li>
                ) : (
                  <li key={s.id} className="entry" style={{ '--c': group.color }} onClick={() => setEditing(s.id)}>
                    <span className="dot" /><span className="entry-name">{s.name}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </>
      )}
    </Sheet>
  )
}

/**
 * Блоки, которые переносятся по строкам. Порядок подбирается так, чтобы строки заполнялись плотно:
 * сначала раскладываем самые широкие блоки, потом в оставшиеся места — узкие («первый подходящий»).
 */
function PackedChips({ items, render, gap = 8 }) {
  const boxRef = useRef(null)
  const [width, setWidth] = useState(0)
  const [order, setOrder] = useState(null) // { sig, ids }
  const sig = `${width}|${items.map((i) => `${i.id}:${i.name}`).join(',')}`

  useEffect(() => {
    const box = boxRef.current
    if (!box) return
    const ro = new ResizeObserver(() => setWidth(box.clientWidth))
    ro.observe(box)
    return () => ro.disconnect()
  }, [])

  useLayoutEffect(() => {
    const box = boxRef.current
    if (!box || !width || order?.sig === sig) return
    const sizes = [...box.querySelectorAll('[data-id]')].map((el) => ({ id: el.dataset.id, w: el.getBoundingClientRect().width }))
    const rows = [] // { left, ids }
    for (const s of [...sizes].sort((a, b) => b.w - a.w)) {
      const row = rows.find((r) => r.left >= s.w + gap)
      if (row) { row.left -= s.w + gap; row.ids.push(s.id) } else rows.push({ left: width - s.w, ids: [s.id] })
    }
    setOrder({ sig, ids: rows.flatMap((r) => r.ids) })
  }, [sig, width]) // eslint-disable-line react-hooks/exhaustive-deps

  const byId = new Map(items.map((i) => [i.id, i]))
  const sorted = order?.sig === sig ? order.ids.map((id) => byId.get(id)).filter(Boolean) : items
  return <div className="packed-chips" ref={boxRef} style={{ gap }}>{sorted.map(render)}</div>
}

// ---------- листы ----------

function NameSheet({ title, initial = '', placeholder, submitLabel, onSubmit, onClose }) {
  const [name, setName] = useState(initial)
  return (
    <Sheet title={title} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) onSubmit(name.trim()) }}>
        <input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder={placeholder} />
        <button className="btn primary wide" disabled={!name.trim()}>{submitLabel}</button>
      </form>
    </Sheet>
  )
}

function ListMenu({ list, hasDone, onClose, onRename }) {
  const act = (fn) => () => { fn(); onClose() }
  return (
    <Sheet title={list.name} onClose={onClose}>
      <div className="menu">
        <button onClick={onRename}>Переименовать</button>
        <button disabled={!hasDone} onClick={act(() => uncheckAll(list.id))}>Снять все отметки</button>
        <button disabled={!hasDone} onClick={act(() => undoable('Купленное удалено', () => deleteDoneItems(list.id)))}>Удалить купленное</button>
        <button className="danger" onClick={() => {
          if (confirmAction(`Удалить список «${list.name}» целиком?`)) { undoable(`Список «${list.name}» удалён`, () => deleteList(list.id)); onClose() }
        }}>Удалить список</button>
      </div>
    </Sheet>
  )
}

/** Список записей «название + группа» с раскрывающимся редактором. */
function EntryEditor({ entry, onSave, onDelete, onClose, extra }) {
  const [name, setName] = useState(entry.name)
  const [groupId, setGroupId] = useState(entry.groupId)
  return (
    <div className="entry-editor">
      <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
      <GroupPicker value={groupId} onChange={setGroupId} />
      {extra}
      <div className="row-actions">
        <button className="btn danger" onClick={onDelete}><Icon name="trash" size={18} /></button>
        <button className="btn" onClick={onClose}>Отмена</button>
        <button className="btn primary" disabled={!name.trim()} onClick={() => onSave({ name: name.trim(), groupId })}>Сохранить</button>
      </div>
    </div>
  )
}

function RemindersSheet({ onClose }) {
  const reminders = useCollection(C.reminders)
  const { byId } = useGroups()
  const [editing, setEditing] = useState(null)
  const sorted = [...reminders].sort((a, b) => (a.order || 0) - (b.order || 0))
  return (
    <Sheet title="Не забыть" onClose={onClose}>
      <p className="hint">То, что нужно всегда и что легко забыть. Нажмите на продукт в карусели, чтобы добавить его в список.</p>
      <AddBar placeholder="Например, батарейки" onAdd={(name, groupId) => {
        const same = reminders.find((r) => norm(r.name) === norm(name))
        if (same) return { note: `«${same.name}» здесь уже есть` }
        put(C.reminders, { name: name.trim(), groupId: resolveGroup(name, groupId), order: Date.now() })
      }} />
      <ul className="entries">
        {sorted.map((r) => editing === r.id ? (
          <li key={r.id}>
            <EntryEditor entry={r} onClose={() => setEditing(null)}
              onSave={(patch) => { update(r.id, patch); mergeDuplicates(C.reminders, r.id); setEditing(null) }}
              onDelete={() => { undoable(`«${r.name}» удалено`, () => remove(r.id)); setEditing(null) }} />
          </li>
        ) : (
          <li key={r.id} className="entry" style={{ '--c': byId.get(r.groupId)?.color || NO_GROUP_COLOR }} onClick={() => setEditing(r.id)}>
            <span className="dot" /><span className="entry-name">{r.name}</span>
            <span className="entry-meta">{byId.get(r.groupId)?.name}</span>
          </li>
        ))}
      </ul>
    </Sheet>
  )
}

function CatalogSheet({ onClose }) {
  const [tab, setTab] = useState('products')
  return (
    <Sheet title="Часто покупаю" onClose={onClose}>
      <div className="segmented">
        <button className={tab === 'products' ? 'on' : ''} onClick={() => setTab('products')}>Продукты</button>
        <button className={tab === 'groups' ? 'on' : ''} onClick={() => setTab('groups')}>Группы и цвета</button>
      </div>
      {tab === 'products' ? <ProductsTab /> : <GroupsTab />}
    </Sheet>
  )
}

function ProductsTab() {
  const products = useCollection(C.products)
  const { groups, byId } = useGroups()
  const [editing, setEditing] = useState(null)
  const [pinned, setPinned] = useState(true)
  const byGroup = groups.map((g) => ({ g, ps: products.filter((p) => p.groupId === g.id) }))
  const orphans = products.filter((p) => !byId.has(p.groupId))
  if (orphans.length) byGroup.push({ g: { id: '__none', name: 'Без группы', color: NO_GROUP_COLOR }, ps: orphans })

  return (
    <>
      <p className="hint">В карусели — {FREQUENT_LIMIT} продуктов, которые вы покупаете чаще всего (цифра справа — сколько раз). Отметка «Показывать всегда» закрепляет продукт: он занимает одно из {FREQUENT_LIMIT} мест в любом случае.</p>
      <AddBar placeholder="Добавить продукт" onAdd={(name, groupId) => {
        const existing = findProduct(name)
        if (existing) update(existing.id, { pinned: true, ...(groupId ? { groupId } : {}) })
        else put(C.products, { name: name.trim(), groupId: resolveGroup(name, groupId), uses: 0, pinned: true })
      }} />
      {byGroup.filter((x) => x.ps.length).map(({ g, ps }) => (
        <div key={g.id}>
          <h3 className="sub-title" style={{ '--c': g.color }}><span className="dot" />{g.name}</h3>
          <ul className="entries">
            {ps.sort((a, b) => a.name.localeCompare(b.name, 'ru')).map((p) => editing === p.id ? (
              <li key={p.id}>
                <EntryEditor entry={p} onClose={() => setEditing(null)}
                  extra={
                    <label className="toggle-row">
                      <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />
                      Показывать всегда
                    </label>
                  }
                  onSave={(patch) => { update(p.id, { ...patch, pinned }); mergeDuplicates(C.products, p.id); setEditing(null) }}
                  onDelete={() => { undoable(`«${p.name}» удалено`, () => remove(p.id)); setEditing(null) }} />
              </li>
            ) : (
              <li key={p.id} className="entry" style={{ '--c': g.color }} onClick={() => { setPinned(!!p.pinned); setEditing(p.id) }}>
                <span className="dot" /><span className="entry-name">{p.name}</span>
                <span className="entry-meta">{p.pinned ? 'всегда' : ''}{p.uses ? ` · ${p.uses}×` : ''}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </>
  )
}

function GroupsTab() {
  const { groups } = useGroups()
  const [editing, setEditing] = useState(null)
  const move = (idx, delta) => {
    const a = groups[idx], b = groups[idx + delta]
    if (!a || !b) return
    const ao = a.order ?? idx, bo = b.order ?? idx + delta
    update(a.id, { order: bo === ao ? ao + delta : bo })
    update(b.id, { order: ao })
  }
  return (
    <>
      <ul className="entries">
        {groups.map((g, idx) => editing === g.id ? (
          <li key={g.id}><GroupEditor group={g} onClose={() => setEditing(null)} /></li>
        ) : (
          <li key={g.id} className="entry" style={{ '--c': g.color }}>
            <span className="swatch" /><span className="entry-name" onClick={() => setEditing(g.id)}>{g.name}</span>
            <button className="icon-btn small" disabled={idx === 0} onClick={() => move(idx, -1)} aria-label="Выше">↑</button>
            <button className="icon-btn small" disabled={idx === groups.length - 1} onClick={() => move(idx, 1)} aria-label="Ниже">↓</button>
            <button className="link-btn" onClick={() => setEditing(g.id)}>Изм.</button>
          </li>
        ))}
      </ul>
      {editing === 'new' ? (
        <GroupEditor group={{ name: '', color: PALETTE[groups.length % PALETTE.length] }} isNew onClose={() => setEditing(null)}
          order={Math.max(0, ...groups.map((g) => g.order || 0)) + 1} />
      ) : (
        <button className="btn wide" onClick={() => setEditing('new')}><Icon name="plus" size={18} stroke={2.5} /> Новая группа</button>
      )}
    </>
  )
}

function GroupEditor({ group, isNew, order, onClose }) {
  const [name, setName] = useState(group.name)
  const [color, setColor] = useState(group.color)
  const save = () => {
    if (!name.trim()) return
    if (isNew) put(C.groups, { name: name.trim(), color, order })
    else update(group.id, { name: name.trim(), color })
    onClose()
  }
  return (
    <div className="entry-editor">
      <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Название группы" autoFocus />
      <div className="palette">
        {PALETTE.map((c) => (
          <button key={c} type="button" className={`swatch-btn ${c === color ? 'on' : ''}`} style={{ '--c': c }} onClick={() => setColor(c)} aria-label={c} />
        ))}
      </div>
      <div className="row-actions">
        {!isNew && (
          <button className="btn danger" onClick={() => {
            if (confirmAction(`Удалить группу «${group.name}»? Продукты останутся, но станут серыми.`)) { undoable(`Группа «${group.name}» удалена`, () => remove(group.id)); onClose() }
          }}><Icon name="trash" size={18} /></button>
        )}
        <button className="btn" onClick={onClose}>Отмена</button>
        <button className="btn primary" disabled={!name.trim()} onClick={save}>{isNew ? 'Добавить' : 'Сохранить'}</button>
      </div>
    </div>
  )
}
