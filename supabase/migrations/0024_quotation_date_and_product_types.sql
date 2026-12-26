-- 1. A quotation gets a date of its own, which can be changed. Empty means the day
--    it was made, so existing quotations keep the date they show today.
-- 2. The admin can add product types, so the fixed list in the database goes.
-- Safe to run twice. The app keeps working before and after it is run.

ALTER TABLE public.quotations ADD COLUMN IF NOT EXISTS quotation_date DATE;

ALTER TABLE public.products DROP CONSTRAINT IF EXISTS products_type_check;

NOTIFY pgrst, 'reload schema';
