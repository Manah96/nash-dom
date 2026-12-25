import { beforeEach, expect, it } from 'vitest'
import { exportData, getCollection, getRecord, put, readBackup, remove, restoreRecords, update } from '../src/store'
import { C } from '../src/data'
import { MAX_TOTAL, surplus } from '../src/backups'
import { clean } from './helpers'

beforeEach(clean)

it('из копии возвращается удалённое, а более новые правки видны как отличия', () => {
  const a = put(C.lists, { name: 'Первый' }); const b = put(C.lists, { name: 'Второй' })
  const file = exportData()
  remove(a); update(b, { name: 'Второй, новый' })
  const cmp = readBackup(file)
  expect(cmp.deleted.map((r) => r.id)).toEqual([a])
  expect(cmp.changed.map((r) => r.id)).toEqual([b])
  restoreRecords(cmp.deleted)
  expect(getRecord(a).name).toBe('Первый')
  expect(getRecord(b).name).toBe('Второй, новый')
  expect(getCollection(C.lists)).toHaveLength(2)
})

it('чужой файл не принимается', () => {
  expect(() => readBackup('привет')).toThrow('не файл резервной копии')
  expect(() => readBackup('{"a":1}')).toThrow('не файл резервной копии')
})

it('копии в облаке не занимают больше отведённого, самая новая остаётся', () => {
  const list = (n, size) => Array.from({ length: n }, (_, i) => ({ name: String(i), size }))
  expect(surplus(list(7, 1000)).map((b) => b.name)).toEqual(['5', '6'])
  expect(surplus(list(3, MAX_TOTAL * 0.4)).map((b) => b.name)).toEqual(['2'])
  expect(surplus(list(1, MAX_TOTAL * 2))).toEqual([])
})
