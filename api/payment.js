'use strict';

/**
 * /api/payment — PhonePe Standard Checkout (hosted "PAY_PAGE").
 *
 * One Serverless Function, routed by ?action= to stay within Vercel's
 * Hobby-plan function limit:
 *   initiate  POST  create a pending payment + return the PhonePe redirect URL
 *   status    GET   look up a payment's status (used by the return page)
 *   callback  POST  PhonePe server-to-server callback → finalise + save booking
 *
 * The per-person price is ALWAYS read from the Turso `treks` table (never the
 * browser) and multiplied by the number of people. The trek registration is
 * saved only after the payment succeeds.
 *
 * Configuration (env vars) — defaults are PhonePe's public UAT/sandbox creds
 * so testing works out of the box; set real values for production:
 *   PHONEPE_ENV          UAT | PROD              (default UAT)
 *   PHONEPE_MERCHANT_ID  merchant id             (default PGTESTPAYUAT)
 *   PHONEPE_SALT_KEY     salt key                (default public UAT key)
 *   PHONEPE_SALT_INDEX   salt index              (default 1)
 *   PUBLIC_BASE_URL      https origin of the site (else derived from request)
 */

const crypto = require('crypto');
const https = require('https');
const {
  getTrekBySlug, createPayment, getPaymentByTxn, updatePaymentStatus,
  saveTrekRegistration,
} = require('../lib/db');
const { sendConfirmationEmail } = require('../lib/email');

// ── config ────────────────────────────────────────────────────────────────────
const IS_PROD = String(process.env.PHONEPE_ENV || 'UAT').toUpperCase() === 'PROD';
const HOST = IS_PROD
  ? 'https://api.phonepe.com/apis/hermes'
  : 'https://api-preprod.phonepe.com/apis/pg-sandbox';
const MERCHANT_ID = process.env.PHONEPE_MERCHANT_ID || 'PGTESTPAYUAT';
const SALT_KEY = process.env.PHONEPE_SALT_KEY || '099eb0cd-02cf-4e2a-8aca-3e6c6aff0399';
const SALT_INDEX = process.env.PHONEPE_SALT_INDEX || '1';

// ── helpers ───────────────────────────────────────────────────────────────────
function clean(v, max) {
  if (typeof v !== 'string') return v == null ? '' : String(v);
  return v.trim().slice(0, max || 300);
}
function toIntOrNull(v) {
  if (v === undefined || v === null || v === '') return null;
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : null;
}
function sha256(str) {
  return crypto.createHash('sha256').update(str).digest('hex');
}
function baseUrl(req) {
  if (process.env.PUBLIC_BASE_URL) return String(process.env.PUBLIC_BASE_URL).replace(/\/$/, '');
  const proto = (req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  return `${proto}://${host}`;
}

// Minimal HTTPS JSON POST/GET (no external deps).
function httpsJson(method, url, headers, bodyStr) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(url); } catch (e) { return reject(e); }
    const opts = {
      method,
      hostname: u.hostname,
      path: u.pathname + u.search,
      headers: Object.assign({ 'Content-Type': 'application/json', accept: 'application/json' }, headers || {}),
    };
    const r = https.request(opts, (resp) => {
      let data = '';
      resp.on('data', (c) => (data += c));
      resp.on('end', () => {
        let json = null;
        try { json = JSON.parse(data); } catch (e) { /* leave null */ }
        resolve({ status: resp.statusCode, json, raw: data });
      });
    });
    r.on('error', reject);
    if (bodyStr) r.write(bodyStr);
    r.end();
  });
}

// The price a trek is actually charged at (mirrors the trek card: early-bird
// price when it's set and lower than the regular price).
function perPersonPrice(trek) {
  const price = Number(trek.price) || 0;
  const early = Number(trek.early_bird) || 0;
  if (early > 0 && early < price) return early;
  return price;
}

