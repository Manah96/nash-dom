// Количества продуктов: разбор строк рецепта, пересчёт на порции, сложение.

import { toNominative } from './nominative.js'

const FRACTIONS = { '¼': 1 / 4, '½': 1 / 2, '¾': 3 / 4, '⅓': 1 / 3, '⅔': 2 / 3 }
const FR = '[¼½¾⅓⅔]'
// «2», «1,5», «1/2», «1 1/2», «1½», «½»
const NUM = `(?:\\d+\\s+\\d+\\s*/\\s*\\d+|\\d+\\s*/\\s*\\d+|\\d+(?:[.,]\\d+)?\\s*${FR}|\\d+(?:[.,]\\d+)?|${FR})`
const RANGE = `${NUM}(?:\\s*[-–—]\\s*${NUM})?`
const UNIT = '(?:'
  + 'ст(?:олов(?:ая|ые|ых|ой))?\\.?\\s*л(?:ож(?:ка|ки|ек|ку))?|ч(?:айн(?:ая|ые|ых|ой))?\\.?\\s*л(?:ож(?:ка|ки|ек|ку))?'
  + '|дес(?:ертн(?:ая|ые|ых))?\\.?\\s*л(?:ож(?:ка|ки|ек))?|кг|килограмм(?:а|ов)?|мг|гр|грамм(?:а|ов)?|г|мл|миллилитр(?:а|ов)?|литр(?:а|ов)?|л'
  + '|шт|штук[аи]?|стак(?:ан(?:а|ов)?)?|щепот(?:ка|ки|ку|ок)|зуб(?:чик(?:а|ов)?|ч|ок|ка)?|пуч(?:ок|ка|ков)|бан(?:ка|ки|ку|ок)'
  + '|уп(?:ак(?:овка|овки|овку|овок)?)?|пач(?:ка|ки|ку|ек)|кус(?:ок|ка|ков|очек|очка|очков)|ломтик(?:а|ов)?|веточ(?:ка|ки|ку|ек)|горст(?:ь|и|ей)'
  + '|кап(?:ля|ли|ель)|головк(?:а|и|у)|головок|коч(?:ан|ана|анов)|стеб(?:ель|ля|лей)|пакет(?:ик)?(?:а|ов)?'
  + '|лист(?:а|ов|ик(?:а|ов)?)?'
  + '|g|kg|ml|l|tsp|tbsp|cups?|oz|lb)\\.?'
const END = '(?=$|[\\s,;(])'

const DASH = /^(.*?)\s+[-–—]\s+(.*)$/
const LEADING = new RegExp(`^(${RANGE}(?:\\s*${UNIT}${END})?)\\s+(.+)$`, 'i')
const TRAILING = new RegExp(`^(.+?)[\\s,]+(${RANGE}(?:\\s*${UNIT})?(?:\\s*\\([^)]*\\))?)$`, 'i')
const TO_TASTE = /^(.+?),?\s+(по вкусу|по желанию)$/i
const HAS_LETTER = /[a-zа-яё]/i

const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1)

/**
 * «Сыр твёрдый (или пармезан) - 100 г» → { name: 'Сыр твёрдый', full: 'Сыр твёрдый (или пармезан)', qty: '100 г' }.
 * Без тире тоже понимает: «100 г муки», «Мука 100 г», «2 яйца», «Соль по вкусу».
 */
export function splitIngredient(line) {
  const text = line.trim()
  let full = text
  let qty = ''
  let m = DASH.exec(text)
  if (m && HAS_LETTER.test(m[1])) [, full, qty] = m
  else if ((m = LEADING.exec(text)) && HAS_LETTER.test(m[2])) [, qty, full] = m
  else if ((m = TRAILING.exec(text) || TO_TASTE.exec(text)) && HAS_LETTER.test(m[1])) [, full, qty] = m
  full = toNominative(full.trim())
  const name = full.replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim() || full
  return { name: capital(name), full: capital(full), qty: qty.trim() }
}

const numFmt = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 })

