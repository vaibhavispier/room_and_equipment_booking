import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * 50-user simultaneous booking conflict test against PostgreSQL.
 *
 * Requires:
 * - DATABASE_URL pointing to a PostgreSQL/Supabase test database with
 *   migrations 0001..0006 applied.
 * - Optional npm package `pg` installed in backend/.
 *
 * When DATABASE_URL is not configured, the test skips explicitly instead of
 * fabricating a passing result.
 */
test('50 simultaneous inserts for the same resource & slot produce exactly 1 success and 49 23P01 conflicts', async (t) => {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    t.skip('DATABASE_URL is not configured; live PostgreSQL concurrency test was not executed.');
    return;
  }

  let pg;
  try {
    pg = await import('pg');
  } catch {
    t.skip('Package "pg" is not installed yet; install it in backend/ before running this test.');
    return;
  }

  const { Pool } = pg;
  const pool = new Pool({ connectionString: databaseUrl, max: 50 });

  const tenantId = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
  const officeId = 'd1000000-0000-0000-0000-000000000001';
  const resourceId = 'd2000000-0000-0000-0000-000000000001';
  const userId = '40000000-0000-0000-0000-000000000001';
  const startAt = '2027-03-01T10:00:00.000Z';
  const endAt = '2027-03-01T11:00:00.000Z';
  const cleanupEndAt = '2027-03-01T11:15:00.000Z';

  try {
    await pool.query(
      `INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`,
      [userId, 'concurrency.test@test.local']
    );
    await pool.query(
      `INSERT INTO public.user_profiles (id, email, full_name)
       VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING`,
      [userId, 'concurrency.test@test.local', 'Concurrency Tester']
    );
    await pool.query(
      `INSERT INTO public.tenants (id, name, slug)
       VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING`,
      [tenantId, 'Concurrency Test Tenant', 'concurrency-test-tenant']
    );
    await pool.query(
      `INSERT INTO public.offices (id, tenant_id, code, name, city, country, timezone)
       VALUES ($1, $2, 'BLR', 'Test BLR', 'Bengaluru', 'India', 'Asia/Kolkata')
       ON CONFLICT (id) DO NOTHING`,
      [officeId, tenantId]
    );
    await pool.query(
      `INSERT INTO public.resources (id, tenant_id, office_id, type, code, name, is_restricted, cleanup_minutes)
       VALUES ($1, $2, $3, 'ROOM', 'CONC-1', 'Concurrency Room', false, 15)
       ON CONFLICT (id) DO NOTHING`,
      [resourceId, tenantId, officeId]
    );

    const attempts = Array.from({ length: 50 }, (_, idx) =>
      pool
        .query(
          `INSERT INTO public.bookings
             (tenant_id, office_id, resource_id, booked_by, title, start_at, end_at, cleanup_end_at, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'CONFIRMED')
           RETURNING id`,
          [tenantId, officeId, resourceId, userId, `Race Attempt ${idx + 1}`, startAt, endAt, cleanupEndAt]
        )
        .then((res) => ({ ok: true, id: res.rows[0].id }))
        .catch((err) => ({ ok: false, code: err.code, message: err.message }))
    );

    const results = await Promise.all(attempts);
    const successes = results.filter((r) => r.ok);
    const conflicts = results.filter((r) => !r.ok && r.code === '23P01');
    const unexpected = results.filter((r) => !r.ok && r.code !== '23P01');

    assert.equal(unexpected.length, 0, `Unexpected DB errors: ${JSON.stringify(unexpected)}`);
    assert.equal(successes.length, 1, `Expected exactly 1 success, got ${successes.length}`);
    assert.equal(conflicts.length, 49, `Expected exactly 49 exclusion violations (23P01), got ${conflicts.length}`);
  } finally {
    await pool.query(`DELETE FROM public.bookings WHERE tenant_id = $1`, [tenantId]);
    await pool.query(`DELETE FROM public.resources WHERE tenant_id = $1`, [tenantId]);
    await pool.query(`DELETE FROM public.offices WHERE tenant_id = $1`, [tenantId]);
    await pool.query(`DELETE FROM public.tenants WHERE id = $1`, [tenantId]);
    await pool.query(`DELETE FROM public.user_profiles WHERE id = $1`, [userId]);
    await pool.query(`DELETE FROM auth.users WHERE id = $1`, [userId]);
    await pool.end();
  }
});
