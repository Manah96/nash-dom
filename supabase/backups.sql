-- «Наш дом»: закрытое хранилище для еженедельных копий данных.
-- Запускать в Supabase → SQL Editor целиком, один раз (повторный запуск ничего не сломает).
-- Секретов здесь нет.

-- Хранилище закрытое: по ссылке копию не открыть. Один файл — не больше 5 МБ.
-- Старые копии приложение удаляет само (см. src/backups.js).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('backups', 'backups', false, 5242880, array['application/gzip', 'application/json'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "nash-dom backups select" on storage.objects;
drop policy if exists "nash-dom backups insert" on storage.objects;
drop policy if exists "nash-dom backups delete" on storage.objects;

-- Только свои. Изменить уже сохранённую копию нельзя никому: правила на изменение нет.
create policy "nash-dom backups select" on storage.objects
  for select to authenticated using (bucket_id = 'backups' and public.is_allowed());
create policy "nash-dom backups insert" on storage.objects
  for insert to authenticated with check (bucket_id = 'backups' and public.is_allowed());
create policy "nash-dom backups delete" on storage.objects
  for delete to authenticated using (bucket_id = 'backups' and public.is_allowed());
