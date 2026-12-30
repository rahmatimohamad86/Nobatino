CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name VARCHAR(120) NOT NULL,
  phone VARCHAR(20) NOT NULL UNIQUE,
  email VARCHAR(254),
  password_hash TEXT NOT NULL,
  role VARCHAR(24) NOT NULL CHECK (role IN ('owner', 'salon_manager', 'barber', 'customer')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users (LOWER(email)) WHERE email IS NOT NULL;
-- Customer gender is required on new registrations; nullable for existing non-customer and legacy accounts.
ALTER TABLE users ADD COLUMN IF NOT EXISTS gender VARCHAR(10);
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_gender_check') THEN
    ALTER TABLE users ADD CONSTRAINT users_gender_check
      CHECK (gender IS NULL OR gender IN ('male', 'female'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS salons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  name VARCHAR(160) NOT NULL,
  gender VARCHAR(10) NOT NULL CHECK (gender IN ('male', 'female')),
  description TEXT NOT NULL DEFAULT '',
  phone VARCHAR(20),
  logo_url TEXT,
  cover_url TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE salons ADD COLUMN IF NOT EXISTS is_published BOOLEAN NOT NULL DEFAULT TRUE;
CREATE UNIQUE INDEX IF NOT EXISTS salons_owner_name_gender_unique
  ON salons (owner_user_id, name, gender);

CREATE TABLE IF NOT EXISTS branches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id UUID NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  address TEXT NOT NULL,
  province VARCHAR(100) NOT NULL DEFAULT '',
  city VARCHAR(100) NOT NULL,
  latitude NUMERIC(10,7),
  longitude NUMERIC(10,7),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (salon_id, name)
);
ALTER TABLE branches ADD COLUMN IF NOT EXISTS province VARCHAR(100) NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS employees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  salon_id UUID NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  display_name VARCHAR(120) NOT NULL,
  bio TEXT NOT NULL DEFAULT '',
  avatar_url TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS employees_salon_branch_idx ON employees (salon_id, branch_id, is_active);

CREATE TABLE IF NOT EXISTS service_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id UUID NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
  gender VARCHAR(10) NOT NULL CHECK (gender IN ('male', 'female')),
  name VARCHAR(100) NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (salon_id, gender, name)
);

CREATE TABLE IF NOT EXISTS services (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id UUID NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
  category_id UUID REFERENCES service_categories(id) ON DELETE SET NULL,
  gender VARCHAR(10) NOT NULL CHECK (gender IN ('male', 'female')),
  name VARCHAR(140) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  base_price_toman BIGINT NOT NULL DEFAULT 0 CHECK (base_price_toman BETWEEN 0 AND 1000000000),
  suggested_price_min_toman BIGINT NOT NULL DEFAULT 0 CHECK (suggested_price_min_toman BETWEEN 0 AND 1000000000),
  suggested_price_max_toman BIGINT NOT NULL DEFAULT 0 CHECK (suggested_price_max_toman BETWEEN 0 AND 1000000000),
  default_duration_minutes INTEGER NOT NULL DEFAULT 30 CHECK (default_duration_minutes BETWEEN 5 AND 720),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (salon_id, gender, name)
);
ALTER TABLE services ADD COLUMN IF NOT EXISTS base_price_toman BIGINT NOT NULL DEFAULT 0;
ALTER TABLE services ADD COLUMN IF NOT EXISTS suggested_price_min_toman BIGINT NOT NULL DEFAULT 0;
ALTER TABLE services ADD COLUMN IF NOT EXISTS suggested_price_max_toman BIGINT NOT NULL DEFAULT 0;
ALTER TABLE services ADD COLUMN IF NOT EXISTS default_duration_minutes INTEGER NOT NULL DEFAULT 30;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'services_base_price_toman_check') THEN
    ALTER TABLE services ADD CONSTRAINT services_base_price_toman_check CHECK (base_price_toman BETWEEN 0 AND 1000000000);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'services_default_duration_minutes_check') THEN
    ALTER TABLE services ADD CONSTRAINT services_default_duration_minutes_check CHECK (default_duration_minutes BETWEEN 5 AND 720);
  END IF;
