-- Migration 0011: Auto-create user_profiles on auth.users signup and backfill existing users.
-- New users without an existing membership are NOT granted ACTIVE access automatically;
-- they can be placed into INVITED (pending admin approval) for the reference tenant so
-- an ADMIN can review, assign a role, and activate them in User Management.

CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_full_name text;
  v_tenant_id uuid;
BEGIN
  v_full_name := NULLIF(btrim(COALESCE(NEW.raw_user_meta_data->>'full_name', '')), '');
  IF v_full_name IS NULL THEN
    v_full_name := split_part(COALESCE(NEW.email, 'User'), '@', 1);
  END IF;

  INSERT INTO public.user_profiles (id, email, full_name)
  VALUES (NEW.id, NEW.email, v_full_name)
  ON CONFLICT (id) DO UPDATE
    SET email = EXCLUDED.email,
        full_name = COALESCE(NULLIF(btrim(public.user_profiles.full_name), ''), EXCLUDED.full_name);

  -- Create a pending (INVITED) membership on the default tenant so ADMIN sees & approves them.
  -- INVITED grants ZERO access to bookings/resources until ADMIN sets status = 'ACTIVE'.
  SELECT id INTO v_tenant_id
  FROM public.tenants
  WHERE slug = 'default-reference' AND is_active = true
  LIMIT 1;

  IF v_tenant_id IS NOT NULL THEN
    INSERT INTO public.tenant_memberships (tenant_id, user_id, role, status)
    VALUES (v_tenant_id, NEW.id, 'MEMBER', 'INVITED')
    ON CONFLICT (tenant_id, user_id) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_auth_user() FROM PUBLIC;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_auth_user();

-- Backfill any existing auth.users missing from user_profiles or tenant_memberships
INSERT INTO public.user_profiles (id, email, full_name)
SELECT
  u.id,
  u.email,
  COALESCE(
    NULLIF(btrim(u.raw_user_meta_data->>'full_name'), ''),
    split_part(COALESCE(u.email, 'User'), '@', 1)
  )
FROM auth.users u
WHERE u.email IS NOT NULL
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.tenant_memberships (tenant_id, user_id, role, status)
SELECT
  t.id,
  up.id,
  'MEMBER',
  'INVITED'
FROM public.user_profiles up
CROSS JOIN public.tenants t
WHERE t.slug = 'default-reference'
  AND t.is_active = true
ON CONFLICT (tenant_id, user_id) DO NOTHING;
