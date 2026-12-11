'use strict';
// Pruebas de seguridad. Mercado Pago se simula (no se hacen llamadas reales).
const assert = require('assert');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const os = require('os');

process.env.MP_ACCESS_TOKEN = 'TEST-fake';
process.env.MP_WEBHOOK_SECRET = 'secreto-de-prueba';
process.env.BASE_URL = 'https://trini.example';
process.env.ORDERS_FILE = path.join(os.tmpdir(), `orders-${process.pid}.json`);

let lastPreference = null;
let paymentToReturn = null;
const mpPath = require.resolve('mercadopago');
require.cache[mpPath] = { id: mpPath, filename: mpPath, loaded: true, exports: {
  MercadoPagoConfig: class {},
  Preference: class { async create({ body }) { lastPreference = body; return { id: 'pref-1', init_point: 'https://www.mercadopago.cl/checkout/v1/redirect?pref_id=pref-1' }; } },
  Payment: class { async get() { return paymentToReturn; } }
} };

const { app } = require('./server');
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}`;
const post = (url, body, headers = {}) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
const buyer = { name: 'Ana Pérez', email: 'ana@correo.cl', phone: '+56 9 1234 5678', address: 'Av. Siempre Viva 123, Providencia' };
let passed = 0;
const ok = async (name, fn) => { await fn(); passed++; console.log('  ✔', name); };

(async () => {
  let orderId, total;

  await ok('el precio enviado por el cliente se ignora (se usa el del catálogo)', async () => {
    const r = await post('/api/checkout', { items: [{ id: 1, quantity: 2, precio: 1, unit_price: 1 }], buyer });
    assert.strictEqual(r.status, 200);
    const j = await r.json(); orderId = j.orderId;
    assert.strictEqual(lastPreference.items[0].unit_price, 15990);
    assert.strictEqual(lastPreference.items[0].quantity, 2);
    assert.strictEqual(lastPreference.items[0].currency_id, 'CLP');
    assert.ok(j.url.startsWith('https://www.mercadopago.'));
    total = 15990 * 2;
  });

  await ok('rechaza cantidades negativas, cero, decimales y excesivas', async () => {
    for (const quantity of [-1, 0, 1.5, 11, '5; DROP', null]) {
      const r = await post('/api/checkout', { items: [{ id: 1, quantity }], buyer });
      assert.strictEqual(r.status, 400, `qty ${quantity}`);
    }
  });
  await ok('rechaza productos inexistentes y carrito vacío', async () => {
    assert.strictEqual((await post('/api/checkout', { items: [{ id: 999, quantity: 1 }], buyer })).status, 400);
    assert.strictEqual((await post('/api/checkout', { items: [], buyer })).status, 400);
  });
  await ok('rechaza datos de comprador inválidos', async () => {
    for (const b of [{ ...buyer, email: 'no-es-correo' }, { ...buyer, phone: 'abc' }, { ...buyer, name: '' }, { ...buyer, address: 'x' }]) {
      assert.strictEqual((await post('/api/checkout', { items: [{ id: 1, quantity: 1 }], buyer: b })).status, 400);
    }
  });
  await ok('honeypot anti-bots bloquea el envío', async () => {
    assert.strictEqual((await post('/api/checkout', { items: [{ id: 1, quantity: 1 }], buyer, website: 'spam.com' })).status, 400);
  });
  await ok('JSON malformado y cuerpos gigantes no tumban el servidor', async () => {
    const r = await fetch(base + '/api/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{malo' });
    assert.strictEqual(r.status, 400);
    const big = await post('/api/checkout', { items: [{ id: 1, quantity: 1 }], buyer, x: 'a'.repeat(20000) });
    assert.strictEqual(big.status, 413);
  });

  const sign = (dataId, reqId, secret = process.env.MP_WEBHOOK_SECRET) => {
    const ts = String(Date.now());
    const v1 = crypto.createHmac('sha256', secret).update(`id:${dataId};request-id:${reqId};ts:${ts};`).digest('hex');
    return { 'x-signature': `ts=${ts},v1=${v1}`, 'x-request-id': reqId };
  };
  const hook = (dataId, headers) => post(`/api/webhook?data.id=${dataId}&type=payment`, { type: 'payment', data: { id: dataId } }, headers);
  const status = async () => (await (await fetch(`${base}/api/order/${orderId}`)).json()).status;

  await ok('webhook sin firma o con firma falsa → 401 y no cambia el pedido', async () => {
    assert.strictEqual((await hook('123', {})).status, 401);
    assert.strictEqual((await hook('123', sign('123', 'r1', 'otro-secreto'))).status, 401);
    assert.strictEqual(await status(), 'pending');
  });
  await ok('webhook válido pero monto distinto → "review", no "paid"', async () => {
    paymentToReturn = { id: 123, status: 'approved', external_reference: orderId, transaction_amount: 100, currency_id: 'CLP' };
    assert.strictEqual((await hook('123', sign('123', 'r2'))).status, 200);
    assert.strictEqual(await status(), 'review');
  });
  await ok('webhook válido con monto correcto → "paid"', async () => {
    const r = await post('/api/checkout', { items: [{ id: 1, quantity: 2 }], buyer }); orderId = (await r.json()).orderId;
    paymentToReturn = { id: 456, status: 'approved', external_reference: orderId, transaction_amount: total, currency_id: 'CLP' };
    assert.strictEqual((await hook('456', sign('456', 'r3'))).status, 200);
    assert.strictEqual(await status(), 'paid');
  });
  await ok('un pago ya "paid" no se puede degradar con un webhook posterior', async () => {
    paymentToReturn = { id: 456, status: 'rejected', external_reference: orderId, transaction_amount: total, currency_id: 'CLP' };
    await hook('456', sign('456', 'r4'));
    assert.strictEqual(await status(), 'paid');
  });
  await ok('/api/order solo devuelve el estado (sin datos personales) y valida el formato', async () => {
    const j = await (await fetch(`${base}/api/order/${orderId}`)).json();
    assert.deepStrictEqual(Object.keys(j), ['status']);
    assert.strictEqual((await fetch(`${base}/api/order/../../etc/passwd`)).status, 404);
    assert.strictEqual((await fetch(`${base}/api/order/abc`)).status, 400);
  });
  await ok('archivos sensibles NO se publican (.env, orders.json, server.js, package.json)', async () => {
    for (const p of ['/server/.env', '/server/orders.json', '/server/server.js', '/.env', '/server/package.json', '/pages/../server/server.js', '/%2e%2e/server/.env']) {
      const r = await fetch(base + p); assert.strictEqual(r.status, 404, p);
    }
  });
  await ok('el sitio y la tienda sí se sirven', async () => {
    for (const p of ['/', '/pages/tienda.html', '/pages/carrito.html', '/data/productos.json', '/js/carrito.js']) {
      assert.strictEqual((await fetch(base + p)).status, 200, p);
    }
  });
  await ok('cabeceras de seguridad (CSP, HSTS, nosniff, anti-clickjacking)', async () => {
    const r = await fetch(base + '/pages/carrito.html'); const h = r.headers;
    assert.ok(h.get('content-security-policy').includes("script-src 'self'"));
    assert.ok(h.get('content-security-policy').includes("frame-ancestors 'none'"));
    assert.ok(h.get('strict-transport-security'));
    assert.strictEqual(h.get('x-content-type-options'), 'nosniff');
    assert.strictEqual(h.get('x-powered-by'), null);
  });
  await ok('límite de intentos (rate limit) activo en /api/checkout', async () => {
    let last; for (let i = 0; i < 20; i++) last = await post('/api/checkout', { items: [] , buyer });
    assert.strictEqual(last.status, 429);
  });

  console.log(`\n${passed} pruebas OK`);
  server.close(); fs.rmSync(process.env.ORDERS_FILE, { force: true });
})().catch((e) => { console.error('\n✘ FALLÓ:', e.message); process.exit(1); });
