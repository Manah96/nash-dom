// Серверная функция Supabase «recipe»: по ссылке на рецепт скачивает страницу и достаёт из неё
// название, фото, порции, время, ингредиенты и шаги. Браузер сам не может читать чужие сайты,
// поэтому это делается здесь.
//
// Пользоваться могут только вошедшие в приложение люди из списка allowed_emails
// (в панели Supabase у функции должен быть включён «Verify JWT» — так по умолчанию).
//
// Сайты: russianfood.com — свой разбор; остальные — по стандартной разметке рецептов (schema.org/Recipe).

import { parseHTML } from 'npm:linkedom@0.18.5'
import { createClient } from 'npm:@supabase/supabase-js@2'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return reply({ error: 'Только POST' }, 405)

  // только для своих: проверяем, что вошедший пользователь есть в allowed_emails
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    auth: { persistSession: false },
  })
  const { data: allowed } = await db.rpc('is_allowed')
  if (allowed !== true) return reply({ error: 'Нет доступа' }, 403)

  let url: URL
  try {
    url = new URL(String((await req.json())?.url ?? '').trim())
  } catch {
    return reply({ error: 'Это не похоже на ссылку' }, 400)
  }
  if (!/^https?:$/.test(url.protocol) || isPrivateHost(url.hostname)) return reply({ error: 'Такую ссылку открыть нельзя' }, 400)

  let html: string
  try {
    html = await download(url)
  } catch (e) {
    return reply({ error: `Сайт не открылся: ${(e as Error).message}` }, 502)
  }

  const { document } = parseHTML(html)
  const recipe = /(^|\.)russianfood\.com$/.test(url.hostname) ? parseRussianFood(document, url) : null
  const result = recipe ?? parseSchemaOrg(document, url) ?? parseFallback(document, url)
  return reply({ recipe: { ...result, url: url.href, source: url.hostname.replace(/^www\./, '') } })
})

