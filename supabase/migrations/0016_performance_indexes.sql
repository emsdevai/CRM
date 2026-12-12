-- =============================================================================
-- 0016 — Performance indexes
--
-- Until now the only indexes were the primary keys. Every list, report and
-- row-level-security check that filters by salesperson, customer, lead or date
-- had to read the whole table. These indexes cover the filters and sort orders
-- the app actually uses.
--
-- Safe to run more than once. Changes no data and no behaviour — only speed.
-- =============================================================================

-- Team lookups ("who reports to this manager") — used by RLS on almost every table
CREATE INDEX IF NOT EXISTS idx_profiles_manager_id
  ON public.profiles (manager_id);

-- Leads: "my leads", newest first; pipeline by stage
CREATE INDEX IF NOT EXISTS idx_leads_assigned_to_created
  ON public.leads (assigned_to, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_leads_created_at
  ON public.leads (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_leads_stage
  ON public.leads (stage);

-- Lead timeline
CREATE INDEX IF NOT EXISTS idx_lead_activities_lead_created
  ON public.lead_activities (lead_id, created_at DESC);

-- Customers
CREATE INDEX IF NOT EXISTS idx_customers_salesperson_id
  ON public.customers (salesperson_id);
CREATE INDEX IF NOT EXISTS idx_customers_lead_id
  ON public.customers (lead_id);
CREATE INDEX IF NOT EXISTS idx_customers_created_at
  ON public.customers (created_at DESC);

-- Quotations
CREATE INDEX IF NOT EXISTS idx_quotations_created_by_created
  ON public.quotations (created_by, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_quotations_created_at
  ON public.quotations (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_quotations_lead_id
  ON public.quotations (lead_id);
CREATE INDEX IF NOT EXISTS idx_quotations_customer_id
  ON public.quotations (customer_id);
CREATE INDEX IF NOT EXISTS idx_quotations_stage
  ON public.quotations (stage);
CREATE INDEX IF NOT EXISTS idx_quotation_items_quotation_id
  ON public.quotation_items (quotation_id);

-- Invoices: "my sales" by date, a customer's orders, dashboards and reports by date
CREATE INDEX IF NOT EXISTS idx_invoices_salesperson_date
  ON public.invoices (salesperson_id, invoice_date DESC);
CREATE INDEX IF NOT EXISTS idx_invoices_invoice_date
  ON public.invoices (invoice_date DESC);
CREATE INDEX IF NOT EXISTS idx_invoices_customer_date
  ON public.invoices (customer_id, invoice_date DESC);
CREATE INDEX IF NOT EXISTS idx_invoices_lead_id
  ON public.invoices (lead_id);
CREATE INDEX IF NOT EXISTS idx_invoices_quotation_id
  ON public.invoices (quotation_id);
CREATE INDEX IF NOT EXISTS idx_invoices_payment_status
  ON public.invoices (payment_status);

-- Invoice lines: loading an invoice, product and category sales reports
CREATE INDEX IF NOT EXISTS idx_invoice_items_invoice_id
  ON public.invoice_items (invoice_id);
CREATE INDEX IF NOT EXISTS idx_invoice_items_product_id
  ON public.invoice_items (product_id);

-- Refresh the planner's statistics so the new indexes are used straight away
ANALYZE public.profiles, public.leads, public.lead_activities, public.customers,
        public.quotations, public.quotation_items, public.invoices, public.invoice_items;
