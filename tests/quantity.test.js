import { describe, expect, it } from 'vitest'
import { scaleQty, splitIngredient, sumQty } from '../src/quantity'

const plain = (s) => s.replace(/[\u00a0\u202f]/g, ' ')

describe('Разбор строк рецепта', () => {
  it.each([
    ['Мука - 200 г', 'Мука', '200 г'],
    ['100 г муки', 'Мука', '100 г'],
    ['2 яйца', 'Яйца', '2'],
    ['Мука 100 г', 'Мука', '100 г'],
    ['Соль по вкусу', 'Соль', 'по вкусу'],
    ['50 г сливочного масла', 'Сливочное масло', '50 г'],
    ['Сыр твёрдый (или пармезан) - 100 г', 'Сыр твёрдый', '100 г'],
    ['Филе курицы - 300 г', 'Филе курицы', '300 г'],
  ])('«%s»', (line, name, qty) => {
    expect(splitIngredient(line)).toMatchObject({ name, qty })
  })
})

describe('Количества', () => {
  it('пересчёт на порции', () => {
    expect(scaleQty('180 г (1 шт.)', 2)).toBe('360 г (2 шт.)')
    expect(scaleQty('1 1/2 стакана', 2)).toBe('3 стакана')
    expect(scaleQty('1 шт.', 0.5)).toBe('1/2 шт.')
    expect(scaleQty('по вкусу', 3)).toBe('по вкусу')
  })
  it('сложение', () => {
    expect(sumQty(['200 г', '0,3 кг', '2 шт.'])).toBe('500 г + 2 шт.')
    expect(sumQty(['700 г', '800 г'])).toBe('1,5 кг')
    expect(sumQty(['2', '3 шт.'])).toBe('5 шт.')
    expect(sumQty(['', null, 'по вкусу', 'по вкусу'])).toBe('по вкусу')
  })
  it('тысячи с пробелом тоже складываются', () => {
    expect(plain(scaleQty('500 мл', 2))).toBe('1 000 мл')
    expect(sumQty(['100 мл', scaleQty('500 мл', 2)])).toBe('1,1 л')
  })
})
