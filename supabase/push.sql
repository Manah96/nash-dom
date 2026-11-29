-- Push-уведомления для «Наш дом».
-- Выполнять ПОСЛЕ schema.sql. Секреты (__...__) подставлены в локальной копии push.local.sql,
-- в репозиторий они не попадают. Скрипт можно запускать повторно.

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;

-- ---------- кто сделал изменение ----------

alter table public.records add column if not exists updated_by uuid;

create or replace function public.records_before_write()
returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.updated_at < old.updated_at then
    return null; -- пришла устаревшая версия, оставляем текущую
  end if;
  new.server_ts := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end $$;

-- ---------- таблицы ----------

-- Закрытые настройки отправки: ключи VAPID и секрет для серверной функции. Клиенту недоступны.
create table if not exists public.push_private (
  id            int primary key default 1 check (id = 1),
  vapid_public  text not null,
  vapid_private text not null,
  subject       text not null,
  hook_secret   text not null,
  function_url  text not null
);
alter table public.push_private enable row level security;

-- Подписки телефонов
create table if not exists public.push_subscriptions (
  endpoint   text primary key,
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;

-- Личные настройки уведомлений
create table if not exists public.push_prefs (
  user_id            uuid primary key default auth.uid() references auth.users on delete cascade,
  name               text not null default '',
  enabled            boolean not null default true,
  notify_added       boolean not null default true,
  notify_remind      boolean not null default true,
  notify_month_start boolean not null default true,
  month_start_day    int not null default 1 check (month_start_day between 1 and 31),
  notify_plan        boolean not null default true,
  plan_day           int not null default 5 check (plan_day between 1 and 31),
  notify_hour        int not null default 10 check (notify_hour between 0 and 23),
  updated_at         timestamptz not null default now()
);
alter table public.push_prefs enable row level security;

-- Очередь событий «добавили продукт» / «отметили Не забыть» (копится, пока человек добавляет подряд)
create table if not exists public.push_queue (
  id         bigserial primary key,
  kind       text not null,
  actor      uuid not null,
  text       text not null,
  created_at timestamptz not null default now()
);
alter table public.push_queue enable row level security;

-- Какие ежемесячные уведомления уже отправлены
create table if not exists public.push_log (
  user_id uuid not null,
  kind    text not null,
  period  text not null,
  primary key (user_id, kind, period)
);
alter table public.push_log enable row level security;

-- ---------- права ----------

drop policy if exists subs_own on public.push_subscriptions;
create policy subs_own on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid() and public.is_allowed())
  with check (user_id = auth.uid() and public.is_allowed());

drop policy if exists prefs_own on public.push_prefs;
create policy prefs_own on public.push_prefs for all to authenticated
  using (user_id = auth.uid() and public.is_allowed())
  with check (user_id = auth.uid() and public.is_allowed());

revoke all on public.push_private, public.push_queue, public.push_log from anon, authenticated;
revoke all on public.push_subscriptions, public.push_prefs from anon;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant select, insert, update on public.push_prefs to authenticated;
-- серверной функции: прочитать ключи и удалить устаревшие подписки
grant select on public.push_private to service_role;
grant select, delete on public.push_subscriptions to service_role;

-- ---------- отправка ----------

-- Отправить уведомление всем телефонам указанных людей (через серверную функцию push)
create or replace function public.push_send(p_users uuid[], p_payload jsonb)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare
  cfg  public.push_private;
  msgs jsonb;
begin
  select * into cfg from public.push_private where id = 1;
  if cfg is null or p_users is null or cardinality(p_users) = 0 then return; end if;
  select coalesce(jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)), '[]'::jsonb)
    into msgs from public.push_subscriptions s where s.user_id = any (p_users);
  if jsonb_array_length(msgs) = 0 then return; end if;
  perform net.http_post(
    url := cfg.function_url,
    body := jsonb_build_object('subscriptions', msgs, 'payload', p_payload),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', cfg.hook_secret),
    timeout_milliseconds := 15000
  );
end $$;

