const { createHmac, timingSafeEqual } = require('node:crypto');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed. Use POST.' });
  }

  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keySecret) {
    return res.status(401).json({
      error: 'RAZORPAY_KEY_SECRET is not configured on the server.'
    });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(400).json({ verified: false, error: 'Invalid JSON request body.' });
    }
  }
  body = body || {};

  const orderId = typeof body.razorpay_order_id === 'string' ? body.razorpay_order_id.trim() : '';
  const paymentId = typeof body.razorpay_payment_id === 'string' ? body.razorpay_payment_id.trim() : '';
  const signature = typeof body.razorpay_signature === 'string' ? body.razorpay_signature.trim() : '';

  if (!orderId || !paymentId || !signature) {
    return res.status(400).json({
      verified: false,
      error: 'Missing required fields: razorpay_order_id, razorpay_payment_id, and razorpay_signature.'
    });
  }

  const expectedSignature = createHmac('sha256', keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');

  const expectedBuf = Buffer.from(expectedSignature, 'utf8');
  const receivedBuf = Buffer.from(signature, 'utf8');

  const isValid =
    expectedBuf.length === receivedBuf.length &&
    timingSafeEqual(expectedBuf, receivedBuf);

  if (!isValid) {
    return res.status(400).json({
      verified: false,
      error: 'Payment signature verification failed.'
    });
  }

  return res.status(200).json({
    verified: true,
    order_id: orderId,
    payment_id: paymentId
  });
};
