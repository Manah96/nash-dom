// Серверная функция Supabase «push»: отправляет push-уведомления на телефоны.
// Её вызывает сама база (push_send в push.sql), снаружи без секрета она ничего не делает.
// Настройка в панели Supabase: Edge Functions → функция push → Settings → выключить «Verify JWT».

import webpush from 'npm:web-push@3.6.7'
import { createClient } from 'npm:@supabase/supabase-js@2'

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
})

type Sub = { endpoint: string; p256dh: string; auth: string }

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('ok')

  const { data: cfg, error } = await db.from('push_private').select('*').eq('id', 1).single()
  if (error || !cfg) return Response.json({ error: 'config: ' + (error?.message ?? 'missing') }, { status: 500 })
  if (req.headers.get('x-push-secret') !== cfg.hook_secret) return new Response('forbidden', { status: 403 })

  const { subscriptions, payload } = (await req.json()) as { subscriptions: Sub[]; payload: unknown }
  webpush.setVapidDetails(cfg.subject, cfg.vapid_public, cfg.vapid_private)
  const body = JSON.stringify(payload)

  const results = await Promise.allSettled(
    (subscriptions ?? []).map((s) =>
      webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, { TTL: 60 * 60 * 24 }),
    ),
  )

  // подписки, которые больше не действуют (приложение удалили, уведомления выключили), убираем
  const dead: string[] = []
  const errors: string[] = []
  results.forEach((r, i) => {
    if (r.status === 'rejected') {
      const code = (r.reason as { statusCode?: number })?.statusCode
      if (code === 404 || code === 410) dead.push(subscriptions[i].endpoint)
      else errors.push(`${code ?? ''} ${String((r.reason as Error)?.message ?? r.reason)}`)
    }
  })
  if (dead.length) await db.from('push_subscriptions').delete().in('endpoint', dead)

  const sent = results.filter((r) => r.status === 'fulfilled').length
  if (errors.length) console.error('push errors', errors)
  return Response.json({ sent, removed: dead.length, errors })
})
