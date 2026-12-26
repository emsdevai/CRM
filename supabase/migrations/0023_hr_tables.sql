-- The four HR tables were made by hand in production and had no migration, so a
-- new database had no HR module.
--
-- This structure is worked out from the code that uses the tables, NOT exported
-- from production. Where a table already exists its columns, constraints and rows
-- are left alone. To compare production with this file, run (it only reads):
--   SELECT table_name, column_name, data_type, is_nullable, column_default
--   FROM information_schema.columns
--   WHERE table_schema = 'public' AND table_name IN
--     ('leave_types','leave_balances','leave_applications','attendance_records')
--   ORDER BY table_name, ordinal_position;
--   SELECT conrelid::regclass, conname, pg_get_constraintdef(oid)
--   FROM pg_constraint WHERE conrelid::regclass::text IN
--     ('leave_types','leave_balances','leave_applications','attendance_records');
--
-- What does change on an existing database: signed-in users lose direct access.
-- The app reads and writes these tables only on the server, with the service key,
-- after checking the person's role. Safe to run twice.
--
-- A new database also needs its leave types added; the app has no screen for it.

CREATE TABLE IF NOT EXISTS public.leave_types (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name          TEXT NOT NULL UNIQUE,
  description   TEXT,
  default_days  NUMERIC NOT NULL DEFAULT 0,
  color         TEXT NOT NULL DEFAULT '#3b82f6',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.leave_balances (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  leave_type_id  UUID NOT NULL REFERENCES public.leave_types(id) ON DELETE CASCADE,
  year           INTEGER NOT NULL,
  total_days     NUMERIC NOT NULL DEFAULT 0,
  used_days      NUMERIC NOT NULL DEFAULT 0,
  pending_days   NUMERIC NOT NULL DEFAULT 0,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- grantLeaveBalance upserts on these three columns
  UNIQUE (employee_id, leave_type_id, year)
);

CREATE TABLE IF NOT EXISTS public.leave_applications (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id     UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  leave_type_id   UUID NOT NULL REFERENCES public.leave_types(id) ON DELETE RESTRICT,
  start_date      DATE NOT NULL,
  end_date        DATE NOT NULL CHECK (end_date >= start_date),
  days_requested  NUMERIC NOT NULL,
  half_day        BOOLEAN NOT NULL DEFAULT false,
  reason          TEXT,
  status          TEXT NOT NULL DEFAULT 'Pending'
                    CHECK (status IN ('Pending','Approved','Rejected','Cancelled')),
  reviewed_by     UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  review_note     TEXT,
  reviewed_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.attendance_records (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id  UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  date         DATE NOT NULL,
  check_in     TIMESTAMPTZ,
  check_out    TIMESTAMPTZ,
  status       TEXT NOT NULL DEFAULT 'Present'
                 CHECK (status IN ('Present','Absent','Half Day','Late','On Leave','Holiday','Week Off')),
  work_hours   NUMERIC,
  notes        TEXT,
  marked_by    UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- one record per person per day
  UNIQUE (employee_id, date)
);

ALTER TABLE public.leave_types        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_balances     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_records ENABLE ROW LEVEL SECURITY;

-- Taking the grants away also closes any policy that was added by hand.
REVOKE ALL ON public.leave_types, public.leave_balances, public.leave_applications, public.attendance_records
  FROM anon, authenticated;
GRANT ALL ON public.leave_types, public.leave_balances, public.leave_applications, public.attendance_records
  TO service_role;