function formatNum(n) {
  if (n >= 50) return numFmt.format(Math.round(n / 5) * 5)
  if (n >= 10) return numFmt.format(Math.round(n))
  if (n >= 1) return numFmt.format(Math.round(n * 10) / 10)
  // мелкие доли — понятнее дробью
  const fracs = [[0.25, '1/4'], [0.33, '1/3'], [0.5, '1/2'], [0.67, '2/3'], [0.75, '3/4']]
  const near = fracs.find(([v]) => Math.abs(n - v) < 0.04)
  return near ? near[1] : numFmt.format(Math.round(n * 10) / 10 || 0.1)
}

/** «1 1/2» → 1.5, «½» → 0.5, «1,5» → 1.5 */
function toNumber(s) {
  let total = 0
  const rest = s.replace(new RegExp(FR, 'g'), (f) => { total += FRACTIONS[f]; return ' ' })
    .replace(/(\d+)\s*\/\s*(\d+)/g, (_, a, b) => { total += Number(a) / Number(b); return ' ' }).trim()
  return total + (rest ? Number(rest.replace(',', '.')) : 0)
}

/** Умножить все числа в количестве: «180 г (1 шт.)» × 2 → «360 г (2 шт.)». */
export function scaleQty(qty, factor) {
  if (!qty || factor === 1) return qty
  return qty.replace(new RegExp(NUM, 'g'), (m) => {
    const n = toNumber(m)
    return Number.isFinite(n) ? formatNum(n * factor) : m
  })
}

// ---------- сложение ----------

const ONE = new RegExp(`^(${NUM})\\s*(${UNIT})?$`, 'i')
const sumFmt = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 })

/** Единица → [что складываем, множитель]. Остальные единицы складываются, только если написаны одинаково. */
function baseUnit(raw) {
  const u = (raw || '').toLowerCase().replace(/[.\s]/g, '')
  if (/^(г|гр|грамм(а|ов)?|g)$/.test(u)) return ['г', 1]
  if (/^(кг|килограмм(а|ов)?|kg)$/.test(u)) return ['г', 1000]
  if (/^(мл|миллилитр(а|ов)?|ml)$/.test(u)) return ['мл', 1]
  if (/^(л|литр(а|ов)?|l)$/.test(u)) return ['мл', 1000]
  if (/^(|шт|штук[аи]?)$/.test(u)) return ['шт.', 1]
  if (/^ст(олов..)?л/.test(u)) return ['ст. л.', 1]
  if (/^ч(айн..)?л/.test(u)) return ['ч. л.', 1]
  if (/^стак/.test(u)) return ['стак.', 1]
  for (const [start, short] of [['зуб', 'зуб.'], ['бан', 'бан.'], ['пуч', 'пуч.'], ['уп', 'уп.'], ['пач', 'пач.'], ['щепот', 'щепот.'], ['лист', 'лист.']]) {
    if (u.startsWith(start)) return [short, 1]
  }
  return [raw.trim(), 1]
}

/** Сложить количества: ['200 г', '0,3 кг', '2 шт.'] → «500 г + 2 шт.». Непонятное остаётся как написано. */
export function sumQty(list) {
  const sums = new Map()
  const texts = new Set()
  for (const q of list) {
    const text = (q || '').trim().replace(/(\d)[\u00a0\u202f](?=\d{3})/g, '$1') // «1 000 мл» → «1000 мл»
    if (!text) continue
    const m = ONE.exec(text)
    if (!m) { texts.add(text); continue }
    const [unit, k] = baseUnit(m[2])
    sums.set(unit, (sums.get(unit) || 0) + toNumber(m[1]) * k)
  }
  const parts = [...sums].map(([unit, n]) => {
    if (unit === 'г' && n >= 1000) return `${sumFmt.format(n / 1000)} кг`
    if (unit === 'мл' && n >= 1000) return `${sumFmt.format(n / 1000)} л`
    return `${sumFmt.format(n)} ${unit}`
  })
  return [...parts, ...texts].join(' + ')
}
