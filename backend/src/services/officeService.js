import { ROLES } from '../config/permissions.js';
import { AppError } from '../utils/AppError.js';

function mapOfficeRow(row) {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    code: row.code,
    name: row.name,
    city: row.city,
    country: row.country,
    timezone: row.timezone,
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function handleOfficeDbError(error) {
  if (error.code === '23505') {
    throw new AppError(409, 'DUPLICATE_OFFICE_CODE', 'An office with this code already exists in the organization.');
  }
  if (error.code === '22023') {
    throw new AppError(400, 'INVALID_TIMEZONE', error.message || 'Invalid IANA time zone.');
  }
  throw new AppError(500, 'OFFICE_DB_ERROR', 'Unable to process office request.');
}

function ensureSiteManagerAssigned(tenantContext, officeId) {
  if (
    tenantContext.role === ROLES.SITE_MANAGER &&
    !(tenantContext.assignedOfficeIds || []).includes(officeId)
  ) {
    throw new AppError(
      403,
      'OFFICE_SCOPE_DENIED',
      'You are not assigned to manage this office.'
    );
  }
}

export async function listOffices({ userClient, tenantContext }) {
  const { data, error } = await userClient
    .from('offices')
    .select('id, tenant_id, code, name, city, country, timezone, is_active, created_at, updated_at')
    .eq('tenant_id', tenantContext.tenantId)
    .order('city', { ascending: true });

  if (error) {
    handleOfficeDbError(error);
  }

  return (data || []).map(mapOfficeRow);
}

export async function getOfficeById({ userClient, tenantContext, officeId }) {
  const { data, error } = await userClient
    .from('offices')
    .select('id, tenant_id, code, name, city, country, timezone, is_active, created_at, updated_at')
    .eq('tenant_id', tenantContext.tenantId)
    .eq('id', officeId)
    .maybeSingle();

  if (error) {
    handleOfficeDbError(error);
  }

  if (!data) {
    throw new AppError(404, 'OFFICE_NOT_FOUND', 'Office not found.');
  }

  return mapOfficeRow(data);
}

export async function createOffice({ userClient, tenantContext, payload }) {
  const { data, error } = await userClient
    .from('offices')
    .insert({
      tenant_id: tenantContext.tenantId,
      code: payload.code,
      name: payload.name,
      city: payload.city,
      country: payload.country,
      timezone: payload.timezone,
      is_active: payload.isActive,
    })
    .select('id, tenant_id, code, name, city, country, timezone, is_active, created_at, updated_at')
    .single();

  if (error) {
    handleOfficeDbError(error);
  }

  return mapOfficeRow(data);
}

export async function updateOffice({ userClient, tenantContext, officeId, payload }) {
  ensureSiteManagerAssigned(tenantContext, officeId);

  const updates = {};
  if (payload.name !== undefined) updates.name = payload.name;
  if (payload.city !== undefined) updates.city = payload.city;
  if (payload.country !== undefined) updates.country = payload.country;
  if (payload.timezone !== undefined) updates.timezone = payload.timezone;
  if (payload.isActive !== undefined) updates.is_active = payload.isActive;

  const { data, error } = await userClient
    .from('offices')
    .update(updates)
    .eq('tenant_id', tenantContext.tenantId)
    .eq('id', officeId)
    .select('id, tenant_id, code, name, city, country, timezone, is_active, created_at, updated_at')
    .maybeSingle();

  if (error) {
    handleOfficeDbError(error);
  }

  if (!data) {
    throw new AppError(404, 'OFFICE_NOT_FOUND', 'Office not found.');
  }

  return mapOfficeRow(data);
}
