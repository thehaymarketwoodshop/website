-- ============================================
-- INVOICE ACTIVITY LOG (sent / viewed / signed / paid, with IP + user agent)
-- ============================================
-- Run AFTER scripts/supabase_invoices.sql, in the Supabase SQL Editor.
--
-- A chronological audit trail per invoice. IP/user agent are only meaningful
-- for events the CLIENT's own browser triggers (viewed, signed) — "sent" is
-- the admin's own action and "paid"/"deposit_paid" come from Shopify's
-- webhook, so those rows are logged with ip_address/user_agent left NULL.

CREATE TABLE IF NOT EXISTS invoice_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id UUID NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  event TEXT NOT NULL CHECK (event IN ('sent', 'viewed', 'signed', 'deposit_paid', 'balance_sent', 'paid', 'void')),
  ip_address TEXT,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS invoice_events_invoice_id_idx ON invoice_events (invoice_id, created_at);

ALTER TABLE invoice_events ENABLE ROW LEVEL SECURITY;

-- Admin-only read. All writes go through Next.js API routes using the
-- service-role key (same pattern as invoices/invoice_items), so there is no
-- insert policy here — nobody writes this table through a browser session.
DROP POLICY IF EXISTS "invoice_events_admin_select" ON invoice_events;
CREATE POLICY "invoice_events_admin_select" ON invoice_events
  FOR SELECT
  USING (EXISTS (SELECT 1 FROM admin_allowlist WHERE email = auth.jwt()->>'email'));
