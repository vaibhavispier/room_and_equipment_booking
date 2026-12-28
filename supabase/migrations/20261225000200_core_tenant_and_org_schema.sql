-- Migration 0002: Tenants, user profiles, offices, teams, memberships, and invitations
-- Note: RLS policies are intentionally deferred to a subsequent milestone.

-- 1. tenants
CREATE TABLE tenants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 150),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_tenants_updated_at
  BEFORE UPDATE ON tenants
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- 2. user_profiles (mirrors non-sensitive metadata from Supabase auth.users; NO passwords)
CREATE TABLE user_profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL CHECK (position('@' IN email) > 1),
  full_name text NOT NULL CHECK (char_length(btrim(full_name)) BETWEEN 1 AND 150),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX idx_user_profiles_email_lower
  ON user_profiles (lower(email));

CREATE TRIGGER trg_user_profiles_updated_at
  BEFORE UPDATE ON user_profiles
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- 3. offices
CREATE TABLE offices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  code text NOT NULL CHECK (code ~ '^[A-Z0-9_-]{2,16}$'),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 120),
  city text NOT NULL CHECK (char_length(btrim(city)) BETWEEN 2 AND 100),
  country text NOT NULL CHECK (char_length(btrim(country)) BETWEEN 2 AND 100),
  timezone text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_offices_tenant_id UNIQUE (tenant_id, id),
  CONSTRAINT uq_offices_tenant_code UNIQUE (tenant_id, code)
);

CREATE INDEX idx_offices_tenant_active
  ON offices (tenant_id, is_active);

CREATE TRIGGER trg_offices_validate_tz
  BEFORE INSERT OR UPDATE OF timezone ON offices
  FOR EACH ROW
  EXECUTE FUNCTION validate_iana_timezone();

CREATE TRIGGER trg_offices_updated_at
  BEFORE UPDATE ON offices
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- 4. teams
CREATE TABLE teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  office_id uuid NULL,
  code text NOT NULL CHECK (code ~ '^[A-Z0-9_-]{2,32}$'),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 120),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_teams_tenant_id UNIQUE (tenant_id, id),
  CONSTRAINT uq_teams_tenant_code UNIQUE (tenant_id, code),
  CONSTRAINT fk_teams_tenant_office
    FOREIGN KEY (tenant_id, office_id)
    REFERENCES offices(tenant_id, id)
    ON DELETE RESTRICT
);

CREATE INDEX idx_teams_tenant_office
  ON teams (tenant_id, office_id);

CREATE TRIGGER trg_teams_updated_at
  BEFORE UPDATE ON teams
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- 5. tenant_memberships (authoritative live RBAC source)
CREATE TABLE tenant_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES user_profiles(id) ON DELETE CASCADE,
  role app_role NOT NULL DEFAULT 'MEMBER',
  status membership_status NOT NULL DEFAULT 'ACTIVE',
  home_office_id uuid NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_tenant_memberships_tenant_id UNIQUE (tenant_id, id),
  CONSTRAINT uq_tenant_memberships_tenant_user UNIQUE (tenant_id, user_id),
  CONSTRAINT fk_tenant_memberships_home_office
    FOREIGN KEY (tenant_id, home_office_id)
    REFERENCES offices(tenant_id, id)
    ON DELETE RESTRICT
);

CREATE INDEX idx_tenant_memberships_user_status
  ON tenant_memberships (user_id, status);

CREATE INDEX idx_tenant_memberships_tenant_role_status
  ON tenant_memberships (tenant_id, role, status);

CREATE TRIGGER trg_tenant_memberships_updated_at
  BEFORE UPDATE ON tenant_memberships
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- 6. membership_offices (e.g., SITE_MANAGER office scope / multi-office assignment)
CREATE TABLE membership_offices (
  tenant_id uuid NOT NULL,
  membership_id uuid NOT NULL,
  office_id uuid NOT NULL,
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pk_membership_offices PRIMARY KEY (membership_id, office_id),
  CONSTRAINT fk_membership_offices_membership
    FOREIGN KEY (tenant_id, membership_id)
    REFERENCES tenant_memberships(tenant_id, id)
    ON DELETE CASCADE,
  CONSTRAINT fk_membership_offices_office
    FOREIGN KEY (tenant_id, office_id)
    REFERENCES offices(tenant_id, id)
    ON DELETE RESTRICT
);

CREATE INDEX idx_membership_offices_tenant_office
  ON membership_offices (tenant_id, office_id);

-- 7. membership_teams
CREATE TABLE membership_teams (
  tenant_id uuid NOT NULL,
  membership_id uuid NOT NULL,
  team_id uuid NOT NULL,
  is_lead boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pk_membership_teams PRIMARY KEY (membership_id, team_id),
  CONSTRAINT fk_membership_teams_membership
    FOREIGN KEY (tenant_id, membership_id)
    REFERENCES tenant_memberships(tenant_id, id)
    ON DELETE CASCADE,
  CONSTRAINT fk_membership_teams_team
    FOREIGN KEY (tenant_id, team_id)
    REFERENCES teams(tenant_id, id)
    ON DELETE CASCADE
);

CREATE INDEX idx_membership_teams_tenant_team
  ON membership_teams (tenant_id, team_id);

-- 8. tenant_invitations (stores token SHA-256 hash only, never plaintext tokens or passwords)
CREATE TABLE tenant_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  email text NOT NULL CHECK (position('@' IN email) > 1),
  role app_role NOT NULL DEFAULT 'MEMBER',
  office_id uuid NULL,
  team_id uuid NULL,
  token_hash text NOT NULL UNIQUE CHECK (char_length(token_hash) >= 32),
  status invitation_status NOT NULL DEFAULT 'PENDING',
  invited_by uuid NOT NULL REFERENCES user_profiles(id) ON DELETE RESTRICT,
  accepted_by uuid NULL REFERENCES user_profiles(id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_tenant_invitations_expiry CHECK (expires_at > created_at),
  CONSTRAINT fk_tenant_invitations_office
    FOREIGN KEY (tenant_id, office_id)
    REFERENCES offices(tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_tenant_invitations_team
    FOREIGN KEY (tenant_id, team_id)
    REFERENCES teams(tenant_id, id)
    ON DELETE RESTRICT
);

CREATE UNIQUE INDEX idx_tenant_invitations_pending_email
  ON tenant_invitations (tenant_id, lower(email))
  WHERE status = 'PENDING';

CREATE INDEX idx_tenant_invitations_tenant_status_expiry
  ON tenant_invitations (tenant_id, status, expires_at);

CREATE TRIGGER trg_tenant_invitations_updated_at
  BEFORE UPDATE ON tenant_invitations
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();
