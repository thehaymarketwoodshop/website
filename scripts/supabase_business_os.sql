-- Business OS + Contractor division (branch business-os). ADDITIVE ONLY: no existing table or column is
-- dropped or changed except three nullable link columns added to invoices.
-- Run once in the Supabase SQL editor after reviewing. Safe to re-run (IF NOT EXISTS / OR REPLACE).
-- Requires update_updated_at_column() and admin_allowlist from scripts/supabase.sql (already in place).

-- ---------------------------------------------------------------- numbering
CREATE SEQUENCE IF NOT EXISTS contractor_project_seq;
CREATE SEQUENCE IF NOT EXISTS contractor_estimate_seq;
CREATE SEQUENCE IF NOT EXISTS contractor_change_order_seq;

-- ---------------------------------------------------------------- settings (single row, id = 1)
CREATE TABLE IF NOT EXISTS contractor_settings (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
INSERT INTO contractor_settings (id, data) VALUES (1, '{
  "pricing": {"method": "margin", "target_margin": 0.30, "markup": 0.40, "min_margin": 0.20, "overhead_pct": 0.10,
              "contingency_pct": 0.05, "fee_pct": 0.029, "fee_fixed": 0.30, "rounding": 10, "price_stale_days": 30,
              "estimate_valid_days": 30},
  "tax": {"mode": "unverified", "rate": null},
  "license": {"number": "", "class": "", "specialty": "", "verified": false},
  "categories": [
    {"name": "Custom cabinetry", "installed": true}, {"name": "Built-ins", "installed": true},
    {"name": "Furniture", "installed": false}, {"name": "Floating shelves", "installed": true},
    {"name": "Finish carpentry", "installed": true}, {"name": "Trim and molding", "installed": true},
    {"name": "Flooring", "installed": true}, {"name": "Painting", "installed": true}, {"name": "Drywall", "installed": true},
    {"name": "Framing", "installed": true, "regulated_trade": true}, {"name": "Decks", "installed": true, "regulated_trade": true},
    {"name": "Fences", "installed": true, "regulated_trade": true}, {"name": "Basement finishing", "installed": true, "regulated_trade": true},
    {"name": "Kitchen remodeling", "installed": true, "regulated_trade": true}, {"name": "Bathroom remodeling", "installed": true, "regulated_trade": true},
    {"name": "General renovation", "installed": true, "regulated_trade": true}, {"name": "Residential construction", "installed": true, "regulated_trade": true},
    {"name": "Subcontracted work", "installed": true, "regulated_trade": true}, {"name": "Cutting boards", "installed": false}]
}'::jsonb) ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------- customers, projects, measurements
CREATE TABLE IF NOT EXISTS contractor_customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  name TEXT NOT NULL,
  company TEXT, email TEXT, phone TEXT, billing_address TEXT,
  preferred_contact TEXT CHECK (preferred_contact IN ('email', 'phone', 'text')),
  source TEXT, notes TEXT,
  custom_order_request_id UUID REFERENCES custom_order_requests(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS contractor_projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  number TEXT UNIQUE NOT NULL DEFAULT ('PR-' || lpad(nextval('contractor_project_seq')::text, 4, '0')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  customer_id UUID REFERENCES contractor_customers(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Built-ins',
  status TEXT NOT NULL DEFAULT 'intake'
    CHECK (status IN ('intake', 'estimating', 'estimate_sent', 'accepted', 'in_progress', 'completed', 'closed', 'lost', 'on_hold')),
  site_address TEXT, description TEXT, requested_completion DATE, budget NUMERIC,
  permit_required TEXT DEFAULT 'unknown' CHECK (permit_required IN ('yes', 'no', 'unknown')),
  permit_notes TEXT, subcontractors_needed TEXT, site_conditions TEXT, access_limits TEXT, install_requirements TEXT,
  finish_requirements TEXT, design_specs TEXT, desired_materials TEXT, special_requests TEXT,
  photo_urls TEXT[] NOT NULL DEFAULT '{}',
  percent_complete NUMERIC NOT NULL DEFAULT 0 CHECK (percent_complete BETWEEN 0 AND 100),
  start_date DATE, target_completion DATE, completed_date DATE
);

CREATE TABLE IF NOT EXISTS contractor_measurements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES contractor_projects(id) ON DELETE CASCADE,
  item TEXT NOT NULL,
  value TEXT NOT NULL,
  inches NUMERIC,
  source TEXT NOT NULL DEFAULT 'customer_provided'
    CHECK (source IN ('field_verified', 'customer_provided', 'photo_estimate', 'drawing', 'other')),
  critical BOOLEAN NOT NULL DEFAULT FALSE,
  verified_date DATE,
  notes TEXT
);

-- ---------------------------------------------------------------- price + labor databases
CREATE TABLE IF NOT EXISTS contractor_suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL, type TEXT, website TEXT, location TEXT, phone TEXT, account_notes TEXT,
  verified BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS contractor_materials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  description TEXT NOT NULL, category TEXT, manufacturer TEXT, sku TEXT,
  supplier_id UUID REFERENCES contractor_suppliers(id) ON DELETE SET NULL,
  unit TEXT NOT NULL DEFAULT 'each',
  unit_cost NUMERIC,
  original_unit_cost NUMERIC,          -- kept when a manual override is entered
  override_reason TEXT,
  product_url TEXT, availability TEXT,
  price_verified_date DATE,
  price_status TEXT NOT NULL DEFAULT 'unverified' CHECK (price_status IN ('verified', 'unverified', 'manual_override', 'quote')),
  delivery_cost NUMERIC, tax_note TEXT, notes TEXT
);

CREATE TABLE IF NOT EXISTS contractor_labor_rates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  role TEXT NOT NULL,
  description TEXT,
  rate NUMERIC NOT NULL,
  unit TEXT NOT NULL DEFAULT 'hour' CHECK (unit IN ('hour', 'day', 'job', 'sqft', 'lf', 'each', 'percent')),
  approved BOOLEAN NOT NULL DEFAULT FALSE,   -- researched rates are never auto-approved
  source TEXT, effective_date DATE, notes TEXT
);
INSERT INTO contractor_labor_rates (role, description, rate, approved, source, effective_date)
SELECT r, d, 50, TRUE, 'Owner-confirmed target rate 2026-11-27', DATE '2026-11-27'
FROM (VALUES ('owner_design', 'Design and drawings'), ('owner_fabrication', 'Shop fabrication'),
             ('owner_finishing', 'Finishing'), ('owner_installation', 'On-site installation'),
             ('owner_pm', 'Project management')) AS v(r, d)
