-- Админские экраны (очередь, статистика, ожидают ссылку) фильтруют releases по status и сортируют по дате.
CREATE INDEX IF NOT EXISTS releases_status_created_at_idx
  ON public.releases (status, created_at DESC);

-- Дубли: эти столбцы уже покрыты уникальными ключами users_email_key / users_telegram_id_key,
-- а releases(user_uuid) — составным idx_releases_user_uuid_created_at_desc. Лишние индексы только замедляют запись.
DROP INDEX IF EXISTS public.users_email_idx;
DROP INDEX IF EXISTS public.users_telegram_id_idx;
DROP INDEX IF EXISTS public.releases_user_uuid_idx;
