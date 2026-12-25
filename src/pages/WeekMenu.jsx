import { useState } from 'react'
import { useCollection, update } from '../store'
import { C, norm } from '../data'
import { Field, Icon, Sheet } from '../components/ui'
import { RecipeImage } from '../components/RecipeImage'
import { currentShoppingList, peekShoppingList } from '../recipes'
import {
  addDays, addDish, dayDate, dayLabel, deleteDish, dishesOn, isWater, mergeProducts, sendToList, sortDishes, today, weekDays, weekLabel, weekday,
} from '../menu'

const WEEK_NAMES = { '-1': 'Прошлая неделя', 0: 'Эта неделя', 1: 'Следующая неделя' }

/** Вкладка «Меню»: блюда по дням недели. */
export default function WeekMenu({ recipes, week, setWeek, onOpen }) {
  const all = useCollection(C.menu)
  const [sheet, setSheet] = useState(null) // { add: день } | { edit: id } | { products: день или 'week' }
  const [note, setNote] = useState(null) // { where: день или 'week', text } — что добавили в покупки
  const days = weekDays(week)
  const now = today()
  const byId = new Map(recipes.map((r) => [r.id, r]))
  const dishes = sortDishes(all.filter((d) => d.date >= days[0] && d.date <= days[6]))
  const withProducts = dishes.map((dish) => ({ dish, recipe: byId.get(dish.recipeId) })).filter((p) => p.recipe?.ingredients?.length)
  const edited = sheet?.edit && all.find((d) => d.id === sheet.edit)
  const openProducts = (where) => { setNote(null); setSheet({ products: where }) }
  const noteAt = (where) => note?.where === where && (
    <p className="added-note week-note"><Icon name="check" size={16} stroke={3} /> {note.text}</p>
  )
  const go = (w) => { setNote(null); setWeek(w) }

  return (
    <>
      <div className="month-switch week-switch">
        <button className="icon-btn" onClick={() => go(week - 1)} aria-label="Предыдущая неделя"><Icon name="chevronLeft" /></button>
        <button className="month-label" onClick={() => go(0)} title="К текущей неделе">
          {weekLabel(days)}
          {WEEK_NAMES[week] && <span className="week-name">{WEEK_NAMES[week]}</span>}
        </button>
        <button className="icon-btn" onClick={() => go(week + 1)} aria-label="Следующая неделя"><Icon name="chevronRight" /></button>
      </div>

      {days.map((day) => (
        <section key={day} className={`card week-day ${day === now ? 'today' : ''} ${day < now ? 'past' : ''}`}>
          <div className="week-day-head">
            <span className="week-day-name">{day === now ? 'Сегодня' : weekday(day)}</span>
            <span className="week-day-date">{dayDate(day)}</span>
            <button className="icon-btn" onClick={() => setSheet({ add: day })} aria-label={`Добавить блюдо: ${dayLabel(day)}`}><Icon name="plus" size={20} stroke={2.2} /></button>
          </div>
          {dishes.filter((d) => d.date === day).map((d) => {
            const recipe = byId.get(d.recipeId)
            const title = recipe?.title || d.title
            return (
              <div key={d.id} className="week-dish">
                <button className="week-dish-main" onClick={() => (recipe ? onOpen(recipe.id, d) : setSheet({ edit: d.id }))}>
                  {recipe && <RecipeImage key={recipe.image} src={recipe.image} className="week-dish-img" />}
                  <span className="week-dish-text">
                    <span className="week-dish-title">{title}</span>
                    {recipe && (d.servings || d.inList) && (
                      <span className="hint">
                        {d.servings ? `${d.servings} порц.` : ''}{d.servings && d.inList ? ' · ' : ''}
                        {d.inList && <span className="in-list">✓ в покупках</span>}
                      </span>
                    )}
                  </span>
                </button>
                <button className="icon-btn" onClick={() => setSheet({ edit: d.id })} aria-label={`Изменить: ${title}`}><Icon name="more" /></button>
              </div>
            )
          })}
          {day >= now && withProducts.some((p) => p.dish.date === day && !p.dish.inList) && (
            <button className="week-buy" onClick={() => openProducts(day)} aria-label={`Продукты в покупки: ${dayLabel(day)}`}><Icon name="cart" size={18} /> Продукты в покупки</button>
          )}
          {noteAt(day)}
        </section>
      ))}

      {noteAt('week')}
      {withProducts.length > 0 ? (
        <button className="btn wide week-all" onClick={() => openProducts('week')}>Продукты на всю неделю</button>
      ) : (
        <p className="hint week-hint">Нажмите «+» у дня и выберите рецепт из «Моей книги». Потом под блюдами этого дня появится кнопка «Продукты в покупки».</p>
      )}

      {sheet?.add && <AddDishSheet day={sheet.add} recipes={recipes} onClose={() => setSheet(null)} />}
      {edited && <DishSheet key={edited.id} dish={edited} recipe={byId.get(edited.recipeId)} onClose={() => setSheet(null)} />}
      {sheet?.products && (
        <ProductsSheet day={sheet.products === 'week' ? null : sheet.products} onClose={() => setSheet(null)}
          pairs={sheet.products === 'week' ? withProducts : withProducts.filter((p) => p.dish.date === sheet.products)}
          onDone={(text) => { setNote({ where: sheet.products, text }); setSheet(null) }} />
      )}
    </>
  )
}

