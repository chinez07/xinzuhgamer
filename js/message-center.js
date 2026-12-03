(function () {
  'use strict';

  const path = location.pathname.replace(/\/$/, '');
  if (path !== '/mensagens') return;

  window.zuhstoreMessageCenter = true;
  document.body.classList.add('has-message-center');
  document.title = 'Central de mensagens | ZuhStore';
  const get = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const selectedId = params.get('id');
  const center = get('messageCenter');
  const search = get('conversationSearch');
  const status = get('conversationStatus');
  const list = get('conversationList');
  const pinButton = get('messagePin');
  const filters = Array.from(center.querySelectorAll('[data-conversation-filter]'));
  let filter = filters.find(button => button.dataset.conversationFilter === params.get('f'))?.dataset.conversationFilter || 'all';
  const subscriptions = new Map();
  const groups = new Map();
  const errors = new Set();
  const previews = new Map();
  const avatars = new Map();
  const visibleRows = new WeakMap();
  let accountUid = '';
  let pinned = new Set();
  const visibility = new IntersectionObserver(entries => {
    entries.filter(entry => entry.isIntersecting).forEach(entry => {
      visibility.unobserve(entry.target);
      const {row, avatar, preview} = visibleRows.get(entry.target);
      loadAvatar(row.partnerUid, avatar);
      loadPreview(row, preview);
    });
  }, {root:list});
  const dateFormat = new Intl.DateTimeFormat('pt-BR', {day:'2-digit',month:'2-digit',timeZone:'America/Fortaleza'});
  const normalize = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  get('orderNavigation').hidden = true;
  search.value = (params.get('q') || '').slice(0, 128);
  if (selectedId) {
    document.body.classList.add('has-selected-conversation');
    get('messagePaneNav').hidden = false;
  } else {
    get('orderLoading').hidden = true;
    get('messageEmpty').hidden = false;
  }

  function conversationUrl(id) {
    const query = new URLSearchParams();
    if (id) query.set('id', id);
    if (filter !== 'all') query.set('f', filter);
    if (search.value.trim()) query.set('q', search.value.trim());
    return '/mensagens' + (query.size ? '?' + query.toString() : '');
  }

  function conversation(doc, role, uid) {
    const order = doc.data();
    if (order.secureVersion !== 1 || order.paymentVerified !== true ||
        !['pago', 'em_entrega', 'concluido'].includes(order.status)) return null;

    const legacy = Array.isArray(order.messages) ? order.messages : [];
    const lastLegacy = legacy.reduce((last,message) =>
      Number(message?.createdAtMs) > (Number(last?.createdAtMs) || 0) ? message : last, null);
    const lastMessageAt = Number(order.lastMessageAtMs) || 0;
    const latest = Math.max(lastMessageAt, Number(lastLegacy?.createdAtMs) || 0);
    const cursor = Number(order[role + 'ReadAtMs']) || 0;
    const unread = Number(order[role + 'LastIncomingAtMs']) > cursor ||
      legacy.some(message => message?.senderUid && message.senderUid !== uid && !message.read && Number(message.createdAtMs) > cursor);
    const partner = role === 'buyer' ? (order.sellerName || 'Vendedor') : (order.buyerName || 'Comprador');
    return {
      id: doc.id, role, unread, partner, lastMessageAt,
      partnerUid: role === 'buyer' ? order.sellerUid : order.buyerUid,
      legacyPreview: messagePreview(lastLegacy),
      title: order.adTitle || 'Pedido',
      code: order.code || doc.id,
      activity: latest || Number(order.paidAtMs) || Number(order.createdAtMs) || 0
    };
  }

  function textElement(tag, value) {
    const element = document.createElement(tag);
    element.textContent = value;
    return element;
  }

  function messagePreview(message) {
    if (typeof message?.text === 'string' && message.text.trim()) {
      return message.text.trim().replace(/\s+/g, ' ').slice(0, 100);
    }
    return message?.image ? 'Imagem' : '';
  }

  async function loadPreview(row, target) {
    if (!row.lastMessageAt) return;
    let entry = previews.get(row.id);
    if (entry?.at !== row.lastMessageAt) {
      const promise = firebase.firestore().collection('orders').doc(row.id).collection('messages')
        .orderBy('createdAtMs','desc').limit(1).get()
        .then(snapshot => messagePreview(snapshot.docs[0]?.data())).catch(() => '');
      entry = {at:row.lastMessageAt,promise};
      previews.set(row.id,entry);
    }
    const preview = await entry.promise;
    if (preview && target.isConnected) target.textContent = preview;
  }

  async function loadAvatar(uid, target) {
    if (!uid || typeof window.bloxzuhPublicProfile !== 'function') return;
    if (!avatars.has(uid)) avatars.set(uid, window.bloxzuhPublicProfile(uid).catch(() => null));
    const profile = await avatars.get(uid);
    const source = profile?.photo || profile?.photoURL;
    if (!target.isConnected || typeof source !== 'string' || !/^https:\/\//i.test(source)) return;
    const img = document.createElement('img');
    img.alt = '';
    img.onload = () => target.replaceChildren(img);
    img.src = source;
  }

  function readPins() {
    try {
      const value = JSON.parse(localStorage.getItem('zuh-message-pins:' + accountUid) || '[]');
      return new Set(Array.isArray(value) ? value : []);
    } catch (_) {
      return new Set();
    }
  }

  pinButton.addEventListener('click', () => {
    if (!accountUid || !selectedId || pinButton.hidden) return;
    if (pinned.has(selectedId)) pinned.delete(selectedId);
    else pinned.add(selectedId);
    try { localStorage.setItem('zuh-message-pins:' + accountUid, JSON.stringify(Array.from(pinned))); } catch (_) {}
    render();
  });

  function makeIcon(name) {
    const icon = document.createElement('i');
    icon.className = 'fas fa-' + name;
    icon.setAttribute('aria-hidden','true');
    return icon;
  }

  function render() {
    filters.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.conversationFilter === filter)));
    get('messageBack').href = conversationUrl();
    const activeLink = list.contains(document.activeElement) ? document.activeElement : null;
    const term = normalize(search.value.trim());
    const entries = new Map();
    groups.forEach(rows => rows.forEach(row => entries.set(row.id, row)));
    pinButton.hidden = !entries.has(selectedId);
    pinButton.setAttribute('aria-pressed', String(pinned.has(selectedId)));
    pinButton.querySelector('span').textContent = pinned.has(selectedId) ? 'Fixada' : 'Fixar';
    pinButton.setAttribute('aria-label', pinned.has(selectedId) ? 'Desafixar conversa' : 'Fixar conversa');
    visibility.disconnect();
    let focusTarget;
    const rows = Array.from(entries.values())
      .filter(row => (filter === 'all' || filter === row.role || (filter === 'unread' && row.unread)) &&
        normalize([row.title, row.partner, '#' + row.code].join(' ')).includes(term))
      .sort((a, b) => Number(pinned.has(b.id)) - Number(pinned.has(a.id)) || b.activity - a.activity || a.id.localeCompare(b.id))
      .map(row => {
        const item = document.createElement('li');
        const link = document.createElement('a');
        link.href = conversationUrl(row.id);
        if (row.id === selectedId) link.setAttribute('aria-current', 'page');
        const avatar = textElement('span', row.partner.trim().charAt(0).toUpperCase());
        avatar.className = 'conversation-avatar';
        avatar.setAttribute('aria-hidden', 'true');
        const content = document.createElement('div');
        content.className = 'conversation-info';
        const title = textElement('strong', row.partner);
        if (pinned.has(row.id)) {
          const icon = makeIcon('thumbtack');
          icon.title = 'Conversa fixada';
          title.prepend(icon);
        }
        const detail = textElement('span', '#' + row.code + ' · ' + (row.role === 'buyer' ? 'Compra' : 'Venda'));
        detail.className = 'conversation-code';
        const preview = textElement('span', row.legacyPreview || row.title);
        preview.className = 'conversation-preview';
        const date = new Date(row.activity);
        const metadata = document.createElement('div');
        metadata.className = 'conversation-meta';
        if (row.activity && Number.isFinite(date.getTime())) metadata.append(textElement('time', dateFormat.format(date)));
        if (row.unread) {
          const badge = document.createElement('span');
          badge.className = 'unread-conversation';
          badge.append(textElement('span', 'Não lida'));
          badge.firstElementChild.className = 'sr-only';
          metadata.append(badge);
        }
        content.append(title, detail, preview);
        link.append(avatar, content, metadata);
        visibleRows.set(item, {row, avatar, preview});
        if (activeLink?.href === link.href) focusTarget = link;
        item.append(link);
        return item;
      });
    list.replaceChildren(...rows);
    rows.forEach(row => visibility.observe(row));
    if (activeLink) (focusTarget || search).focus({ preventScroll: true });

    if (errors.size) status.textContent = 'Não foi possível carregar todas as conversas. Atualize a página para tentar novamente.';
    else if (groups.size < 2) status.textContent = 'Carregando conversas…';
    else if (rows.length) status.textContent = '';
    else if (!entries.size) status.textContent = 'As conversas aparecem aqui após a confirmação do pagamento dos pedidos.';
    else status.textContent = 'Nenhuma conversa encontrada com esses filtros.';
  }

  function stop() {
    subscriptions.forEach(unsubscribe => unsubscribe());
    subscriptions.clear();
    groups.clear();
    errors.clear();
    previews.clear();
    avatars.clear();
    visibility.disconnect();
  }

  function updateFilters() {
    history.replaceState(history.state, '', conversationUrl(selectedId));
    render();
  }

  search.addEventListener('input', updateFilters);
  filters.forEach(button => button.addEventListener('click', () => {
    filter = button.dataset.conversationFilter;
    updateFilters();
  }));

  firebase.auth().onAuthStateChanged(user => {
    stop();
    accountUid = user?.uid || '';
    pinned = accountUid ? readPins() : new Set();
    center.hidden = !user;
    if (!user) return;
    render();
    ['buyer', 'seller'].forEach(role => {
      const ref = firebase.firestore().collection('orders').where(role + 'Uid', '==', user.uid);
      subscriptions.set(role, ref.onSnapshot(snapshot => {
        groups.set(role, snapshot.docs.map(doc => conversation(doc, role, user.uid)).filter(Boolean));
        render();
      }, () => {
        errors.add(role);
        render();
      }));
    });
  });
  window.addEventListener('pagehide', stop);
})();
