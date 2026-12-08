-- Бакеты файлов релиза принимают только свои типы (раньше — любые).
-- Размер треков не ограничиваем здесь: он задаётся глобальным лимитом проекта и NEXT_PUBLIC_MAX_WAV_MB.
-- Тип проверяется по заявленному Content-Type; содержимое WAV проверяет сервер при отправке релиза.
UPDATE storage.buckets
   SET allowed_mime_types = ARRAY['image/jpeg', 'image/png'],
       file_size_limit = 35 * 1024 * 1024
 WHERE id = 'artwork';

UPDATE storage.buckets
   SET allowed_mime_types = ARRAY['audio/wav', 'audio/x-wav', 'audio/wave', 'audio/vnd.wave']
 WHERE id IN ('releases', 'audio');