function AddDishSheet({ day, recipes, onClose }) {
  const [query, setQuery] = useState('')
  const q = norm(query)
  const shown = recipes
    .filter((r) => !q || norm(r.title).includes(q) || (r.ingredients || []).some((i) => norm(i).includes(q)))
    .sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || (b.createdAt || 0) - (a.createdAt || 0))
  const add = (dish) => { addDish(day, dish); onClose() }
  return (
    <Sheet title={dayLabel(day)} onClose={onClose}>
      <input className="input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Рецепт из книги или своё блюдо" enterKeyHint="search" />
      {q && <button className="btn wide no-top week-free" onClick={() => add({ title: query })}>Добавить «{query.trim()}» без рецепта</button>}
      {!recipes.length && <p className="hint">В «Моей книге» пока нет рецептов. Можно вписать блюдо своими словами или сохранить рецепт из «Обзора».</p>}
      {recipes.length > 0 && !shown.length && <p className="hint">В «Моей книге» такого рецепта нет.</p>}
      <ul className="entries">
        {shown.map((r) => (
          <li key={r.id}>
            <button className="week-pick" onClick={() => add({ recipe: r })}>
              <RecipeImage src={r.image} className="week-dish-img" />
              <span className="entry-name">{r.title}</span>
              {r.favorite && <span className="fav">♥</span>}
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  )
}

function DishSheet({ dish, recipe, onClose }) {
  const title = recipe?.title || dish.title
  // две недели вперёд плюс день, на котором блюдо стоит сейчас
  const days = [...new Set([dish.date, ...weekDays(0), ...Array.from({ length: 14 }, (_, i) => addDays(today(), i))])].sort()
  const servings = dish.servings || recipe?.servings
  const setServings = (n) => update(dish.id, { servings: Math.max(1, n) })
  return (
    <Sheet title={title} onClose={onClose}>
      <Field label="День">
        <select className="input" value={dish.date} onChange={(e) => update(dish.id, { date: e.target.value, order: Date.now() })}>
          {days.map((d) => <option key={d} value={d}>{dayLabel(d)}</option>)}
        </select>
      </Field>
      {recipe?.servings > 0 && (
        <div className="week-servings">
          <span>Порции</span>
          <div className="stepper">
            <button onClick={() => setServings(servings - 1)} aria-label="Меньше порций">−</button>
            <span>{servings} порц.</span>
            <button onClick={() => setServings(servings + 1)} aria-label="Больше порций">+</button>
          </div>
        </div>
      )}
      {recipe && dish.inList && <p className="hint">Продукты уже отправлены в покупки. То, что там лежит, от изменений здесь не поменяется.</p>}
      <div className="row-actions">
        <button className="btn danger" onClick={() => { deleteDish(dish, title); onClose() }}>Убрать из меню</button>
        <button className="btn primary" onClick={onClose}>Готово</button>
      </div>
    </Sheet>
  )
}

/** Продукты для блюд одного дня (day) или всей недели (day = null). */
function ProductsSheet({ day, pairs, onClose, onDone }) {
  // то, что уже отправляли, сразу не отмечено; в списке на неделю — ещё и прошедшие дни
  const [chosen, setChosen] = useState(() => new Set(pairs.filter((p) => !p.dish.inList && (day || p.dish.date >= today())).map((p) => p.dish.id)))
  const [changed, setChanged] = useState(() => new Map()) // продукты, у которых отметку поменяли вручную
  const active = pairs.filter((p) => chosen.has(p.dish.id))
  const products = mergeProducts(active)
  const wanted = (p) => changed.get(p.key) ?? !isWater(p.name)
  const buy = products.filter(wanted)
  const listName = peekShoppingList()?.name || 'Покупки'
  const toggleDish = (id) => setChosen((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })

  const send = () => {
    const list = currentShoppingList()
    const keys = new Set(buy.map((p) => p.key))
    sendToList(list.id, active, (k) => keys.has(k))
    onDone(`Добавлено в список «${list.name}»`)
  }

  return (
    <Sheet title={day ? dayLabel(day) : 'Вся неделя'} onClose={onClose}
      footer={<button className="btn primary wide no-top" disabled={!buy.length} onClick={send}>Добавить {buy.length} в «{listName}»</button>}>
      <h3 className="week-sub">Блюда</h3>
      <ul className="entries">
        {pairs.map(({ dish, recipe }) => (
          <li key={dish.id}>
            <Row on={chosen.has(dish.id)} onClick={() => toggleDish(dish.id)} name={recipe.title}
              meta={dish.inList ? '✓ в покупках' : day ? '' : weekday(dish.date)} />
          </li>
        ))}
      </ul>
      {products.length > 0 ? (
        <>
          <h3 className="week-sub">Продукты</h3>
          <p className="hint week-sub-hint">Снимите отметки с того, что уже есть дома.</p>
          <ul className="entries">
            {products.map((p) => (
              <li key={p.key}>
                <Row on={wanted(p)} onClick={() => setChanged((m) => new Map(m).set(p.key, !wanted(p)))} name={p.name} meta={p.qty} />
              </li>
            ))}
          </ul>
        </>
      ) : <p className="hint week-sub-hint">Отметьте блюда, для которых нужны продукты.</p>}
    </Sheet>
  )
}

function Row({ on, onClick, name, meta }) {
  return (
    <button className={`stock-row ${on ? 'on' : ''}`} onClick={onClick} aria-pressed={on}>
      <span className={`check ${on ? 'on' : ''}`}>{on && <Icon name="check" size={16} stroke={3} />}</span>
      <span className="entry-name">{name}</span>
      <span className="entry-meta">{meta}</span>
    </button>
  )
}

/** Выбор дня из открытого рецепта. */
export function PickDaySheet({ onPick, onClose }) {
  useCollection(C.menu)
  const days = Array.from({ length: 14 }, (_, i) => addDays(today(), i))
  return (
    <Sheet title="В меню" onClose={onClose}>
      <div className="menu">
        {days.map((d) => {
          const there = dishesOn(d).map((x) => x.title).join(', ')
          return <button key={d} onClick={() => onPick(d)}>{dayLabel(d)}{there && <span className="menu-hint">{there}</span>}</button>
        })}
      </div>
    </Sheet>
  )
}
