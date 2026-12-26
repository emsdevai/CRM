-- ============================================================
-- 0028 - Phones and computers that get order notifications as a banner
-- Run in: Supabase -> SQL Editor. Safe to run more than once.
--
-- Adds one table. Nothing that exists is changed. Until this file is run, the
-- app works as before and the "Turn on" button is not shown.
--
-- Check:  SELECT count(*) FROM public.push_subscriptions;   -- 0 at first
-- Undo:   DROP TABLE public.push_subscriptions;
-- ============================================================

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  -- Where the browser's maker (Google, Apple, Mozilla, Microsoft) takes messages for this device.
  endpoint     TEXT NOT NULL UNIQUE,
  -- The device's keys: messages are locked with them, so only the device can read them.
  p256dh       TEXT NOT NULL,
  auth         TEXT NOT NULL,
  -- The last day the morning message about delivery dates was sent.
  reminded_on  DATE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user ON public.push_subscriptions (user_id);

-- Only the server reads and writes it.
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.push_subscriptions FROM anon, authenticated;
GRANT ALL ON public.push_subscriptions TO service_role;

NOTIFY pgrst, 'reload schema';
