-- Платная услуга «Промо-сторис»: клиент заказывает вертикальные ролики к треку,
-- владелец лейбла делает их у себя скриптом и загружает готовые файлы.
-- Все таблицы только для сервера (service role): RLS включён, политик для anon/authenticated нет.

-- Заказ. id — номер «Заказ промо #N», поэтому bigserial, а не uuid.
CREATE TABLE IF NOT EXISTS public.promo_orders (
  id bigserial PRIMARY KEY,
  -- Владелец: Mini App (telegram_id) и/или веб-аккаунт (user_uuid = public.users.id).
  telegram_id bigint,
  telegram_username text,
  user_uuid uuid,
  -- draft: форма ещё заполняется (файлы уже могут быть загружены).
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'awaiting_payment', 'in_progress', 'ready', 'cancelled')),
  style text CHECK (style IN ('story', 'card')),
  mood text CHECK (mood IN ('energetic', 'lyrical')),
  -- Тексты храним ровно как ввёл клиент: регистр, диакритика, кириллица.
  artist text CHECK (char_length(artist) <= 60),
  title text CHECK (char_length(title) <= 80),
  tag_kind text CHECK (tag_kind IN ('out_now', 'date', 'none')),
  tag_date text CHECK (tag_date ~ '^[0-3][0-9]\.[0-1][0-9]$'),
  -- true: сначала название, ник под ним.
  artist_below boolean,
  comment text NOT NULL DEFAULT '' CHECK (char_length(comment) <= 300),
  -- Обложка и трек — оригиналы, без пережатия. *_url — адрес в Vercel Blob (со случайным суффиксом).
  cover_url text,
  cover_filename text,
  cover_mime text,
  cover_bytes bigint,
  cover_width int,
  cover_height int,
  track_url text,
  track_filename text,
  track_mime text,
  track_bytes bigint,
  track_duration_sec numeric(8, 2),
  -- Снимок цены на момент «Оформить».
  price_rub int,
  price_mode text CHECK (price_mode IN ('per_video', 'per_order')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz,
  paid_at timestamptz,
  ready_at timestamptz,
  cancelled_at timestamptz,
  -- Файлы заказа удалены из хранилища (через 30 дней после «Готов»).
  files_purged_at timestamptz,
  CHECK (telegram_id IS NOT NULL OR user_uuid IS NOT NULL),
  CHECK (tag_kind IS DISTINCT FROM 'date' OR tag_date IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS promo_orders_telegram_idx ON public.promo_orders (telegram_id, created_at DESC);
CREATE INDEX IF NOT EXISTS promo_orders_user_uuid_idx ON public.promo_orders (user_uuid, created_at DESC);
CREATE INDEX IF NOT EXISTS promo_orders_status_idx ON public.promo_orders (status, created_at DESC);

-- Отрезки трека, 1–3 на заказ. Секунды целые: в форме формат м:сс.
CREATE TABLE IF NOT EXISTS public.promo_snippets (
  order_id bigint NOT NULL REFERENCES public.promo_orders (id) ON DELETE CASCADE,
  idx smallint NOT NULL CHECK (idx BETWEEN 0 AND 2),
  start_sec int NOT NULL CHECK (start_sec >= 0),
  end_sec int NOT NULL,
  PRIMARY KEY (order_id, idx),
  CHECK (end_sec - start_sec BETWEEN 10 AND 30)
);

-- Готовые ролики: по одному на отрезок, полная и лёгкая версии.
CREATE TABLE IF NOT EXISTS public.promo_results (
  order_id bigint NOT NULL REFERENCES public.promo_orders (id) ON DELETE CASCADE,
  snippet_idx smallint NOT NULL CHECK (snippet_idx BETWEEN 0 AND 2),
  variant text NOT NULL CHECK (variant IN ('full', 'light')),
  url text NOT NULL,
  bytes bigint NOT NULL,
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  -- Лёгкую версию бот отправил клиенту в личку.
  sent_at timestamptz,
  PRIMARY KEY (order_id, snippet_idx, variant)
);

-- Галерея примеров. style/mood — чтобы показать пример у кнопок стиля и настроения.
CREATE TABLE IF NOT EXISTS public.promo_examples (
  id bigserial PRIMARY KEY,
  video_url text NOT NULL,
  poster_url text,
  style text NOT NULL CHECK (style IN ('story', 'card')),
  mood text NOT NULL CHECK (mood IN ('energetic', 'lyrical')),
  sort int NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Настройки услуги, одна строка (id = 1).
CREATE TABLE IF NOT EXISTS public.promo_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  is_enabled boolean NOT NULL DEFAULT false,
  price_rub int NOT NULL DEFAULT 0 CHECK (price_rub >= 0),
  price_mode text NOT NULL DEFAULT 'per_video' CHECK (price_mode IN ('per_video', 'per_order')),
  -- Кому писать об оплате: username без @.
  manager_username text CHECK (manager_username ~ '^[A-Za-z0-9_]{5,32}$'),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.promo_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.promo_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promo_snippets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promo_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promo_examples ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promo_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.promo_orders, public.promo_snippets, public.promo_results,
  public.promo_examples, public.promo_settings FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.promo_orders_id_seq, public.promo_examples_id_seq FROM anon, authenticated;

-- Отрезки меняются только у черновика. Блокировка строки заказа (FOR SHARE) встаёт в очередь
-- за оформлением (FOR UPDATE), так что отрезки не изменятся между подсчётом цены и сменой статуса.
CREATE OR REPLACE FUNCTION public.promo_snippets_draft_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_status text;
BEGIN
  SELECT status INTO v_status
  FROM public.promo_orders
  WHERE id = COALESCE(NEW.order_id, OLD.order_id)
  FOR SHARE;
  -- Каскадное удаление вместе с заказом: строки заказа уже нет.
  IF v_status IS NULL AND TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  IF v_status IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'promo order % is not a draft', COALESCE(NEW.order_id, OLD.order_id)
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS promo_snippets_draft_only ON public.promo_snippets;
CREATE TRIGGER promo_snippets_draft_only
  BEFORE INSERT OR UPDATE OR DELETE ON public.promo_snippets
  FOR EACH ROW EXECUTE FUNCTION public.promo_snippets_draft_only();

-- «Оформить» одной транзакцией: блокирует заказ, считает цену по отрезкам в базе и меняет статус.
-- Возвращает NULL, если заказ уже не черновик или число отрезков вне 1–3.
CREATE OR REPLACE FUNCTION public.promo_submit_order(p_order_id bigint, p_price_rub int, p_price_mode text)
RETURNS SETOF public.promo_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_status text;
  v_count int;
BEGIN
  SELECT status INTO v_status FROM public.promo_orders WHERE id = p_order_id FOR UPDATE;
  IF v_status IS DISTINCT FROM 'draft' THEN
    RETURN;
  END IF;
  SELECT count(*) INTO v_count FROM public.promo_snippets WHERE order_id = p_order_id;
  IF v_count < 1 OR v_count > 3 THEN
    RETURN;
  END IF;
  RETURN QUERY
  UPDATE public.promo_orders
  SET status = 'awaiting_payment',
      submitted_at = now(),
      updated_at = now(),
      price_mode = p_price_mode,
      price_rub = CASE WHEN p_price_mode = 'per_video' THEN p_price_rub * v_count ELSE p_price_rub END
  WHERE id = p_order_id
  RETURNING *;
END;
$$;

REVOKE ALL ON FUNCTION public.promo_submit_order(bigint, int, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.promo_snippets_draft_only() FROM PUBLIC, anon, authenticated;
