import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createOfficeSchema,
  isValidIanaTimezone,
  updateOfficeSchema,
} from '../../src/validations/officeValidations.js';
import {
  createResourceSchema,
  updateResourceSchema,
  updateResourceStatusSchema,
} from '../../src/validations/resourceValidations.js';

const OFFICE_ID = 'a1000000-0000-0000-0000-000000000001';

test('isValidIanaTimezone accepts Bengaluru, London, New York and rejects invalid zones', () => {
  assert.equal(isValidIanaTimezone('Asia/Kolkata'), true);
  assert.equal(isValidIanaTimezone('Europe/London'), true);
  assert.equal(isValidIanaTimezone('America/New_York'), true);
  assert.equal(isValidIanaTimezone('Mars/Olympus'), false);
});

test('createOfficeSchema normalizes code and rejects unknown fields', () => {
  const valid = createOfficeSchema.safeParse({
    code: 'blr',
    name: 'Bengaluru HQ',
    city: 'Bengaluru',
    country: 'India',
    timezone: 'Asia/Kolkata',
  });
  assert.equal(valid.success, true);
  assert.equal(valid.data.code, 'BLR');
  assert.equal(valid.data.isActive, true);

  const extra = createOfficeSchema.safeParse({
    code: 'LDN',
    name: 'London Office',
    city: 'London',
    country: 'UK',
    timezone: 'Europe/London',
    tenantId: 'injected',
  });
  assert.equal(extra.success, false);
});

test('updateOfficeSchema rejects empty update payload', () => {
  assert.equal(updateOfficeSchema.safeParse({}).success, false);
  assert.equal(updateOfficeSchema.safeParse({ name: 'Renamed' }).success, true);
});

test('createResourceSchema validates capacity, cleanupMinutes >= 15, and attributes', () => {
  const ok = createResourceSchema.safeParse({
    officeId: OFFICE_ID,
    type: 'ROOM',
    code: 'conf-a',
    name: 'Conference A',
    capacity: 12,
    location: 'Floor 3',
    category: 'Meeting Room',
    isRestricted: false,
    cleanupMinutes: 15,
    attributes: { whiteboard: true, tvInches: 75 },
  });
  assert.equal(ok.success, true);
  assert.equal(ok.data.code, 'CONF-A');

  const badCleanup = createResourceSchema.safeParse({
    officeId: OFFICE_ID,
    type: 'ROOM',
    code: 'RM-1',
    name: 'Room 1',
    cleanupMinutes: 10,
  });
  assert.equal(badCleanup.success, false);

  const badCapacity = createResourceSchema.safeParse({
    officeId: OFFICE_ID,
    type: 'ROOM',
    code: 'RM-1',
    name: 'Room 1',
    capacity: -5,
  });
  assert.equal(badCapacity.success, false);
});

test('updateResourceSchema and updateResourceStatusSchema enforce required fields', () => {
  assert.equal(updateResourceSchema.safeParse({}).success, false);
  assert.equal(updateResourceSchema.safeParse({ isRestricted: true }).success, true);
  assert.equal(updateResourceStatusSchema.safeParse({ isActive: false }).success, true);
  assert.equal(updateResourceStatusSchema.safeParse({ isActive: 'no' }).success, false);
});
