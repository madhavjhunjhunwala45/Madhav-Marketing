/* Product bindings run once; build-rendered markup still hydrates in a fresh browser. */
(() => {
  'use strict';
  if (window.__mmProductPageReady || !document.querySelector('main') || !document.getElementById('product-title')) return;
  window.__mmProductPageReady = true;

  const productQuery = new URLSearchParams(window.location.search).get('product');
  const requestedProduct = Object.keys(catalogue).find(id => (catalogue[id].slug || id) === productQuery) || productQuery;
  const product = Object.prototype.hasOwnProperty.call(catalogue, requestedProduct) ? catalogue[requestedProduct] : null;
  const setText = (id, text) => { const node = document.getElementById(id); if (node) node.textContent = text; };

  if (!product) {
    document.title = 'Product not found | Madhav Marketing';
    document.querySelector('main').replaceChildren();
    const section = document.createElement('section');
    section.className = 'section wrap not-found';
    const title = document.createElement('h1');
    title.textContent = 'Find your preparation.';
    const copy = document.createElement('p');
    copy.textContent = 'This product link is unavailable. Explore our current range to choose a product.';
    const link = document.createElement('a');
    link.href = 'index.html#products';
    link.className = 'button button-primary';
    link.textContent = 'Browse all products ↗';
    section.append(title, copy, link);
    document.querySelector('main').append(section);
    return;
  }

  let activePhoto = null;
  let galleryPhotos = [];
  let galleryButtons = [];
  let activeIndex = 0;

  const dialog = document.getElementById('image-dialog');
  const stage = document.getElementById('gallery-stage') || document.querySelector('.gallery-stage');
  const prevBtn = document.getElementById('gallery-prev');
  const nextBtn = document.getElementById('gallery-next');
  const counter = document.getElementById('gallery-counter');

  function updateGalleryControls() {
    const multi = galleryPhotos.length > 1;
    if (prevBtn) prevBtn.hidden = !multi;
    if (nextBtn) nextBtn.hidden = !multi;
    if (counter) {
      counter.hidden = !multi;
      counter.textContent = (activeIndex + 1) + ' / ' + galleryPhotos.length;
    }
  }

  function selectPhoto(photo, button, index, scrollThumb) {
    activePhoto = photo;
    activeIndex = typeof index === 'number' ? index : Math.max(0, galleryPhotos.indexOf(photo));
    const image = document.getElementById('product-image');
    changeImage(image, photo.src, product.title + ' — ' + photo.label);
    setText('gallery-caption', photo.label);
    galleryButtons.forEach((item, i) => item.setAttribute('aria-pressed', String(i === activeIndex)));
    updateGalleryControls();
    if (scrollThumb && galleryButtons[activeIndex]) {
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      galleryButtons[activeIndex].scrollIntoView?.({ behavior: reduced ? 'auto' : 'smooth', block: 'nearest', inline: 'center' });
    }
    if (dialog?.open) {
      document.getElementById('dialog-image').src = activePhoto.original || activePhoto.src;
      document.getElementById('dialog-image').alt = product.title + ' — ' + activePhoto.label;
      setText('dialog-caption', product.title + ' · ' + activePhoto.label);
      document.getElementById('image-original').href = activePhoto.original || activePhoto.src;
    }
  }

  function stepPhoto(delta) {
    if (galleryPhotos.length < 2) return;
    const nextIdx = (activeIndex + delta + galleryPhotos.length) % galleryPhotos.length;
    selectPhoto(galleryPhotos[nextIdx], galleryButtons[nextIdx], nextIdx, true);
  }

  function openPhotoDialog() {
    if (!activePhoto || !dialog) return;
    document.getElementById('dialog-image').src = activePhoto.original || activePhoto.src;
    document.getElementById('dialog-image').alt = product.title + ' — ' + activePhoto.label;
    setText('dialog-caption', product.title + ' · ' + activePhoto.label);
    document.getElementById('image-original').href = activePhoto.original || activePhoto.src;
    dialog.showModal();
  }

  function renderFormat(format) {
    setText('product-pack', format.pack);
    setText('composition-count', format.ingredients.length + ' listed components');
    setText('composition-basis', format.basis);
    setText('product-directions', format.directions);

    const heroDirWrap = document.getElementById('product-hero-directions-wrap');
    const heroDir = document.getElementById('product-hero-directions');
    if (heroDirWrap && heroDir) {
      const dirText = (requestedProduct === 'dard-oil' && product.application) ? product.application : format.directions;
      heroDir.textContent = dirText || '';
      heroDirWrap.hidden = !dirText;
    }

    const gentle = document.getElementById('mm-gentle-massage');
    if (gentle) {
      gentle.hidden = requestedProduct !== 'dard-oil';
      if (product.application) {
        const label = document.createElement('strong');
        label.textContent = 'How to apply';
        const copy = document.createElement('span');
        copy.textContent = product.application;
        gentle.replaceChildren(label, document.createTextNode(': '), copy);
      } else {
        gentle.textContent = window.mmIngredientNoteCopy?.massage || 'Massage gently.';
      }
    }

    setText('table-caption', product.title + ' — ' + format.basis);
    const purchase = document.getElementById('product-amazon');
    const amazon = makeAmazonLink(product, format);
    amazon.classList.add('button', 'button-outline', 'product-amazon-button');
    purchase.replaceChildren(amazon);
    const mmAmazon = document.getElementById('mm-mobile-amazon');
    if (mmAmazon) mmAmazon.href = amazon.href;

    const note = document.getElementById('formulation-note');
    note.hidden = !product.formulaNote;
    note.textContent = product.formulaNote || '';

    const body = document.getElementById('composition-body');
    body.replaceChildren();
    format.ingredients.forEach(([name, detail, quantity]) => {
      const item = ingredientFor(name);
      const row = document.createElement('tr');
      const heading = document.createElement('th');
      heading.scope = 'row';
      const component = document.createElement('div');
      component.className = 'composition-component';
      const picture = document.createElement('div');
      picture.className = 'component-image-link';
      picture.append(ingredientPicture(item, true));
      const identity = document.createElement('div');
      const title = document.createElement(item.guideHidden ? 'span' : 'a');
      if (!item.guideHidden) title.href = 'ingredients.html?ingredient=' + encodeURIComponent(window.ingredientAliases[name]);
      title.className = 'component-name';
      title.textContent = name;
      const identityDetail = document.createElement('span');
      identityDetail.className = 'component-identity';
      identityDetail.textContent = detail;
      identity.append(title, identityDetail);
      component.append(picture, identity);
      heading.append(component);

      const benefit = document.createElement('td');
      const copy = document.createElement('span');
      const mmNote = window.MadhavIngredientNotes?.get(requestedProduct, name);
      copy.textContent = mmNote?.benefit || window.componentBenefits[name] || item.shortBenefit;
      const evidence = document.createElement('small');
      evidence.className = 'component-evidence';
      evidence.textContent = mmNote?.evidence || window.componentEvidence?.[name] || item.evidenceLabel;
      benefit.append(copy, evidence);
      const mmMore = window.MadhavIngredientNotes?.details(requestedProduct, name);
      if (mmMore) benefit.append(mmMore);

      const amount = document.createElement('td');
      amount.className = 'component-quantity';
      amount.textContent = quantity;
      row.append(heading, benefit, amount);
      body.append(row);
      if (!item.guideHidden) window.MadhavIngredientSwipe?.(row, window.ingredientAliases[name]);
    });

    const thumbs = document.getElementById('gallery-thumbs');
    thumbs.replaceChildren();
    galleryPhotos = format.gallery.slice();
    galleryButtons = [];
    galleryPhotos.forEach((photo, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'gallery-thumb';
      button.dataset.photoLabel = photo.label;
      button.setAttribute('aria-label', 'Show ' + photo.label);
      button.setAttribute('aria-pressed', String(index === 0));
      const image = document.createElement('img');
      image.src = photo.src;
      image.alt = '';
      image.width = 72;
      image.height = 72;
      image.loading = 'lazy';
      image.decoding = 'async';
      const label = document.createElement('span');
      label.textContent = photo.label;
      button.append(image, label);
      button.addEventListener('click', () => selectPhoto(photo, button, index, false));
      thumbs.append(button);
      galleryButtons.push(button);
      if (index === 0) selectPhoto(photo, button, 0, false);
    });
    updateGalleryControls();
    document.dispatchEvent(new CustomEvent('madhav:compositionchange'));
  }

  document.title = product.title + ' | Madhav Marketing';
  document.querySelector('meta[name="description"]').content = product.description;
  setText('breadcrumb-product', product.title);

  const mmCategoryPaths = {
    pain: ['joint-muscle-care.html', 'Joint and muscle care'],
    digestion: ['digestive-wellness.html', 'Digestive wellness'],
    metabolic: ['karela-jamun-metabolic-wellness.html', 'Karela and Jamun formulations'],
    heart: ['heart-wellness.html', 'Heart wellness'],
    piles: ['piles-fissure-care.html', 'Piles and fissure care']
  };
  const mmCrumb = document.getElementById('breadcrumb-product');
  const mmCategory = mmCategoryPaths[product.group];
  if (mmCrumb && mmCategory && !document.getElementById('mm-category-crumb')) {
    const mmLink = document.createElement('a');
    mmLink.id = 'mm-category-crumb';
    mmLink.href = mmCategory[0];
    mmLink.textContent = mmCategory[1];
    const mmSlash = document.createElement('span');
    mmSlash.textContent = '/';
    mmCrumb.before(mmLink, mmSlash);
  }

  setText('product-category', product.category);
  setText('product-title', product.title);
  setText('product-description', product.description);
  setText('product-precautions', product.precautions);
  setText('product-benefits', product.benefits);

  if (product.formats) {
    const options = document.getElementById('format-options');
    options.replaceChildren();
    options.hidden = false;
    options.setAttribute('aria-label', product.formatLabel || 'Select pack size');
    const requestedFormat = Number(new URLSearchParams(location.search).get('format'));
    const firstFormat = Number.isInteger(requestedFormat) && requestedFormat >= 0 && requestedFormat < product.formats.length ? requestedFormat : 0;
    product.formats.forEach((format, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = format.label;
      button.setAttribute('aria-pressed', String(index === firstFormat));
      button.addEventListener('click', () => {
        options.querySelectorAll('button').forEach(other => other.setAttribute('aria-pressed', String(other === button)));
        renderFormat(format);
        softReveal(document.getElementById('composition-body'), 5);
      });
      options.append(button);
    });
    renderFormat(product.formats[firstFormat]);
  } else {
    renderFormat(product);
  }

  const siblings = {
    arshharan: ['arshharan-capsules', 'Also available: capsules'],
    'arshharan-capsules': ['arshharan', 'Also available: syrup'],
    'madhumeh-value': ['madhumeh-premium', 'Compare the Madhumeh Haran BKR formula →'],
    'madhumeh-premium': ['madhumeh-value', 'Compare the Madhumeh Haran formula →']
  };
  if (siblings[requestedProduct]) {
    const [id, label] = siblings[requestedProduct];
    const link = document.createElement('a');
    link.href = 'product.html?product=' + (catalogue[id].slug || id);
    link.textContent = label;
    document.getElementById('sibling-links').replaceChildren(link);
  }

  prevBtn?.addEventListener('click', e => { e.stopPropagation(); stepPhoto(-1); });
  nextBtn?.addEventListener('click', e => { e.stopPropagation(); stepPhoto(1); });
  document.getElementById('gallery-enlarge')?.addEventListener('click', openPhotoDialog);
  document.getElementById('dialog-close')?.addEventListener('click', () => dialog?.close());
  dialog?.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });

  // Horizontal touch/mouse swipe on product photo stage (preserves native vertical scrolling)
  if (stage) {
    let startX = 0, startY = 0, pointerId = null, dragging = false;
    stage.addEventListener('pointerdown', e => {
      if (!e.isPrimary || e.target.closest('button') || galleryPhotos.length < 2) return;
      pointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      dragging = true;
      stage.dataset.mmSwiped = '0';
    });
    stage.addEventListener('pointerup', e => {
      if (!dragging || e.pointerId !== pointerId) return;
      dragging = false;
      pointerId = null;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        stage.dataset.mmSwiped = '1';
        stepPhoto(dx < 0 ? 1 : -1);
        setTimeout(() => { stage.dataset.mmSwiped = '0'; }, 350);
      }
    });
    stage.addEventListener('pointercancel', () => { dragging = false; pointerId = null; });
  }

  // Keyboard Left/Right navigation inside gallery or open lightbox
  const galleryRoot = document.getElementById('product-gallery');
  galleryRoot?.addEventListener('keydown', e => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); stepPhoto(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); stepPhoto(1); }
  });
  dialog?.addEventListener('keydown', e => {
    if (!dialog.open) return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); stepPhoto(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); stepPhoto(1); }
  });

  const related = Object.entries(catalogue)
    .filter(([id]) => id !== requestedProduct)
    .sort(([, a], [, b]) => Number(b.group === product.group) - Number(a.group === product.group))
    .slice(0, 3);
  document.getElementById('related-grid').replaceChildren();
  related.forEach(([id, p]) => document.getElementById('related-grid').append(makeProductCard(id, p)));
})();
