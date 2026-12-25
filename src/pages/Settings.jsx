import { useCallback, useEffect, useRef, useState } from 'react'
import { cloudEnabled, exportData, readBackup, restoreRecords, signIn, signOut, signUp, syncNow, useStatus } from '../store'
import { SUPABASE_URL } from '../config'
import { Sheet } from '../components/ui'
import { SavingsSettings } from './Savings'
import NotificationSettings from './NotificationSettings'
import StorageSettings, { formatBytes } from './StorageSettings'
import { ensureBackup, readCloudBackup, MAX_TOTAL } from '../backups'

// Ссылка на панель проекта Supabase (там кнопка Restore project, если база уснула)
const DASHBOARD_URL = cloudEnabled
  ? `https://supabase.com/dashboard/project/${new URL(SUPABASE_URL).hostname.split('.')[0]}`
  : null

const STATE_TEXT = {
  local: 'Только на этом устройстве',
  starting: 'Подключение…',
  'signed-out': 'Не выполнен вход',
  syncing: 'Синхронизация…',
  synced: 'Синхронизировано',
  offline: 'Нет интернета — изменения отправятся позже',
  error: 'Ошибка синхронизации',
}

export default function Settings() {
  const status = useStatus()
  const fileRef = useRef(null)
  const [msg, setMsg] = useState('')
  const [backup, setBackup] = useState(null) // прочитанный файл, ждёт решения
  const closeBackup = useCallback(() => setBackup(null), [])

  const doExport = () => {
    const blob = new Blob([exportData()], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `nash-dom-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }

  // Файл только читаем и сравниваем; данные меняются после выбора в окне RestoreSheet
  const openBackup = async (read) => {
    setMsg('Читаю копию…')
    try {
      const text = await read()
      // сначала получаем свежие данные из облака, чтобы сравнивать с ними (без связи — не ждём долго)
      await Promise.race([syncNow(), new Promise((r) => setTimeout(r, 8000))])
      const b = readBackup(text)
      if (b.missing.length + b.deleted.length + b.changed.length) {
        setBackup(b)
        setMsg('')
      } else setMsg(b.same ? 'Всё, что есть в копии, уже есть в приложении.' : 'В копии нет данных.')
    } catch (e) {
      setMsg(`Не удалось загрузить копию: ${e.message}`)
    }
  }

  const restore = (rows) => {
    restoreRecords(rows)
    setBackup(null)
    setMsg(`Возвращено записей: ${rows.length}`)
  }

  return (
    <div className="page">
      <header className="page-head"><h1>Настройки</h1></header>

      <h2 className="section-title">Синхронизация</h2>
      <section className="card pad">
        <div className="sync-line">
          <span className={`sync-dot ${status.state}`} />
          <span>{STATE_TEXT[status.state]}</span>
        </div>
        {status.error && <p className="error">{status.error}</p>}
        {status.state === 'error' && DASHBOARD_URL && (
          <div className="wake-box">
            <p>Если интернет работает, а синхронизации нет, скорее всего база уснула: Supabase усыпляет бесплатные проекты, которыми не пользовались неделю. Данные на телефоне в сохранности.</p>
            <p>Откройте панель, войдите в аккаунт Supabase и нажмите <b>Restore project</b>. Через пару минут всё синхронизируется само.</p>
            <a className="btn primary wide" href={DASHBOARD_URL} target="_blank" rel="noopener noreferrer">Разбудить базу в Supabase</a>
          </div>
        )}
        {!cloudEnabled && (
          <p className="hint">Облачная база ещё не подключена: данные хранятся только на этом телефоне. После подключения Supabase всё, что вы успели внести, отправится в облако.</p>
        )}
        {cloudEnabled && status.user && (
          <>
            <p className="hint">Вы вошли как {status.user.email}</p>
            {status.lastSync && <p className="hint">Последняя синхронизация: {new Date(status.lastSync).toLocaleTimeString('ru-RU')}</p>}
            <div className="row-actions start">
              <button className="btn" onClick={() => syncNow()}>Синхронизировать</button>
              <button className="btn danger" onClick={() => signOut()}>Выйти</button>
            </div>
            {status.state !== 'error' && (
              <a className="link-btn panel-link" href={DASHBOARD_URL} target="_blank" rel="noopener noreferrer">Открыть панель Supabase ↗</a>
            )}
          </>
        )}
      </section>

      <SavingsSettings />

      {cloudEnabled && status.user && <NotificationSettings user={status.user} />}
      {!cloudEnabled && import.meta.env.DEV && <NotificationSettings demo />}

      {cloudEnabled && status.user && <StorageSettings />}
      {!cloudEnabled && import.meta.env.DEV && <StorageSettings demo />}

      <h2 className="section-title">Резервная копия</h2>
      <section className="card pad">
        <p className="hint">Сохраните все данные в файл (например, в «Файлы» или iCloud Drive) и при необходимости загрузите обратно.</p>
        <div className="row-actions start">
          <button className="btn" onClick={doExport}>Сохранить в файл</button>
          <button className="btn" onClick={() => fileRef.current?.click()}>Загрузить из файла</button>
          <input ref={fileRef} type="file" accept="application/json,.json" hidden
            onChange={(e) => { const f = e.target.files?.[0]; if (f) openBackup(() => f.text()); e.target.value = '' }} />
        </div>
        {cloudEnabled && status.user && <CloudBackups onOpen={(name) => openBackup(() => readCloudBackup(name))} />}
        {msg && <p className="hint" role="status">{msg}</p>}
      </section>
      {backup && <RestoreSheet backup={backup} onRestore={restore} onClose={closeBackup} />}
    </div>
  )
}

const backupDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })

/** Еженедельные копии в облаке: нажатие открывает то же окно, что и загрузка из файла. */
function CloudBackups({ onOpen }) {
  const [list, setList] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    ensureBackup().then(setList, (e) => setError(e.message))
  }, [])
  return (
    <>
      <h3 className="backup-title">Копии в облаке</h3>
      {error ? <p className="hint">{error}</p> : !list ? <p className="hint">Проверяю…</p> : (
        <>
          <p className="hint">
            Сохраняются сами раз в неделю, без фото. Старые удаляются.
            Сейчас занимают {formatBytes(list.reduce((n, b) => n + b.size, 0))}, больше {formatBytes(MAX_TOTAL)} не займут.
          </p>
          <ul className="backup-list">
            {list.map((b) => (
              <li key={b.name}><button onClick={() => onOpen(b.name)}><span>{backupDate.format(b.createdAt)}</span><span>Посмотреть</span></button></li>
            ))}
          </ul>
        </>
      )}
    </>
  )
}

function RestoreSheet({ backup, onRestore, onClose }) {
  const { missing, deleted, changed, same, exportedAt } = backup
  const absent = [...missing, ...deleted]
  const date = exportedAt && !Number.isNaN(Date.parse(exportedAt))
    ? new Date(exportedAt).toLocaleString('ru-RU', { dateStyle: 'long', timeStyle: 'short' })
    : null
  return (
    <Sheet title="Вернуть из копии" onClose={onClose}>
      {date && <p className="hint">Копия сохранена {date}</p>}
      <div className="card restore-counts">
        <p><span>Нет в приложении</span><b>{missing.length}</b></p>
        <p><span>Удалено в приложении</span><b>{deleted.length}</b></p>
        <p><span>Отличается от копии</span><b>{changed.length}</b></p>
        <p><span>Совпадает</span><b>{same}</b></p>
      </div>
      {absent.length > 0 && (
        <>
          <button className="btn primary wide" onClick={() => onRestore(absent)}>Вернуть недостающее: {absent.length}</button>
          <p className="hint restore-hint">То, что есть в приложении сейчас, не изменится.{deleted.length > 0 && ' Удалённое после этой копии появится снова.'}</p>
        </>
      )}
      {changed.length > 0 && (
        <>
          <button className="btn danger wide" onClick={() => onRestore([...absent, ...changed])}>
            {absent.length > 0 ? 'Вернуть и заменить отличия' : 'Заменить отличия'}: {absent.length + changed.length}
          </button>
          <p className="hint restore-hint">Правки, сделанные после этой копии, пропадут на обоих телефонах. Отменить это нельзя.</p>
        </>
      )}
      <button className="btn wide" onClick={onClose}>Ничего не менять</button>
    </Sheet>
  )
}

export function Login() {
  const [mode, setMode] = useState('in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    setInfo('')
    try {
      if (mode === 'in') await signIn(email.trim(), password)
      else {
        const { needsConfirmation } = await signUp(email.trim(), password)
        if (needsConfirmation) {
          setInfo('Аккаунт создан. Подтвердите email по ссылке из письма, затем вернитесь сюда и войдите.')
          setMode('in')
        }
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="login">
      <img src={`${import.meta.env.BASE_URL}icon-192.png`} alt="" className="login-icon" />
      <h1>Наш дом</h1>
      <p className="hint center">Покупки и траты на двоих</p>
      <form className="card pad login-form" onSubmit={submit}>
        <input className="input" type="email" autoComplete="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <input className="input" type="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} placeholder="Пароль"
          value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} />
        {error && <p className="error">{error}</p>}
        {info && <p className="info">{info}</p>}
        <button className="btn primary wide" disabled={busy}>{busy ? '…' : mode === 'in' ? 'Войти' : 'Зарегистрироваться'}</button>
        <button type="button" className="link-btn center" onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>
          {mode === 'in' ? 'Нет аккаунта? Зарегистрироваться' : 'Уже есть аккаунт? Войти'}
        </button>
      </form>
    </div>
  )
}
