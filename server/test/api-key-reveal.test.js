const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const models = require('../models');
const ApiKeyController = require('../controllers/ApiKeyController');
const { encryptApiKey, decryptApiKey } = require('../helpers/apiKeyCrypto');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';

function response() {
  return {
    statusCode: 200,
    body: null,
    headers: {},
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    set(name, value) { this.headers[name] = value; return this; }
  };
}

async function setup(t, { keyEncrypted } = {}) {
  ApiKeyController._resetRevealFailures();
  const user = { passwordHash: await bcrypt.hash('secret123', 4) };
  const apiKey = {
    id: 3,
    userId: 7,
    name: 'Loja',
    expiresAt: null,
    keyEncrypted: keyEncrypted === undefined ? encryptApiKey('raw-token-value') : keyEncrypted
  };
  t.mock.method(models.User, 'findByPk', async () => user);
  const findKey = t.mock.method(models.ApiKey, 'findOne', async ({ where }) =>
    where.userId === 7 && Number(where.id) === 3 ? apiKey : null);
  return { findKey };
}

function request(password, id = '3') {
  return { user: { userId: 7 }, params: { id }, body: { password } };
}

test('encryption round-trips and does not store the token in clear', () => {
  const payload = encryptApiKey('raw-token-value');
  assert.ok(!payload.includes('raw-token-value'));
  assert.equal(decryptApiKey(payload), 'raw-token-value');
});

test('correct password reveals the token', async (t) => {
  await setup(t);
  const res = response();
  await ApiKeyController.reveal(request('secret123'), res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.token, 'raw-token-value');
  assert.equal(res.headers['Cache-Control'], 'no-store');
});

test('wrong or missing password never reveals the token', async (t) => {
  const { findKey } = await setup(t);
  const wrong = response();
  await ApiKeyController.reveal(request('nope'), wrong);
  assert.equal(wrong.statusCode, 403);
  assert.equal(wrong.body.token, undefined);
  const missing = response();
  await ApiKeyController.reveal(request(''), missing);
  assert.equal(missing.statusCode, 400);
  assert.equal(findKey.mock.callCount(), 0);
});

test('repeated wrong passwords are blocked', async (t) => {
  await setup(t);
  for (let i = 0; i < 5; i += 1) {
    await ApiKeyController.reveal(request('nope'), response());
  }
  const res = response();
  await ApiKeyController.reveal(request('secret123'), res);
  assert.equal(res.statusCode, 429);
});

test('another user key is not found and legacy keys cannot be revealed', async (t) => {
  await setup(t, { keyEncrypted: null });
  const other = response();
  await ApiKeyController.reveal(request('secret123', '99'), other);
  assert.equal(other.statusCode, 404);
  const legacy = response();
  await ApiKeyController.reveal(request('secret123'), legacy);
  assert.equal(legacy.statusCode, 409);
});