// ── initiate ───────────────────────────────────────────────────────────────────
async function handleInitiate(req, res) {
  const body = req.body || {};

  // Honeypot: bots fill hidden "website" field.
  if (typeof body.website === 'string' && body.website.trim() !== '') {
    return res.status(400).json({ ok: false, error: 'Invalid request.' });
  }

  const slug = clean(body.slug, 90).toLowerCase();
  const people = Math.max(1, Math.min(toIntOrNull(body.people) || 1, 50));
  const name = clean(body.name, 120);
  const email = clean(body.email, 160).toLowerCase();
  const phone = clean(body.phone, 40);

  if (!slug) return res.status(400).json({ ok: false, error: 'Missing trek.' });
  if (name.length < 2) return res.status(400).json({ ok: false, error: 'Please enter your name.' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ ok: false, error: 'Please enter a valid email.' });

  let trek;
  try {
    trek = await getTrekBySlug(slug);
  } catch (e) {
    return res.status(500).json({ ok: false, error: 'Could not look up the trek right now.' });
  }
  if (!trek) return res.status(404).json({ ok: false, error: 'Online payment is not available for this trek yet.' });

  const unit = perPersonPrice(trek);
  if (!unit || unit <= 0) return res.status(400).json({ ok: false, error: 'This trek has no online price set.' });

  const amountPaise = unit * people * 100; // PhonePe expects the amount in paise.
  const merchantTxnId = 'SS' + Date.now() + crypto.randomBytes(4).toString('hex');

  // Persist the registration details so we can save the booking on success.
  const payload = {
    name, email, phone,
    people: people,
    city: clean(body.city, 120),
    tshirt_size: clean(body.tShirtSize || body.tshirt_size, 20),
    emergency_contact: clean(body.emergencyContact || body.emergency_contact, 160),
    message: clean(body.message, 2000),
    trek: trek.name,
  };

  try {
    await createPayment({
      merchant_txn_id: merchantTxnId,
      provider: 'phonepe',
      trek: trek.name,
      trek_slug: slug,
      amount: amountPaise,
      people: people,
      payload: payload,
    });
  } catch (e) {
    console.error('Failed to record payment:', (e && e.message) || e);
    return res.status(500).json({ ok: false, error: 'Could not start the payment. Please try again.' });
  }

  const origin = baseUrl(req);
  const payReq = {
    merchantId: MERCHANT_ID,
    merchantTransactionId: merchantTxnId,
    merchantUserId: 'USER' + crypto.createHash('md5').update(email).digest('hex').slice(0, 20),
    amount: amountPaise,
    redirectUrl: origin + '/payment-status?txn=' + encodeURIComponent(merchantTxnId),
    redirectMode: 'REDIRECT',
    callbackUrl: origin + '/api/payment?action=callback',
    mobileNumber: phone.replace(/[^\d]/g, '').slice(-10) || undefined,
    paymentInstrument: { type: 'PAY_PAGE' },
  };

  const base64Body = Buffer.from(JSON.stringify(payReq)).toString('base64');
  const path = '/pg/v1/pay';
  const xVerify = sha256(base64Body + path + SALT_KEY) + '###' + SALT_INDEX;

  try {
    const resp = await httpsJson('POST', HOST + path, { 'X-VERIFY': xVerify }, JSON.stringify({ request: base64Body }));
    const redirectUrl =
      resp.json && resp.json.data && resp.json.data.instrumentResponse &&
      resp.json.data.instrumentResponse.redirectInfo &&
      resp.json.data.instrumentResponse.redirectInfo.url;
    if (!resp.json || resp.json.success !== true || !redirectUrl) {
      console.error('PhonePe pay init failed:', resp.status, resp.raw);
      const msg = (resp.json && resp.json.message) || 'Payment gateway did not accept the request.';
      return res.status(502).json({ ok: false, error: msg });
    }
    return res.json({ ok: true, redirectUrl, txn: merchantTxnId, amount: amountPaise, unit, people });
  } catch (err) {
    console.error('PhonePe pay init error:', (err && err.message) || err);
    return res.status(502).json({ ok: false, error: 'Could not reach the payment gateway. Please try again.' });
  }
}

