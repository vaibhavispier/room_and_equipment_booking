import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';

const app = createApp();

test('GET /api/v1/health returns 200 ok with X-Request-Id header', async () => {
  const res = await request(app).get('/api/v1/health').expect(200);

  assert.ok(res.headers['x-request-id']);
  assert.equal(res.body.requestId, res.headers['x-request-id']);
  assert.equal(res.body.data.status, 'ok');
  assert.equal(res.body.data.service, 'room-and-equipment-booking-api');
  assert.equal(typeof res.body.data.supabaseConfigured, 'boolean');
  assert.ok(res.body.data.timestamp);
});

test('GET /api/v1/health preserves incoming X-Request-Id', async () => {
  const res = await request(app)
    .get('/api/v1/health')
    .set('X-Request-Id', 'req-test-123')
    .expect(200);

  assert.equal(res.headers['x-request-id'], 'req-test-123');
  assert.equal(res.body.requestId, 'req-test-123');
});

test('Unknown route returns 404 in standard error envelope', async () => {
  const res = await request(app).get('/api/v1/does-not-exist').expect(404);

  assert.equal(res.body.error.code, 'NOT_FOUND');
  assert.ok(res.body.error.requestId);
  assert.match(res.body.error.message, /Route not found/);
});
