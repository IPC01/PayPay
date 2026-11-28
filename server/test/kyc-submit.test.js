const test = require('node:test');
const assert = require('node:assert/strict');
const models = require('../models');
const KycController = require('../controllers/KycController');

function response() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

function kycRow(data) {
  return {
    id: 'kyc-1',
    userId: 7,
    termsAccepted: true,
    ...data,
    async update(values) { Object.assign(this, values); return this; }
  };
}

function setup(t, kyc, documentCount = 1) {
  t.mock.method(models.Kyc, 'findOne', async () => kyc);
  t.mock.method(models.KycDocument, 'count', async () => documentCount);
  t.mock.method(models.User, 'findAll', async () => []);
  return { req: { user: { userId: 7, email: 'client@example.test' }, body: {} }, res: response() };
}

test('individual KYC only needs name, surname and main phone plus a PDF', async (t) => {
  const kyc = kycRow({ type: 'INDIVIDUAL', firstName: 'Ana', lastName: 'Mucavele', phonePrimary: '841234567' });
  const { req, res } = setup(t, kyc);
  await KycController.submitKyc(req, res);
  assert.equal(res.statusCode, 200);
  assert.equal(kyc.status, 'PENDING');
});

test('business KYC requires trade name, website and economic sector', async (t) => {
  const kyc = kycRow({ type: 'BUSINESS', tradeName: 'Loja X', website: '', economicSector: 'Comércio a retalho' });
  const { req, res } = setup(t, kyc);
  await KycController.submitKyc(req, res);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /Website/);
  assert.notEqual(kyc.status, 'PENDING');
});

test('KYC cannot be submitted without any PDF document', async (t) => {
  const kyc = kycRow({ type: 'INDIVIDUAL', firstName: 'Ana', lastName: 'Mucavele', phonePrimary: '841234567' });
  const { req, res } = setup(t, kyc, 0);
  await KycController.submitKyc(req, res);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /documento/);
});

test('saving a draft keeps only the basic fields of the chosen type', async (t) => {
  let saved = null;
  t.mock.method(models.Kyc, 'findOne', async () => null);
  t.mock.method(models.Kyc, 'create', async (values) => { saved = values; return values; });
  const res = response();
  await KycController.upsertKyc({
    user: { userId: 7 },
    body: { type: 'BUSINESS', tradeName: ' Loja X ', website: 'https://x.co.mz', economicSector: 'Turismo', iban: 'MZ59', firstName: 'Ana' }
  }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(saved.tradeName, 'Loja X');
  assert.equal(saved.iban, undefined);
  assert.equal(saved.firstName, undefined);
});