function isPrivateHost(host: string) {
  return /^(localhost|.*\.local|.*\.internal|0\.0\.0\.0|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[)/i.test(host)
}

async function download(url: URL) {
  const res = await fetch(url, {
    redirect: 'follow',
    headers: {
      'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
      'Accept-Language': 'ru,en;q=0.8',
    },
    signal: AbortSignal.timeout(15000),
  })
  if (!res.ok) throw new Error(`ответ ${res.status}`)
  const buf = new Uint8Array(await res.arrayBuffer())
  if (buf.length > 5_000_000) throw new Error('страница слишком большая')
  // кодировка: из заголовка, иначе из <meta charset>; russianfood отдаёт windows-1251
  let charset = /charset=([\w-]+)/i.exec(res.headers.get('content-type') ?? '')?.[1]
  if (!charset) {
    const head = new TextDecoder('latin1').decode(buf.slice(0, 4096))
    charset = /<meta[^>]+charset=["']?([\w-]+)/i.exec(head)?.[1] ?? 'utf-8'
  }
  try {
    return new TextDecoder(charset.toLowerCase()).decode(buf)
  } catch {
    return new TextDecoder('utf-8').decode(buf)
  }
}

// ---------- общие помощники ----------

type Step = { text: string; image?: string }
type Recipe = {
  title: string
  image?: string
  servings?: number
  time?: string
  description?: string
  ingredients: string[] // строка «Название - количество»; строка, оканчивающаяся на «:», — подзаголовок
  steps: Step[]
}

const clean = (s: string | null | undefined) => String(s ?? '').replace(/ /g, ' ').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim()
const absUrl = (src: string | null | undefined, base: URL) => {
  if (!src) return undefined
  try {
    return new URL(src, base).href.replace(/^http:/, 'https:')
  } catch {
    return undefined
  }
}
// текст элемента с переносами строк вместо <br> и абзацев
function textWithBreaks(el: Element) {
  const html = el.innerHTML.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>\s*<p[^>]*>/gi, '\n\n')
  const { document } = parseHTML(`<div>${html}</div>`)
  return clean(document.querySelector('div')?.textContent)
}

// ---------- russianfood.com ----------

function parseRussianFood(doc: Document, base: URL): Recipe | null {
  const title = clean(doc.querySelector('h1.title')?.textContent)
  if (!title) return null

  const mainLink = doc.querySelector('.main_image a.tozoom')?.getAttribute('href')
  const mainImg = doc.querySelector('.main_image img')?.getAttribute('src')
  let image = absUrl(mainLink || mainImg, base)
  if (image && /\/big_0\.jpg$/.test(image)) image = undefined // заглушка «нет фото»

  const portion = /(\d+)/.exec(doc.querySelector('.ingr_title .portion')?.textContent ?? '')?.[1]
  const info = clean(doc.querySelector('.sub_info')?.textContent)
  const time = /(\d+\s*ч(?:\s*\d+\s*мин)?|\d+\s*мин)/.exec(info)?.[1]

  const ingredients = [...doc.querySelectorAll('table.ingr tr[class^="ingr_tr"] span')]
    .map((s) => clean(s.textContent))
    .filter((t) => t && t !== '*')

  let steps: Step[] = [...doc.querySelectorAll('.step_n')].map((st) => {
    const p = st.querySelector('p')
    const img = st.querySelector('a.tozoom')?.getAttribute('href') || st.querySelector('img')?.getAttribute('src')
    return { text: p ? textWithBreaks(p) : '', image: absUrl(img, base) }
  }).filter((s) => s.text || s.image)

  if (!steps.length) {
    const how = doc.querySelector('#how')
    if (how) {
      const paras = [...how.querySelectorAll('p')].map((p) => textWithBreaks(p)).filter(Boolean)
      steps = (paras.length ? paras : [textWithBreaks(how)]).filter(Boolean).map((text) => ({ text }))
    }
  }

  return { title, image, servings: portion ? Number(portion) : undefined, time, ingredients, steps }
}

// ---------- стандартная разметка schema.org/Recipe ----------

function parseSchemaOrg(doc: Document, base: URL): Recipe | null {
  for (const script of doc.querySelectorAll('script[type="application/ld+json"]')) {
    let data: unknown
    try {
      data = JSON.parse(script.textContent ?? '')
    } catch {
      continue
    }
    const r = findRecipe(data)
    if (!r) continue
    const image = absUrl(pickImage(r.image), base)
    const steps: Step[] = []
    const walk = (x: unknown) => {
      if (!x) return
      if (typeof x === 'string') { for (const t of x.split(/\n{2,}/)) if (clean(t)) steps.push({ text: clean(stripTags(t)) }); return }
      if (Array.isArray(x)) { x.forEach(walk); return }
      const o = x as Record<string, unknown>
      if (o.itemListElement) { walk(o.itemListElement); return }
      const text = clean(stripTags(String(o.text ?? o.name ?? '')))
      if (text) steps.push({ text, image: absUrl(pickImage(o.image), base) })
    }
    walk(r.recipeInstructions)
    const yieldStr = Array.isArray(r.recipeYield) ? r.recipeYield.join(' ') : String(r.recipeYield ?? '')
    const servings = Number(/(\d+)/.exec(yieldStr)?.[1]) || undefined
    return {
      title: clean(String(r.name ?? '')) || clean(doc.querySelector('h1')?.textContent) || 'Рецепт',
      image,
      servings,
      time: isoDuration(String(r.totalTime ?? r.cookTime ?? '')),
      description: clean(stripTags(String(r.description ?? ''))) || undefined,
      ingredients: (Array.isArray(r.recipeIngredient) ? r.recipeIngredient : []).map((t: unknown) => clean(stripTags(String(t)))).filter(Boolean),
      steps,
    }
  }
  return null
}

// deno-lint-ignore no-explicit-any
function findRecipe(x: any): any {
  if (!x || typeof x !== 'object') return null
  if (Array.isArray(x)) {
    for (const i of x) { const r = findRecipe(i); if (r) return r }
    return null
  }
  const type = x['@type']
  if (type === 'Recipe' || (Array.isArray(type) && type.includes('Recipe'))) return x
  return findRecipe(x['@graph']) ?? findRecipe(x.mainEntity)
}

// deno-lint-ignore no-explicit-any
function pickImage(img: any): string | undefined {
  if (!img) return undefined
  if (typeof img === 'string') return img
  if (Array.isArray(img)) return pickImage(img[img.length - 1])
  return img.url ?? img.contentUrl
}

const stripTags = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&amp;/g, '&')

function isoDuration(s: string) {
  const m = /P(?:\d+D)?T?(?:(\d+)H)?(?:(\d+)M)?/.exec(s)
  if (!m || (!m[1] && !m[2])) return undefined
  return [m[1] && `${m[1]} ч`, m[2] && `${m[2]} мин`].filter(Boolean).join(' ')
}

// ---------- что-нибудь, если рецепта на странице не нашлось ----------

function parseFallback(doc: Document, base: URL): Recipe {
  const meta = (p: string) => doc.querySelector(`meta[property="${p}"], meta[name="${p}"]`)?.getAttribute('content')
  return {
    title: clean(meta('og:title') || doc.querySelector('h1')?.textContent || doc.querySelector('title')?.textContent) || 'Рецепт',
    image: absUrl(meta('og:image'), base),
    description: clean(meta('og:description') || meta('description')) || undefined,
    ingredients: [],
    steps: [],
  }
}
