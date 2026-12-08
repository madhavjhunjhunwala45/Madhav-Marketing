/* Build searchable HTML from the existing renderers. No browser/runtime dependency. */
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { parseHTML } = require('linkedom');
const createSearch = require('../search.js');
const { storeConfig } = require('../store-config.mjs');
const renderStoreDisplay = require('./store-display.cjs');
const root = path.resolve(__dirname, '..'), output = path.join(root, 'dist');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const sourceWebsite = read('website.js');
const start = sourceWebsite.search(/const catalogue\s*=/), gridOffset = sourceWebsite.slice(start).search(/const grid\s*=/), end = gridOffset < 0 ? -1 : start + gridOffset;
if (start < 0 || end < 0) throw new Error('Product renderer boundaries changed; update the search builder.');
const helpers = sourceWebsite.slice(start, end);
const configContext = { window: {} }; vm.createContext(configContext);
vm.runInContext(read('search-settings.js'), configContext);
const settings = configContext.window.madhavSearchSettings, search = createSearch(settings, storeConfig);
const dataContext = { window: {} }; vm.createContext(dataContext);
for (const name of ['product-data.js', 'ingredient-data.js']) vm.runInContext(read(name), dataContext, { timeout: 3000 });
const products = dataContext.window.productCatalogue;
const publicSlugs = new Set();
for (const [id, product] of Object.entries(products)) {
  const slug = product.slug || id;
  if (!/^[a-z0-9-]+$/.test(slug) || publicSlugs.has(slug)) throw new Error('Unsafe or duplicate product URL slug: ' + slug);
  publicSlugs.add(slug);
}
const ingredients = dataContext.window.ingredientGuide;
const ingredientIds = Object.keys(ingredients).filter(id => !ingredients[id].guideHidden);
require('./seo-pages.cjs')({ root, settings, products, ingredients, aliases: dataContext.window.ingredientAliases, helpers, editorial: dataContext.window.mmIngredientEditorial });

if (fs.existsSync(output)) fs.rmSync(output, { recursive: true });
fs.mkdirSync(output, { recursive: true });
// Only public site files are deployed. Build dependencies, tests and private tooling stay out.
for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
  if (entry.isDirectory() && ['assets', 'translations'].includes(entry.name)) fs.cpSync(path.join(root, entry.name), path.join(output, entry.name), { recursive: true });
  if (entry.isFile() && /\.(?:html|css|js|mjs|ico|png|jpe?g|webp|svg|webmanifest|txt|xml)$/i.test(entry.name) && !/^(?:README|CLEANUP|EXPORT|robots\.txt|sitemap\.xml)/i.test(entry.name)) {
    // These two URLs are routed by query, so no same-named static file may override their rewrites.
    if (!['product.html', 'ingredients.html'].includes(entry.name)) fs.copyFileSync(path.join(root, entry.name), path.join(output, entry.name));
  }
}

