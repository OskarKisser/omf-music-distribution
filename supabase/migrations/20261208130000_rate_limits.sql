-- Аудит 2026-12-08, пункт 3: ограничение частоты для публичных и шумных эндпоинтов
-- (client-error, analytics/event, кулдауны напоминаний). Upstash на проде не подключён,
-- поэтому счётчик живёт в Postgres: одна строка на ключ и окно, инкремент атомарный.

CREATE TABLE IF NOT EXISTS public.rate_limits (
  key text NOT NULL,
  window_start timestamptz NOT NULL,
  hits integer NOT NULL DEFAULT 0,
  PRIMARY KEY (key, window_start)
);

ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;
-- Политик нет: таблица доступна только service role (сервер).

CREATE INDEX IF NOT EXISTS rate_limits_window_start_idx ON public.rate_limits (window_start);

/**
 * Засчитать попытку и вернуть true, если она укладывается в лимит p_max за окно p_window_seconds.
 * Окно фиксированное (начало окна кратно длине), счётчик — атомарный upsert.
 */
CREATE OR REPLACE FUNCTION public.rate_limit_hit(p_key text, p_window_seconds integer, p_max integer)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_window timestamptz := to_timestamp(floor(extract(epoch FROM now()) / p_window_seconds) * p_window_seconds);
  v_hits integer;
BEGIN
  INSERT INTO public.rate_limits AS r (key, window_start, hits)
  VALUES (p_key, v_window, 1)
  ON CONFLICT (key, window_start) DO UPDATE SET hits = r.hits + 1
  RETURNING r.hits INTO v_hits;

  -- Старые окна этого ключа убираем по ходу, чтобы таблица не росла.
  DELETE FROM public.rate_limits WHERE key = p_key AND window_start < v_window - make_interval(secs => p_window_seconds);

  RETURN v_hits <= p_max;
END;
$$;

REVOKE ALL ON FUNCTION public.rate_limit_hit(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rate_limit_hit(text, integer, integer) TO service_role;
REVOKE ALL ON TABLE public.rate_limits FROM anon, authenticated;

/** Вернуть попытку в текущем окне: действие не выполнилось (например, бот не смог написать). */
CREATE OR REPLACE FUNCTION public.rate_limit_undo(p_key text, p_window_seconds integer)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.rate_limits
     SET hits = greatest(hits - 1, 0)
   WHERE key = p_key
     AND window_start = to_timestamp(floor(extract(epoch FROM now()) / p_window_seconds) * p_window_seconds);
$$;

REVOKE ALL ON FUNCTION public.rate_limit_undo(text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rate_limit_undo(text, integer) TO service_role;
