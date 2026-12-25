import { useEffect, useState } from 'react'
import { cloudEnabled, retrySave, useStatus } from './store'
import { recolorUnknown, seedDefaults, tidyUp } from './data'

const RECOLOR_FLAG = 'nd.recolor.v1'
const BACK_TO_SHOP_MIN = 10 // через сколько минут в фоне приложение вернётся на «Покупки»
import { Icon, UndoBar, scrollContentTop } from './components/ui'
import { refreshSubscription } from './push'
import { runPhotoQueue } from './photos'
import { autoBackup } from './backups'
import Shopping from './pages/Shopping'
import Expenses from './pages/Expenses'
import Recipes from './pages/Recipes'
import Settings, { Login } from './pages/Settings'

const TABS = [
  { key: 'shop', title: 'Покупки', icon: 'cart', Page: Shopping },
  { key: 'recipes', title: 'Рецепты', icon: 'book', Page: Recipes },
  { key: 'money', title: 'Траты', icon: 'wallet', Page: Expenses },
  { key: 'settings', title: 'Настройки', icon: 'gear', Page: Settings },
]

export default function App() {
  const status = useStatus()
  const [tab, setTab] = useState(() => {
    // приложение всегда открывается на «Покупках»; исключение — нажатие на уведомление (?tab=money)
    const fromUrl = new URLSearchParams(location.search).get('tab')
    if (fromUrl) history.replaceState(null, '', location.pathname)
    return TABS.some((t) => t.key === fromUrl) ? fromUrl : 'shop'
  })

  // iPhone держит приложение в памяти: если вернулись к нему спустя BACK_TO_SHOP_MIN минут — тоже на «Покупки»
  useEffect(() => {
    let hiddenAt = 0
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') hiddenAt = Date.now()
      else if (hiddenAt && Date.now() - hiddenAt > BACK_TO_SHOP_MIN * 60_000) {
        setTab('shop')
        sessionStorage.removeItem('nd.month') // «Траты» снова откроются на текущем месяце
        scrollContentTop()
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])
  useEffect(() => { if (status.user) refreshSubscription(status.user.id) }, [status.user?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { seedDefaults() }, [])
  // фото рецептов, которые ещё не перенесены в своё хранилище (в т. ч. если сохранение прервали)
  useEffect(() => { if (status.state === 'synced') runPhotoQueue() }, [status.state])
  useEffect(() => { if (status.state === 'synced' || status.state === 'local') tidyUp() }, [status.state])
  // раз в неделю — копия данных в облако (только когда всё синхронизировано)
  useEffect(() => { if (status.state === 'synced') autoBackup() }, [status.state])
  // разово перекрасить серые продукты по словарю — после того как подтянулись данные из облака
  useEffect(() => {
    if ((status.state === 'synced' || status.state === 'local') && !localStorage.getItem(RECOLOR_FLAG)) {
      recolorUnknown()
      localStorage.setItem(RECOLOR_FLAG, '1')
    }
  }, [status.state])

  if (cloudEnabled && status.state === 'starting') return <div className="splash" />
  if (cloudEnabled && !status.user) return <Login />

  const { Page } = TABS.find((t) => t.key === tab) || TABS[0]
  return (
    <div className="app">
      <main className="content"><Page key={tab} /></main>
      {status.saveError && (
        <div className="save-error" role="alert">
          <p>
            <b>Не удалось сохранить на телефоне.</b>{' '}
            {status.saveError === 'full' ? 'Похоже, закончилось место: освободите его. ' : ''}
            Не закрывайте приложение, пока это сообщение не исчезнет.
          </p>
          <button className="btn" onClick={retrySave}>Повторить</button>
        </div>
      )}
      <UndoBar />
      <nav className="tabbar">
        {TABS.map((t) => (
          <button key={t.key} className={tab === t.key ? 'on' : ''} onClick={() => { setTab(t.key); scrollContentTop() }}>
            <Icon name={t.icon} size={24} stroke={1.8} />
            <span>{t.title}</span>
          </button>
        ))}
      </nav>
    </div>
  )
}