END $$;
-- The authoritative price and duration are maintained per barber/service pair.
CREATE TABLE IF NOT EXISTS employee_services (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  service_id UUID NOT NULL REFERENCES services(id) ON DELETE CASCADE,
  price_toman BIGINT NOT NULL CHECK (price_toman >= 0 AND price_toman <= 1000000000),
  price_max_toman BIGINT,
  price_mode VARCHAR(20) NOT NULL DEFAULT 'fixed' CHECK (price_mode IN ('fixed', 'approximate', 'consultation')),
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes BETWEEN 5 AND 720),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (employee_id, service_id)
);
ALTER TABLE employee_services ADD COLUMN IF NOT EXISTS price_max_toman BIGINT;
ALTER TABLE employee_services ADD COLUMN IF NOT EXISTS price_mode VARCHAR(20) NOT NULL DEFAULT 'fixed';
UPDATE employee_services SET price_max_toman = price_toman
 WHERE price_max_toman IS NULL AND price_toman > 0;
UPDATE employee_services SET price_mode = 'consultation'
 WHERE price_toman = 0 AND price_mode = 'fixed';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_services_price_mode_check') THEN
    ALTER TABLE employee_services ADD CONSTRAINT employee_services_price_mode_check
      CHECK (price_mode IN ('fixed', 'approximate', 'consultation'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_services_price_range_check') THEN
    ALTER TABLE employee_services ADD CONSTRAINT employee_services_price_range_check
      CHECK (
        (price_mode = 'fixed' AND price_toman > 0 AND price_max_toman = price_toman)
        OR (price_mode = 'approximate' AND price_toman > 0 AND price_max_toman >= price_toman AND price_max_toman <= 1000000000)
        OR (price_mode = 'consultation' AND price_toman = 0 AND price_max_toman IS NULL)
      );
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS employee_services_service_idx ON employee_services (service_id, is_active);

-- Migrate legacy service base prices and durations only after employee_services exists.
UPDATE services s SET base_price_toman = prices.base_price
  FROM (SELECT service_id, MIN(price_toman) AS base_price FROM employee_services WHERE price_toman > 0 GROUP BY service_id) prices
 WHERE s.id = prices.service_id AND s.base_price_toman = 0;
UPDATE services s SET default_duration_minutes = durations.default_duration
  FROM (SELECT service_id, MIN(duration_minutes) AS default_duration FROM employee_services GROUP BY service_id) durations
 WHERE s.id = durations.service_id AND s.default_duration_minutes = 30;

CREATE TABLE IF NOT EXISTS working_hours (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  day_of_week SMALLINT NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  is_working BOOLEAN NOT NULL DEFAULT TRUE,
  CHECK (end_time > start_time),
  UNIQUE (employee_id, day_of_week)
);

CREATE TABLE IF NOT EXISTS time_off (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  reason VARCHAR(250) NOT NULL DEFAULT '',
  CHECK (ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS time_off_employee_range_idx ON time_off USING gist (employee_id, tstzrange(starts_at, ends_at, '[)'));

CREATE TABLE IF NOT EXISTS appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  salon_id UUID NOT NULL REFERENCES salons(id) ON DELETE RESTRICT,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
  status VARCHAR(16) NOT NULL CHECK (status IN ('pending', 'confirmed', 'rejected', 'cancelled', 'completed', 'no_show')) DEFAULT 'pending',
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  customer_name VARCHAR(120) NOT NULL,
  customer_phone VARCHAR(20) NOT NULL,
  customer_note TEXT NOT NULL DEFAULT '',
  decision_note TEXT NOT NULL DEFAULT '',
  subtotal_toman BIGINT NOT NULL CHECK (subtotal_toman >= 0),
  discount_toman BIGINT NOT NULL DEFAULT 0 CHECK (discount_toman >= 0),
  total_toman BIGINT NOT NULL CHECK (total_toman >= 0),
  estimated_max_toman BIGINT,
  has_consultation_price BOOLEAN NOT NULL DEFAULT FALSE,
  pricing_requires_confirmation BOOLEAN NOT NULL DEFAULT FALSE,
  price_confirmation_status VARCHAR(24) NOT NULL DEFAULT 'not_required',
  final_total_toman BIGINT,
  final_price_note TEXT NOT NULL DEFAULT '',
  final_price_set_at TIMESTAMPTZ,
  final_price_confirmed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (ends_at > starts_at),
  CHECK (total_toman = subtotal_toman - discount_toman)
);
-- Prevent overlapping pending/confirmed bookings for the same barber, including concurrent API requests.
ALTER TABLE appointments DROP CONSTRAINT IF EXISTS appointments_no_overlapping_active;
ALTER TABLE appointments ADD CONSTRAINT appointments_no_overlapping_active
  EXCLUDE USING gist (
    employee_id WITH =,
    tstzrange(starts_at, ends_at, '[)') WITH &&
  ) WHERE (status IN ('pending', 'confirmed'));
CREATE INDEX IF NOT EXISTS appointments_employee_start_idx ON appointments (employee_id, starts_at);
CREATE INDEX IF NOT EXISTS appointments_customer_idx ON appointments (customer_user_id, starts_at DESC);

-- A customer is counted once per salon from their first booking request onward.
-- This table intentionally keeps the relationship even if a booking is later cancelled.
CREATE TABLE IF NOT EXISTS salon_customers (
  salon_id UUID NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
  customer_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  first_booking_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_booking_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (salon_id, customer_user_id)
);
CREATE INDEX IF NOT EXISTS salon_customers_user_idx ON salon_customers(customer_user_id, last_booking_at DESC);
INSERT INTO salon_customers (salon_id, customer_user_id, first_booking_at, last_booking_at)
SELECT salon_id, customer_user_id, MIN(created_at), MAX(created_at)
  FROM appointments
 WHERE customer_user_id IS NOT NULL
 GROUP BY salon_id, customer_user_id
ON CONFLICT (salon_id, customer_user_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS appointment_services (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id UUID NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  service_id UUID REFERENCES services(id) ON DELETE SET NULL,
  service_name_snapshot VARCHAR(140) NOT NULL,
  price_toman_snapshot BIGINT NOT NULL CHECK (price_toman_snapshot >= 0),
  price_max_toman_snapshot BIGINT,
  price_mode_snapshot VARCHAR(20) NOT NULL DEFAULT 'fixed' CHECK (price_mode_snapshot IN ('fixed', 'approximate', 'consultation')),
  duration_minutes_snapshot INTEGER NOT NULL CHECK (duration_minutes_snapshot BETWEEN 5 AND 720),
  position SMALLINT NOT NULL DEFAULT 0
);
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS estimated_max_toman BIGINT;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS has_consultation_price BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS pricing_requires_confirmation BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS price_confirmation_status VARCHAR(24) NOT NULL DEFAULT 'not_required';
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS final_total_toman BIGINT;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS final_price_note TEXT NOT NULL DEFAULT '';
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS final_price_set_at TIMESTAMPTZ;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS final_price_confirmed_at TIMESTAMPTZ;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'appointments_price_confirmation_status_check') THEN
    ALTER TABLE appointments ADD CONSTRAINT appointments_price_confirmation_status_check
      CHECK (price_confirmation_status IN ('not_required', 'not_set', 'awaiting_customer', 'confirmed', 'rejected'));
  END IF;
END $$;
ALTER TABLE appointment_services ADD COLUMN IF NOT EXISTS price_max_toman_snapshot BIGINT;
ALTER TABLE appointment_services ADD COLUMN IF NOT EXISTS price_mode_snapshot VARCHAR(20) NOT NULL DEFAULT 'fixed';
UPDATE appointment_services SET price_max_toman_snapshot = price_toman_snapshot
 WHERE price_max_toman_snapshot IS NULL AND price_toman_snapshot > 0;
UPDATE appointment_services SET price_mode_snapshot = 'consultation'
 WHERE price_toman_snapshot = 0 AND price_mode_snapshot = 'fixed';

CREATE TABLE IF NOT EXISTS appointment_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id UUID NOT NULL REFERENCES appointments(id) ON DELETE RESTRICT,
  amount_toman BIGINT NOT NULL CHECK (amount_toman > 0),
  method VARCHAR(20) NOT NULL CHECK (method IN ('online', 'cash', 'deposit', 'on_site')),
  status VARCHAR(20) NOT NULL CHECK (status IN ('pending', 'paid', 'failed', 'refunded')) DEFAULT 'pending',
  provider_reference VARCHAR(180),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE appointment_payments ADD COLUMN IF NOT EXISTS gateway_authority VARCHAR(80);
ALTER TABLE appointment_payments ADD COLUMN IF NOT EXISTS gateway_request_payload JSONB;
ALTER TABLE appointment_payments ADD COLUMN IF NOT EXISTS gateway_verify_payload JSONB;
ALTER TABLE appointment_payments ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ;
CREATE UNIQUE INDEX IF NOT EXISTS appointment_payments_gateway_authority_uq
  ON appointment_payments (gateway_authority) WHERE gateway_authority IS NOT NULL;

CREATE TABLE IF NOT EXISTS invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id UUID NOT NULL UNIQUE REFERENCES appointments(id) ON DELETE RESTRICT,
  invoice_number VARCHAR(50) NOT NULL UNIQUE,
  subtotal_toman BIGINT NOT NULL,
  discount_toman BIGINT NOT NULL DEFAULT 0,
  total_toman BIGINT NOT NULL,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS subscription_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(80) NOT NULL UNIQUE,
  price_toman BIGINT NOT NULL CHECK (price_toman >= 0),
  duration_days INTEGER NOT NULL CHECK (duration_days > 0),
  max_employees INTEGER NOT NULL DEFAULT 1,
  max_branches INTEGER NOT NULL DEFAULT 1,
  features JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);
-- Per-salon unique customer allowance. NULL means unlimited.
ALTER TABLE subscription_plans ADD COLUMN IF NOT EXISTS max_customers INTEGER;
ALTER TABLE subscription_plans ALTER COLUMN max_customers SET DEFAULT 20;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'subscription_plans_max_customers_check') THEN
    ALTER TABLE subscription_plans ADD CONSTRAINT subscription_plans_max_customers_check
      CHECK (max_customers IS NULL OR max_customers > 0);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id UUID NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
  plan_id UUID NOT NULL REFERENCES subscription_plans(id) ON DELETE RESTRICT,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  status VARCHAR(20) NOT NULL CHECK (status IN ('active', 'expired', 'suspended', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (ends_at > starts_at)
);

CREATE TABLE IF NOT EXISTS reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id UUID NOT NULL UNIQUE REFERENCES appointments(id) ON DELETE CASCADE,
  customer_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  salon_rating SMALLINT NOT NULL CHECK (salon_rating BETWEEN 1 AND 5),
  employee_rating SMALLINT NOT NULL CHECK (employee_rating BETWEEN 1 AND 5),
  comment TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  appointment_id UUID REFERENCES appointments(id) ON DELETE CASCADE,
  channel VARCHAR(20) NOT NULL CHECK (channel IN ('in_app', 'sms', 'email')),
  title VARCHAR(160) NOT NULL,
  body TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'queued',
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id UUID NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
  description VARCHAR(200) NOT NULL,
  amount_toman BIGINT NOT NULL CHECK (amount_toman >= 0),
  occurred_at TIMESTAMPTZ NOT NULL,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS media_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id UUID REFERENCES salons(id) ON DELETE CASCADE,
  uploaded_by UUID REFERENCES users(id) ON DELETE SET NULL,
  storage_key TEXT NOT NULL,
  mime_type VARCHAR(120) NOT NULL,
  size_bytes BIGINT NOT NULL CHECK (size_bytes >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  action VARCHAR(120) NOT NULL,
  entity_type VARCHAR(80) NOT NULL,
  entity_id UUID,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS audit_logs_entity_idx ON audit_logs (entity_type, entity_id, created_at DESC);

CREATE TABLE IF NOT EXISTS system_settings (
  key VARCHAR(120) PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Subscription billing: the plan is a tier (base/pro/enterprise); the price is
-- independently configured for 3, 6, 9 and 12 months by the platform owner.
CREATE TABLE IF NOT EXISTS subscription_plan_prices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id UUID NOT NULL REFERENCES subscription_plans(id) ON DELETE CASCADE,
  term_months SMALLINT NOT NULL CHECK (term_months IN (3, 6, 9, 12)),
  price_toman BIGINT NOT NULL DEFAULT 0 CHECK (price_toman >= 0),
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (plan_id, term_months)
);

ALTER TABLE subscriptions DROP CONSTRAINT IF EXISTS subscriptions_status_check;
ALTER TABLE subscriptions ADD CONSTRAINT subscriptions_status_check
  CHECK (status IN ('pending', 'active', 'expired', 'suspended', 'cancelled'));
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS is_trial BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS billing_cycle_months SMALLINT NOT NULL DEFAULT 0
  CHECK (billing_cycle_months IN (0, 3, 6, 9, 12));
ALTER TABLE salons ADD COLUMN IF NOT EXISTS trial_started_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS subscription_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id UUID NOT NULL REFERENCES subscriptions(id) ON DELETE RESTRICT,
  salon_id UUID NOT NULL REFERENCES salons(id) ON DELETE RESTRICT,
  plan_id UUID NOT NULL REFERENCES subscription_plans(id) ON DELETE RESTRICT,
  amount_toman BIGINT NOT NULL CHECK (amount_toman > 0),
  amount_rial BIGINT NOT NULL CHECK (amount_rial > 0),
  gateway VARCHAR(30) NOT NULL DEFAULT 'zarinpal',
  authority VARCHAR(80) UNIQUE,
  ref_id VARCHAR(80),
  term_months SMALLINT NOT NULL CHECK (term_months IN (3, 6, 9, 12)),
  base_amount_toman BIGINT NOT NULL CHECK (base_amount_toman >= 0),
  increase_percent NUMERIC(6,2) NOT NULL DEFAULT 0 CHECK (increase_percent BETWEEN 0 AND 1000),
  status VARCHAR(20) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'paid', 'failed')),
  failure_code VARCHAR(60),
  failure_message TEXT NOT NULL DEFAULT '',
  request_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  verification_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  paid_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE subscription_payments ADD COLUMN IF NOT EXISTS term_months SMALLINT;
ALTER TABLE subscription_payments ADD COLUMN IF NOT EXISTS base_amount_toman BIGINT;
ALTER TABLE subscription_payments ADD COLUMN IF NOT EXISTS increase_percent NUMERIC(6,2) NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS subscription_payments_salon_idx
  ON subscription_payments (salon_id, created_at DESC);
CREATE INDEX IF NOT EXISTS subscriptions_salon_period_idx
  ON subscriptions (salon_id, status, starts_at, ends_at);

INSERT INTO system_settings (key, value)
VALUES
  ('subscription_trial_days', '7'::jsonb),
  ('subscription_price_increase_percent', '0'::jsonb)
ON CONFLICT (key) DO NOTHING;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM system_settings WHERE key = 'migration_salon_customer_limits_235') THEN
    UPDATE subscription_plans SET max_customers = 20
      WHERE name IN ('پایه', 'پایه‌ای', 'Basic');
    UPDATE subscription_plans SET max_customers = 50
      WHERE name IN ('حرفه‌ای', 'حرفه ای', 'Professional', 'Pro');
    UPDATE subscription_plans SET max_customers = NULL
      WHERE name IN ('سازمانی', 'Enterprise');
    UPDATE subscription_plans SET max_customers = 20
      WHERE max_customers IS NULL AND name NOT IN ('سازمانی', 'Enterprise');
    INSERT INTO system_settings (key, value)
      VALUES ('migration_salon_customer_limits_235', 'true'::jsonb)
      ON CONFLICT (key) DO NOTHING;
  END IF;
