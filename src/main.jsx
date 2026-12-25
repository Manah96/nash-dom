import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { ready } from './store'
import './styles.css'

// Поле, в котором открывается клавиатура (текст, число, поиск…), а не галочка или переключатель.
const NO_KEYBOARD = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file', 'image', 'hidden'])
function opensKeyboard(el) {
  if (!el) return false
  if (el.tagName === 'TEXTAREA' || el.isContentEditable) return true
  return el.tagName === 'INPUT' && !NO_KEYBOARD.has((el.type || 'text').toLowerCase()) && !el.readOnly
}

// Пока открыта клавиатура, нижнее меню прячем: iOS поднимает его над клавиатурой, и оно закрывает поле.
document.addEventListener('focusin', (e) => {
  if (opensKeyboard(e.target)) document.body.classList.add('keyboard-open')
})

// iOS сдвигает страницу, чтобы показать поле над клавиатурой, и не всегда возвращает её обратно.
// Из-за этого нижняя панель «уезжала». Когда клавиатура закрывается — возвращаем страницу на место.
document.addEventListener('focusout', () => {
  setTimeout(() => {
    const el = document.activeElement
    if (opensKeyboard(el)) return // фокус перешёл в другое поле — клавиатура всё ещё открыта
    document.body.classList.remove('keyboard-open')
    const typing = el && el.tagName === 'SELECT'
    if (!typing && (window.scrollY || document.documentElement.scrollTop)) window.scrollTo(0, 0)
  }, 100)
})

const root = createRoot(document.getElementById('root'))
root.render(<div className="splash" />)
ready.then(() => root.render(
  <StrictMode>
    <App />
  </StrictMode>
))
