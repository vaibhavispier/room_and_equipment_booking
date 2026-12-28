import { getSupabaseAdminClient } from '../config/supabase.js';
import { AppError } from '../utils/AppError.js';

function mapMembershipRow(row, officeIds = []) {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    userId: row.user_id,
    role: row.role,
    status: row.status,
    homeOfficeId: row.home_office_id || null,
    officeIds,
    email: row.user_profiles?.email || null,
    fullName: row.user_profiles?.full_name || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listMemberships({ userClient, tenantContext }) {
  const [{ data, error }, { data: officeLinks }] = await Promise.all([
    userClient
      .from('tenant_memberships')
      .select(
        'id, tenant_id, user_id, role, status, home_office_id, created_at, updated_at, user_profiles(email, full_name)'
      )
      .eq('tenant_id', tenantContext.tenantId)
      .order('created_at', { ascending: false }),
    userClient
      .from('membership_offices')
      .select('membership_id, office_id')
      .eq('tenant_id', tenantContext.tenantId),
  ]);

  if (error) {
    console.error('[adminService] listMemberships failed:', {
      code: error.code,
      message: error.message,
    });
    throw new AppError(500, 'MEMBERSHIPS_LIST_FAILED', 'Unable to load company memberships.');
  }

  const officeMap = new Map();
  for (const link of officeLinks || []) {
    const existing = officeMap.get(link.membership_id) || [];
    existing.push(link.office_id);
    officeMap.set(link.membership_id, existing);
  }

  return (data || []).map((row) =>
    mapMembershipRow(row, officeMap.get(row.id) || [])
  );
}

export async function setMembershipOffices({
  userClient,
  tenantContext,
  actorUserId,
  membershipId,
  officeIds,
  requestId = null,
}) {
  const { data: membership, error: memErr } = await userClient
    .from('tenant_memberships')
    .select('id, tenant_id, user_id, role')
    .eq('tenant_id', tenantContext.tenantId)
    .eq('id', membershipId)
    .maybeSingle();

  if (memErr) {
    throw new AppError(500, 'MEMBERSHIP_LOOKUP_FAILED', 'Unable to load target membership.');
  }
  if (!membership) {
    throw new AppError(404, 'MEMBERSHIP_NOT_FOUND', 'Membership not found.');
  }

  const uniqueOfficeIds = [...new Set(officeIds)];

  if (uniqueOfficeIds.length > 0) {
    const { data: validOffices, error: offErr } = await userClient
      .from('offices')
      .select('id')
      .eq('tenant_id', tenantContext.tenantId)
      .in('id', uniqueOfficeIds);

    if (offErr) {
      throw new AppError(500, 'OFFICE_LOOKUP_FAILED', 'Unable to validate selected offices.');
    }
    if ((validOffices || []).length !== uniqueOfficeIds.length) {
      throw new AppError(
        400,
        'INVALID_OFFICE_REFERENCE',
        'One or more selected offices do not belong to your organization.'
      );
    }
  }

  const { error: delErr } = await userClient
    .from('membership_offices')
    .delete()
    .eq('tenant_id', tenantContext.tenantId)
    .eq('membership_id', membershipId);

  if (delErr) {
    throw new AppError(500, 'OFFICE_ASSIGNMENT_FAILED', 'Unable to update office assignments.');
  }

  if (uniqueOfficeIds.length > 0) {
    const rows = uniqueOfficeIds.map((officeId, idx) => ({
      tenant_id: tenantContext.tenantId,
      membership_id: membershipId,
      office_id: officeId,
      is_primary: idx === 0,
    }));
    const { error: insErr } = await userClient
      .from('membership_offices')
      .insert(rows);

    if (insErr) {
      throw new AppError(500, 'OFFICE_ASSIGNMENT_FAILED', 'Unable to save office assignments.');
    }
  }

  const adminClient = getSupabaseAdminClient();
  if (adminClient) {
    await adminClient
      .from('audit_logs')
      .insert({
        tenant_id: tenantContext.tenantId,
        actor_user_id: actorUserId,
        actor_role: tenantContext.role,
        action: 'MEMBERSHIP_OFFICES_UPDATED',
        entity_type: 'tenant_membership',
        entity_id: membershipId,
        after_data: { officeIds: uniqueOfficeIds },
        request_id: requestId,
      })
      .then(() => {})
      .catch(() => {});
  }

  return { membershipId, officeIds: uniqueOfficeIds };
}

export async function updateMembership({
  userClient,
  tenantContext,
  actorUserId,
  membershipId,
  payload,
  requestId = null,
}) {
  const { data: existing, error: fetchError } = await userClient
    .from('tenant_memberships')
    .select('id, tenant_id, user_id, role, status, home_office_id')
    .eq('tenant_id', tenantContext.tenantId)
    .eq('id', membershipId)
    .maybeSingle();

  if (fetchError) {
    throw new AppError(500, 'MEMBERSHIP_LOOKUP_FAILED', 'Unable to load target membership.');
  }
  if (!existing) {
    throw new AppError(404, 'MEMBERSHIP_NOT_FOUND', 'Membership not found.');
  }

  // Prevent self role/status changes (mirrors PostgreSQL RLS + trigger)
  if (existing.user_id === actorUserId) {
    throw new AppError(
      403,
      'SELF_ROLE_CHANGE_DENIED',
      'You cannot modify your own role or membership status.'
    );
  }

  const updates = {};
  if (payload.role !== undefined) updates.role = payload.role;
  if (payload.status !== undefined) updates.status = payload.status;

  const { data, error } = await userClient
    .from('tenant_memberships')
    .update(updates)
    .eq('tenant_id', tenantContext.tenantId)
    .eq('id', membershipId)
    .select(
      'id, tenant_id, user_id, role, status, home_office_id, created_at, updated_at, user_profiles(email, full_name)'
    )
    .maybeSingle();

  if (error) {
    throw new AppError(
      error.code === '42501' ? 403 : 500,
      'MEMBERSHIP_UPDATE_FAILED',
      error.message || 'Unable to update membership.'
    );
  }
  if (!data) {
    throw new AppError(404, 'MEMBERSHIP_NOT_FOUND', 'Membership not found.');
  }

  // Append-only audit log via isolated service_role client when configured
  const adminClient = getSupabaseAdminClient();
  if (adminClient) {
    await adminClient
      .from('audit_logs')
      .insert({
        tenant_id: tenantContext.tenantId,
        actor_user_id: actorUserId,
        actor_role: tenantContext.role,
        action: 'MEMBERSHIP_UPDATED',
        entity_type: 'tenant_membership',
        entity_id: data.id,
        before_data: existing,
        after_data: {
          role: data.role,
          status: data.status,
        },
        request_id: requestId,
      })
      .then(() => {})
      .catch(() => {});
  }

  return mapMembershipRow(data);
}

export async function listInvitations({ userClient, tenantContext }) {
  const { data, error } = await userClient
    .from('tenant_invitations')
    .select('id, tenant_id, email, role, status, office_id, team_id, expires_at, created_at')
    .eq('tenant_id', tenantContext.tenantId)
    .order('created_at', { ascending: false });

  if (error) {
    throw new AppError(500, 'INVITATIONS_LIST_FAILED', 'Unable to load invitations.');
  }

  return (data || []).map((row) => ({
    id: row.id,
    tenantId: row.tenant_id,
    email: row.email,
    role: row.role,
    status: row.status,
    officeId: row.office_id || null,
    teamId: row.team_id || null,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
  }));
}