END $$;

-- Salon manager membership: managers are explicitly assigned by the platform owner to a salon.
CREATE TABLE IF NOT EXISTS salon_manager_memberships (
  salon_id UUID NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
  manager_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (salon_id, manager_user_id)
);
CREATE INDEX IF NOT EXISTS salon_manager_memberships_user_idx
  ON salon_manager_memberships(manager_user_id, salon_id);

-- Fine-grained employee permissions and explicit branch scope.
CREATE TABLE IF NOT EXISTS salon_user_permissions (
  salon_id UUID NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  permission_key VARCHAR(80) NOT NULL CHECK (permission_key IN ('appointments.view','appointments.manage','customers.view','customers.manage','services.manage','employees.manage','branches.view','finance.view','finance.manage','reports.view')),
  allowed BOOLEAN NOT NULL DEFAULT FALSE,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY(salon_id,user_id,permission_key)
);
CREATE TABLE IF NOT EXISTS salon_user_branch_access (
  salon_id UUID NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY(salon_id,user_id,branch_id)
);
CREATE INDEX IF NOT EXISTS salon_user_permissions_user_idx ON salon_user_permissions(user_id,salon_id);
CREATE INDEX IF NOT EXISTS salon_user_branch_access_user_idx ON salon_user_branch_access(user_id,salon_id);

