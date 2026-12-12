-- 0018 — every signed-in staff member can SEE every lead and its history.
--
-- Changing a lead is unchanged and stays limited by the existing
-- "leads_update" policy: admin, the person the lead is assigned to, or that
-- person's manager. Deleting stays admin-only.
--
-- Safe to run more than once.

DROP POLICY IF EXISTS "leads_select" ON public.leads;
CREATE POLICY "leads_select" ON public.leads
  FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "lead_activities_select" ON public.lead_activities;
CREATE POLICY "lead_activities_select" ON public.lead_activities
  FOR SELECT TO authenticated
  USING (true);

-- Names of the staff, so a lead can show who it is assigned to and who wrote
-- each note. Only id, name and role are given out: the profiles table itself
-- (e-mail, phone, targets, discount limits) stays as restricted as before.
CREATE OR REPLACE FUNCTION public.staff_directory()
RETURNS TABLE (id UUID, name TEXT, role TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.id, p.name, p.role::TEXT FROM public.profiles p ORDER BY p.name;
$$;

REVOKE ALL ON FUNCTION public.staff_directory() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.staff_directory() TO authenticated;

NOTIFY pgrst, 'reload schema';
