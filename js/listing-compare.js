// Comparador de ofertas públicas. Somente os identificadores ficam neste navegador.
(function () {
  'use strict';
  const key = 'zuhstore-listing-comparison-v1';
  const limit = 3;
  const grid = document.getElementById('adsList');
  const open = document.getElementById('openListingCompare');
  const dialog = document.getElementById('listingCompareDialog');
  const results = document.getElementById('listingCompareResults');
  const feedback = document.getElementById('listingCompareFeedback');
  const counter = document.getElementById('listingCompareCount');
  const money = new Intl.NumberFormat('pt-BR', {style:'currency',currency:'BRL'});
  const validId = id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(id);
  let selected = load();
  let generation = 0;

  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || '[]');
      if (Array.isArray(saved)) return [...new Set(saved.slice(0,limit).filter(validId))];
    } catch {}
    return [];
  }

  function node(tag, text) {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function sync() {
    counter.textContent = selected.length ? ' (' + selected.length + '/' + limit + ')' : '';
    open.hidden = !selected.length;
    for (const button of grid.querySelectorAll('[data-compare-ad]')) {
      const added = selected.includes(button.dataset.compareAd);
      button.setAttribute('aria-pressed', String(added));
      button.textContent = added ? 'Selecionado' : 'Comparar oferta';
    }
  }

  function save() {
    try { localStorage.setItem(key, JSON.stringify(selected)); } catch {}
    sync();
  }

  function toggle(id) {
    if (!validId(id)) return;
    if (selected.includes(id)) {
      selected = selected.filter(item => item !== id);
      feedback.textContent = 'Oferta removida da comparação.';
    } else if (selected.length === limit) {
      feedback.textContent = 'Compare até três ofertas. Remova uma seleção para incluir outra.';
      open.focus();
      return;
    } else {
      selected = [...selected,id];
      feedback.textContent = 'Oferta adicionada à comparação.';
    }
    save();
    if (dialog.open) {
      if (selected.length) void render();
      else dialog.close();
    }
  }

  function publicOffer(ad) {
    const raw = ad?.raw;
    return raw && (raw.status === 'ativo' || raw.status === 'active');
  }

  function addFact(list, label, value) {
    const group = node('div');
    group.append(node('dt',label),node('dd',value));
    list.append(group);
  }

  function renderOffer(id, ad) {
    const card = node('article');
    card.className = 'compare-offer';
    if (publicOffer(ad)) {
      const raw = ad.raw;
      const link = node('a',ad.title || 'Anúncio');
      link.href = '/anuncio?' + new URLSearchParams({id});
      const title = node('h3');
      title.append(link);
      card.append(title);
      const facts = node('dl');
      const dynamic = raw.model === 'dinamico';
      const price = Number(ad.price);
      addFact(facts,'Preço',Number.isFinite(price) && price > 0 ? (dynamic ? 'A partir de ' : '') + money.format(price) : 'Consulte no anúncio');
      addFact(facts,'Vendedor',ad.seller || 'Vendedor');
      addFact(facts,'Categoria',[ad.categoryLabel,raw.experienceName || raw.section].filter(Boolean).join(' · ') || 'Produto digital');
      const type = window.BloxzuhAdCatalog?.productLabel(ad.category,ad.productType,raw.section);
      if (type) addFact(facts,'Produto',type);
      const count = Number(ad.ratingCount) || 0;
      const rating = Number(ad.rating);
      addFact(facts,'Avaliações',count > 0 && Number.isFinite(rating) ? rating.toLocaleString('pt-BR',{maximumFractionDigits:1}) + ' / 5 (' + count + ')' : 'Sem avaliações');
      if (raw.origin) addFact(facts,'Procedência',raw.origin);
      if (raw.accountInfo) addFact(facts,'Recuperação da conta',raw.accountInfo);
      card.append(facts);
    } else {
      card.append(node('h3','Oferta indisponível'),node('p','Não foi possível consultar esta oferta agora.'));
    }
    const remove = node('button','Remover da comparação');
    remove.type = 'button';
    remove.className = 'compare-remove';
    if (publicOffer(ad)) remove.setAttribute('aria-label','Remover ' + (ad.title || 'anúncio') + ' da comparação');
    remove.onclick = () => {
      toggle(id);
      if (dialog.open) document.getElementById('closeListingCompare').focus();
    };
    card.append(remove);
    return card;
  }

  async function render() {
    const request = ++generation;
    const ids = selected.slice();
    results.replaceChildren(node('p','Conferindo ofertas…'));
    results.setAttribute('aria-busy','true');
    const offers = await Promise.all(ids.map(async id => {
      try { return await window.fsGetAdById(id); } catch { return null; }
    }));
    if (!dialog.open || request !== generation) return;
    results.replaceChildren(...ids.map((id,index) => renderOffer(id,offers[index])));
    results.setAttribute('aria-busy','false');
  }

  grid.addEventListener('click', event => {
    const button = event.target.closest('[data-compare-ad]');
    if (button) toggle(button.dataset.compareAd);
  });
  open.onclick = () => {
    if (!selected.length || dialog.open) return;
    dialog.showModal();
    void render();
  };
  document.getElementById('closeListingCompare').onclick = () => dialog.close();
  dialog.addEventListener('close', () => {
    generation++;
    if (open.hidden) document.getElementById('fSearch').focus();
  });
  window.addEventListener('storage', event => {
    if (event.key !== key && event.key !== null) return;
    selected = load();
    sync();
    if (dialog.open) {
      if (selected.length) void render();
      else dialog.close();
    }
  });
  window.ZuhListingCompare = {sync};
  sync();
})();
