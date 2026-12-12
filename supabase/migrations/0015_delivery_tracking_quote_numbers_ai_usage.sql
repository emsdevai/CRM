-- =============================================================================
-- Migration 0015: delivery tracking, quotation numbers, AI assistant usage
-- Run this once in Supabase Dashboard → SQL Editor. It is safe to re-run.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Delivery tracking on invoices
-- ---------------------------------------------------------------------------
ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS expected_delivery_date DATE,
  ADD COLUMN IF NOT EXISTS delivery_status        TEXT NOT NULL DEFAULT 'Pending',
  ADD COLUMN IF NOT EXISTS delivered_at           TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS delivery_notes         TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'invoices_delivery_status_check'
  ) THEN
    ALTER TABLE public.invoices
      ADD CONSTRAINT invoices_delivery_status_check
      CHECK (delivery_status IN (
        'Pending', 'In Production', 'Ready to Dispatch', 'Out for Delivery', 'Delivered'
      ));
  END IF;
END $$;

-- The deliveries page and notifications only read undelivered orders by date.
CREATE INDEX IF NOT EXISTS idx_invoices_open_deliveries
  ON public.invoices (expected_delivery_date)
  WHERE delivery_status <> 'Delivered';

-- Working-day helper: Sundays are not counted (the showroom works Mon–Sat).
CREATE OR REPLACE FUNCTION public.add_working_days(p_start DATE, p_days INTEGER)
RETURNS DATE LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  v_date  DATE    := p_start;
  v_added INTEGER := 0;
BEGIN
  IF p_days IS NULL OR p_days <= 0 THEN
    RETURN p_start;
  END IF;
  WHILE v_added < p_days LOOP
    v_date := v_date + 1;
    IF EXTRACT(DOW FROM v_date) <> 0 THEN
      v_added := v_added + 1;
    END IF;
  END LOOP;
  RETURN v_date;
END;
$$;

