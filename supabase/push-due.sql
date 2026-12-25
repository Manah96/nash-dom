-- «Наш дом»: уведомления о сроках оплаты в «Тратах».
-- Запускать в Supabase → SQL Editor целиком, один раз, после push.sql (повторный запуск ничего не сломает).
-- Секретов здесь нет.

-- 1. Личные настройки: присылать ли и за сколько дней до срока.
alter table public.push_prefs add column if not exists notify_due boolean not null default true;
alter table public.push_prefs add column if not exists due_before int not null default 1 check (due_before between 0 and 7);

-- 2. Проверка сроков. О каждой неоплаченной позиции — одно уведомление; несколько позиций собираются вместе.
--    Если в месяце нет такого числа (31-е в ноябре), срок — последний день месяца.
create or replace function public.push_due()
returns void language plpgsql security definer set search_path = public as $$
declare
  msk   timestamp := now() at time zone 'Europe/Moscow';
  today date := msk::date;
  h     int := extract(hour from msk);
  r     record;
  e     record;
  items text[];
begin
  for r in
    select pp.user_id, coalesce(p.due_before, 1) as due_before
    from public.push_people pp left join public.push_prefs p on p.user_id = pp.user_id
    where pp.enabled and coalesce(p.notify_due, true) and h >= pp.notify_hour
  loop
    items := '{}';
    for e in
      with due as materialized (
        select id, data ->> 'name' as name, to_date((data ->> 'month') || '-01', 'YYYY-MM-DD') as first_day, (data ->> 'dueDay')::int as day
        from public.records
        where collection = 'expenses' and not deleted
          and data ->> 'month' in (to_char(today, 'YYYY-MM'), to_char(today + 7, 'YYYY-MM'))
          and data ->> 'dueDay' ~ '^([1-9]|[12][0-9]|3[01])$'
          and coalesce(data ->> 'done', 'false') <> 'true'
          and coalesce(data ->> 'excluded', 'false') <> 'true'
      ), dated as (
        select id, name, least(first_day + day - 1, (first_day + interval '1 month')::date - 1) as due_date from due
      )
      select * from dated where due_date - today between 0 and r.due_before order by due_date, name
    loop
      insert into public.push_log values (r.user_id, 'due', e.id || ' ' || e.due_date) on conflict do nothing;
      if found then
        items := items || format('%s — %s', e.name, case e.due_date - today
          when 0 then 'сегодня' when 1 then 'завтра' when 2 then 'послезавтра'
          else 'до ' || extract(day from e.due_date)::int || '-го' end);
      end if;
    end loop;

    if cardinality(items) > 0 then
      perform public.push_send(array[r.user_id], jsonb_build_object('title', 'Пора оплатить',
        'body', array_to_string(items[1:5], ', ') || case when cardinality(items) > 5 then format(' и ещё %s', cardinality(items) - 5) else '' end,
        'url', '?tab=money', 'tag', 'due'));
    end if;
  end loop;
end $$;

-- служебную функцию клиенту вызывать нельзя
revoke execute on function public.push_due() from public, anon, authenticated;

-- 3. Проверять каждые 10 минут (уведомления приходят не раньше часа, выбранного в настройках).
select cron.schedule('nash-dom-push-due', '*/10 * * * *', 'select public.push_due()');
