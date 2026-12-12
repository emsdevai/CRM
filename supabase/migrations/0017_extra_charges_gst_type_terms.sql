-- =============================================================================
-- 0017 — Extra charges, GST type (CGST + SGST / IGST) and per-document terms
--
-- From the customer review of 12 Dec 2026:
--   • an "Extra Charges" amount on every quotation and invoice, with or without GST
--   • IGST instead of CGST + SGST where it applies, chosen on the document
--   • terms and conditions that can be edited for one quotation / invoice
--   • the description typed against a product is carried on to the invoice
--   • attendance radius 20 m instead of 50 m
--
-- Safe to run more than once. Independent of 0014, 0015 and 0016.
-- =============================================================================

ALTER TABLE public.quotations
  ADD COLUMN IF NOT EXISTS extra_charges         NUMERIC NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS extra_charges_gst_pct NUMERIC NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tax_type              TEXT,
  ADD COLUMN IF NOT EXISTS terms                 TEXT;

ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS extra_charges         NUMERIC NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS extra_charges_gst_pct NUMERIC NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tax_type              TEXT,
  ADD COLUMN IF NOT EXISTS terms                 TEXT;

ALTER TABLE public.invoice_items
  ADD COLUMN IF NOT EXISTS custom_description TEXT;

COMMENT ON COLUMN public.quotations.extra_charges IS
  'Packing, loading, installation and similar charges, before GST. Part of the Sub Total.';
COMMENT ON COLUMN public.quotations.extra_charges_gst_pct IS
  'GST rate charged on extra_charges; 0 means no GST on them.';
COMMENT ON COLUMN public.quotations.tax_type IS
  'NULL = decide from the customer''s state; intra = CGST + SGST; inter = IGST.';
COMMENT ON COLUMN public.quotations.terms IS
  'Terms for this quotation, one per line. NULL = the company''s standard terms.';

-- tax_type may only hold the two known values (NULL = automatic).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'quotations_tax_type_check') THEN
    ALTER TABLE public.quotations
      ADD CONSTRAINT quotations_tax_type_check CHECK (tax_type IS NULL OR tax_type IN ('intra', 'inter'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invoices_tax_type_check') THEN
    ALTER TABLE public.invoices
      ADD CONSTRAINT invoices_tax_type_check CHECK (tax_type IS NULL OR tax_type IN ('intra', 'inter'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'quotations_extra_charges_check') THEN
    ALTER TABLE public.quotations
      ADD CONSTRAINT quotations_extra_charges_check
      CHECK (extra_charges >= 0 AND extra_charges_gst_pct >= 0 AND extra_charges_gst_pct <= 100);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invoices_extra_charges_check') THEN
    ALTER TABLE public.invoices
      ADD CONSTRAINT invoices_extra_charges_check
      CHECK (extra_charges >= 0 AND extra_charges_gst_pct >= 0 AND extra_charges_gst_pct <= 100);
  END IF;
END $$;

-- Attendance: staff must be within 20 m of the showroom (was 50 m). Only a store
-- still on 50 m is changed; any other value someone chose on purpose is left alone.
UPDATE public.store_settings SET radius_meters = 20 WHERE radius_meters = 50;

-- Ask PostgREST to pick up the new columns straight away.
NOTIFY pgrst, 'reload schema';