-- Every new invoice gets an expected delivery date automatically:
-- invoice date + "default_delivery_days" working days (Admin → Settings, default 15).
CREATE OR REPLACE FUNCTION public.set_invoice_expected_delivery()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_days INTEGER;
BEGIN
  IF NEW.expected_delivery_date IS NOT NULL THEN
    RETURN NEW;
  END IF;

  BEGIN
    SELECT NULLIF(value->>'default_delivery_days', '')::INTEGER
      INTO v_days
      FROM public.business_settings
     WHERE key = 'company';
  EXCEPTION WHEN OTHERS THEN
    v_days := NULL;  -- a badly typed setting must never block invoicing
  END;

  NEW.expected_delivery_date := public.add_working_days(
    (COALESCE(NEW.invoice_date, now()) AT TIME ZONE 'Asia/Kolkata')::DATE,
    COALESCE(v_days, 15)
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_invoices_expected_delivery ON public.invoices;
CREATE TRIGGER trg_invoices_expected_delivery
  BEFORE INSERT ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.set_invoice_expected_delivery();

-- Backfill invoices that existed before delivery tracking.
--   • fully paid  → assumed already delivered (balance is collected before delivery)
--   • anything else → due 15 working days after the invoice date
-- Both are editable afterwards from the invoice or the Deliveries page.
UPDATE public.invoices
   SET delivery_status = 'Delivered',
       delivered_at    = COALESCE(delivered_at, invoice_date, created_at)
 WHERE payment_status = 'Paid'
   AND delivery_status = 'Pending'
   AND expected_delivery_date IS NULL;

UPDATE public.invoices
   SET expected_delivery_date = public.add_working_days(
         (COALESCE(invoice_date, created_at) AT TIME ZONE 'Asia/Kolkata')::DATE, 15)
 WHERE expected_delivery_date IS NULL;

-- ---------------------------------------------------------------------------
-- 2. Quotation numbers in the company format: <serial>/<financial year>, e.g. 57/26-27
--    The serial restarts every financial year (April–March, India time).
-- ---------------------------------------------------------------------------
ALTER TABLE public.quotations
  ADD COLUMN IF NOT EXISTS quote_no  TEXT,
  ADD COLUMN IF NOT EXISTS quote_fy  TEXT,
  ADD COLUMN IF NOT EXISTS quote_seq INTEGER;

CREATE OR REPLACE FUNCTION public.financial_year_label(p_ts TIMESTAMPTZ)
RETURNS TEXT LANGUAGE sql STABLE AS $$
  SELECT lpad((y % 100)::TEXT, 2, '0') || '-' || lpad(((y + 1) % 100)::TEXT, 2, '0')
    FROM (
      SELECT CASE
               WHEN EXTRACT(MONTH FROM (p_ts AT TIME ZONE 'Asia/Kolkata')) >= 4
                 THEN EXTRACT(YEAR FROM (p_ts AT TIME ZONE 'Asia/Kolkata'))::INTEGER
               ELSE EXTRACT(YEAR FROM (p_ts AT TIME ZONE 'Asia/Kolkata'))::INTEGER - 1
             END AS y
    ) fy;
$$;

-- Backfill existing quotations in creation order, per financial year.
WITH numbered AS (
  SELECT id,
         public.financial_year_label(created_at) AS fy,
         ROW_NUMBER() OVER (
           PARTITION BY public.financial_year_label(created_at)
           ORDER BY created_at, id
         ) AS seq
    FROM public.quotations
   WHERE quote_no IS NULL
)
UPDATE public.quotations q
   SET quote_fy  = n.fy,
       quote_seq = n.seq,
       quote_no  = n.seq || '/' || n.fy
  FROM numbered n
 WHERE q.id = n.id;

CREATE UNIQUE INDEX IF NOT EXISTS idx_quotations_quote_fy_seq
  ON public.quotations (quote_fy, quote_seq);

-- SECURITY DEFINER: a salesperson only sees their own quotations under RLS,
-- so the next serial has to be computed with table-owner visibility.
CREATE OR REPLACE FUNCTION public.assign_quote_no()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_fy  TEXT;
  v_seq INTEGER;
BEGIN
  IF NEW.quote_no IS NOT NULL THEN
    RETURN NEW;
  END IF;

  v_fy := public.financial_year_label(COALESCE(NEW.created_at, now()));

  -- Serialise concurrent inserts for the same financial year.
  PERFORM pg_advisory_xact_lock(hashtext('quotation_no_' || v_fy));

  SELECT COALESCE(MAX(quote_seq), 0) + 1
    INTO v_seq
    FROM public.quotations
   WHERE quote_fy = v_fy;

  NEW.quote_fy  := v_fy;
  NEW.quote_seq := v_seq;
  NEW.quote_no  := v_seq || '/' || v_fy;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_quotations_quote_no ON public.quotations;
CREATE TRIGGER trg_quotations_quote_no
  BEFORE INSERT ON public.quotations
  FOR EACH ROW EXECUTE FUNCTION public.assign_quote_no();

-- ---------------------------------------------------------------------------
-- 3. AI assistant: per-user daily message counter (cost guard)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_chat_usage (
  user_id       UUID    NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  usage_date    DATE    NOT NULL,
  message_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, usage_date)
);

ALTER TABLE public.ai_chat_usage ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ai_chat_usage_select" ON public.ai_chat_usage;
CREATE POLICY "ai_chat_usage_select" ON public.ai_chat_usage
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.get_user_role() = 'admin');

-- No INSERT/UPDATE policies on purpose: rows change only through this function,
-- so a user cannot reset their own counter.
CREATE OR REPLACE FUNCTION public.increment_ai_chat_usage()
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_count INTEGER;
  v_today DATE := (now() AT TIME ZONE 'Asia/Kolkata')::DATE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  INSERT INTO public.ai_chat_usage (user_id, usage_date, message_count)
  VALUES (auth.uid(), v_today, 1)
  ON CONFLICT (user_id, usage_date)
  DO UPDATE SET message_count = public.ai_chat_usage.message_count + 1
  RETURNING message_count INTO v_count;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.increment_ai_chat_usage() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.increment_ai_chat_usage() TO authenticated;
