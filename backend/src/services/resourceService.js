import { ROLES } from '../config/permissions.js';
import { AppError } from '../utils/AppError.js';

const RESOURCE_COLUMNS =
  'id, tenant_id, office_id, type, code, name, description, capacity, location, category, is_restricted, cleanup_minutes, attributes, is_active, created_at, updated_at';

function mapResourceRow(row) {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    officeId: row.office_id,
    type: row.type,
    code: row.code,
    name: row.name,
    description: row.description,
    capacity: row.capacity,
    location: row.location || null,
    category: row.category || null,
    isRestricted: row.is_restricted,
    requiresApproval: row.is_restricted,
    cleanupMinutes: row.cleanup_minutes,
    attributes: row.attributes || {},
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function handleResourceDbError(error) {
  if (error.code === '23505') {
    throw new AppError(
      409,
      'DUPLICATE_RESOURCE_CODE',
      'A resource with this code already exists in the selected office.'
    );
  }
  if (error.code === '23503') {
    throw new AppError(400, 'INVALID_OFFICE_REFERENCE', 'Referenced office does not exist in this organization.');
  }
  throw new AppError(500, 'RESOURCE_DB_ERROR', 'Unable to process resource request.');
}

function ensureSiteManagerAssigned(tenantContext, officeId) {
  if (
    tenantContext.role === ROLES.SITE_MANAGER &&
    !(tenantContext.assignedOfficeIds || []).includes(officeId)
  ) {
    throw new AppError(
      403,
      'OFFICE_SCOPE_DENIED',
      'You are not assigned to manage resources in this office.'
    );
  }
}

async function ensureOfficeInTenant(userClient, tenantId, officeId) {
  const { data, error } = await userClient
    .from('offices')
    .select('id')
    .eq('tenant_id', tenantId)
    .eq('id', officeId)
    .maybeSingle();

  if (error) {
    throw new AppError(500, 'OFFICE_LOOKUP_FAILED', 'Unable to verify target office.');
  }
  if (!data) {
    throw new AppError(404, 'OFFICE_NOT_FOUND', 'Target office not found in your organization.');
  }
}

export async function listResources({ userClient, tenantContext, filters = {} }) {
  let query = userClient
    .from('resources')
    .select(RESOURCE_COLUMNS)
    .eq('tenant_id', tenantContext.tenantId);

  if (filters.officeId) query = query.eq('office_id', filters.officeId);
  if (filters.type) query = query.eq('type', filters.type);
  if (filters.category) query = query.eq('category', filters.category);
  if (typeof filters.isRestricted === 'boolean') {
    query = query.eq('is_restricted', filters.isRestricted);
  }
  if (typeof filters.isActive === 'boolean') {
    query = query.eq('is_active', filters.isActive);
  }

  const { data, error } = await query.order('name', { ascending: true });
  if (error) {
    handleResourceDbError(error);
  }

  let items = (data || []).map(mapResourceRow);
  if (filters.search) {
    const term = filters.search.toLowerCase();
    items = items.filter(
      (item) =>
        item.name.toLowerCase().includes(term) ||
        item.code.toLowerCase().includes(term) ||
        (item.location || '').toLowerCase().includes(term)
    );
  }

  return items;
}

export async function getResourceById({ userClient, tenantContext, resourceId }) {
  const { data, error } = await userClient
    .from('resources')
    .select(RESOURCE_COLUMNS)
    .eq('tenant_id', tenantContext.tenantId)
    .eq('id', resourceId)
    .maybeSingle();

  if (error) {
    handleResourceDbError(error);
  }

  if (!data) {
    throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Resource not found.');
  }

  return mapResourceRow(data);
}

export async function createResource({ userClient, tenantContext, payload }) {
  ensureSiteManagerAssigned(tenantContext, payload.officeId);
  await ensureOfficeInTenant(userClient, tenantContext.tenantId, payload.officeId);

  const { data, error } = await userClient
    .from('resources')
    .insert({
      tenant_id: tenantContext.tenantId,
      office_id: payload.officeId,
      type: payload.type,
      code: payload.code,
      name: payload.name,
      description: payload.description ?? null,
      capacity: payload.capacity ?? null,
      location: payload.location ?? null,
      category: payload.category ?? null,
      is_restricted: payload.isRestricted,
      cleanup_minutes: payload.cleanupMinutes,
      attributes: payload.attributes || {},
      is_active: payload.isActive,
    })
    .select(RESOURCE_COLUMNS)
    .single();

  if (error) {
    handleResourceDbError(error);
  }

  return mapResourceRow(data);
}

export async function updateResource({
  userClient,
  tenantContext,
  resourceId,
  payload,
}) {
  const existing = await getResourceById({ userClient, tenantContext, resourceId });
  ensureSiteManagerAssigned(tenantContext, existing.officeId);

  if (payload.officeId && payload.officeId !== existing.officeId) {
    ensureSiteManagerAssigned(tenantContext, payload.officeId);
    await ensureOfficeInTenant(userClient, tenantContext.tenantId, payload.officeId);
  }

  const updates = {};
  if (payload.officeId !== undefined) updates.office_id = payload.officeId;
  if (payload.name !== undefined) updates.name = payload.name;
  if (payload.description !== undefined) updates.description = payload.description;
  if (payload.capacity !== undefined) updates.capacity = payload.capacity;
  if (payload.location !== undefined) updates.location = payload.location;
  if (payload.category !== undefined) updates.category = payload.category;
  if (payload.isRestricted !== undefined) updates.is_restricted = payload.isRestricted;
  if (payload.cleanupMinutes !== undefined) updates.cleanup_minutes = payload.cleanupMinutes;
  if (payload.attributes !== undefined) updates.attributes = payload.attributes;

  const { data, error } = await userClient
    .from('resources')
    .update(updates)
    .eq('tenant_id', tenantContext.tenantId)
    .eq('id', resourceId)
    .select(RESOURCE_COLUMNS)
    .maybeSingle();

  if (error) {
    handleResourceDbError(error);
  }

  if (!data) {
    throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Resource not found.');
  }

  return mapResourceRow(data);
}

/**
 * Soft-activates or deactivates a resource.
 * Hard DELETE is intentionally unsupported to preserve historical bookings and audit trails.
 */
export async function setResourceStatus({
  userClient,
  tenantContext,
  resourceId,
  isActive,
}) {
  const existing = await getResourceById({ userClient, tenantContext, resourceId });
  ensureSiteManagerAssigned(tenantContext, existing.officeId);

  const { data, error } = await userClient
    .from('resources')
    .update({ is_active: isActive })
    .eq('tenant_id', tenantContext.tenantId)
    .eq('id', resourceId)
    .select(RESOURCE_COLUMNS)
    .maybeSingle();

  if (error) {
    handleResourceDbError(error);
  }

  if (!data) {
    throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Resource not found.');
  }

  return mapResourceRow(data);
}