-- Notification outbox: durable queue; delivery remains disabled until an SMS provider is configured.
CREATE TABLE IF NOT EXISTS notification_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id UUID NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
  appointment_id UUID REFERENCES appointments(id) ON DELETE SET NULL,
  channel VARCHAR(12) NOT NULL DEFAULT 'sms' CHECK(channel IN ('sms')),
  event_type VARCHAR(40) NOT NULL CHECK(event_type IN ('booking_received','booking_confirmed','booking_rejected','booking_cancelled','booking_reminder','payment_received')),
  recipient VARCHAR(20) NOT NULL,
  message VARCHAR(500) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','processing','sent','failed','cancelled')),
  attempts SMALLINT NOT NULL DEFAULT 0,
  scheduled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_at TIMESTAMPTZ,
  provider_reference VARCHAR(120),
  last_error TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE notification_outbox DROP CONSTRAINT IF EXISTS notification_outbox_status_check;
ALTER TABLE notification_outbox ADD CONSTRAINT notification_outbox_status_check CHECK(status IN ('queued','processing','sent','failed','cancelled'));
ALTER TABLE notification_outbox DROP CONSTRAINT IF EXISTS notification_outbox_event_type_check;
ALTER TABLE notification_outbox ADD CONSTRAINT notification_outbox_event_type_check CHECK(event_type IN ('booking_received','booking_confirmed','booking_rejected','booking_cancelled','booking_reminder','payment_received'));
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS reminder_sent_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS notification_outbox_due_idx ON notification_outbox(status,scheduled_at) WHERE status='queued';
CREATE INDEX IF NOT EXISTS notification_outbox_salon_idx ON notification_outbox(salon_id,created_at DESC);
CREATE TABLE IF NOT EXISTS salon_notification_settings (
  salon_id UUID NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
  event_type VARCHAR(40) NOT NULL CHECK(event_type IN ('booking_received','booking_confirmed','booking_rejected','booking_cancelled','booking_reminder','payment_received')),
  message_template VARCHAR(500) NOT NULL,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY(salon_id,event_type)
);
ALTER TABLE salon_notification_settings DROP CONSTRAINT IF EXISTS salon_notification_settings_event_type_check;
ALTER TABLE salon_notification_settings ADD CONSTRAINT salon_notification_settings_event_type_check CHECK(event_type IN ('booking_received','booking_confirmed','booking_rejected','booking_cancelled','booking_reminder','payment_received'));

-- Platform-owner backup inventory; physical dump files remain outside the web root.
CREATE TABLE IF NOT EXISTS system_backups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  filename VARCHAR(180) NOT NULL UNIQUE,
  size_bytes BIGINT NOT NULL CHECK (size_bytes >= 0),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS system_backups_created_at_idx ON system_backups(created_at DESC);
