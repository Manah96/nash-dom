import { useEffect, useState } from 'react'
import { DEFAULT_PREFS, DUE_PREFS, disableOnDevice, enableOnDevice, getDeviceState, loadPrefs, savePrefs } from '../push'

const DEVICE_TEXT = {
  'need-install': 'Чтобы получать уведомления, откройте приложение с иконки на экране «Домой», а не во вкладке Safari.',
  unsupported: 'Этот телефон не поддерживает уведомления от веб-приложений. Нужна iOS 16.4 или новее.',
  denied: 'Уведомления запрещены в настройках iPhone. Разрешите их: «Настройки» → «Уведомления» → «Наш дом».',
}

const DAYS = Array.from({ length: 31 }, (_, i) => i + 1)
const DUE_BEFORE = [[0, 'в тот же день'], [1, 'за день'], [2, 'за 2 дня'], [3, 'за 3 дня'], [5, 'за 5 дней'], [7, 'за неделю']]
const HOURS = Array.from({ length: 24 }, (_, i) => i)

/** Блок «Настройки уведомлений». demo — показать без облака (для проверки вёрстки на компьютере). */
export default function NotificationSettings({ user, demo = false }) {
  const [prefs, setPrefs] = useState(null)
  const [name, setName] = useState('')
  const [device, setDevice] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (demo) {
      setPrefs({ ...DEFAULT_PREFS, ...DUE_PREFS, dueReady: true })
      setDevice('off')
      return
    }
    loadPrefs(user.id)
      .then((p) => { setPrefs(p); setName(p.name || '') })
      .catch((e) => setError(/push_prefs|schema cache|does not exist/i.test(e.message)
        ? 'Уведомления ещё не настроены на сервере (нужно выполнить push.sql в Supabase).'
        : e.message))
    getDeviceState().then(setDevice).catch(() => setDevice('unsupported'))
  }, [user?.id, demo])

  const change = (patch) => {
    const next = { ...prefs, ...patch }
    setPrefs(next)
    setError('')
    if (!demo) savePrefs(user.id, next).catch((e) => setError(`Не удалось сохранить: ${e.message}`))
  }

  const toggleDevice = async (on) => {
    setBusy(true)
    setError('')
    try {
      if (demo) setDevice(on ? 'on' : 'off')
      else {
        if (on) await enableOnDevice(user.id)
        else await disableOnDevice()
        setDevice(await getDeviceState())
      }
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  if (!prefs) {
    return (
      <>
        <h2 className="section-title">Настройки уведомлений</h2>
        <section className="card pad">{error ? <p className="error">{error}</p> : <p className="hint">Загрузка…</p>}</section>
      </>
    )
  }

  const off = !prefs.enabled

  return (
    <>
      <h2 className="section-title">Настройки уведомлений</h2>
      <section className="card pad notif">
        {/* этот телефон */}
        {DEVICE_TEXT[device] ? (
          <p className="hint">{DEVICE_TEXT[device]}</p>
        ) : device === 'on' ? (
          <div className="device-on">
            <span>✓ На этом телефоне уведомления включены</span>
            <button className="link-btn" disabled={busy} onClick={() => toggleDevice(false)}>Выключить</button>
          </div>
        ) : device === 'off' ? (
          <button className="btn primary wide no-top" disabled={busy} onClick={() => toggleDevice(true)}>
            {busy ? '…' : 'Включить уведомления на этом телефоне'}
          </button>
        ) : null}

        <label className="field">
          <span className="field-label">Ваше имя — его увидит второй человек в уведомлениях</span>
          <input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() !== (prefs.name || '') && change({ name: name.trim() })}
            placeholder="Например, Наталья" />
        </label>

        {error && <p className="error">{error}</p>}

        <label className="switch-row">
          <span className="switch-text"><span>Отключить уведомления</span></span>
          <input type="checkbox" className="switch" checked={off} onChange={(e) => change({ enabled: !e.target.checked })} />
        </label>

        <div className={`notif-list ${off ? 'muted' : ''}`}>
          <label className="switch-row">
            <span className="switch-text">
              <span>Добавлены продукты</span>
              <span className="hint">Когда второй человек добавляет продукты в список</span>
            </span>
            <input type="checkbox" className="switch" disabled={off} checked={prefs.notify_added} onChange={(e) => change({ notify_added: e.target.checked })} />
          </label>

          <label className="switch-row">
            <span className="switch-text">
              <span>Отмечено «Не забыть»</span>
              <span className="hint">Когда второй человек отмечает продукт «Не забыть»</span>
            </span>
            <input type="checkbox" className="switch" disabled={off} checked={prefs.notify_remind} onChange={(e) => change({ notify_remind: e.target.checked })} />
          </label>

          <label className="switch-row">
            <span className="switch-text">
              <span>Новый месяц</span>
              <span className="hint">«Наступил новый месяц, скоро распределять финансы»</span>
            </span>
            <input type="checkbox" className="switch" disabled={off} checked={prefs.notify_month_start} onChange={(e) => change({ notify_month_start: e.target.checked })} />
          </label>
          <DayPicker label="Какого числа" value={prefs.month_start_day} disabled={off || !prefs.notify_month_start}
            onChange={(d) => change({ month_start_day: d })} />

          <label className="switch-row">
            <span className="switch-text">
              <span>Планирование финансов</span>
              <span className="hint">«Пора планировать финансы на месяц»</span>
            </span>
            <input type="checkbox" className="switch" disabled={off} checked={prefs.notify_plan} onChange={(e) => change({ notify_plan: e.target.checked })} />
          </label>
          <DayPicker label="Какого числа" value={prefs.plan_day} disabled={off || !prefs.notify_plan}
            onChange={(d) => change({ plan_day: d })} />

          <label className="switch-row">
            <span className="switch-text">
              <span>Срок оплаты</span>
              <span className="hint">{prefs.dueReady
                ? 'Напомнит о неоплаченных тратах, у которых указан срок'
                : 'Ещё не настроено в Supabase'}</span>
            </span>
            <input type="checkbox" className="switch" disabled={off || !prefs.dueReady} checked={prefs.dueReady && prefs.notify_due}
              onChange={(e) => change({ notify_due: e.target.checked })} />
          </label>
          {prefs.dueReady && (
            <div className="pick-row sub">
              <span>Когда напомнить</span>
              <select className="mini-select" value={prefs.due_before} disabled={off || !prefs.notify_due}
                onChange={(e) => change({ due_before: Number(e.target.value) })}>
                {DUE_BEFORE.map(([d, text]) => <option key={d} value={d}>{text}</option>)}
              </select>
            </div>
          )}

          <div className="pick-row">
            <span>Время уведомлений о тратах</span>
            <select className="mini-select" value={prefs.notify_hour} disabled={off || (!prefs.notify_month_start && !prefs.notify_plan && !(prefs.dueReady && prefs.notify_due))}
              onChange={(e) => change({ notify_hour: Number(e.target.value) })}>
              {HOURS.map((h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}
            </select>
          </div>
          <p className="hint small">Время московское. Если выбрано 29–31 число, в коротких месяцах уведомление придёт в последний день.</p>
        </div>
      </section>
    </>
  )
}

function DayPicker({ label, value, disabled, onChange }) {
  return (
    <div className="pick-row sub">
      <span>{label}</span>
      <select className="mini-select" value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))}>
        {DAYS.map((d) => <option key={d} value={d}>{d}-е</option>)}
      </select>
    </div>
  )
}
