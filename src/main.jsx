import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'

// iOS сдвигает страницу, чтобы показать поле над клавиатурой, и не всегда возвращает её обратно.
// Из-за этого нижняя панель «уезжала». Когда клавиатура закрывается — возвращаем страницу на место.
document.addEventListener('focusout', () => {
  setTimeout(() => {
    const el = document.activeElement
    const typing = el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')
    if (!typing && (window.scrollY || document.documentElement.scrollTop)) window.scrollTo(0, 0)
  }, 100)
})

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
)
