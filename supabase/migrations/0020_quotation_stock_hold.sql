-- 0020: a sent quotation holds its stock.
--
-- From the moment a quotation is Sent, its units come off products.stock so no
-- one else can be quoted for them. They go back when the quotation is cancelled,
-- rejected, deleted or returned to draft, and are sold when it becomes an
-- invoice. How many units each line is holding is written on the line.
--
-- NULL means the line holds nothing: every quotation that exists before this is
-- run stays exactly as it is, and takes its stock when it is invoiced, as before.
--
-- Safe to run more than once. Until it is run the app behaves as before: stock
-- moves only when a quotation becomes an invoice.

ALTER TABLE public.quotation_items
  ADD COLUMN IF NOT EXISTS stock_taken INTEGER;

COMMENT ON COLUMN public.quotation_items.stock_taken IS
  'Units of products.stock this line is holding while its quotation is Sent. NULL when nothing is held.';

-- Finding what holds a product's stock (shown on the product page).
CREATE INDEX IF NOT EXISTS idx_quotation_items_holding
  ON public.quotation_items (product_id)
  WHERE stock_taken IS NOT NULL;
