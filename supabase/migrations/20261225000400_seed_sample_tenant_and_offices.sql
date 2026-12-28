-- Migration 0004: Seed reference tenant and required office records
-- IMPORTANT: Contains NO real user accounts, credentials, or passwords.
-- Idempotent via ON CONFLICT DO NOTHING.

INSERT INTO tenants (id, name, slug, is_active)
VALUES (
  '00000000-0000-4000-8000-000000000001',
  'Default Reference Tenant',
  'default-reference',
  true
)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO offices (tenant_id, code, name, city, country, timezone, is_active)
SELECT
  t.id,
  v.code,
  v.name,
  v.city,
  v.country,
  v.timezone,
  true
FROM tenants t
CROSS JOIN (
  VALUES
    ('BLR', 'Bengaluru Office', 'Bengaluru', 'India', 'Asia/Kolkata'),
    ('LDN', 'London Office', 'London', 'United Kingdom', 'Europe/London'),
    ('NYC', 'New York Office', 'New York', 'USA', 'America/New_York')
) AS v(code, name, city, country, timezone)
WHERE t.slug = 'default-reference'
ON CONFLICT (tenant_id, code) DO NOTHING;
