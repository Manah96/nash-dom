import { useEffect, useState } from 'react'
import { cloudEnabled, useStatus } from './store'
import { recolorUnknown, seedDefaults } from './data'

const RECOLOR_FLAG = 'nd.recolor.v1'
import { Icon, scrollContentTop } from './components/ui'
import { refreshSubscription } from './push'
import Shopping from './pages/Shopping'
import Expenses from './pages/Expenses'
import Settings, { Login } from './pages/Settings'

const TABS = [
  { key: 'shop', title: 'Покупки', icon: 'cart', Page: Shopping },
  { key: 'money', title: 'Траты', icon: 'wallet', Page: Expenses },
  { key: 'settings', title: 'Настройки', icon: 'gear', Page: Settings },
]

export default function App() {
  const status = useStatus()
  const [tab, setTab] = useState(() => {
    // нажатие на уведомление открывает приложение с ?tab=shop|money
    const fromUrl = new URLSearchParams(location.search).get('tab')
    if (fromUrl) history.replaceState(null, '', location.pathname)
    return TABS.some((t) => t.key === fromUrl) ? fromUrl : localStorage.getItem('nd.tab') || 'shop'
  })
  useEffect(() => { if (status.user) refreshSubscription(status.user.id) }, [status.user?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { seedDefaults() }, [])
  useEffect(() => { localStorage.setItem('nd.tab', tab) }, [tab])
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
