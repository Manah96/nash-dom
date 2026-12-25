// @vitest-environment node
// Напоминания о сроках: supabase/push-due.sql на настоящем Postgres внутри проверки (не на вашей базе).
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { beforeAll, expect, it } from 'vitest'

const A = '00000000-0000-0000-0000-00000000000a' // напоминать за день (как по умолчанию)
const B = '00000000-0000-0000-0000-00000000000b' // за неделю
let db
let today
const day = (n) => { const d = new Date(`${today}T00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
let n = 0
const add = (plus, name, extra = {}, deleted = false) => {
  const d = day(plus)
  return db.query('insert into records values ($1, $2, $3, $4)', [`e${n++}`, 'expenses', JSON.stringify({ month: d.slice(0, 7), name, dueDay: Number(d.slice(8)), ...extra }), deleted])
}
const sent = async () => (await db.query('select u[1] as user, p from sent')).rows

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`create role anon; create role authenticated; create schema cron;
    create function cron.schedule(a text, b text, c text) returns int language sql as 'select 1';
    create table sent (u uuid[], p jsonb);
    create table records (id text primary key, collection text, data jsonb, deleted boolean);
    create table push_prefs (user_id uuid primary key, notify_hour int default 0);
    create table push_log (user_id uuid, kind text, period text, primary key (user_id, kind, period));
    create view push_people as select v.u::uuid as user_id, true as enabled, 0 as notify_hour from (values ('${A}'), ('${B}')) v(u);
    create function push_send(a uuid[], b jsonb) returns void language sql as 'insert into sent values (a, b)';
    insert into push_prefs values ('${B}', 0);`)
  const sql = readFileSync('supabase/push-due.sql', 'utf8')
  await db.exec(sql)
  await db.exec(sql) // повторный запуск не должен ничего ломать
  await db.exec(`update push_prefs set due_before = 7 where user_id = '${B}'`)
  today = (await db.query(`select (now() at time zone 'Europe/Moscow')::date::text as d`)).rows[0].d
}, 60_000)

it('напоминает один раз, каждому за его срок, лишнее пропускает', async () => {
  await add(0, 'Сегодня'); await add(1, 'Завтра'); await add(5, 'Через пять'); await add(-1, 'Вчера')
  await add(1, 'Оплачено', { done: true }); await add(1, 'Исключено', { excluded: true }); await add(1, 'Удалено', {}, true)
  await add(1, 'Без срока', { dueDay: null }); await add(1, 'Мусор', { dueDay: 'abc' })
  await db.exec('select push_due()')
  await db.exec('select push_due()')
  const rows = await sent()
  expect(rows).toHaveLength(2)
  expect(rows.find((r) => r.user === A).p.body).toBe('Сегодня — сегодня, Завтра — завтра')
  expect(rows.find((r) => r.user === B).p.body).toMatch(/^Сегодня — сегодня, Завтра — завтра, Через пять — до \d+-го$/)
}, 30_000)
