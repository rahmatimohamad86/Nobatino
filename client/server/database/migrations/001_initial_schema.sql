-- Nobatino PostgreSQL foundation schema.
-- Requires PostgreSQL 15+ and permission to install btree_gist.
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  display_name text NOT NULL,
  phone text,
  password_hash text,
  status text NOT NULL DEFAULT 'invited'
    CHECK (status IN ('invited', 'active', 'disabled')),
  email_verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_email_nonempty CHECK (length(btrim(email)) > 3),
  CONSTRAINT users_display_name_nonempty CHECK (length(btrim(display_name)) > 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_normalized_uq
  ON users (lower(btrim(email)));
CREATE INDEX IF NOT EXISTS users_phone_idx ON users (phone) WHERE phone IS NOT NULL;

CREATE TABLE IF NOT EXISTS subscription_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  title text NOT NULL,
  description text,
  price_minor bigint NOT NULL CHECK (price_minor >= 0),
  currency char(3) NOT NULL DEFAULT 'IRR',
  billing_period text NOT NULL CHECK (billing_period IN ('monthly', 'yearly')),
  limits jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS salons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  timezone text NOT NULL DEFAULT 'Asia/Tehran',
  currency char(3) NOT NULL DEFAULT 'IRR',
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'active', 'suspended', 'closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT salons_name_nonempty CHECK (length(btrim(name)) > 0),
  CONSTRAINT salons_slug_format CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,62}$')
);

CREATE TABLE IF NOT EXISTS salon_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  role text NOT NULL CHECK (role IN ('owner', 'manager', 'barber', 'receptionist')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('invited', 'active', 'disabled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (salon_id, user_id),
  UNIQUE (salon_id, id)
);
CREATE INDEX IF NOT EXISTS salon_memberships_user_idx ON salon_memberships (user_id, status);

CREATE TABLE IF NOT EXISTS branches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
  name text NOT NULL,
  address text,
  phone text,
  timezone text NOT NULL DEFAULT 'Asia/Tehran',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (salon_id, id),
  CONSTRAINT branches_name_nonempty CHECK (length(btrim(name)) > 0)
);
CREATE INDEX IF NOT EXISTS branches_salon_active_idx ON branches (salon_id, is_active);

CREATE TABLE IF NOT EXISTS employees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
  branch_id uuid,
  user_id uuid,
  display_name text NOT NULL,
  title text,
  phone text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (salon_id, id),
  CONSTRAINT employees_branch_fk FOREIGN KEY (salon_id, branch_id)
    REFERENCES branches(salon_id, id) ON DELETE RESTRICT,
  CONSTRAINT employees_membership_fk FOREIGN KEY (salon_id, user_id)
    REFERENCES salon_memberships(salon_id, user_id) ON DELETE RESTRICT,
  CONSTRAINT employees_name_nonempty CHECK (length(btrim(display_name)) > 0)
);
CREATE INDEX IF NOT EXISTS employees_salon_branch_idx ON employees (salon_id, branch_id, is_active);

CREATE TABLE IF NOT EXISTS customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  full_name text NOT NULL,
  phone text,
  email text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (salon_id, id),
  CONSTRAINT customers_name_nonempty CHECK (length(btrim(full_name)) > 0)
);
CREATE INDEX IF NOT EXISTS customers_salon_name_idx ON customers (salon_id, full_name);
CREATE INDEX IF NOT EXISTS customers_salon_phone_idx ON customers (salon_id, phone) WHERE phone IS NOT NULL;

CREATE TABLE IF NOT EXISTS services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text,
  duration_minutes integer NOT NULL CHECK (duration_minutes BETWEEN 5 AND 1440),
  price_minor bigint NOT NULL CHECK (price_minor >= 0),
  deposit_minor bigint NOT NULL DEFAULT 0 CHECK (deposit_minor >= 0),
  currency char(3) NOT NULL DEFAULT 'IRR',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (salon_id, id),
  CONSTRAINT services_deposit_lte_price CHECK (deposit_minor <= price_minor),
  CONSTRAINT services_name_nonempty CHECK (length(btrim(name)) > 0)
);
CREATE INDEX IF NOT EXISTS services_salon_active_idx ON services (salon_id, is_active);

