(function () {
  var CART_KEY = 'madhav-cart-v1';
  var FORMSPREE_URL = 'https://formspree.io/f/xqpedgqb';
  var WHATSAPP_NUMBER = '919431655050';
  var FLAT_DELIVERY = 100;
  var FREE_DELIVERY_MIN = 1000;

  var CATALOG = [
    { sku: 'dard-capsule', name: 'Dard Haran Capsules', pack: '30 Capsules', price: 225 },
    { sku: 'dard-oil-50', name: 'Dard Haran Oil', pack: '50 ml', price: 120 },
    { sku: 'dard-oil-100', name: 'Dard Haran Oil', pack: '100 ml', price: 220 },
    { sku: 'kabj-haran', name: 'Kabj Haran Granules', pack: '100 g', price: 105 },
    { sku: 'madhumeh-haran', name: 'Madhumeh Haran', pack: '200 g', price: 298 },
    { sku: 'madhumeh-haran-bkr', name: 'Madhumeh Haran BKR', pack: '200 g', price: 775 },
    { sku: 'hriday-rakshak', name: 'Hriday Rakshak Yog', pack: '200 g', price: 349 },
    { sku: 'arshharan', name: 'Arsh Harn Syrup', pack: '300 ml', price: 210 },
    { sku: 'arshharan-capsules', name: 'Arsh Harn Capsules', pack: '30 Capsules', price: 225 }
  ];

  var LEGACY_MAP = {
    'madhumeh-value': 'madhumeh-haran',
    'madhumeh-premium': 'madhumeh-haran-bkr'
  };

  function findProduct(sku) {
    var realSku = LEGACY_MAP[sku] || sku;
    return CATALOG.find(function (p) { return p.sku === realSku; }) || null;
  }

  function loadCart() {
    try {
      var raw = JSON.parse(localStorage.getItem(CART_KEY) || '[]');
      var list = Array.isArray(raw) ? raw : (Array.isArray(raw.items) ? raw.items : []);
      var map = {};
      list.forEach(function (row) {
        var sku = row && (row.sku || row.id);
        var qty = Math.max(1, Math.min(20, parseInt(row && (row.quantity || row.qty), 10) || 0));
        var prod = findProduct(sku);
        if (prod && qty > 0) {
          map[prod.sku] = Math.min(20, (map[prod.sku] || 0) + qty);
        }
      });
      return Object.keys(map).map(function (sku) { return { sku: sku, quantity: map[sku] }; });
    } catch (e) {
      return [];
    }
  }

  function saveCart(items) {
    try { localStorage.setItem(CART_KEY, JSON.stringify(items)); } catch (e) {}
  }

  function inr(n) {
    return '\u20B9' + Number(n || 0).toLocaleString('en-IN');
  }

  function calcTotals(items) {
    var subtotal = items.reduce(function (sum, item) {
      var p = findProduct(item.sku);
      return sum + (p ? p.price * item.quantity : 0);
    }, 0);
    var shipping = subtotal === 0 ? 0 : (subtotal < FREE_DELIVERY_MIN ? FLAT_DELIVERY : 0);
    return { subtotal: subtotal, shipping: shipping, total: subtotal + shipping };
  }

  var cart = loadCart();
  var itemsEl = document.getElementById('co-cart-items');
  var quickSelect = document.getElementById('quick-add-select');
  var quickBtn = document.getElementById('quick-add-btn');
  var freeShipNote = document.getElementById('free-ship-note');
  var sumSub = document.getElementById('sum-subtotal');
  var sumShip = document.getElementById('sum-shipping');
  var sumShipRow = document.getElementById('sum-shipping-row');
  var sumTotal = document.getElementById('sum-total');
  var errBox = document.getElementById('co-error');
  var form = document.getElementById('checkout-form');
  var submitBtn = document.getElementById('co-submit');

  if (!itemsEl || !form) return;

  CATALOG.forEach(function (p) {
    var opt = document.createElement('option');
    opt.value = p.sku;
    opt.textContent = p.name + ' (' + p.pack + ') \u2014 ' + inr(p.price);
    quickSelect.appendChild(opt);
  });

  function render() {
    itemsEl.innerHTML = '';
    if (!cart.length) {
      itemsEl.innerHTML = '<div class="empty-cart-box">Your cart is empty. Use the selector below to add products.</div>';
    } else {
      cart.forEach(function (item) {
        var p = findProduct(item.sku);
        if (!p) return;
        var div = document.createElement('div');
        div.className = 'cart-item';
        div.innerHTML =
          '<div class="cart-item-info">' +
            '<strong>' + p.name + '</strong>' +
            '<span>' + p.pack + ' &times; ' + inr(p.price) + '</span>' +
            '<div>' +
              '<span class="qty-ctrl">' +
                '<button type="button" data-act="dec" data-sku="' + p.sku + '" aria-label="Decrease quantity">&minus;</button>' +
                '<span>' + item.quantity + '</span>' +
                '<button type="button" data-act="inc" data-sku="' + p.sku + '" aria-label="Increase quantity">+</button>' +
              '</span>' +
              '<button type="button" class="remove-btn" data-act="rm" data-sku="' + p.sku + '">Remove</button>' +
            '</div>' +
          '</div>' +
          '<div class="item-price">' + inr(p.price * item.quantity) + '</div>';
        itemsEl.appendChild(div);
      });
    }

    var t = calcTotals(cart);
    sumSub.textContent = inr(t.subtotal);

    if (t.subtotal === 0) {
      sumShip.textContent = inr(0);
      sumShipRow.classList.remove('free');
      freeShipNote.textContent = 'Add products worth ' + inr(FREE_DELIVERY_MIN) + ' for free shipping.';
    } else if (t.shipping === 0) {
      sumShip.textContent = 'FREE';
      sumShipRow.classList.add('free');
      freeShipNote.textContent = 'Free shipping unlocked!';
    } else {
      var remaining = FREE_DELIVERY_MIN - t.subtotal;
      sumShip.textContent = inr(t.shipping);
      sumShipRow.classList.remove('free');
      freeShipNote.textContent = 'Add products worth ' + inr(remaining) + ' more for free shipping.';
    }
    sumTotal.textContent = inr(t.total);
  }

  itemsEl.addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-act]');
    if (!btn) return;
    var sku = btn.getAttribute('data-sku');
    var act = btn.getAttribute('data-act');
    var idx = cart.findIndex(function (i) { return i.sku === sku; });
    if (idx === -1) return;
    if (act === 'inc') cart[idx].quantity = Math.min(20, cart[idx].quantity + 1);
    if (act === 'dec') cart[idx].quantity = Math.max(1, cart[idx].quantity - 1);
    if (act === 'rm') cart.splice(idx, 1);
    saveCart(cart);
    render();
  });

  quickBtn.addEventListener('click', function () {
    var sku = quickSelect.value;
    if (!sku) return;
    var existing = cart.find(function (i) { return i.sku === sku; });
    if (existing) existing.quantity = Math.min(20, existing.quantity + 1);
    else cart.push({ sku: sku, quantity: 1 });
    saveCart(cart);
    render();
  });

  // Sync if cart changes in another tab
  window.addEventListener('storage', function (e) {
    if (e.key === CART_KEY || e.key === null) {
      cart = loadCart();
      render();
    }
  });

  function showError(msg) {
    errBox.textContent = msg;
    errBox.classList.add('show');
    errBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function makeOrderId() {
    var d = new Date();
    var ymd = d.getFullYear().toString() +
      String(d.getMonth() + 1).padStart(2, '0') +
      String(d.getDate()).padStart(2, '0');
    var rand = String(Math.floor(1000 + Math.random() * 9000));
    return 'MM-' + ymd + '-' + rand;
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    errBox.classList.remove('show');

    if (!cart.length) return showError('Please add at least one product to your cart before placing an order.');

    var name = document.getElementById('co-name').value.trim();
    var phone = document.getElementById('co-phone').value.replace(/\D/g, '');
    var email = document.getElementById('co-email').value.trim();
    var address = document.getElementById('co-address').value.trim();
    var landmark = document.getElementById('co-landmark').value.trim();
    var city = document.getElementById('co-city').value.trim();
    var state = document.getElementById('co-state').value.trim();
    var pincode = document.getElementById('co-pincode').value.replace(/\D/g, '');
    var payment = (form.querySelector('input[name="payment"]:checked') || {}).value || 'Cash on Delivery (COD)';
    var notes = document.getElementById('co-notes').value.trim();
    var agreed = document.getElementById('co-agree').checked;

    if (name.length < 2) return showError('Please enter your full name.');
    if (phone.length !== 10) return showError('Please enter a valid 10-digit mobile / WhatsApp number.');
    if (address.length < 8) return showError('Please enter your complete delivery address.');
    if (!city) return showError('Please enter your city or town.');
    if (!state) return showError('Please select your state.');
    if (pincode.length !== 6) return showError('Please enter a valid 6-digit PIN code.');
    if (!agreed) return showError('Please agree to the Return, Replacement & Refund Policy to continue.');

    var t = calcTotals(cart);
    var orderId = makeOrderId();
    var lines = cart.map(function (item) {
      var p = findProduct(item.sku);
      return p.name + ' (' + p.pack + ') x ' + item.quantity + ' = ' + inr(p.price * item.quantity);
    });

    var orderText = [
      'New Order: ' + orderId,
      'Name: ' + name,
      'Phone: +91 ' + phone,
      email ? 'Email: ' + email : null,
      'Address: ' + address + (landmark ? ', Landmark: ' + landmark : '') + ', ' + city + ', ' + state + ' - ' + pincode,
      'Payment: ' + payment,
      notes ? 'Notes: ' + notes : null,
      '',
      'Items:',
      lines.join('\n'),
      '',
      'Subtotal: ' + inr(t.subtotal),
      'Delivery: ' + (t.shipping === 0 ? 'FREE' : inr(t.shipping)),
      'Total Payable: ' + inr(t.total)
    ].filter(Boolean).join('\n');

    function resetButton() {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Place Order';
    }

    function finalizeOrder(extraPaymentInfo, isPaidOnline) {
      var fullText = orderText + (extraPaymentInfo ? '\n' + extraPaymentInfo : '');
      return fetch(FORMSPREE_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({
          _subject: 'Madhav Marketing ' + (isPaidOnline ? 'PAID ' : '') + 'Order ' + orderId + ' (' + inr(t.total) + ')',
          order_id: orderId,
          name: name,
          phone: '+91 ' + phone,
          email: email || 'Not provided',
          address: address + (landmark ? ', ' + landmark : ''),
          city: city,
          state: state,
          pincode: pincode,
          payment_method: payment,
          payment_status: isPaidOnline ? 'PAID (Verified)' : 'COD / Pending',
          notes: notes || 'None',
          items: lines.join(' | '),
          subtotal_inr: t.subtotal,
          delivery_inr: t.shipping,
          total_inr: t.total,
          message: fullText
        })
      }).then(function (res) {
        return Boolean(res && res.ok);
      }).catch(function () {
        return false;
      }).then(function (sentOk) {
        if (sentOk || isPaidOnline) {
          cart = [];
          saveCart(cart);
        }
        if (!sentOk && !isPaidOnline) {
          var heading = document.querySelector('#confirm-box h2');
          if (heading) heading.textContent = 'One quick step to confirm your order';
          var sub = document.querySelector('#confirm-box p');
          if (sub) sub.textContent = 'We could not submit the online form right now. Please tap "Send Order on WhatsApp" below to complete your order immediately.';
        } else if (isPaidOnline) {
          var pHeading = document.querySelector('#confirm-box h2');
          if (pHeading) pHeading.textContent = 'Payment verified! Order confirmed.';
          var pSub = document.querySelector('#confirm-box p');
          if (pSub) pSub.textContent = 'Thank you for your payment. We will dispatch your order within 1\u20132 business days.';
        }
        document.getElementById('checkout-form-view').style.display = 'none';
        document.getElementById('checkout-head').style.display = 'none';
        document.getElementById('confirm-order-id').textContent = 'Order #' + orderId;
        document.getElementById('confirm-details').innerHTML =
          '<strong>Deliver to:</strong> ' + name + ' (+91 ' + phone + ')<br>' +
          address + (landmark ? ', ' + landmark : '') + ', ' + city + ', ' + state + ' &ndash; ' + pincode + '<br>' +
          '<strong>Payment:</strong> ' + payment + (extraPaymentInfo ? ' &mdash; <em>' + extraPaymentInfo.replace(/\n/g, ' | ') + '</em>' : '') + '<br>' +
          '<strong>Items:</strong><br>' + lines.join('<br>') + '<br><br>' +
          '<strong>Subtotal:</strong> ' + inr(t.subtotal) + ' &nbsp;|&nbsp; ' +
          '<strong>Delivery:</strong> ' + (t.shipping === 0 ? 'FREE' : inr(t.shipping)) + '<br>' +
          '<strong>' + (isPaidOnline ? 'Total Paid' : 'Total Payable') + ':</strong> ' + inr(t.total);
        document.getElementById('confirm-wa-btn').href =
          'https://wa.me/' + WHATSAPP_NUMBER + '?text=' + encodeURIComponent(fullText);
        document.getElementById('confirm-box').classList.add('show');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    }

    if (payment.indexOf('Razorpay') === -1) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Placing Order...';
      finalizeOrder('', false);
      return;
    }

    if (typeof window.Razorpay !== 'function') {
      showError('Razorpay checkout script could not load. Please refresh or choose Cash on Delivery.');
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Opening Payment...';

    fetch('/api/create-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: cart,
        currency: 'INR',
        receipt: orderId
      })
    }).then(function (res) {
      return res.json().then(function (data) {
        if (!res.ok || !data.order_id || !data.key_id) {
          throw new Error(data.error || 'Unable to start payment. Please try again or choose Cash on Delivery.');
        }
        return data;
      });
    }).then(function (orderData) {
      var rzp = new window.Razorpay({
        key: orderData.key_id,
        amount: orderData.amount,
        currency: orderData.currency || 'INR',
        name: 'Madhav Marketing',
        description: 'Order ' + orderId,
        order_id: orderData.order_id,
        prefill: {
          name: name,
          email: email || '',
          contact: '+91' + phone
        },
        notes: {
          receipt: orderId,
          city: city,
          pincode: pincode
        },
        theme: { color: '#194335' },
        modal: {
          ondismiss: function () {
            resetButton();
            showError('Payment cancelled. Your cart is saved whenever you are ready to try again.');
          }
        },
        handler: function (response) {
          submitBtn.textContent = 'Verifying Payment...';
          fetch('/api/verify-payment', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature
            })
          }).then(function (vRes) {
            return vRes.json().then(function (vData) {
              if (!vRes.ok || !vData.verified) {
                throw new Error(vData.error || 'Payment verification failed. Contact support with Payment ID: ' + response.razorpay_payment_id);
              }
              return vData;
            });
          }).then(function (vData) {
            finalizeOrder('Razorpay Payment ID: ' + vData.payment_id + '\nRazorpay Order ID: ' + vData.order_id, true);
          }).catch(function (vErr) {
            resetButton();
            showError(vErr.message || 'Payment verification failed. Please contact support.');
          });
        }
      });

      rzp.on('payment.failed', function (failResp) {
        resetButton();
        var reason = (failResp && failResp.error && failResp.error.description) || 'Payment failed.';
        showError('Payment failed: ' + reason + ' Please try again or choose Cash on Delivery.');
      });

      rzp.open();
    }).catch(function (err) {
      resetButton();
      showError(err.message || 'Could not initialize payment. Please try again.');
    });
  });

  render();
})();
