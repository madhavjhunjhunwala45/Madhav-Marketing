const Razorpay = require('razorpay');

const CURRENCY = 'INR';
const FLAT_DELIVERY_PAISE = 10000; // ₹100 flat delivery below ₹1,000
const FREE_DELIVERY_MIN_PAISE = 100000; // ₹1,000 threshold for free delivery

// Server-side price map (paise) synced with store-config.mjs to prevent client price tampering
const PRODUCT_PRICES_PAISE = {
  'dard-capsule': 22500,
  'dard-oil-50': 12000,
  'dard-oil-100': 22000,
  'kabj-haran': 10500,
  'madhumeh-haran': 29800,
  'madhumeh-haran-bkr': 77500,
  'hriday-rakshak': 34900,
  'arshharan': 21000,
  'arshharan-capsules': 22500,
  // Legacy SKU aliases
  'madhumeh-value': 29800,
  'madhumeh-premium': 77500
};

function computeCartAmountPaise(items) {
  if (!Array.isArray(items) || items.length === 0) return 0;
  let subtotalPaise = 0;
  for (const row of items) {
    const sku = row && String(row.sku || '').trim();
    const qty = Number(row && (row.quantity ?? row.qty));
    const unitPaise = PRODUCT_PRICES_PAISE[sku];
    if (!unitPaise || !Number.isInteger(qty) || qty < 1 || qty > 20) {
      return null;
    }
    subtotalPaise += unitPaise * qty;
  }
  const deliveryPaise = subtotalPaise >= FREE_DELIVERY_MIN_PAISE ? 0 : FLAT_DELIVERY_PAISE;
  return subtotalPaise + deliveryPaise;
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed. Use POST.' });
  }

  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) {
    return res.status(401).json({
      error: 'Razorpay credentials are not configured on the server.'
    });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(400).json({ error: 'Invalid JSON request body.' });
    }
  }
  body = body || {};

  let amountPaise;
  if (Array.isArray(body.items) && body.items.length > 0) {
    amountPaise = computeCartAmountPaise(body.items);
    if (amountPaise === null) {
      return res.status(400).json({ error: 'Invalid product SKU or quantity in cart.' });
    }
  } else {
    amountPaise = Number(body.amount);
  }

  if (!Number.isInteger(amountPaise) || amountPaise < 100) {
    return res.status(400).json({
      error: 'Amount must be an integer of at least 100 paise (₹1.00).'
    });
  }

  const currency = typeof body.currency === 'string' && body.currency.trim()
    ? body.currency.trim().toUpperCase()
    : CURRENCY;

  const receipt = typeof body.receipt === 'string' && body.receipt.trim()
    ? body.receipt.trim().slice(0, 40)
    : `mm_${Date.now()}`;

  try {
    const razorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });
    const order = await razorpay.orders.create({
      amount: amountPaise,
      currency,
      receipt
    });

    return res.status(200).json({
      order_id: order.id,
      amount: order.amount,
      currency: order.currency,
      key_id: keyId
    });
  } catch (err) {
    const statusCode = err && (err.statusCode || (err.error && err.error.code));
    if (statusCode === 401 || /auth/i.test(String(err && err.error && err.error.description))) {
      return res.status(401).json({
        error: 'Razorpay authentication failed. Check RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.'
      });
    }
    return res.status(500).json({
      error: (err && err.error && err.error.description) || 'Failed to create Razorpay order.'
    });
  }
};
