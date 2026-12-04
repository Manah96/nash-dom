-- «Наш дом»: хранилище фото рецептов и подсчёт занятого места.
-- Запускать в Supabase → SQL Editor целиком, один раз (повторный запуск ничего не сломает).
-- Секретов здесь нет.

-- 1. Хранилище для фото: файлы до 5 МБ, только картинки.
--    Публичное на чтение: фото открываются по ссылке без входа, но ссылки случайные
--    (папка = id рецепта) и нигде не публикуются. Записывать и удалять могут только свои.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('recipe-photos', 'recipe-photos', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "nash-dom recipe photos select" on storage.objects;
drop policy if exists "nash-dom recipe photos insert" on storage.objects;
drop policy if exists "nash-dom recipe photos update" on storage.objects;
drop policy if exists "nash-dom recipe photos delete" on storage.objects;

create policy "nash-dom recipe photos select" on storage.objects
  for select to authenticated using (bucket_id = 'recipe-photos' and public.is_allowed());
create policy "nash-dom recipe photos insert" on storage.objects
  for insert to authenticated with check (bucket_id = 'recipe-photos' and public.is_allowed());
create policy "nash-dom recipe photos update" on storage.objects
  for update to authenticated using (bucket_id = 'recipe-photos' and public.is_allowed())
  with check (bucket_id = 'recipe-photos' and public.is_allowed());
create policy "nash-dom recipe photos delete" on storage.objects
  for delete to authenticated using (bucket_id = 'recipe-photos' and public.is_allowed());

-- 2. Сколько места занято: размер базы, фото всего и по каждому рецепту (папке).
create or replace function public.storage_usage()
returns json
language plpgsql
security definer
set search_path = public, storage, pg_catalog
as $$
begin
  if not public.is_allowed() then
    raise exception 'Нет доступа';
  end if;
  return json_build_object(
    'db_bytes', pg_database_size(current_database()),
    'photo_bytes', coalesce((select sum((metadata->>'size')::bigint) from storage.objects where bucket_id = 'recipe-photos'), 0),
    'photo_count', (select count(*) from storage.objects where bucket_id = 'recipe-photos'),
    'by_recipe', coalesce((
      select json_object_agg(folder, bytes)
      from (
        select split_part(name, '/', 1) as folder, sum((metadata->>'size')::bigint) as bytes
        from storage.objects
        where bucket_id = 'recipe-photos'
        group by 1
      ) t
    ), '{}'::json)
  );
end;
$$;

revoke execute on function public.storage_usage() from public, anon;
grant execute on function public.storage_usage() to authenticated;