function render(template, query, kind, id, format) {
  const { document } = parseHTML(read(template));
  const url = new URL(template + (query ? '?' + query : ''), search.origin + '/');
  const context = {
    document, window: { location: url, matchMedia: () => ({ matches: true, addEventListener() {} }) },
    location: url, URL, URLSearchParams, CustomEvent: document.defaultView.CustomEvent,
    requestAnimationFrame() {}, cancelAnimationFrame() {},
    changeImage(image, source, alt) { context.window.MadhavImages.apply(image, source, "gallery"); image.alt = alt; },
    console
  };
  vm.createContext(context);
  vm.runInContext(read("responsive-images.js"), context);
  if (kind !== 'home') vm.runInContext(read('ingredient-image-candidates.js'), context);
  for (const name of ['product-data.js', 'ingredient-data.js']) vm.runInContext(read(name), context, { timeout: 3000 });
  vm.runInContext(helpers, context, { timeout: 3000 });
  vm.runInContext(read('ingredient-shared.js'), context, { timeout: 3000 });
  if (kind === 'home') {
    vm.runInContext('for (const [id, product] of Object.entries(catalogue)) document.getElementById("product-grid").append(makeProductCard(id, product)); document.getElementById("product-grid").dataset.madhavCatalogueStamp = catalogueSignature();', context);
  } else if (kind === 'product') {
    vm.runInContext(read('product-page.js'), context, { timeout: 3000 });
  } else if (kind === 'ingredients' || kind === 'ingredient') {
    vm.runInContext(read('ingredients.js'), context, { timeout: 3000 });
  }
  const product = kind === 'product' && products[id];
  const ingredient = kind === 'ingredient' && ingredients[id];
  // Put verified product answers in the served HTML, using the existing care layout.
  // Native disclosures work without JavaScript and remain intact during pack changes.
  const productSearch = product && settings.products[id];
  if (productSearch?.buyerFaqs?.length) {
    const care = document.querySelector('#directions .directions-grid > div:last-child');
    if (!care) throw new Error('Missing directions container for product FAQs: ' + id);
    const article = document.createElement('article'); article.id = 'product-questions';
    const heading = document.createElement('h3'); heading.textContent = productSearch.faqHeading;
    const list = document.createElement('div'); list.className = 'faq-list';
    for (const item of productSearch.buyerFaqs) {
      const answer = item.answerSource ? product[item.answerSource] : item.answer;
      if (typeof answer !== 'string' || !answer.trim()) throw new Error('Missing verified FAQ answer: ' + id + '/' + item.id);
      const detail = document.createElement('details'); detail.setAttribute('data-seo-faq', '');
      const summary = document.createElement('summary'); summary.textContent = item.question;
      const copy = document.createElement('p'); copy.textContent = answer;
      detail.append(summary, copy); list.append(detail);
    }
    article.append(heading, list); care.append(article);
  }
  const meta = search.metadata({ kind, id, product, ingredient });
  renderStoreDisplay({ document, products, store: storeConfig, selectedId: product && id, formatIndex: format || 0, json: search.json });
  search.apply(document, meta, products);
  if (product) require('../mm-reviews.js').render(document, product.slug || id, meta.canonical);
  for (const link of document.querySelectorAll('a[href^="index.html"]')) {
    link.setAttribute('href', link.getAttribute('href').replace(/^index\.html(?=[?#]|$)/, './'));
  }
  for (const image of document.querySelectorAll('img[src]')) {
    const source = image.getAttribute('src');
    const role = image.id === 'spotlight-image' ? 'spotlight' : image.id === 'product-image' ? 'gallery'
      : image.classList.contains('brand-logo') ? 'logo'
      : image.closest('.component-picture') ? 'ingredient-component'
      : image.closest('.ingredient-selected') ? 'ingredient-profile'
      : image.closest('.ingredient-card') ? 'ingredient' : 'card';
    context.window.MadhavImages.apply(image, source, role);
    // Category cards have a larger layout than the homepage's four-column grid.
    // Match their contain-fit height so the browser chooses a sharp candidate.
    if (kind === 'category' && image.closest('.mm-seo-products')) {
      const ratio = context.window.MadhavImages.entries[source]?.ratio || 1;
      const single = image.closest('.mm-seo-products').dataset.mmCount === '1';
      image.setAttribute('sizes', '(max-width:767px) min(calc(100vw - 80px), ' + Math.ceil(220 * ratio) + 'px), min(' + (single ? '38vw' : '50vw') + ', ' + Math.ceil((single ? 280 : 240) * ratio) + 'px)');
    }
  }
  const mainImage = kind === 'home' ? document.getElementById('spotlight-image') : product && document.getElementById('product-image');
  if (mainImage) {
    mainImage.setAttribute('fetchpriority', 'high');
    mainImage.removeAttribute('loading');
    const preload = document.createElement('link');
    preload.setAttribute('rel', 'preload'); preload.setAttribute('as', 'image');
    preload.setAttribute('href', mainImage.getAttribute('src'));
    if (mainImage.getAttribute('srcset')) {
      preload.setAttribute('imagesrcset', mainImage.getAttribute('srcset'));
      preload.setAttribute('imagesizes', mainImage.getAttribute('sizes'));
    }
    preload.setAttribute('fetchpriority', 'high'); document.head.append(preload);
  }
  // Fetch the shop's two existing module dependencies alongside the parent script.
  for (const href of ['store-config.mjs', 'site-settings.js']) {
    const preload = document.createElement('link'); preload.setAttribute('rel', 'modulepreload');
    preload.setAttribute('href', href); document.head.append(preload);
  }
  return '<!doctype html>\n' + document.documentElement.outerHTML + '\n';
}

function write(name, html) { const target = path.join(output, name); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, html); }
write('index.html', render('index.html', '', 'home'));
write('cart.html', render('cart.html', '', 'cart'));
write('_search/product-default.html', render('product.html', '', 'product'));
// Reuse the existing translated unavailable-product view for missing URLs.
// Vercel serves this document with an actual 404 status; keep its noindex state.
write('404.html', fs.readFileSync(path.join(output, '_search/product-default.html'), 'utf8'));
write('_search/ingredients-default.html', render('ingredients.html', '', 'ingredients'));
const expected = [];
const rewrites = [
  ...Object.entries(products).flatMap(([id, product]) => (product.formats || [product]).map((_, i) => ({ source: '/product.html', has: [{ type: 'query', key: 'product', value: product.slug || id }, { type: 'query', key: 'format', value: String(i) }], destination: '/_search/product-' + id + '-format-' + i + '.html' }))),
  ...Object.entries(products).filter(([, product]) => product.slug).map(([id, product]) => ({ source: '/product.html', has: [{ type: 'query', key: 'product', value: product.slug }], destination: '/_search/product-' + id + '.html' })),
  { source: '/product.html', has: [{ type: 'query', key: 'product', value: '(?<searchProduct>[a-z0-9-]+)' }], destination: '/_search/product-:searchProduct.html' },
  { source: '/ingredients.html', has: [{ type: 'query', key: 'ingredient', value: '(?<searchIngredient>[a-z0-9-]+)' }], destination: '/_search/ingredient-:searchIngredient.html' },
  { source: '/product.html', destination: '/_search/product-default.html' },
  { source: '/ingredients.html', destination: '/_search/ingredients-default.html' }
];
for (const [id, product] of Object.entries(products)) {
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error('Unsafe product key: ' + id);
  (product.formats || [product]).forEach((format, i) => {
    const destination = '/_search/product-' + id + '-format-' + i + '.html';
    write(destination.slice(1), render('product.html', 'product=' + encodeURIComponent(product.slug || id) + '&format=' + i, 'product', id, i));
  });
  const destination = '/_search/product-' + id + '.html';
  write(destination.slice(1), render('product.html', 'product=' + encodeURIComponent(product.slug || id), 'product', id));
  expected.push({ url: search.absolute('product.html?product=' + encodeURIComponent(product.slug || id)), file: destination.slice(1), kind: 'product', id });
}
for (const id of ingredientIds) {
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error('Unsafe ingredient key: ' + id);
  const destination = '/_search/ingredient-' + id + '.html';
  write(destination.slice(1), render('ingredients.html', 'ingredient=' + encodeURIComponent(id), 'ingredient', id));
  expected.push({ url: search.absolute('ingredients.html?ingredient=' + encodeURIComponent(id)), file: destination.slice(1), kind: 'ingredient', id });
}
for (const [file, page] of Object.entries(settings.pages || {})) {
  write(file, render(file, '', page.kind, file));
  expected.push({ url: search.absolute(file), file, kind: page.kind, id: file });
}
// List every useful canonical page, without cart, pack or preference duplicates.
const sitemapUrls = [search.origin + '/', search.absolute('ingredients.html'), ...expected.map(item => item.url)];
const escapeXML = value => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
// Record actual URL/content changes; do not refresh dates on every build.
const contentUpdates = require('./seo-updates.json');
const productImages = new Map(Object.entries(products).map(([id, product]) => [
  search.absolute('product.html?product=' + encodeURIComponent(product.slug || id)),
  search.absolute(product.image)
]));
// Advertise only authentic primary product photos already shown on their pages.
// Keep this in the existing sitemap; no additional page or image request is added.
write('sitemap.xml', '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n' + sitemapUrls.map(url => {
  const relative = url.slice((search.origin + '/').length);
  const date = contentUpdates[relative] || '2026-11-16';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Invalid content update date: ' + relative);
  const image = productImages.get(url);
  return '  <url><loc>' + escapeXML(url) + '</loc><lastmod>' + date + '</lastmod>' +
    (image ? '<image:image><image:loc>' + escapeXML(image) + '</image:loc></image:image>' : '') + '</url>';
}).join('\n') + '\n</urlset>\n');
write('robots.txt', 'User-agent: *\nAllow: /\nDisallow: /_search/\n\nSitemap: ' + search.origin + '/sitemap.xml\n');

const deployment = JSON.parse(read('vercel.json'));
// Security headers are copied unchanged; routing is generated from the actual data keys.
deployment.rewrites = rewrites;
deployment.redirects = [
  ...Object.entries(products).filter(([id, product]) => product.slug && product.slug !== id).map(([id, product]) => ({
    source: '/product.html', has: [{ type: 'query', key: 'product', value: id }],
    destination: search.origin + '/product.html?product=' + encodeURIComponent(product.slug), permanent: true
  })),
  ...[
    'madhavmarketing.store',
    'www.madhavmarketing.store',
    'madhavmarketingayurveda.in',
    'madhav-marketing.vercel.app'
  ].flatMap(host => [
    { source: '/', has: [{ type: 'host', value: host }], destination: search.origin + '/', permanent: true },
    { source: '/:path*', has: [{ type: 'host', value: host }], destination: search.origin + '/:path*', permanent: true }
  ]),
  {
    source: '/index.html',
    destination: '/',
    permanent: true
  }
];
fs.writeFileSync(path.join(root, '.search-build.json'), JSON.stringify({ sitemapUrls, expected, rewrites, deployment }, null, 2));
// Build Output API is not needed: Vercel reads the generated configuration via the committed root file.
const committed = JSON.parse(read('vercel.json'));
if (JSON.stringify(committed.rewrites) !== JSON.stringify(rewrites) || JSON.stringify(committed.redirects) !== JSON.stringify(deployment.redirects)) {
  throw new Error('Vercel routes differ from scripts/build-search.cjs. Keep the supplied routing configuration.');
}
console.log('Built ' + (expected.length + 2) + ' searchable pages and one simplified sitemap with ' + sitemapUrls.length + ' URLs. All ' + ingredientIds.length + ' ingredient profiles and actual product pack sizes remain available.');
