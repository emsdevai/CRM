-- Only an admin may change what a person is allowed to do.
--
-- profiles_update_own (0001) lets people update their own row, and row security
-- cannot limit which columns. So anyone could make themselves an admin, or raise
-- their own discount limit, by calling the API directly. This trigger refuses
-- changes to the access columns unless an admin makes them.
--
-- auth.uid() is empty for the server's service key, the SQL editor and the
-- sign-up trigger; those keep working. Signed-out visitors have no policy on
-- profiles, so they cannot get here. Safe to run twice.
--
-- After running it, check that nobody has already raised their own access:
--   SELECT name, email, role, max_discount_pct, updated_at
--   FROM public.profiles ORDER BY role, name;

CREATE OR REPLACE FUNCTION public.protect_profile_access()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR public.get_user_role() = 'admin' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.role IS DISTINCT FROM 'salesperson'
       OR NEW.manager_id IS NOT NULL
       OR NEW.max_discount_pct IS NOT NULL
       OR COALESCE(NEW.annual_target, 0) <> 0 THEN
      RAISE EXCEPTION 'Only an admin can set role, manager, target or discount limit'
        USING ERRCODE = '42501';
    END IF;
  ELSIF NEW.role IS DISTINCT FROM OLD.role
     OR NEW.manager_id IS DISTINCT FROM OLD.manager_id
     OR NEW.max_discount_pct IS DISTINCT FROM OLD.max_discount_pct
     OR NEW.annual_target IS DISTINCT FROM OLD.annual_target THEN
    RAISE EXCEPTION 'Only an admin can change role, manager, target or discount limit'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_protect_access ON public.profiles;
CREATE TRIGGER trg_profiles_protect_access
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_access();
