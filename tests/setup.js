import 'fake-indexeddb/auto'
import { afterEach, vi } from 'vitest'

// Проверки никогда не выходят в интернет: настоящая база не может пострадать.
globalThis.fetch = vi.fn(() => Promise.reject(new Error('В проверках нет интернета')))
globalThis.WebSocket = class { constructor() { throw new Error('В проверках нет интернета') } }

if (typeof window !== 'undefined') {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  Element.prototype.scrollTo = () => {}
  window.scrollTo = () => {}
  window.confirm = () => true
  globalThis.IntersectionObserver = class { observe() {} disconnect() {} }
}

afterEach(() => { vi.useRealTimers() })
