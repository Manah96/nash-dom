// Серверная функция Supabase «recipe». Браузер сам не может читать чужие сайты, поэтому это делается здесь:
//   { url }                              — скачать рецепт по ссылке и разобрать (название, фото, порции,
//                                          время, ингредиенты, шаги);
//   { action: 'browse', source, section, page } — страница каталога сайта: [{ title, url, image }];
//   { action: 'image', url }             — отдать фото с сайта как есть (телефон сожмёт его и сохранит у себя).
//
// Пользоваться могут только вошедшие в приложение люди из списка allowed_emails
// (в панели Supabase у функции должен быть включён «Verify JWT» — так по умолчанию).
//
// Сайты: russianfood.com, povarenok.ru — свой разбор; остальные (в т. ч. eda.ru) — по стандартной
// разметке рецептов schema.org/Recipe.

import { parseHTML } from 'npm:linkedom@0.18.5'
import { createClient } from 'npm:@supabase/supabase-js@2'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

const MAX_IMAGE = 8_000_000
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'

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

  // deno-lint-ignore no-explicit-any
  let body: any
  try {
    body = await req.json()
  } catch {
    return reply({ error: 'Неверный запрос' }, 400)
  }

  try {
    if (body?.action === 'browse') return reply(await browse(String(body.source), String(body.section), Number(body.page) || 1))
    if (body?.action === 'search') return reply(await search(String(body.query ?? ''), Number(body.page) || 1))
    if (body?.action === 'image') return await proxyImage(String(body.url ?? ''))
    return reply({ recipe: await parseRecipe(String(body?.url ?? '')) })
  } catch (e) {
    const err = e as Error & { status?: number }
    return reply({ error: err.message }, err.status ?? 502)
  }
})

const fail = (message: string, status = 400) => Object.assign(new Error(message), { status })

function checkUrl(raw: string) {
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    throw fail('Это не похоже на ссылку')
  }
  if (!/^https?:$/.test(url.protocol) || isPrivateHost(url.hostname)) throw fail('Такую ссылку открыть нельзя')
  return url
}

async function parseRecipe(raw: string) {
  const url = checkUrl(raw)
  let html: string
  try {
    html = await download(url)
  } catch (e) {
    throw fail(`Сайт не открылся: ${(e as Error).message}`, 502)
  }
  const { document } = parseHTML(html)
  const host = url.hostname
  const own = /(^|\.)russianfood\.com$/.test(host) ? parseRussianFood(document, url)
    : /(^|\.)povarenok\.ru$/.test(host) ? parsePovarenok(document, url) : null
  const result = own ?? parseSchemaOrg(document, url) ?? parseFallback(document, url)
  return { ...result, url: url.href, source: host.replace(/^www\./, '').replace(/^eda\.rambler\.ru$/, 'eda.ru') }
}

async function proxyImage(raw: string) {
  const url = checkUrl(raw)
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Referer: `${url.protocol}//${url.hostname}/` },
    signal: AbortSignal.timeout(20000),
  })
  // 410 — фото на сайте больше нет (телефон перестанет пытаться); остальное — попробовать позже
  if (res.status === 404 || res.status === 410) throw fail('Фото на сайте больше нет', 410)
  if (!res.ok) throw fail(`Фото не скачалось: ответ ${res.status}`, 502)
  const type = res.headers.get('content-type') ?? ''
  if (!type.startsWith('image/')) throw fail('По ссылке не картинка', 415)
  const buf = new Uint8Array(await res.arrayBuffer())
  if (buf.length > MAX_IMAGE) throw fail('Фото слишком большое', 413)
  // octet-stream — чтобы supabase-js на телефоне отдал ответ как файл (Blob)
  return new Response(buf, { headers: { ...CORS, 'Content-Type': 'application/octet-stream', 'X-Image-Type': type } })
}

// ---------- каталоги сайтов («Обзор») ----------

type Card = { title: string; url: string; image?: string }