WHERE NOT EXISTS (SELECT 1 FROM contractor_labor_rates);

-- ---------------------------------------------------------------- estimates + change orders
CREATE TABLE IF NOT EXISTS contractor_estimates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  number TEXT UNIQUE NOT NULL DEFAULT ('HWS-EST-' || lpad(nextval('contractor_estimate_seq')::text, 4, '0')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  project_id UUID NOT NULL REFERENCES contractor_projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT 'Estimate',
  version INT NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'invoiced', 'accepted', 'declined', 'expired', 'superseded')),
  presentation TEXT NOT NULL DEFAULT 'itemized' CHECK (presentation IN ('itemized', 'fixed')),
  expires DATE,
  lines JSONB NOT NULL DEFAULT '[]'::jsonb,
  pricing JSONB NOT NULL DEFAULT '{}'::jsonb,
  scope TEXT NOT NULL DEFAULT '',
  exclusions JSONB NOT NULL DEFAULT '[]'::jsonb,
  assumptions_customer JSONB NOT NULL DEFAULT '[]'::jsonb,
  timeline TEXT NOT NULL DEFAULT '',
  payment_schedule JSONB NOT NULL DEFAULT '[]'::jsonb,
  assumptions JSONB NOT NULL DEFAULT '[]'::jsonb,
  risks JSONB NOT NULL DEFAULT '[]'::jsonb,
  approval JSONB,                      -- set ONLY by the server approve route (see guard trigger)
  invoice_id UUID REFERENCES invoices(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS contractor_change_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  number TEXT UNIQUE NOT NULL DEFAULT ('HWS-CO-' || lpad(nextval('contractor_change_order_seq')::text, 4, '0')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  project_id UUID NOT NULL REFERENCES contractor_projects(id) ON DELETE CASCADE,
  estimate_id UUID REFERENCES contractor_estimates(id) ON DELETE SET NULL,
  version INT NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'invoiced', 'customer_accepted', 'rejected', 'void')),
  requested_change TEXT NOT NULL,
  reason TEXT,
  lines JSONB NOT NULL DEFAULT '[]'::jsonb,
  pricing JSONB NOT NULL DEFAULT '{}'::jsonb,
  schedule_impact_days INT NOT NULL DEFAULT 0,
  attachments TEXT[] NOT NULL DEFAULT '{}',
  approval JSONB,
  customer_accepted_at TIMESTAMPTZ,
  invoice_id UUID REFERENCES invoices(id) ON DELETE SET NULL
);