CREATE TABLE IF NOT EXISTS employee_services (
  salon_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  service_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (salon_id, employee_id, service_id),
  FOREIGN KEY (salon_id, employee_id) REFERENCES employees(salon_id, id) ON DELETE CASCADE,
  FOREIGN KEY (salon_id, service_id) REFERENCES services(salon_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS working_hours (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  day_of_week smallint NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  starts_at time NOT NULL,
  ends_at time NOT NULL,
  is_day_off boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (salon_id, branch_id) REFERENCES branches(salon_id, id) ON DELETE CASCADE,
  FOREIGN KEY (salon_id, employee_id) REFERENCES employees(salon_id, id) ON DELETE CASCADE,
  CONSTRAINT working_hours_valid_range CHECK (is_day_off OR starts_at < ends_at)
);
CREATE INDEX IF NOT EXISTS working_hours_employee_day_idx
  ON working_hours (salon_id, employee_id, day_of_week);

CREATE TABLE IF NOT EXISTS appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  customer_id uuid NOT NULL,
  service_id uuid,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'confirmed', 'checked_in', 'completed', 'cancelled', 'no_show')),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  service_name_snapshot text NOT NULL,
  duration_minutes_snapshot integer NOT NULL CHECK (duration_minutes_snapshot > 0),
  price_minor_snapshot bigint NOT NULL CHECK (price_minor_snapshot >= 0),
  deposit_minor_snapshot bigint NOT NULL DEFAULT 0 CHECK (deposit_minor_snapshot >= 0),
  currency char(3) NOT NULL,
  customer_name_snapshot text NOT NULL,
  customer_phone_snapshot text,
  booking_notes text,
  cancellation_reason text,
  created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (salon_id, id),
  FOREIGN KEY (salon_id, branch_id) REFERENCES branches(salon_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (salon_id, employee_id) REFERENCES employees(salon_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (salon_id, customer_id) REFERENCES customers(salon_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (salon_id, service_id) REFERENCES services(salon_id, id) ON DELETE SET NULL,
  CONSTRAINT appointments_valid_range CHECK (starts_at < ends_at),
  CONSTRAINT appointments_deposit_lte_price CHECK (deposit_minor_snapshot <= price_minor_snapshot)
);
-- Enforces no overlapping active bookings per employee, including concurrent requests.
ALTER TABLE appointments
  ADD CONSTRAINT appointments_employee_no_overlap
  EXCLUDE USING gist (
    salon_id WITH =,
    employee_id WITH =,
    tstzrange(starts_at, ends_at, '[)') WITH &&
  )
  WHERE (status IN ('pending', 'confirmed', 'checked_in'));
CREATE INDEX IF NOT EXISTS appointments_salon_start_idx ON appointments (salon_id, starts_at DESC);
CREATE INDEX IF NOT EXISTS appointments_employee_start_idx ON appointments (salon_id, employee_id, starts_at);
CREATE INDEX IF NOT EXISTS appointments_customer_start_idx ON appointments (salon_id, customer_id, starts_at DESC);

CREATE TABLE IF NOT EXISTS appointment_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
  appointment_id uuid NOT NULL,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency char(3) NOT NULL,
  method text NOT NULL CHECK (method IN ('cash', 'card', 'online', 'transfer', 'other')),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'paid', 'failed', 'refunded')),
  provider_reference text,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (salon_id, appointment_id) REFERENCES appointments(salon_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS appointment_payments_salon_created_idx
  ON appointment_payments (salon_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS appointment_payments_provider_ref_uq
  ON appointment_payments (salon_id, provider_reference)
  WHERE provider_reference IS NOT NULL;

CREATE TABLE IF NOT EXISTS invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
  appointment_id uuid,
  customer_id uuid NOT NULL,
  invoice_number text NOT NULL,
  status text NOT NULL DEFAULT 'issued'
    CHECK (status IN ('draft', 'issued', 'paid', 'void')),
  subtotal_minor bigint NOT NULL DEFAULT 0 CHECK (subtotal_minor >= 0),
  discount_minor bigint NOT NULL DEFAULT 0 CHECK (discount_minor >= 0),
  tax_minor bigint NOT NULL DEFAULT 0 CHECK (tax_minor >= 0),
  total_minor bigint NOT NULL DEFAULT 0 CHECK (total_minor >= 0),
  currency char(3) NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (salon_id, id),
  UNIQUE (salon_id, invoice_number),
  FOREIGN KEY (salon_id, appointment_id) REFERENCES appointments(salon_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (salon_id, customer_id) REFERENCES customers(salon_id, id) ON DELETE RESTRICT,
  CONSTRAINT invoices_total_nonnegative CHECK (total_minor = subtotal_minor - discount_minor + tax_minor),
  CONSTRAINT invoices_discount_lte_subtotal CHECK (discount_minor <= subtotal_minor)
);
CREATE INDEX IF NOT EXISTS invoices_salon_issued_idx ON invoices (salon_id, issued_at DESC);

CREATE TABLE IF NOT EXISTS invoice_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
  invoice_id uuid NOT NULL,
  service_id uuid,
  description_snapshot text NOT NULL,
  quantity numeric(12,3) NOT NULL DEFAULT 1 CHECK (quantity > 0),
  unit_price_minor bigint NOT NULL CHECK (unit_price_minor >= 0),
  line_total_minor bigint NOT NULL CHECK (line_total_minor >= 0),
  FOREIGN KEY (salon_id, invoice_id) REFERENCES invoices(salon_id, id) ON DELETE CASCADE,
  FOREIGN KEY (salon_id, service_id) REFERENCES services(salon_id, id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
  branch_id uuid,
  title text NOT NULL,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency char(3) NOT NULL,
  category text,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  notes text,
  created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (salon_id, branch_id) REFERENCES branches(salon_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS expenses_salon_occurred_idx ON expenses (salon_id, occurred_at DESC);

CREATE TABLE IF NOT EXISTS salon_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
  plan_id uuid NOT NULL REFERENCES subscription_plans(id) ON DELETE RESTRICT,
  status text NOT NULL CHECK (status IN ('trial', 'active', 'past_due', 'cancelled', 'expired')),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz,
  price_minor_snapshot bigint NOT NULL CHECK (price_minor_snapshot >= 0),
  currency char(3) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT salon_subscriptions_valid_range CHECK (ends_at IS NULL OR starts_at < ends_at)
);
CREATE INDEX IF NOT EXISTS salon_subscriptions_salon_status_idx
  ON salon_subscriptions (salon_id, status, ends_at DESC);

CREATE TABLE IF NOT EXISTS reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
  appointment_id uuid NOT NULL,
  customer_id uuid NOT NULL,
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (salon_id, appointment_id),
  FOREIGN KEY (salon_id, appointment_id) REFERENCES appointments(salon_id, id) ON DELETE CASCADE,
  FOREIGN KEY (salon_id, customer_id) REFERENCES customers(salon_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid REFERENCES salons(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('in_app', 'sms', 'email', 'push')),
  title text NOT NULL,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed', 'read')),
  scheduled_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notifications_user_created_idx ON notifications (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS media_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
  uploaded_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  storage_key text NOT NULL,
  original_name text NOT NULL,
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes >= 0),
  checksum_sha256 char(64),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (salon_id, storage_key)
);

CREATE TABLE IF NOT EXISTS system_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
  setting_key text NOT NULL,
  setting_value jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (salon_id, setting_key)
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  salon_id uuid REFERENCES salons(id) ON DELETE CASCADE,
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip_address inet,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_logs_salon_created_idx ON audit_logs (salon_id, created_at DESC);

-- Tenant row-level security. The API must set app.current_salon_id inside
-- each transaction, after authenticating the user and validating membership.
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'salon_memberships', 'branches', 'employees', 'customers', 'services',
    'employee_services', 'working_hours', 'appointments', 'appointment_payments',
    'invoices', 'invoice_lines', 'expenses', 'salon_subscriptions', 'reviews',
    'media_files', 'system_settings'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (salon_id = nullif(current_setting(''app.current_salon_id'', true), )::uuid) WITH CHECK (salon_id = nullif(current_setting(app.current_salon_id, true), )::uuid)',
      tbl
    );
  END LOOP;
END $$;

ALTER TABLE salons ENABLE ROW LEVEL SECURITY;
ALTER TABLE salons FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON salons
  USING (id = nullif(current_setting('app.current_salon_id', true), '')::uuid)
  WITH CHECK (id = nullif(current_setting('app.current_salon_id', true), '')::uuid);

ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_or_personal_notification ON notifications
  USING (
    user_id = nullif(current_setting('app.current_user_id', true), '')::uuid
    AND (salon_id IS NULL OR salon_id = nullif(current_setting('app.current_salon_id', true), '')::uuid)
  )
  WITH CHECK (
    user_id = nullif(current_setting('app.current_user_id', true), '')::uuid
    AND (salon_id IS NULL OR salon_id = nullif(current_setting('app.current_salon_id', true), '')::uuid)
  );