-- Имя человека для текста уведомления
create or replace function public.push_display_name(p_user uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(nullif(trim(p.name), ''), split_part(u.email, '@', 1))
  from auth.users u left join public.push_prefs p on p.user_id = u.id
  where u.id = p_user;
$$;

-- Разрешённые пользователи с их настройками
create or replace view public.push_people with (security_invoker = false) as
  select u.id as user_id,
         coalesce(p.enabled, true) as enabled,
         coalesce(p.notify_added, true) as notify_added,
         coalesce(p.notify_remind, true) as notify_remind,
         coalesce(p.notify_month_start, true) as notify_month_start,
         coalesce(p.month_start_day, 1) as month_start_day,
         coalesce(p.notify_plan, true) as notify_plan,
         coalesce(p.plan_day, 5) as plan_day,
         coalesce(p.notify_hour, 10) as notify_hour
  from auth.users u
  join public.allowed_emails a on lower(a.email) = lower(u.email)
  left join public.push_prefs p on p.user_id = u.id;
revoke all on public.push_people from anon, authenticated;

-- ---------- события из списка покупок ----------

create or replace function public.records_after_write()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.collection <> 'listItems' or new.deleted or new.updated_by is null then return null; end if;

  if tg_op = 'INSERT' then
    insert into public.push_queue (kind, actor, text) values ('added', new.updated_by, coalesce(new.data ->> 'name', ''));
  end if;

  if coalesce((new.data ->> 'remind')::boolean, false)
     and not coalesce((new.data ->> 'done')::boolean, false)
     and (tg_op = 'INSERT' or not coalesce((old.data ->> 'remind')::boolean, false)) then
    insert into public.push_queue (kind, actor, text) values ('remind', new.updated_by, coalesce(new.data ->> 'name', ''));
  end if;
  return null;
end $$;

drop trigger if exists records_after_write on public.records;
create trigger records_after_write
  after insert or update on public.records
  for each row execute function public.records_after_write();

-- Раз в минуту: отправить накопившееся. Ждём 40 секунд тишины, чтобы собрать добавления подряд в одно уведомление.
create or replace function public.push_process_queue()
returns void language plpgsql security definer set search_path = public as $$
declare
  r          record;
  who        text;
  n          int;
  list_text  text;
  recipients uuid[];
begin
  for r in
    select kind, actor, array_agg(text order by id) as texts, max(id) as max_id, max(created_at) as last_at
    from public.push_queue group by kind, actor
  loop
    if r.last_at > now() - interval '40 seconds' then continue; end if;

    who := public.push_display_name(r.actor);
    n := cardinality(r.texts);
    list_text := array_to_string(r.texts[1:6], ', ') || case when n > 6 then format(' и ещё %s', n - 6) else '' end;

    select array_agg(user_id) into recipients from public.push_people
      where user_id <> r.actor and enabled
        and case r.kind when 'added' then notify_added else notify_remind end;

    if recipients is not null then
      perform public.push_send(recipients, case r.kind
        when 'added' then jsonb_build_object('title', 'Покупки', 'body', format('%s: в списке новое — %s', who, list_text), 'url', '?tab=shop', 'tag', 'added')
        else jsonb_build_object('title', 'Не забыть', 'body', format('%s просит не забыть: %s', who, list_text), 'url', '?tab=shop', 'tag', 'remind')
      end);
    end if;

    delete from public.push_queue where kind = r.kind and actor = r.actor and id <= r.max_id;
  end loop;
end $$;

-- ---------- ежемесячные уведомления о тратах ----------

create or replace function public.push_monthly()
returns void language plpgsql security definer set search_path = public as $$
declare
  msk      timestamp := now() at time zone 'Europe/Moscow';
  d        int := extract(day from msk);
  h        int := extract(hour from msk);
  last_day int := extract(day from (date_trunc('month', msk) + interval '1 month' - interval '1 day'));
  v_period text := to_char(msk, 'YYYY-MM');
  r        record;
begin
  for r in select * from public.push_people where enabled loop
    if r.notify_month_start and d = least(r.month_start_day, last_day) and h >= r.notify_hour then
      insert into public.push_log values (r.user_id, 'month_start', v_period) on conflict do nothing;
      if found then
        perform public.push_send(array[r.user_id], jsonb_build_object('title', 'Траты',
          'body', 'Наступил новый месяц, скоро распределять финансы', 'url', '?tab=money', 'tag', 'month_start'));
      end if;
    end if;

    if r.notify_plan and d = least(r.plan_day, last_day) and h >= r.notify_hour then
      insert into public.push_log values (r.user_id, 'plan', v_period) on conflict do nothing;
      if found then
        perform public.push_send(array[r.user_id], jsonb_build_object('title', 'Траты',
          'body', 'Пора планировать финансы на месяц', 'url', '?tab=money', 'tag', 'plan'));
      end if;
    end if;
  end loop;
end $$;

-- служебные функции клиенту вызывать нельзя
revoke execute on function public.push_send(uuid[], jsonb), public.push_display_name(uuid),
  public.push_process_queue(), public.push_monthly() from public, anon, authenticated;

-- ---------- расписание ----------

select cron.schedule('nash-dom-push-queue', '* * * * *', 'select public.push_process_queue()');
select cron.schedule('nash-dom-push-monthly', '*/10 * * * *', 'select public.push_monthly()');

-- ---------- ключи ----------

insert into public.push_private (id, vapid_public, vapid_private, subject, hook_secret, function_url)
values (1, '__VAPID_PUBLIC__', '__VAPID_PRIVATE__', 'https://manah96.github.io/nash-dom/', '__HOOK_SECRET__', '__FUNCTION_URL__')
on conflict (id) do update set
  vapid_public = excluded.vapid_public, vapid_private = excluded.vapid_private, subject = excluded.subject,
  hook_secret = excluded.hook_secret, function_url = excluded.function_url;
