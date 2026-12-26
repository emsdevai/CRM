-- RUN THIS AFTER the new version of the app is live, not before.
--
-- A quotation no longer holds stock; only an invoice takes it. This gives back
-- what quotations are holding now, once: each line is emptied in the same step
-- that returns its units, so running it again returns nothing more. (Before the
-- new version is live, the old one would simply hold the stock again.)
--
-- To see beforehand what will go back (this only reads):
--   SELECT p.sku, p.name, p.stock, sum(i.stock_taken) AS goes_back
--   FROM public.quotation_items i JOIN public.products p ON p.id = i.product_id
--   WHERE i.stock_taken > 0 GROUP BY p.id ORDER BY p.name;

WITH held AS (
  SELECT id, product_id, stock_taken
  FROM public.quotation_items
  WHERE stock_taken IS NOT NULL
  FOR UPDATE
), emptied AS (
  UPDATE public.quotation_items i SET stock_taken = NULL
  FROM held WHERE i.id = held.id
), totals AS (
  SELECT product_id, sum(stock_taken) AS units
  FROM held WHERE product_id IS NOT NULL AND stock_taken > 0
  GROUP BY product_id
)
UPDATE public.products p SET stock = COALESCE(p.stock, 0) + totals.units
FROM totals WHERE p.id = totals.product_id;