-- ---------------------------------------------------------------- job tracking
CREATE TABLE IF NOT EXISTS contractor_time_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES contractor_projects(id) ON DELETE CASCADE,
  date DATE NOT NULL DEFAULT CURRENT_DATE,
  role TEXT NOT NULL DEFAULT 'owner_fabrication',
  hours NUMERIC NOT NULL CHECK (hours >= 0),
  notes TEXT
);

CREATE TABLE IF NOT EXISTS contractor_milestones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES contractor_projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'other',
  due_date DATE,
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'scheduled', 'done', 'skipped')),
  notes TEXT
);

-- Audit log (approvals, conversions, invalidations). Written by server routes and triggers.
CREATE TABLE IF NOT EXISTS contractor_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  actor TEXT, entity TEXT NOT NULL, entity_id UUID, event TEXT NOT NULL, detail JSONB
);

-- KPI snapshot pushed from the local agency tool (no customer contact details).
CREATE TABLE IF NOT EXISTS business_kpis (
  id TEXT PRIMARY KEY,
  generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  data JSONB NOT NULL
);

-- Links from website invoices back to contractor records.
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS project_id UUID REFERENCES contractor_projects(id) ON DELETE SET NULL;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS estimate_id UUID REFERENCES contractor_estimates(id) ON DELETE SET NULL;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS change_order_id UUID REFERENCES contractor_change_orders(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS invoices_project_id_idx ON invoices (project_id);

-- ---------------------------------------------------------------- approval guard + invalidation
-- 1) Only the service role (server routes) may set or change `approval`.
-- 2) Any change to priced or customer-facing content after approval clears the approval,
--    bumps the version and returns the document to draft. Nothing can be silently re-priced.
CREATE OR REPLACE FUNCTION contractor_guard_approval() RETURNS TRIGGER AS $$
DECLARE
  priced_changed BOOLEAN;
