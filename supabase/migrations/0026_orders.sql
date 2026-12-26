-- Order management: custom orders taken in the showroom and made in the factory.
--
-- Like the HR tables, these are reached only by the server with the service key,
-- after it has checked the person's role. Signed-in users get no direct access:
-- what a person may see differs by column (money: admin only; the customer's
-- mobile and address: as ticked on the role), which row security cannot express.
-- Only adds new tables and a private photo folder. Safe to run twice.

CREATE TABLE IF NOT EXISTS public.order_departments (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT NOT NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  is_active   BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS order_departments_name_unique ON public.order_departments (lower(name));

INSERT INTO public.order_departments (name, sort_order)
SELECT v.name, v.sort_order
FROM (VALUES ('Woodwork', 1), ('Metal Sheet Work', 2), ('Metal Work', 3), ('Cushion Work', 4), ('Polish Work', 5)) AS v(name, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM public.order_departments);

CREATE TABLE IF NOT EXISTS public.orders (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_no               INTEGER NOT NULL UNIQUE CHECK (order_no > 0),
  order_date             DATE NOT NULL,
  customer_delivery_date DATE,
  factory_delivery_date  DATE,
  customer_id            UUID NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  -- as written on this order; the customer's own record is not changed by it
  customer_name          TEXT NOT NULL,
  customer_phone         TEXT,
  address                TEXT,
  city                   TEXT,
  state                  TEXT,
  department_id          UUID REFERENCES public.order_departments(id) ON DELETE SET NULL,
  stage                  TEXT NOT NULL DEFAULT 'Order Placed',
  taken_by               UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  assigned_to            UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  instructions           TEXT,
  -- paths in the private "order-photos" folder
  photos                 JSONB NOT NULL DEFAULT '[]',
  created_by             UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_orders_stage         ON public.orders (stage);
CREATE INDEX IF NOT EXISTS idx_orders_customer      ON public.orders (customer_id);
CREATE INDEX IF NOT EXISTS idx_orders_taken_by      ON public.orders (taken_by);
CREATE INDEX IF NOT EXISTS idx_orders_assigned_to   ON public.orders (assigned_to);
CREATE INDEX IF NOT EXISTS idx_orders_factory_date  ON public.orders (factory_delivery_date);
CREATE INDEX IF NOT EXISTS idx_orders_customer_date ON public.orders (customer_delivery_date);

DROP TRIGGER IF EXISTS trg_orders_updated_at ON public.orders;
CREATE TRIGGER trg_orders_updated_at BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.order_items (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id     UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  size         TEXT,
  description  TEXT,
  qty          INTEGER NOT NULL DEFAULT 1 CHECK (qty > 0),
  sort_order   INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON public.order_items (order_id);

-- Money, apart from the order itself so that it is never read by accident.
CREATE TABLE IF NOT EXISTS public.order_money (
  order_id    UUID PRIMARY KEY REFERENCES public.orders(id) ON DELETE CASCADE,
  -- {"<order_items.id>": rate}
  rates       JSONB NOT NULL DEFAULT '{}',
  total       NUMERIC NOT NULL DEFAULT 0 CHECK (total >= 0),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.order_payments (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id    UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  amount      NUMERIC NOT NULL CHECK (amount > 0),
  method      TEXT,
  paid_on     DATE NOT NULL,
  note        TEXT,
  created_by  UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_order_payments_order ON public.order_payments (order_id);

CREATE TABLE IF NOT EXISTS public.order_activities (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id    UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  type        TEXT NOT NULL CHECK (type IN ('created','note','stage','edit','assigned','photo','payment')),
  text        TEXT NOT NULL,
  -- payment entries: shown to admins only
  admin_only  BOOLEAN NOT NULL DEFAULT false,
  by          UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_order_activities_order ON public.order_activities (order_id, created_at);

CREATE TABLE IF NOT EXISTS public.order_notifications (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  order_id    UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,
  text        TEXT NOT NULL,
  read_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_order_notifications_user ON public.order_notifications (user_id, created_at DESC);

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['order_departments','orders','order_items','order_money','order_payments','order_activities','order_notifications']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END $$;

-- Sketches and photos of orders. Private: the server hands out links that expire.
INSERT INTO storage.buckets (id, name, public)
VALUES ('order-photos', 'order-photos', false)
ON CONFLICT (id) DO UPDATE SET public = false;

-- The factory is told about every order from the start; the admin can change it.
INSERT INTO public.business_settings (key, value)
SELECT 'orders', jsonb_build_object('alerts', jsonb_build_object('notifyRoles', COALESCE(jsonb_agg(id), '[]'::jsonb)))
FROM public.app_roles WHERE key IS NULL AND lower(name) = 'manufacturing'
ON CONFLICT (key) DO NOTHING;

NOTIFY pgrst, 'reload schema';
