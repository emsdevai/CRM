-- 0019: remember how many units each invoice line actually took from stock.
--
-- Stock leaves the shelf when a quotation becomes an invoice and comes back when
-- the invoice is deleted or its quantities are reduced. To give back exactly what
-- was taken (a line for 3 units when only 1 was on the shelf took 1, and a
-- made-to-order item took none), the amount is written on the line.
--
-- Safe to run more than once. The app works before this is run: it then returns
-- the quantity sold, and nothing for made-to-order products.

ALTER TABLE public.invoice_items
  ADD COLUMN IF NOT EXISTS stock_taken INTEGER;

COMMENT ON COLUMN public.invoice_items.stock_taken IS
  'Units this line took from products.stock when the invoice was made. NULL on lines older than migration 0019.';
