import { useRef, useState } from 'react'
import { cloudEnabled, exportData, importData, signIn, signOut, signUp, syncNow, useStatus } from '../store'
import { SUPABASE_URL } from '../config'
import NotificationSettings from './NotificationSettings'
import StorageSettings from './StorageSettings'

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

  const doExport = () => {
    const blob = new Blob([exportData()], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `nash-dom-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }

  const doImport = async (file) => {
    try {
      const n = importData(await file.text())
      setMsg(`Загружено записей: ${n}`)
    } catch (e) {
      setMsg(`Не удалось загрузить файл: ${e.message}`)
    }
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
            onChange={(e) => { const f = e.target.files?.[0]; if (f) doImport(f); e.target.value = '' }} />
        </div>
        {msg && <p className="hint">{msg}</p>}
      </section>
    </div>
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
