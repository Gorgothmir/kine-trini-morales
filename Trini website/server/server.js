'use strict';

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { MercadoPagoConfig, Preference, Payment } = require('mercadopago');

const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT) || 3000;
const BASE_URL = (process.env.BASE_URL || `http://localhost:${PORT}`).replace(/\/+$/, '');
const IS_HTTPS = BASE_URL.startsWith('https://');
const ORDERS_FILE = process.env.ORDERS_FILE || path.join(__dirname, 'orders.json');

const MAX_QTY = 10;
const MAX_LINES = 20;

/* ---------- Catálogo (única fuente de verdad de precios) ---------- */
function loadCatalog() {
  const raw = fs.readFileSync(path.join(ROOT, 'data', 'productos.json'), 'utf8');
  return new Map(JSON.parse(raw).map((p) => [Number(p.id), p]));
}

/* ---------- Pedidos (JSON atómico; cámbialo por una BD si crece) ---------- */
function readOrders() {
  try { return JSON.parse(fs.readFileSync(ORDERS_FILE, 'utf8')); } catch { return {}; }
}
function writeOrders(orders) {
  const tmp = `${ORDERS_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(orders, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, ORDERS_FILE);
}

/* ---------- Mercado Pago ---------- */
let mpClient;
function mp() {
  if (!mpClient) {
    mpClient = new MercadoPagoConfig({
      accessToken: process.env.MP_ACCESS_TOKEN,
      options: { timeout: 8000 }
    });
  }
  return mpClient;
}

/* ---------- Validación ---------- */
const clean = (v, max) =>
  typeof v === 'string' ? v.replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, max) : '';
const EMAIL_RE = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']{2,}$/;
const PHONE_RE = /^\+?[\d\s()-]{8,20}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function validateOrder(body, catalog) {
  if (!body || typeof body !== 'object') return { error: 'Solicitud inválida.' };
  if (body.website) return { error: 'Solicitud inválida.' }; // honeypot anti-bots

  const { items, buyer } = body;
  if (!Array.isArray(items) || items.length === 0 || items.length > MAX_LINES) {
    return { error: 'Tu carrito está vacío o es inválido.' };
  }

  // El cliente solo envía id + cantidad. El precio SIEMPRE sale del catálogo.
  const merged = new Map();
  for (const it of items) {
    const id = Number(it && it.id);
    const qty = Number(it && it.quantity);
    if (!Number.isInteger(id) || !Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) {
      return { error: 'Cantidad o producto inválido.' };
    }
    if (!catalog.has(id)) return { error: 'Uno de los productos ya no está disponible.' };
    const total = (merged.get(id) || 0) + qty;
    if (total > MAX_QTY) return { error: `Máximo ${MAX_QTY} unidades por producto.` };
    merged.set(id, total);
  }

  const b = buyer || {};
  const buyerData = {
    name: clean(b.name, 80),
    email: clean(b.email, 120).toLowerCase(),
    phone: clean(b.phone, 20),
    address: clean(b.address, 160),
    notes: clean(b.notes, 300)
  };
  if (buyerData.name.length < 2) return { error: 'Ingresa tu nombre.' };
  if (!EMAIL_RE.test(buyerData.email)) return { error: 'Ingresa un correo válido.' };
  if (!PHONE_RE.test(buyerData.phone)) return { error: 'Ingresa un teléfono válido.' };
  if (buyerData.address.length < 5) return { error: 'Ingresa una dirección válida.' };

  const lines = [...merged].map(([id, quantity]) => {
    const p = catalog.get(id);
    return { id, title: String(p.nombre).slice(0, 120), quantity, unit_price: Math.round(Number(p.precio)) };
  });
  if (lines.some((l) => !Number.isFinite(l.unit_price) || l.unit_price <= 0)) {
    return { error: 'Producto no disponible.' };
  }
  const total = lines.reduce((s, l) => s + l.unit_price * l.quantity, 0);
  return { lines, buyer: buyerData, total };
}

/* ---------- Firma del webhook (x-signature) ---------- */
function verifySignature(req) {
  const secret = process.env.MP_WEBHOOK_SECRET;
  const header = req.get('x-signature');
  const requestId = req.get('x-request-id');
  const dataId = req.query['data.id'];
  if (!secret || !header || !requestId || typeof dataId !== 'string') return false;

  const parts = Object.fromEntries(
    header.split(',').map((kv) => kv.split('=').map((s) => s.trim())).filter((a) => a.length === 2)
  );
  if (!parts.ts || !parts.v1) return false;

  const id = /^[a-z0-9]+$/i.test(dataId) ? dataId.toLowerCase() : dataId;
  const manifest = `id:${id};request-id:${requestId};ts:${parts.ts};`;
  const expected = crypto.createHmac('sha256', secret).update(manifest).digest('hex');

  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(parts.v1, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/* ---------- App ---------- */
const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);

app.use(
  helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        'default-src': ["'self'"],
        'script-src': ["'self'"],
        'style-src': ["'self'", 'https://fonts.googleapis.com', 'https://cdnjs.cloudflare.com'],
        'font-src': ["'self'", 'https://fonts.gstatic.com', 'https://cdnjs.cloudflare.com'],
        'img-src': ["'self'", 'data:', 'https://images.unsplash.com'],
        'connect-src': ["'self'"],
        'form-action': ["'self'"],
        'frame-ancestors': ["'none'"],
        'object-src': ["'none'"],
        'base-uri': ["'self'"],
        'upgrade-insecure-requests': IS_HTTPS ? [] : null
      }
    },
    hsts: IS_HTTPS ? { maxAge: 31536000, includeSubDomains: true } : false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' }
  })
);
app.use(express.json({ limit: '10kb' }));

// Solo se publican estas rutas. /server (con .env y orders.json) NUNCA se sirve.
app.get('/', (_req, res) => res.sendFile(path.join(ROOT, 'index.html')));
for (const f of ['styles.css', 'jscript.js']) {
  app.get(`/${f}`, (_req, res) => res.sendFile(path.join(ROOT, f)));
}
for (const dir of ['pages', 'css', 'js', 'images', 'data', 'assets']) {
  app.use(`/${dir}`, express.static(path.join(ROOT, dir), { dotfiles: 'ignore', index: false }));
}

const checkoutLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiados intentos. Espera unos minutos.' }
});
const lookupLimiter = rateLimit({ windowMs: 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false });

app.post('/api/checkout', checkoutLimiter, async (req, res) => {
  try {
    const result = validateOrder(req.body, loadCatalog());
    if (result.error) return res.status(400).json({ error: result.error });

    const orderId = crypto.randomUUID();
    const preference = await new Preference(mp()).create({
      body: {
        items: result.lines.map((l) => ({
          id: String(l.id), title: l.title, quantity: l.quantity,
          unit_price: l.unit_price, currency_id: 'CLP'
        })),
        payer: { name: result.buyer.name, email: result.buyer.email },
        external_reference: orderId,
        back_urls: {
          success: `${BASE_URL}/pages/pago-resultado.html`,
          pending: `${BASE_URL}/pages/pago-resultado.html`,
          failure: `${BASE_URL}/pages/pago-resultado.html`
        },
        ...(IS_HTTPS && {
          auto_return: 'approved',
          notification_url: `${BASE_URL}/api/webhook`
        }),
        statement_descriptor: 'TRINI'
      }
    });

    const orders = readOrders();
    orders[orderId] = {
      id: orderId, status: 'pending', total: result.total, lines: result.lines,
      buyer: result.buyer, preferenceId: preference.id, createdAt: new Date().toISOString()
    };
    writeOrders(orders);

    res.json({ orderId, url: preference.init_point });
  } catch (err) {
    console.error('checkout error:', err && err.message);
    res.status(502).json({ error: 'No pudimos iniciar el pago. Intenta nuevamente.' });
  }
});

app.post('/api/webhook', async (req, res) => {
  if (!verifySignature(req)) return res.sendStatus(401);
  try {
    const type = req.body && req.body.type;
    if (type !== 'payment') return res.sendStatus(200);

    // Nunca confiamos en el cuerpo: consultamos el pago directo a Mercado Pago.
    const payment = await new Payment(mp()).get({ id: String(req.query['data.id']) });
    const orders = readOrders();
    const order = orders[payment.external_reference];
    if (!order) return res.sendStatus(200);

    if (order.status !== 'paid') {
      if (payment.status === 'approved') {
        const ok = payment.currency_id === 'CLP' && Number(payment.transaction_amount) === order.total;
        order.status = ok ? 'paid' : 'review';
        if (!ok) console.warn(`Pedido ${order.id}: monto no coincide`);
        order.paymentId = String(payment.id);
        order.paidAt = new Date().toISOString();
      } else {
        order.status = String(payment.status || 'pending');
      }
      writeOrders(orders);
    }
    res.sendStatus(200);
  } catch (err) {
    console.error('webhook error:', err && err.message);
    res.sendStatus(500); // Mercado Pago reintenta
  }
});

app.get('/api/order/:ref', lookupLimiter, (req, res) => {
  const ref = req.params.ref;
  if (!UUID_RE.test(ref)) return res.status(400).json({ error: 'Referencia inválida.' });
  const order = readOrders()[ref];
  if (!order) return res.status(404).json({ error: 'Pedido no encontrado.' });
  res.json({ status: order.status }); // solo el estado, ningún dato personal
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'No encontrado.' }));
app.use((_req, res) => res.status(404).send('Página no encontrada'));
app.use((err, _req, res, _next) => {
  if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON inválido.' });
  if (err && err.type === 'entity.too.large') return res.status(413).json({ error: 'Solicitud demasiado grande.' });
  console.error(err && err.message);
  res.status(500).json({ error: 'Error interno.' });
});

module.exports = { app, validateOrder, verifySignature };

if (require.main === module) {
  if (!process.env.MP_ACCESS_TOKEN || !process.env.MP_WEBHOOK_SECRET) {
    console.error('Faltan MP_ACCESS_TOKEN o MP_WEBHOOK_SECRET en server/.env');
    process.exit(1);
  }
  app.listen(PORT, () => console.log(`TRINI corriendo en ${BASE_URL}`));
}
