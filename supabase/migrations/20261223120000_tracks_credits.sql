-- ФИО, бит и отрывок TikTok конкретного трека, если они отличаются от паспорта релиза.
-- null — трек сохранён до этой колонки; {} — артист видел поля, всё как в паспорте.
alter table public.tracks add column if not exists credits jsonb;
comment on column public.tracks.credits is
  'Отличия трека от релиза: author_full_name, music_author, license_type, tiktok_start_sec; null у старых треков';