async function browse(source: string, section: string, page: number) {
  if (!/^[\w-]{1,40}$/.test(section) || page < 1 || page > 500) throw fail('Неверный раздел')
  let items: Card[] = []
  if (source === 'russianfood') {
    const base = new URL(`https://www.russianfood.com/recipes/bytype/?fid=${section}&page=${page}`)
    items = browseRussianFood(parseHTML(await download(base)).document, base)
  } else if (source === 'povarenok') {
    const path = section === 'new' ? 'recipes/' : `recipes/category/${section}/`
    const base = new URL(`https://www.povarenok.ru/${path}${page > 1 ? `~${page}/` : ''}`)
    items = browsePovarenok(parseHTML(await download(base)).document, base)
  } else if (source === 'eda') {
    // на странице Еды.ру всего 6 рецептов — берём сразу три страницы
    const pages = [1, 2, 3].map((i) => (page - 1) * 3 + i)
    const htmls = await Promise.all(pages.map((p) =>
      download(new URL(`https://eda.ru/recepty${section === 'popular' ? '' : `/${section}`}?page=${p}`)).catch(() => '')))
    for (const html of htmls) if (html) items.push(...browseEda(parseHTML(html).document, new URL('https://eda.ru/')))
  } else {
    throw fail('Неизвестный сайт')
  }
  const seen = new Set<string>()
  items = items.filter((c) => c.title && !seen.has(c.url) && seen.add(c.url))
  return { items, hasMore: items.length > 0 }
}

// ---------- поиск сразу по трём сайтам ----------

/** russianfood и Поварёнок ждут запрос в кодировке windows-1251. */
function cp1251(s: string) {
  return [...s].map((ch) => {
    const c = ch.charCodeAt(0)
    if (c < 128) return encodeURIComponent(ch)
    const b = c >= 0x410 && c <= 0x44f ? c - 0x410 + 0xc0 : c === 0x401 ? 0xa8 : c === 0x451 ? 0xb8 : 0x3f
    return '%' + b.toString(16).toUpperCase()
  }).join('')
}

type SourcedCard = Card & { source: string }

async function search(raw: string, page: number) {
  const query = raw.replace(/\s+/g, ' ').trim()
  if (query.length < 2 || query.length > 60) throw fail('Введите от 2 до 60 букв')
  if (page < 1 || page > 50) throw fail('Неверная страница')
  const lists: SourcedCard[][] = []
  const tag = (source: string) => (cards: Card[]) => cards.map((c) => ({ ...c, source }))
  const tasks: Promise<SourcedCard[]>[] = []
  // russianfood и Поварёнок отдают результаты одной страницей — только на первой
  if (page === 1) {
    const rf = new URL(`https://www.russianfood.com/search/simple/index.php?ssgrtype=bytype&sskw_title=${cp1251(query)}`)
    tasks.push(download(rf).then((h) => tag('russianfood')(searchRussianFood(parseHTML(h).document, rf))).catch(() => []))
    const pov = new URL(`https://www.povarenok.ru/recipes/search/?name=${cp1251(query)}`)
    tasks.push(download(pov).then((h) => tag('povarenok')(browsePovarenok(parseHTML(h).document, pov))).catch(() => []))
  }
  // Еда.ру — по 6 на странице, берём три
  const edaPages = [1, 2, 3].map((i) => (page - 1) * 3 + i)
  tasks.push(Promise.all(edaPages.map((p) =>
    download(new URL(`https://eda.rambler.ru/search/recipe?query=${encodeURIComponent(query)}&page=${p}`))
      .then((h) => browseEda(parseHTML(h).document, new URL('https://eda.ru/')))
      .catch(() => []))).then((pages) => tag('eda')(pages.flat())))
  lists.push(...await Promise.all(tasks))
  const edaCount = lists[lists.length - 1].length

  // вперемешку: по одному с каждого сайта, чтобы сразу были видны все
  const items: SourcedCard[] = []
  const seen = new Set<string>()
  for (let i = 0; items.length < 400; i++) {
    let added = false
    for (const list of lists) {
      const c = list[i]
      if (!c) continue
      added = true
      if (c.title && !seen.has(c.url)) { seen.add(c.url); items.push(c) }
    }
    if (!added) break
  }
  return { items, hasMore: edaCount >= 18 }
}

function searchRussianFood(doc: Document, base: URL): Card[] {
  return [...doc.querySelectorAll('dd.rcplist_rcp_wi2')].map((dd) => {
    const a = dd.querySelector('.rcp_wi_title a[href*="recipe.php?rid="]')
    // в поиске миниатюры маленькие (alt2_), у большого фото тот же номер
    const src = dd.querySelector('.image_td img')?.getAttribute('src')?.replace(/\/(alt2_|sm_)(\d+\.jpg)$/, '/big_$2')
    return { title: clean(a?.textContent), url: absUrl(a?.getAttribute('href'), base) ?? '', image: absUrl(src, base) }
  }).filter((c) => c.url)
}

function browseRussianFood(doc: Document, base: URL): Card[] {
  return [...doc.querySelectorAll('.recipe_list_new .recipe_l')].map((el) => {
    const a = el.closest('a[href*="recipe.php?rid="]')
    const img = el.querySelector('img')
    const title = clean((img?.getAttribute('alt') ?? '').replace(/^Фото к рецепту:\s*/, '')) ||
      clean(el.querySelector('h3')?.textContent)
    return { title, url: absUrl(a?.getAttribute('href'), base) ?? '', image: absUrl(img?.getAttribute('data-src') || img?.getAttribute('src'), base) }
  }).filter((c) => c.url)
}

