-- Схема базы для приложения «Наш дом».
-- Выполнить один раз: Supabase → SQL Editor → New query → вставить весь файл → Run.
-- В самом конце впишите свои два email-адреса.

-- Кому разрешён доступ к данным
create table if not exists public.allowed_emails (
  email text primary key
);
alter table public.allowed_emails enable row level security;
-- (политик нет: клиент не может ни читать, ни менять этот список, только вы через SQL Editor)

-- Все данные приложения
create table if not exists public.records (
  id          text primary key,
  collection  text not null,
  data        jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null,           -- время правки на устройстве (кто позже, тот и прав)
  deleted     boolean not null default false,
  server_ts   timestamptz not null default now() -- время записи на сервере (для догрузки изменений)
);
create index if not exists records_server_ts_idx on public.records (server_ts);

-- Проставляем время сервера и не даём старой правке затереть более новую
create or replace function public.records_before_write()
returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.updated_at < old.updated_at then
    return null; -- пришла устаревшая версия, оставляем текущую
  end if;
  new.server_ts := now();
  return new;
end $$;

drop trigger if exists records_before_write on public.records;
create trigger records_before_write
  before insert or update on public.records
  for each row execute function public.records_before_write();

-- Проверка: email вошедшего пользователя есть в списке разрешённых
create or replace function public.is_allowed()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.allowed_emails
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

alter table public.records enable row level security;

drop policy if exists records_select on public.records;
drop policy if exists records_insert on public.records;
drop policy if exists records_update on public.records;

create policy records_select on public.records
  for select to authenticated using (public.is_allowed());
create policy records_insert on public.records
  for insert to authenticated with check (public.is_allowed());
create policy records_update on public.records
  for update to authenticated using (public.is_allowed()) with check (public.is_allowed());
-- удаления строк нет: приложение помечает записи deleted = true

-- Явные права для Data API (нужны, если при создании проекта не включено
-- «Grant API access to new tables automatically»). Анонимным пользователям — ничего.
revoke all on public.records from anon;
revoke all on public.allowed_emails from anon, authenticated;
grant usage on schema public to authenticated;
grant select, insert, update on public.records to authenticated;
revoke execute on function public.is_allowed() from public, anon;
grant execute on function public.is_allowed() to authenticated;

-- Мгновенные обновления на втором телефоне
do $$
begin
  alter publication supabase_realtime add table public.records;
exception when duplicate_object then null;
end $$;

-- ▼▼▼ ВПИШИТЕ СВОИ EMAIL ▼▼▼
insert into public.allowed_emails (email) values
  ('ваш-email@example.com'),
  ('email-супруги@example.com')
on conflict do nothing;
