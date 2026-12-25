// Push-уведомления: подписка этого телефона и личные настройки уведомлений (таблица push_prefs).
import { supabase, cloudEnabled } from './store'
import { VAPID_PUBLIC_KEY } from './config'

export const DEFAULT_PREFS = {
  name: '',
  enabled: true,
  notify_added: true,
  notify_remind: true,
  notify_month_start: true,
  month_start_day: 1,
  notify_plan: true,
  plan_day: 5,
  notify_hour: 10,
}
// появились позже (supabase/push-due.sql): пока их нет в базе, остальные настройки должны сохраняться
export const DUE_PREFS = { notify_due: true, due_before: 1 }

export const pushSupported =
  typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

export const isStandalone =
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true)

const isIOS = typeof navigator !== 'undefined' && /iPhone|iPad|iPod/.test(navigator.userAgent)

function keyToBytes(base64url) {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4)
  const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

/** Состояние уведомлений на этом телефоне. */
export async function getDeviceState() {
  if (!cloudEnabled) return 'no-cloud'
  if (isIOS && !isStandalone) return 'need-install'
  if (!pushSupported) return 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  if (Notification.permission !== 'granted') return 'off'
  const reg = await navigator.serviceWorker.ready
  return (await reg.pushManager.getSubscription()) ? 'on' : 'off'
}

async function saveSubscription(sub, userId) {
  const j = sub.toJSON()
  const { error } = await supabase
    .from('push_subscriptions')
    .upsert({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, user_id: userId })
  if (error) throw new Error(error.message)
}

/** Включить уведомления на этом телефоне (вызывать только по нажатию кнопки). */
export async function enableOnDevice(userId) {
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') throw new Error('Уведомления не разрешены. Разрешить их можно в «Настройки» iPhone → «Уведомления» → «Наш дом».')
  const reg = await navigator.serviceWorker.ready
  let sub = await reg.pushManager.getSubscription()
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(VAPID_PUBLIC_KEY) })
  await saveSubscription(sub, userId)
}

/** Выключить уведомления на этом телефоне. */
export async function disableOnDevice() {
  const reg = await navigator.serviceWorker.ready
  const sub = await reg.pushManager.getSubscription()
  if (!sub) return
  await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
  await sub.unsubscribe()
}

/** При запуске: если разрешение уже есть, обновить подписку в базе (адрес подписки иногда меняется). */
export async function refreshSubscription(userId) {
  try {
    if (!cloudEnabled || !pushSupported || Notification.permission !== 'granted') return
    const reg = await navigator.serviceWorker.ready
    const sub = await reg.pushManager.getSubscription()
    if (sub) await saveSubscription(sub, userId)
  } catch (e) {
    console.warn('Не удалось обновить подписку на уведомления', e)
  }
}

export async function loadPrefs(userId) {
  const { data, error } = await supabase.from('push_prefs').select('*').eq('user_id', userId).maybeSingle()
  if (error) throw new Error(error.message)
  let dueReady = data ? 'notify_due' in data : false
  if (!data) dueReady = !(await supabase.from('push_prefs').select('notify_due').limit(1)).error
  return { ...DEFAULT_PREFS, ...DUE_PREFS, ...(data || {}), dueReady }
}

export async function savePrefs(userId, prefs) {
  const row = { user_id: userId, updated_at: new Date().toISOString() }
  const keys = [...Object.keys(DEFAULT_PREFS), ...(prefs.dueReady ? Object.keys(DUE_PREFS) : [])]
  for (const k of keys) row[k] = prefs[k]
  const { error } = await supabase.from('push_prefs').upsert(row)
  if (error) throw new Error(error.message)
}
