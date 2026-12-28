import { AppError } from '../utils/AppError.js';

/**
 * Resolves the authenticated user's profile, active tenant memberships,
 * active tenant context, live DB role, and office/team assignments.
 *
 * Uses the user-scoped RLS Supabase client (never trusts frontend roles or tenant claims).
 * Executed on every protected request so role/status changes apply immediately.
 */
export async function resolveUserContext({
  userClient,
  userId,
  email,
  requestedTenantId = null,
}) {
  if (!userClient) {
    throw new AppError(
      503,
      'DATABASE_UNAVAILABLE',
      'Supabase client is not configured on the server.'
    );
  }

  // Fetch user profile (best effort; row may not exist yet right after signup)
  const { data: profile } = await userClient
    .from('user_profiles')
    .select('id, email, full_name')
    .eq('id', userId)
    .maybeSingle();

  // Fetch live memberships (RLS restricts to ACTIVE memberships for the caller)
  const { data: memberships, error: membershipError } = await userClient
    .from('tenant_memberships')
    .select(
      'id, tenant_id, role, status, home_office_id, tenants!inner(id, name, slug, is_active)'
    )
    .eq('user_id', userId);

  if (membershipError) {
    console.error('[tenantContext] membership lookup failed:', {
      code: membershipError.code,
      message: membershipError.message,
      details: membershipError.details,
      hint: membershipError.hint,
    });
    throw new AppError(
      500,
      'MEMBERSHIP_LOOKUP_FAILED',
      'Unable to resolve tenant memberships.'
    );
  }

  const allRows = Array.isArray(memberships) ? memberships : [];
  const activeMemberships = allRows.filter(
    (m) => m.status === 'ACTIVE' && m.tenants?.is_active === true
  );

  if (activeMemberships.length === 0) {
    const hasSuspended = allRows.some((m) => m.status === 'SUSPENDED');
    throw new AppError(
      403,
      hasSuspended ? 'MEMBERSHIP_SUSPENDED' : 'NO_ACTIVE_MEMBERSHIP',
      hasSuspended
        ? 'Your organization membership is suspended.'
        : 'No active organization membership was found for this account.'
    );
  }

  let selectedMembership;
  if (requestedTenantId) {
    selectedMembership = activeMemberships.find(
      (m) => m.tenant_id === requestedTenantId
    );
    if (!selectedMembership) {
      throw new AppError(
        403,
        'TENANT_ACCESS_DENIED',
        'You do not have an active membership in the requested organization.'
      );
    }
  } else {
    selectedMembership = activeMemberships[0];
  }

  // Load assigned offices & teams for the active membership (live)
  const [{ data: officeRows }, { data: teamRows }] = await Promise.all([
    userClient
      .from('membership_offices')
      .select('office_id, is_primary')
      .eq('tenant_id', selectedMembership.tenant_id)
      .eq('membership_id', selectedMembership.id),
    userClient
      .from('membership_teams')
      .select('team_id, is_lead')
      .eq('tenant_id', selectedMembership.tenant_id)
      .eq('membership_id', selectedMembership.id),
  ]);

  const tenantContext = {
    tenantId: selectedMembership.tenant_id,
    tenantName: selectedMembership.tenants.name,
    tenantSlug: selectedMembership.tenants.slug,
    membershipId: selectedMembership.id,
    role: selectedMembership.role,
    status: selectedMembership.status,
    homeOfficeId: selectedMembership.home_office_id || null,
    assignedOfficeIds: (officeRows || []).map((r) => r.office_id),
    assignedTeamIds: (teamRows || []).map((r) => r.team_id),
    leadTeamIds: (teamRows || []).filter((r) => r.is_lead).map((r) => r.team_id),
  };

  return {
    user: {
      id: userId,
      email: profile?.email || email || null,
      fullName: profile?.full_name || null,
    },
    activeTenant: tenantContext,
    memberships: activeMemberships.map((m) => ({
      membershipId: m.id,
      tenantId: m.tenant_id,
      tenantName: m.tenants.name,
      tenantSlug: m.tenants.slug,
      role: m.role,
      status: m.status,
      homeOfficeId: m.home_office_id || null,
    })),
  };
}