// ── status check + finalisation ─────────────────────────────────────────────────
async function fetchAndFinalise(merchantTxnId) {
  const payment = await getPaymentByTxn(merchantTxnId);
  if (!payment) return { ok: false, error: 'Unknown transaction.', notFound: true };

  // Already finalised — return the stored outcome.
  if (payment.status === 'SUCCESS') return { ok: true, status: 'SUCCESS', payment };
  if (payment.status === 'FAILED') return { ok: true, status: 'FAILED', payment };

  const path = '/pg/v1/status/' + MERCHANT_ID + '/' + merchantTxnId;
  const xVerify = sha256(path + SALT_KEY) + '###' + SALT_INDEX;
  const resp = await httpsJson('GET', HOST + path, { 'X-VERIFY': xVerify, 'X-MERCHANT-ID': MERCHANT_ID });

  const code = resp.json && resp.json.code;
  const success = resp.json && resp.json.success === true && code === 'PAYMENT_SUCCESS';
  const providerTxnId =
    (resp.json && resp.json.data && (resp.json.data.transactionId || resp.json.data.providerReferenceId)) || null;

  if (success) {
    // Save the trek registration exactly once, then mark the payment SUCCESS.
    let registrationId = payment.registration_id || null;
    if (!registrationId) {
      try {
        const p = payment.payload ? JSON.parse(payment.payload) : {};
        const saved = await saveTrekRegistration({
          name: p.name, email: p.email, phone: p.phone,
          people: p.people, city: p.city, tshirt_size: p.tshirt_size,
          emergency_contact: p.emergency_contact, trek: p.trek, message: p.message,
          payment_status: 'paid',
          amount: payment.amount != null ? Math.round(Number(payment.amount) / 100) : null,
        });
        registrationId = saved.id;
        // Confirmation email (best-effort).
        sendConfirmationEmail({ name: p.name, email: p.email, subject: p.trek, details: { people: p.people } }).catch(function () {});
      } catch (e) {
        console.error('Failed to save booking after payment:', (e && e.message) || e);
      }
    }
    await updatePaymentStatus(merchantTxnId, { status: 'SUCCESS', provider_txn_id: providerTxnId, registration_id: registrationId });
    return { ok: true, status: 'SUCCESS', payment: await getPaymentByTxn(merchantTxnId) };
  }

  // Not successful — treat a definitive failure as FAILED, otherwise keep PENDING.
  const pending = code === 'PAYMENT_PENDING';
  if (!pending) {
    await updatePaymentStatus(merchantTxnId, { status: 'FAILED', provider_txn_id: providerTxnId });
    return { ok: true, status: 'FAILED', payment: await getPaymentByTxn(merchantTxnId) };
  }
  return { ok: true, status: 'PENDING', payment };
}

async function handleStatus(req, res) {
  const txn = clean((req.query && req.query.txn) || '', 80);
  if (!txn) return res.status(400).json({ ok: false, error: 'Missing transaction id.' });
  try {
    const result = await fetchAndFinalise(txn);
    if (result.notFound) return res.status(404).json({ ok: false, error: result.error });
    const p = result.payment || {};
    return res.json({
      ok: true,
      status: result.status,
      trek: p.trek || null,
      people: p.people || null,
      amount: p.amount != null ? p.amount : null, // paise
    });
  } catch (err) {
    console.error('Payment status error:', (err && err.message) || err);
    return res.status(502).json({ ok: false, error: 'Could not verify the payment right now.' });
  }
}

// PhonePe server-to-server callback → finalise the same way (idempotent).
async function handleCallback(req, res) {
  let txn = '';
  try {
    const body = req.body || {};
    if (body.response) {
      const decoded = JSON.parse(Buffer.from(String(body.response), 'base64').toString());
      txn = decoded && decoded.data && decoded.data.merchantTransactionId;
    }
  } catch (e) { /* ignore — fall through */ }
  if (txn) {
    try { await fetchAndFinalise(txn); } catch (e) { /* best-effort */ }
  }
  return res.json({ ok: true });
}

// ── dispatcher ────────────────────────────────────────────────────────────────
module.exports = async (req, res) => {
  const action = (req.query && req.query.action) || 'initiate';
  if (action === 'initiate') {
    if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ ok: false, error: 'Method not allowed.' }); }
    return handleInitiate(req, res);
  }
  if (action === 'status') {
    if (req.method !== 'GET') { res.setHeader('Allow', 'GET'); return res.status(405).json({ ok: false, error: 'Method not allowed.' }); }
    return handleStatus(req, res);
  }
  if (action === 'callback') {
    return handleCallback(req, res);
  }
  return res.status(404).json({ ok: false, error: 'Not found.' });
};
