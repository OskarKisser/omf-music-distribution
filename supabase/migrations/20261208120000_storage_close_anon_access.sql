-- Аудит 2026-12-08, пункт 2: Storage был открыт роли public (anon-ключ лежит в клиентском бандле).
-- Любой мог читать список, перезаписывать и удалять чужие обложки и WAV в artwork / audio / releases.
--
-- Клиент больше не пишет в эти бакеты сам: загрузку выдаёт сервер подписанной ссылкой
-- (POST /api/releases/{id}/storage-upload), удаление делает сервер (POST /api/releases/{id}/storage-cleanup),
-- скачивание для админки идёт через service role. Публичные ссылки на файлы публичных бакетов
-- (/storage/v1/object/public/...) работают без политик — карточки и обложки не пострадают.
--
-- ВАЖНО: применять ПОСЛЕ деплоя кода с подписанными загрузками, иначе старый клиент не сможет загрузить обложку.

DROP POLICY IF EXISTS storage_upload_public_buckets ON storage.objects;
DROP POLICY IF EXISTS storage_update_public_buckets ON storage.objects;
DROP POLICY IF EXISTS storage_delete_public_buckets ON storage.objects;
DROP POLICY IF EXISTS storage_select_public_buckets ON storage.objects;