BEGIN
  IF NEW.approval IS DISTINCT FROM OLD.approval AND COALESCE(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'approval can only be changed by the approve route';
  END IF;
  IF TG_TABLE_NAME = 'contractor_estimates' THEN
    priced_changed := (NEW.lines, NEW.pricing, NEW.scope, NEW.exclusions, NEW.assumptions_customer, NEW.timeline,
                       NEW.payment_schedule, NEW.presentation, NEW.title, NEW.expires)
                      IS DISTINCT FROM
                      (OLD.lines, OLD.pricing, OLD.scope, OLD.exclusions, OLD.assumptions_customer, OLD.timeline,
                       OLD.payment_schedule, OLD.presentation, OLD.title, OLD.expires);
  ELSE
    priced_changed := (NEW.lines, NEW.pricing, NEW.requested_change, NEW.reason, NEW.schedule_impact_days)
                      IS DISTINCT FROM (OLD.lines, OLD.pricing, OLD.requested_change, OLD.reason, OLD.schedule_impact_days);
  END IF;
  IF priced_changed AND OLD.approval IS NOT NULL AND NEW.approval IS NOT DISTINCT FROM OLD.approval THEN
    IF OLD.invoice_id IS NOT NULL OR OLD.status IN ('accepted', 'customer_accepted') THEN
      RAISE EXCEPTION 'already invoiced or accepted: create a change order instead of editing';
    END IF;
    NEW.approval := NULL;
    NEW.status := 'draft';
    NEW.version := OLD.version + 1;
    INSERT INTO contractor_events (actor, entity, entity_id, event, detail)
    VALUES (auth.jwt()->>'email', TG_TABLE_NAME, OLD.id, 'approval_invalidated', jsonb_build_object('prior_version', OLD.version));
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS contractor_estimates_guard ON contractor_estimates;
CREATE TRIGGER contractor_estimates_guard BEFORE UPDATE ON contractor_estimates
  FOR EACH ROW EXECUTE FUNCTION contractor_guard_approval();
DROP TRIGGER IF EXISTS contractor_change_orders_guard ON contractor_change_orders;
CREATE TRIGGER contractor_change_orders_guard BEFORE UPDATE ON contractor_change_orders
  FOR EACH ROW EXECUTE FUNCTION contractor_guard_approval();

-- New rows can't arrive pre-approved from the browser either.
CREATE OR REPLACE FUNCTION contractor_block_preapproved() RETURNS TRIGGER AS $$
BEGIN
  IF NEW.approval IS NOT NULL AND COALESCE(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'new documents start unapproved';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;
DROP TRIGGER IF EXISTS contractor_estimates_insert_guard ON contractor_estimates;
CREATE TRIGGER contractor_estimates_insert_guard BEFORE INSERT ON contractor_estimates
  FOR EACH ROW EXECUTE FUNCTION contractor_block_preapproved();
DROP TRIGGER IF EXISTS contractor_change_orders_insert_guard ON contractor_change_orders;
CREATE TRIGGER contractor_change_orders_insert_guard BEFORE INSERT ON contractor_change_orders
  FOR EACH ROW EXECUTE FUNCTION contractor_block_preapproved();

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['contractor_projects', 'contractor_estimates', 'contractor_change_orders'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS update_%1$s_updated_at ON %1$s', t);
    EXECUTE format('CREATE TRIGGER update_%1$s_updated_at BEFORE UPDATE ON %1$s FOR EACH ROW EXECUTE FUNCTION update_updated_at_column()', t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------- row level security (admins only)
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['contractor_settings', 'contractor_customers', 'contractor_projects', 'contractor_measurements',
                           'contractor_suppliers', 'contractor_materials', 'contractor_labor_rates', 'contractor_estimates',
                           'contractor_change_orders', 'contractor_time_entries', 'contractor_milestones',
                           'contractor_events', 'business_kpis'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_admin_all', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR ALL USING (EXISTS (SELECT 1 FROM admin_allowlist WHERE email = auth.jwt()->>''email'')) '
                   'WITH CHECK (EXISTS (SELECT 1 FROM admin_allowlist WHERE email = auth.jwt()->>''email''))', t || '_admin_all', t);
  END LOOP;
END $$;

-- The audit log is append-only for admins in the browser (no edits or deletes).
DROP POLICY IF EXISTS contractor_events_admin_all ON contractor_events;
DROP POLICY IF EXISTS contractor_events_admin_read ON contractor_events;
CREATE POLICY contractor_events_admin_read ON contractor_events FOR SELECT
  USING (EXISTS (SELECT 1 FROM admin_allowlist WHERE email = auth.jwt()->>'email'));
DROP POLICY IF EXISTS contractor_events_admin_insert ON contractor_events;
CREATE POLICY contractor_events_admin_insert ON contractor_events FOR INSERT
  WITH CHECK (EXISTS (SELECT 1 FROM admin_allowlist WHERE email = auth.jwt()->>'email'));
