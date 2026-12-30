const test = require('node:test');
const assert = require('node:assert/strict');
const gateway = require('../server/src/services/zarinpal');

function withEnv(values, fn) {
  const before = {};
  for (const key of Object.keys(values)) { before[key] = process.env[key]; if (values[key] === null) delete process.env[key]; else process.env[key] = values[key]; }
  try { return fn(); }
  finally { for (const key of Object.keys(values)) { if (before[key] === undefined) delete process.env[key]; else process.env[key] = before[key]; } }
}

test('Sandbox API and StartPay URLs are selected from one switch', () => withEnv({ ZARINPAL_SANDBOX:'true', ZARINPAL_MERCHANT_ID:'sandbox-id', ZARINPAL_API_BASE_URL:'https://ignore.example/api' }, () => {
  assert.equal(gateway.apiBaseUrl(), gateway.SANDBOX_API_BASE);
  assert.equal(gateway.startPayUrl('A000000000000000000000000000000000'), 'https://sandbox.zarinpal.com/pg/StartPay/A000000000000000000000000000000000');
}));

test('Production API base can be configured and StartPay uses the production page', () => withEnv({ ZARINPAL_SANDBOX:'false', ZARINPAL_MERCHANT_ID:'live-id', ZARINPAL_API_BASE_URL:'https://payment.zarinpal.com/pg/v4/payment', ZARINPAL_STARTPAY_BASE_URL:null }, () => {
  assert.equal(gateway.apiBaseUrl(), 'https://payment.zarinpal.com/pg/v4/payment');
  assert.equal(gateway.startPayUrl('A123'), 'https://www.zarinpal.com/pg/StartPay/A123');
}));

test('Gateway request sends Rial amount, merchant id and callback', async () => withEnv({ ZARINPAL_SANDBOX:'true', ZARINPAL_MERCHANT_ID:'merchant-test' }, async () => {
  let called;
  const fakeFetch = async (url, options) => { called = {url, options}; return { ok:true, json:async()=>({data:{code:100,authority:'A123'}}) }; };
  const response = await gateway.requestPayment({ amountRial:1250000, callbackUrl:'https://nobatino.example/api/callback', description:'پرداخت نوبت', metadata:{mobile:'09120000000'} }, fakeFetch);
  assert.equal(called.url, `${gateway.SANDBOX_API_BASE}/request.json`);
  assert.deepEqual(JSON.parse(called.options.body), { merchant_id:'merchant-test', amount:1250000, currency:'IRR', description:'پرداخت نوبت', callback_url:'https://nobatino.example/api/callback', metadata:{mobile:'09120000000'} });
  assert.equal(response.data.code,100);
}));

test('Verify uses exactly the persisted Rial amount and authority', async () => withEnv({ ZARINPAL_SANDBOX:'true', ZARINPAL_MERCHANT_ID:'merchant-test' }, async () => {
  let sent;
  const fakeFetch = async (_url, options) => { sent = JSON.parse(options.body); return { ok:true, json:async()=>({data:{code:101,ref_id:987654}}) }; };
  const response = await gateway.verifyPayment({ amountRial:250000, authority:'A987' }, fakeFetch);
  assert.deepEqual(sent, { merchant_id:'merchant-test', amount:250000, authority:'A987' });
  assert.equal(response.data.code,101);
}));

test('Missing merchant id blocks payment requests', async () => withEnv({ ZARINPAL_SANDBOX:'true', ZARINPAL_MERCHANT_ID:null }, async () => {
  await assert.rejects(() => gateway.requestPayment({amountRial:1000,callbackUrl:'https://example.com/cb'}), error => error.code === 'GATEWAY_NOT_CONFIGURED');
}));

test('Non-HTTPS API overrides are rejected', () => withEnv({ ZARINPAL_SANDBOX:'false', ZARINPAL_MERCHANT_ID:'merchant-test', ZARINPAL_API_BASE_URL:'http://unsafe.example/api' }, () => {
  assert.throws(() => gateway.apiBaseUrl(), error => error.code === 'INVALID_GATEWAY_URL');
}));


test('Sandbox permits localhost callback URL, while production requires public HTTPS', () => withEnv({ ZARINPAL_SANDBOX:'true', ZARINPAL_MERCHANT_ID:'merchant-test', APP_ORIGIN:'http://localhost:3000' }, () => {
  assert.equal(gateway.callbackUrl('/api/appointments/zarinpal/callback'), 'http://localhost:3000/api/appointments/zarinpal/callback');
  process.env.ZARINPAL_SANDBOX = 'false';
  assert.throws(() => gateway.callbackUrl('/api/appointments/zarinpal/callback'), error => error.code === 'PUBLIC_HTTPS_ORIGIN_REQUIRED');
}));

test('Production callback URL accepts a public HTTPS origin', () => withEnv({ ZARINPAL_SANDBOX:'false', ZARINPAL_MERCHANT_ID:'merchant-live', APP_ORIGIN:'https://booking.example.com' }, () => {
  assert.equal(gateway.callbackUrl('/api/appointments/zarinpal/callback'), 'https://booking.example.com/api/appointments/zarinpal/callback');
}));
