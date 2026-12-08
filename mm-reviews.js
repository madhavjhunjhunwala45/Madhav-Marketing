/* Publish only genuine, permissioned reviews matched to an order. See SETUP.md. */
(function () {
  'use strict';
  const products = {
    'dard-oil': 'Dard Haran Oil', 'dard-capsule': 'Dard Haran Capsule',
    'kabj-haran': 'Kabj Haran Granules', 'madhumeh-haran': 'Madhumeh Haran',
    'madhumeh-haran-bkr': 'Madhumeh Haran BKR', 'hriday-rakshak': 'Hriday Rakshak Yog',
    arshharan: 'Arshharan Syrup', 'arshharan-capsules': 'Arshharan Capsules'
  };
  const reviews = [
    // Add approved entries here. Fields: id, product, rating, name, city, date, text, verified.
    // Ratings, distribution, count and JSON-LD are all derived from these same entries.
  ];
  let published = [];
  function approved(slug) {
    const seen = new Set();
    return reviews.concat(published).filter(r => {
      if (!r || (r.approved !== true && r.verified !== true) || r.product !== slug || seen.has(r.id)) return false;
      if (!['id','name','text','date'].every(k => typeof r[k] === 'string' && r[k].trim())) return false;
      if (!Number.isInteger(r.rating) || r.rating < 1 || r.rating > 5 || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) return false;
      const date = new Date(r.date);
      if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== r.date) return false;
      seen.add(r.id);
      return true;
    });
  }
  function render(doc, slug, canonical) {
    const root = doc.querySelector('[data-mm-reviews]');
    if (!root || !Object.hasOwn(products, slug)) return;
    root.dataset.product = slug;
    root.hidden = false;
    const rows = approved(slug);
    const el = (tag, cls, text) => {
      const node = doc.createElement(tag);
      if (cls) node.className = 'mm-review-' + cls;
      if (text !== undefined) node.textContent = text;
      return node;
    };
    const by = cls => root.querySelector('.mm-review-' + cls);
    by('average').textContent = rows.length ? (rows.reduce((sum,r) => sum + r.rating, 0) / rows.length).toFixed(1) : '—';
    by('count').replaceChildren(doc.createTextNode(rows.length + ' '), el('span', '', rows.length === 1 ? 'review' : 'reviews'));
    const bars = by('bars');
    bars.replaceChildren();
    for (let i = 5; i >= 1; i--) {
      const count = rows.filter(r => r.rating === i).length;
      const line = el('div','bar'), progress = el('progress');
      progress.setAttribute('max', String(rows.length || 1));
      progress.setAttribute('value', String(count));
      progress.setAttribute('aria-label', i + ' stars, ' + count + ' reviews');
      line.append(el('span', '', i + ' star'), progress, el('span','',count));
      bars.append(line);
    }
    const select = by('sort');
    function paint() {
      const recent = (a,b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id);
      const sorted = rows.slice().sort(select.value === 'highest' ? (a,b) => b.rating - a.rating || recent(a,b) : recent);
      const list = by('list');
      list.replaceChildren();
      for (const r of sorted) {
        const card = el('article','card'), stars = el('span','stars','★'.repeat(r.rating) + '☆'.repeat(5-r.rating));
        stars.setAttribute('role','img'); stars.setAttribute('aria-label',r.rating + ' out of 5 stars');
        const date = el('time','',new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(r.date)));
        date.setAttribute('datetime',r.date);
        const meta = el('div','meta'); meta.append(el('span','',products[slug]),date);
        card.append(stars,el('p','quote',r.text),el('strong','',r.city ? r.name + ' · ' + r.city : r.name),meta);
        card.querySelector('.mm-review-quote').setAttribute('data-no-translate','');
        if (r.name !== 'Anonymous') card.querySelector('strong').setAttribute('data-no-translate','');
        list.append(card);
      }
      if (!rows.length) list.append(el('p','empty','Be the first to review this product.'));
    }
    paint();
    // Link the ratings to the existing Product entity by its canonical @id.
    // Publish no review graph until at least one approved review appears on this page.
    doc.getElementById('mm-review-schema')?.remove();
    if (rows.length) {
      const script = doc.createElement('script');
      script.id = 'mm-review-schema'; script.type = 'application/ld+json';
      const rating = value => ({'@type':'Rating',ratingValue:value,bestRating:5,worstRating:1});
      const graph = {'@context':'https://schema.org','@type':'Product','@id':canonical+'#product',url:canonical,name:products[slug],
        aggregateRating:{'@type':'AggregateRating',ratingValue:Number(by('average').textContent),reviewCount:rows.length,bestRating:5,worstRating:1},
        review:rows.map(r => ({'@type':'Review',author:{'@type':'Person',name:r.name},datePublished:r.date,reviewBody:r.text,reviewRating:rating(r.rating)}))};
      script.textContent = JSON.stringify(graph).replace(/</g,'\\u003c');
      doc.head.append(script);
    }
    return {root,by,paint,select,rows};
  }
  if (typeof module !== 'undefined' && module.exports) { module.exports = {render}; return; }
  function start() {
    const root = document.querySelector('[data-mm-reviews]');
    if (!root) return;
    const url = new URL(location.href);
    const slug = root.dataset.product || url.searchParams.get('product');
    const canonical = 'https://www.madhavmarketingayurveda.in/product.html?product=' + encodeURIComponent(slug);
    const view = render(document, slug, canonical);
    if (!view) return;
    const {by,paint,select,rows} = view;
    by('actions').hidden = false;
    by('sortlabel').hidden = rows.length < 2;
    let repaint = paint;
    select.addEventListener('change',() => repaint());
    fetch('/api/reviews?product=' + encodeURIComponent(slug)).then(async response => {
      if (!response.ok) throw Error();
      const data = await response.json();
      if (!Array.isArray(data.reviews)) throw Error();
      published = data.reviews;
      const current = render(document,slug,canonical);
      repaint = current.paint; by('sortlabel').hidden = current.rows.length < 2;
    }).catch(() => { if (!rows.length) by('list').textContent = 'Reviews are temporarily unavailable.'; });
    const dialog = by('dialog'), form = by('form'), product = form.elements.product;
    for (const [value,name] of Object.entries(products)) product.add(new Option(name,value));
    product.value = slug;
    by('write').addEventListener('click',() => dialog.showModal());
    by('close').addEventListener('click',() => dialog.close());
    dialog.addEventListener('click',e => { if (e.target === dialog) {
      const r = dialog.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close();
    }});
    const status = by('status'), submit = by('send');
    function syncIdentity() {
      const named = form.elements.showName.checked;
      const input = form.elements.name;
      input.closest('label').hidden = !named;
      input.disabled = !named;
      input.required = named;
      if (!named) input.value = '';
    }
    form.elements.showName.addEventListener('change',syncIdentity);
    syncIdentity();
    let requestId;
    form.addEventListener('input',() => { requestId = undefined; status.textContent = ''; });
    form.addEventListener('submit',async event => {
      event.preventDefault();
      if (submit.disabled) return;
      const fields = Object.fromEntries(new FormData(form));
      requestId ||= crypto.randomUUID();
      const payload = {...fields,id:requestId,rating:Number(fields.rating),showName:form.elements.showName.checked};
      const controls = Array.from(form.elements);
      controls.forEach(control => {control.disabled = true;});
      status.textContent = '';
      try {
        const response = await fetch('/api/reviews',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
        if (response.status === 429) { status.textContent = 'Please try again in an hour.'; return; }
        if (!response.ok || (await response.json()).status !== 'received') throw Error();
        form.reset(); product.value = slug; requestId = undefined;
        status.textContent = 'Thank you. Your review is awaiting approval.';
      } catch {
        status.textContent = 'Submission could not be confirmed. Please retry.';
      } finally { controls.forEach(control => {control.disabled = false;}); syncIdentity(); }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',start,{once:true}); else start();
})();
