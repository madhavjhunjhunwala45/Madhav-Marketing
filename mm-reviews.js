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
  const phone = '919431655050';
  function approved(slug) {
    const seen = new Set();
    return reviews.filter(r => {
      if (!r || r.verified !== true || r.product !== slug || seen.has(r.id)) return false;
      if (!['id','name','city','text','date'].every(k => typeof r[k] === 'string' && r[k].trim())) return false;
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
    by('count').replaceChildren(doc.createTextNode(rows.length + ' '), el('span', '', rows.length === 1 ? 'verified review' : 'verified reviews'));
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
        card.append(stars,el('p','quote',r.text),el('strong','',r.name + ' · ' + r.city),meta);
        card.querySelector('.mm-review-quote').setAttribute('data-no-translate','');
        card.querySelector('strong').setAttribute('data-no-translate','');
        list.append(card);
      }
      if (!rows.length) list.append(el('p','empty','No verified reviews yet. Share your experience with this product.'));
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
    select.addEventListener('change',paint);
    const dialog = by('dialog'), form = by('form'), product = form.elements.product;
    for (const [value,name] of Object.entries(products)) product.add(new Option(name,value));
    product.value = slug;
    by('write').addEventListener('click',() => dialog.showModal());
    by('close').addEventListener('click',() => dialog.close());
    dialog.addEventListener('click',e => { if (e.target === dialog) {
      const r = dialog.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close();
    }});
    const status = by('status'), manual = by('manual');
    form.addEventListener('input',e => { e.target.setCustomValidity?.(''); status.textContent = ''; manual.hidden = true; manual.value = ''; });
    form.addEventListener('submit',async e => {
      e.preventDefault();
      const data = new FormData(form);
      for (const field of ['name','city','text']) if (!data.get(field).trim()) {
        form.elements[field].setCustomValidity(window.MadhavI18n?.translate('Please enter some text.') || 'Please enter some text.');
        form.elements[field].reportValidity(); return;
      }
      const msg = ['Customer review for Madhav Marketing Ayurveda','Product: '+products[data.get('product')],
        'Rating: '+data.get('rating')+'/5','Name: '+data.get('name').trim(),'City: '+data.get('city').trim(),
        'Review: '+data.get('text').trim(),'I agree to publication of these details after purchase verification.'].join('\n');
      if (e.submitter?.value !== 'copy') {
        window.open('https://wa.me/'+phone+'?text='+encodeURIComponent(msg),'_blank','noopener,noreferrer');
        status.textContent = 'Press Send in WhatsApp to submit your review. You can also copy it below.';
        return;
      }
      try { await navigator.clipboard.writeText(msg); status.textContent = 'Review copied. Paste it into your message to Madhav Marketing.'; }
      catch { manual.hidden = false; manual.value = msg; manual.focus(); manual.select(); status.textContent = 'Select and copy the review below.'; }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',start,{once:true}); else start();
})();
