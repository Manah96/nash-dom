// Настройки облачной базы Supabase.
// Пока поля пустые, приложение работает только локально (данные хранятся на этом устройстве).
// Значения берутся в Supabase: кнопка Connect (или Project Settings → API Keys):
// Project URL и публичный ключ (anon / publishable).
// anon-ключ публичный по замыслу Supabase: доступ к данным защищён правилами в supabase/schema.sql.
export const SUPABASE_URL = 'https://dbjlvqkjbysxwvtduyom.supabase.co'
export const SUPABASE_ANON_KEY = 'sb_publishable_QUmwp2d1cK8sWdynw4qVwQ_qDE7hJug'

// Публичный ключ для push-уведомлений (VAPID). Закрытая часть хранится только в базе Supabase.
export const VAPID_PUBLIC_KEY = 'BJOoxodyhgkSVupDvSmvl4qX1n5wHGTjn5soiVfep_w6RYa2ms9MIwUB-Lc0Z6UaNQ9QVrh99U4wqmvJU-O5D4A'

// Имя (последняя часть адреса) серверной функции, которая загружает рецепты по ссылке:
// https://<проект>.supabase.co/functions/v1/<имя>. Код функции — supabase/functions/recipe/index.ts.
export const RECIPE_FUNCTION = 'recipe'
