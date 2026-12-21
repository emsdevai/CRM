-- Offers can apply to a category, a subcategory and a material. An empty field
-- means "all" at that level, so existing offers keep applying to everything they
-- applied to before.
ALTER TABLE public.offers
  ADD COLUMN IF NOT EXISTS subcategory TEXT,
  ADD COLUMN IF NOT EXISTS family      TEXT;
