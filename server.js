import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { PayOS } from '@payos/node';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const BASE_URL = process.env.BASE_URL || `http://127.0.0.1:${PORT}`;
const FRONTEND_SUCCESS_URL = process.env.FRONTEND_SUCCESS_URL || 'http://127.0.0.1:5500';
const FRONTEND_CANCEL_URL = process.env.FRONTEND_CANCEL_URL || 'http://127.0.0.1:5500';
const STORE_FILE = path.join(__dirname, 'orders.json');

if (!process.env.PAYOS_CLIENT_ID || !process.env.PAYOS_API_KEY || !process.env.PAYOS_CHECKSUM_KEY) {
  console.warn('Thiếu PAYOS_CLIENT_ID / PAYOS_API_KEY / PAYOS_CHECKSUM_KEY trong file .env');
}

const payOS = new PayOS({
  clientId: process.env.PAYOS_CLIENT_ID,
  apiKey: process.env.PAYOS_API_KEY,
  checksumKey: process.env.PAYOS_CHECKSUM_KEY,
});

const app = express();

app.use(cors({
  origin: [
    'http://127.0.0.1:5500',
    'http://localhost:5500',
    'http://127.0.0.1:4173',
    'http://localhost:4173',
    'http://127.0.0.1:8080',
    'http://localhost:8080',
    FRONTEND_SUCCESS_URL,
    FRONTEND_CANCEL_URL,
  ],
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));
app.use(express.json());

function readStore() {
  try {
    return JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
  } catch {
    return { orders: {} };
  }
}

function writeStore(data) {
  fs.writeFileSync(STORE_FILE, JSON.stringify(data, null, 2), 'utf8');
}

function saveOrder(orderCode, patch) {
  const store = readStore();
  const oldData = store.orders[String(orderCode)] || {};
  store.orders[String(orderCode)] = { ...oldData, ...patch, updatedAt: Date.now() };
  writeStore(store);
  return store.orders[String(orderCode)];
}

function getOrder(orderCode) {
  const store = readStore();
  return store.orders[String(orderCode)] || null;
}

function mapStatus(status, fallback = 'PENDING') {
  const s = String(status || fallback).toUpperCase();
  if (['PENDING', 'PROCESSING', 'PAID', 'CANCELLED'].includes(s)) return s;
  return fallback;
}

function makeOrderCode() {
  const base = Date.now();
  const rand = Math.floor(Math.random() * 900) + 100;
  return Number(String(base).slice(-10) + String(rand));
}

function shortDescription(orderCode) {
  return `NAP${String(orderCode).slice(-8)}`;
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'payos-local-backend',
    port: PORT,
    baseUrl: BASE_URL,
    frontendSuccessUrl: FRONTEND_SUCCESS_URL,
    frontendCancelUrl: FRONTEND_CANCEL_URL,
    now: Date.now(),
  });
});

app.post('/api/topup/create', async (req, res) => {
  try {
    const amount = Number(req.body?.amount || 0);
    const localUserId = String(req.body?.localUserId || '').trim();
    const username = String(req.body?.username || 'Người dùng').trim();

    if (!Number.isInteger(amount) || amount < 1000) {
      return res.status(400).json({ error: 'Số tiền không hợp lệ. Tối thiểu 1000đ.' });
    }

    const orderCode = makeOrderCode();
    const expiredAt = Math.floor(Date.now() / 1000) + 10 * 60;

    const paymentData = {
      orderCode,
      amount,
      description: shortDescription(orderCode),
      items: [
        {
          name: `Nap tien ${username}`.slice(0, 25),
          quantity: 1,
          price: amount,
        },
      ],
      cancelUrl: `${FRONTEND_CANCEL_URL}?payos=cancel&orderCode=${orderCode}`,
      returnUrl: `${FRONTEND_SUCCESS_URL}?payos=success&orderCode=${orderCode}`,
      expiredAt,
    };

    const rs = await payOS.paymentRequests.create(paymentData);

    const order = saveOrder(orderCode, {
      orderCode,
      amount,
      localUserId,
      username,
      paymentLinkId: rs.paymentLinkId || rs.id || '',
      checkoutUrl: rs.checkoutUrl || '',
      qrCode: rs.qrCode || '',
      status: mapStatus(rs.status, 'PENDING'),
      createdAt: Date.now(),
      qrExpiresAt: Date.now() + 10 * 60 * 1000,
      raw: rs,
    });

    return res.json({
      orderCode: order.orderCode,
      amount: order.amount,
      paymentLinkId: order.paymentLinkId,
      checkoutUrl: order.checkoutUrl,
      qrCode: order.qrCode,
      status: order.status,
      createdAt: order.createdAt,
      qrExpiresAt: order.qrExpiresAt,
    });
  } catch (err) {
    console.error('create topup error:', err);
    return res.status(500).json({
      error: err?.message || 'Không tạo được thanh toán payOS.',
    });
  }
});

