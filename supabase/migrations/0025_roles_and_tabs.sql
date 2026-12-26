-- Roles made by the admin ("Office Guard"), with the tabs each role sees.
--
-- profiles.role stays admin / manager / salesperson: it decides WHOSE records a
-- person sees, and every existing rule keeps using it. app_roles adds WHICH TABS.
-- The restrictive policies below apply the same ticks in the database, so a
-- hidden tab cannot be read by calling the API directly either.
--
-- Nobody loses anything when this is run: the built-in roles start with exactly
-- the tabs they have today. Safe to run twice; a second run keeps the admin's changes.

CREATE TABLE IF NOT EXISTS public.app_roles (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- set only for the two built-in roles, which cannot be deleted
  key                TEXT UNIQUE CHECK (key IN ('manager','salesperson')),
  name               TEXT NOT NULL,
  base_role          TEXT NOT NULL DEFAULT 'salesperson' CHECK (base_role IN ('manager','salesperson')),
  tabs               TEXT[] NOT NULL DEFAULT '{}',
  max_discount_pct   NUMERIC CHECK (max_discount_pct BETWEEN 0 AND 100),
  approval_above_pct NUMERIC CHECK (approval_above_pct BETWEEN 0 AND 100),
  orders_scope       TEXT NOT NULL DEFAULT 'own' CHECK (orders_scope IN ('all','own')),
  orders_create      BOOLEAN NOT NULL DEFAULT false,
  orders_customer    BOOLEAN NOT NULL DEFAULT false,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS app_roles_name_unique ON public.app_roles (lower(name));

INSERT INTO public.app_roles (key, name, base_role, tabs, orders_scope, orders_create, orders_customer) VALUES
  ('manager', 'Manager', 'manager',
   ARRAY['dashboard','leads','customers','orders','quotations','invoices','deliveries','inventory','catalog','scan','analytics','hr'],
   'all', true, true),
  ('salesperson', 'Salesperson', 'salesperson',
   ARRAY['dashboard','leads','customers','orders','quotations','invoices','deliveries','inventory','catalog','scan','hr'],
   'own', true, true)
ON CONFLICT (key) DO NOTHING;

-- Starting roles from the client's list, only while no custom role exists.
INSERT INTO public.app_roles (name, base_role, tabs, max_discount_pct, approval_above_pct, orders_scope, orders_create, orders_customer)
SELECT v.name, 'salesperson', v.tabs, 0, 0, v.scope, false, false
FROM (VALUES
  ('Manufacturing', ARRAY['orders','hr'], 'all'),
  ('Office Boy',    ARRAY['hr'],          'own'),
  ('Office Guard',  ARRAY['hr'],          'own')
) AS v(name, tabs, scope)
WHERE NOT EXISTS (SELECT 1 FROM public.app_roles WHERE key IS NULL);

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS custom_role_id UUID REFERENCES public.app_roles(id) ON DELETE RESTRICT;

-- Everyone signed in may read the roles; only the server (service key) writes them.
ALTER TABLE public.app_roles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_roles FROM anon, authenticated;
GRANT SELECT ON public.app_roles TO authenticated;
GRANT ALL ON public.app_roles TO service_role;
DROP POLICY IF EXISTS "app_roles_select" ON public.app_roles;
CREATE POLICY "app_roles_select" ON public.app_roles FOR SELECT TO authenticated USING (true);

-- ---------------------------------------------------------------------------
-- Only an admin gives a person a role. A trigger of its own, next to the one from
-- 0022, so that running 0022 again can never take this protection away.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.protect_custom_role()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- auth.uid() is empty for the server's service key and the SQL editor.
  IF auth.uid() IS NULL OR public.get_user_role() = 'admin' THEN
    RETURN NEW;
  END IF;
  IF (TG_OP = 'INSERT' AND NEW.custom_role_id IS NOT NULL)
     OR (TG_OP = 'UPDATE' AND NEW.custom_role_id IS DISTINCT FROM OLD.custom_role_id) THEN
    RAISE EXCEPTION 'Only an admin can change a role' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_protect_custom_role ON public.profiles;
CREATE TRIGGER trg_profiles_protect_custom_role
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_custom_role();

-- ---------------------------------------------------------------------------
-- Does the signed-in person have at least one of these tabs?
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_any_tab(p_tabs TEXT[])
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((
    SELECT p.role = 'admin' OR COALESCE(
      (SELECT r.tabs && p_tabs
         FROM public.app_roles r
        WHERE r.id = p.custom_role_id
           OR (p.custom_role_id IS NULL AND r.key = p.role)
        LIMIT 1), false)
    FROM public.profiles p
    WHERE p.id = auth.uid()
  ), false);
$$;
REVOKE ALL ON FUNCTION public.has_any_tab(TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_any_tab(TEXT[]) TO authenticated, service_role;

-- RESTRICTIVE policies are added on top of the existing ones: a row must pass both.
-- A list names every tab whose screens show or save that table. Reading is wider
-- than writing: the dashboard shows leads, but does not change them.
DO $$
DECLARE
  t RECORD;
BEGIN
  FOR t IN SELECT * FROM (VALUES
    ('leads',           ARRAY['dashboard','leads','customers','quotations','invoices','deliveries','scan','analytics'], ARRAY['leads','customers','quotations','invoices','scan']),
    ('lead_activities', ARRAY['dashboard','leads','customers','quotations','scan'],                                     ARRAY['leads','quotations','invoices','scan']),
    ('customers',       ARRAY['dashboard','leads','customers','quotations','invoices','deliveries','scan','analytics'], ARRAY['customers','leads','quotations','invoices','scan']),
    ('quotations',      ARRAY['dashboard','leads','customers','quotations','invoices','scan','analytics'],              ARRAY['quotations','invoices','scan']),
    ('quotation_items', ARRAY['dashboard','leads','customers','quotations','invoices','scan','analytics'],              ARRAY['quotations','invoices','scan']),
    ('invoices',        ARRAY['dashboard','leads','customers','quotations','invoices','deliveries','analytics'],        ARRAY['invoices','quotations','deliveries','scan']),
    ('invoice_items',   ARRAY['dashboard','leads','customers','quotations','invoices','deliveries','analytics'],        ARRAY['invoices','quotations','scan']),
    ('products',        ARRAY['dashboard','quotations','invoices','deliveries','inventory','catalog','scan','analytics'], ARRAY['inventory','catalog','scan']),
    ('offers',          ARRAY['dashboard','quotations','inventory','catalog','scan'],                                   ARRAY['catalog'])
  ) AS x(tbl, reads, writes)
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "tab_read" ON public.%I', t.tbl);
    EXECUTE format('DROP POLICY IF EXISTS "tab_insert" ON public.%I', t.tbl);
    EXECUTE format('DROP POLICY IF EXISTS "tab_update" ON public.%I', t.tbl);
    EXECUTE format('DROP POLICY IF EXISTS "tab_delete" ON public.%I', t.tbl);
    -- (SELECT …) makes the check run once per query instead of once per row.
    EXECUTE format('CREATE POLICY "tab_read" ON public.%I AS RESTRICTIVE FOR SELECT TO authenticated USING ((SELECT public.has_any_tab(%L::text[])))', t.tbl, t.reads);
    EXECUTE format('CREATE POLICY "tab_insert" ON public.%I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((SELECT public.has_any_tab(%L::text[])))', t.tbl, t.writes);
    EXECUTE format('CREATE POLICY "tab_update" ON public.%I AS RESTRICTIVE FOR UPDATE TO authenticated USING ((SELECT public.has_any_tab(%L::text[])))', t.tbl, t.writes);
    EXECUTE format('CREATE POLICY "tab_delete" ON public.%I AS RESTRICTIVE FOR DELETE TO authenticated USING ((SELECT public.has_any_tab(%L::text[])))', t.tbl, t.writes);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
