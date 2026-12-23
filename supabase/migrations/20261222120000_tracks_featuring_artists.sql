-- Гости конкретного трека. null — трек сохранён до этой колонки: есть только общий список в releases.collaborators.
alter table public.tracks add column if not exists featuring_artists text[];
comment on column public.tracks.featuring_artists is 'Гости этого трека; null у старых треков';