app.get('/api/topup/status/:orderCode', async (req, res) => {
  const orderCode = String(req.params.orderCode || '').trim();
  if (!orderCode) return res.status(400).json({ error: 'Thiếu orderCode' });

  try {
    const info = await payOS.get(`/v2/payment-requests/${encodeURIComponent(orderCode)}`);
    const data = info?.data || info || {};
    const oldOrder = getOrder(orderCode) || {};

    const merged = saveOrder(orderCode, {
      orderCode: Number(data.orderCode || orderCode),
      amount: Number(data.amount || oldOrder.amount || 0),
      amountPaid: Number(data.amountPaid || 0),
      amountRemaining: Number(data.amountRemaining || 0),
      paymentLinkId: String(data.id || oldOrder.paymentLinkId || ''),
      checkoutUrl: String(data.checkoutUrl || oldOrder.checkoutUrl || ''),
      qrCode: String(oldOrder.qrCode || ''),
      status: mapStatus(data.status, oldOrder.status || 'PENDING'),
      paidAt: mapStatus(data.status) === 'PAID' ? Date.now() : oldOrder.paidAt || null,
      rawInfo: data,
    });

    return res.json({
      orderCode: merged.orderCode,
      amount: merged.amount,
      paymentLinkId: merged.paymentLinkId,
      checkoutUrl: merged.checkoutUrl,
      qrCode: merged.qrCode,
      status: merged.status,
      paidAt: merged.paidAt || null,
      createdAt: merged.createdAt || null,
      qrExpiresAt: merged.qrExpiresAt || null,
    });
  } catch (err) {
    console.error('status error:', err);
    const local = getOrder(orderCode);
    if (local) {
      return res.json({
        orderCode: local.orderCode,
        amount: local.amount,
        paymentLinkId: local.paymentLinkId,
        checkoutUrl: local.checkoutUrl,
        qrCode: local.qrCode,
        status: local.status || 'PENDING',
        paidAt: local.paidAt || null,
        createdAt: local.createdAt || null,
        qrExpiresAt: local.qrExpiresAt || null,
        warning: 'Không lấy được trạng thái trực tiếp từ payOS, đang dùng dữ liệu local.',
      });
    }
    return res.status(500).json({ error: err?.message || 'Không kiểm tra được trạng thái thanh toán.' });
  }
});

app.post('/api/payos/webhook', async (req, res) => {
  try {
    const verified = await payOS.webhooks.verify(req.body);
    const data = verified?.data || {};
    const orderCode = String(data.orderCode || '').trim();
    if (!orderCode) return res.status(200).json({ ok: true });

    saveOrder(orderCode, {
      orderCode: Number(data.orderCode),
      amount: Number(data.amount || 0),
      paymentLinkId: String(data.paymentLinkId || ''),
      status: String(data.code) === '00' ? 'PAID' : 'PENDING',
      paidAt: String(data.code) === '00' ? Date.now() : null,
      webhookData: data,
    });

    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error('webhook verify error:', err);
    return res.status(400).json({ error: 'Webhook không hợp lệ' });
  }
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`payOS backend chạy tại ${BASE_URL}`);
  console.log(`Health check: ${BASE_URL}/api/health`);
});
