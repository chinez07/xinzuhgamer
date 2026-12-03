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
  const filters = Array.from(center.querySelectorAll('[data-conversation-filter]'));
  let filter = filters.find(button => button.dataset.conversationFilter === params.get('f'))?.dataset.conversationFilter || 'all';
  const subscriptions = new Map();
  const groups = new Map();
  const errors = new Set();
  const dateFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: 'America/Fortaleza' });
  const normalize = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  get('orderNavigation').hidden = true;
  search.value = (params.get('q') || '').slice(0, 128);
  if (selectedId) {
    document.body.classList.add('has-selected-conversation');
    get('messageBack').hidden = false;
  } else {
    get('orderLoading').textContent = 'Selecione uma conversa para abrir o chat.';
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
    const latest = Math.max(Number(order.lastMessageAtMs) || 0, ...legacy.map(message => Number(message?.createdAtMs) || 0));
    const cursor = Number(order[role + 'ReadAtMs']) || 0;
    const unread = Number(order[role + 'LastIncomingAtMs']) > cursor ||
      legacy.some(message => message?.senderUid && message.senderUid !== uid && !message.read && Number(message.createdAtMs) > cursor);
    const partner = role === 'buyer' ? (order.sellerName || 'Vendedor') : (order.buyerName || 'Comprador');
    return {
      id: doc.id, role, unread, partner,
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

  function render() {
    filters.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.conversationFilter === filter)));
    get('messageBack').href = conversationUrl();
    const activeLink = list.contains(document.activeElement) ? document.activeElement : null;
    const term = normalize(search.value.trim());
    const entries = new Map();
    groups.forEach(rows => rows.forEach(row => entries.set(row.id, row)));
    let focusTarget;
    const rows = Array.from(entries.values())
      .filter(row => (filter === 'all' || filter === row.role || (filter === 'unread' && row.unread)) &&
        normalize([row.title, row.partner, '#' + row.code].join(' ')).includes(term))
      .sort((a, b) => b.activity - a.activity || a.id.localeCompare(b.id))
      .map(row => {
        const item = document.createElement('li');
        const link = document.createElement('a');
        link.href = conversationUrl(row.id);
        if (row.id === selectedId) link.setAttribute('aria-current', 'page');
        const title = textElement('strong', row.title);
        const detail = textElement('span', (row.role === 'buyer' ? 'Compra' : 'Venda') + ' · ' + row.partner);
        const date = new Date(row.activity);
        const metadata = textElement('small', '#' + row.code +
          (row.activity && Number.isFinite(date.getTime()) ? ' · ' + dateFormat.format(date) : ''));
        link.append(title, detail, metadata);
        if (row.unread) {
          const badge = textElement('span', 'Não lida');
          badge.className = 'unread-conversation';
          link.append(badge);
        }
        if (activeLink?.href === link.href) focusTarget = link;
        item.append(link);
        return item;
      });
    list.replaceChildren(...rows);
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