function browsePovarenok(doc: Document, base: URL): Card[] {
  return [...doc.querySelectorAll('article.item-bl')].map((el) => {
    const a = el.querySelector('h2 a[href*="/recipes/show/"]')
    const img = el.querySelector('.m-img img')
    return { title: clean(a?.textContent), url: absUrl(a?.getAttribute('href'), base) ?? '', image: absUrl(img?.getAttribute('src'), base) }
  }).filter((c) => c.url)
}

function browseEda(doc: Document, base: URL): Card[] {
  const PREFIX = 'Перейти на страницу рецепта '
  const imgs = new Map<string, string>()
  for (const img of doc.querySelectorAll('img[alt^="Фотография рецепта "]')) {
    imgs.set(clean(img.getAttribute('alt')!.slice('Фотография рецепта '.length)), img.getAttribute('src') ?? '')
  }
  return [...doc.querySelectorAll(`a[aria-label^="${PREFIX}"]`)].map((a) => {
    const title = clean(a.querySelector('h3')?.textContent) || clean(a.getAttribute('aria-label')!.slice(PREFIX.length))
    return { title, url: absUrl(a.getAttribute('href'), base) ?? '', image: absUrl(imgs.get(title), base) }
  }).filter((c) => c.url)
}

function isPrivateHost(host: string) {
  return /^(localhost|.*\.local|.*\.internal|0\.0\.0\.0|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[)/i.test(host)
}

async function download(url: URL) {
  const res = await fetch(url, {
    redirect: 'follow',
    headers: { 'User-Agent': UA, 'Accept-Language': 'ru,en;q=0.8' },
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

// ---------- povarenok.ru (разметка microdata) ----------

function parsePovarenok(doc: Document, base: URL): Recipe | null {
  const title = clean(doc.querySelector('h1')?.textContent)
  if (!title) return null
  const meta = (p: string) => doc.querySelector(`meta[property="${p}"]`)?.getAttribute('content')
  const image = absUrl(meta('og:image') || doc.querySelector('.m-img img, [itemprop="image"]')?.getAttribute('src'), base)
  const ingredients = [...doc.querySelectorAll('.ingredients-bl li[itemprop="recipeIngredient"], .ingredients-bl li')]
    .map((li) => clean(li.textContent).replace(/\s+/g, ' ').replace(/\s+[—–]\s+/, ' - '))
    .filter((t, i, arr) => t && arr.indexOf(t) === i)
  let steps: Step[] = [...doc.querySelectorAll('li.cooking-bl')].map((li) => {
    const img = li.querySelector('.cook-img a')?.getAttribute('href') || li.querySelector('img')?.getAttribute('src')
    const p = li.querySelector('div') ?? li
    return { text: textWithBreaks(p), image: absUrl(img, base) }
  }).filter((s) => s.text || s.image)
  if (!steps.length) {
    const how = doc.querySelector('[itemprop="recipeInstructions"]')
    if (how) steps = textWithBreaks(how).split(/\n{2,}/).map((t) => t.trim()).filter(Boolean).map((text) => ({ text }))
  }
  const yieldText = clean(doc.querySelector('[itemprop="recipeYield"]')?.textContent)
  const timeEl = doc.querySelector('[itemprop="totalTime"]')
  const time = isoDuration(timeEl?.getAttribute('content') ?? '') ?? (clean(timeEl?.textContent) || undefined)
  const description = clean(doc.querySelector('[itemprop="description"]')?.textContent) || undefined
  return { title, image, servings: Number(/(\d+)/.exec(yieldText)?.[1]) || undefined, time, description, ingredients, steps }
}

/** «Творог, 350 г» (так пишет Еда.ру) → «Творог - 350 г», как на остальных сайтах. */
function normalizeIngredient(line: string) {
  if (/\s[-–—]\s/.test(line)) return line.replace(/\s[–—]\s/, ' - ')
  const m = /^(.+?),\s*((?:\d|½|¼|¾|по вкусу|щепотк|несколько|пучок|горсть|для ).*)$/i.exec(line)
  return m ? `${m[1]} - ${m[2]}` : line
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
      ingredients: (Array.isArray(r.recipeIngredient) ? r.recipeIngredient : []).map((t: unknown) => normalizeIngredient(clean(stripTags(String(t))))).filter(Boolean),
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
