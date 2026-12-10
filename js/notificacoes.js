// Tempo relativo e notificações da GoathStore.
function timeAgo(ts) {
  if (ts == null || ts === '') return '';
  if (typeof ts === 'string' && /^\d+$/.test(ts)) ts = parseInt(ts, 10);
  if (typeof ts === 'string') {
    var parsed = Date.parse(ts);
    if (!isNaN(parsed)) ts = parsed;
    else return ts;
  }
  var n = Number(ts);
  if (!n || isNaN(n)) return '';
  var diff = Math.max(0, Date.now() - n);
  var sec = Math.floor(diff / 1000);
  if (sec < 10) return 'agora';
  if (sec < 60) return sec === 1 ? 'há 1 segundo' : 'há ' + sec + ' segundos';
  var min = Math.floor(sec / 60);
  if (min < 60) return min === 1 ? 'há 1 minuto' : 'há ' + min + ' minutos';
  var hr = Math.floor(min / 60);
  if (hr < 24) return hr === 1 ? 'há 1 hora' : 'há ' + hr + ' horas';
  var day = Math.floor(hr / 24);
  if (day < 7) return day === 1 ? 'há 1 dia' : 'há ' + day + ' dias';
  var week = Math.floor(day / 7);
  if (week < 5) return week === 1 ? 'há 1 semana' : 'há ' + week + ' semanas';
  var month = Math.floor(day / 30);
  if (month < 12) return month === 1 ? 'há 1 mês' : 'há ' + month + ' meses';
  var year = Math.floor(day / 365);
  return year === 1 ? 'há 1 ano' : 'há ' + year + ' anos';
}

function notifKey(uid) {
  return 'bloxzuh-notifs-' + (uid || localStorage.getItem('xinzuh-email') || 'guest');
}
function getLocalNotifs(uid) {
  try { return JSON.parse(localStorage.getItem(notifKey(uid)) || '[]'); } catch (e) { return []; }
}
function setLocalNotifs(uid, list) {
  localStorage.setItem(notifKey(uid), JSON.stringify((list || []).slice(0, 100)));
}
function addLocalNotif(uid, n) {
  if (!uid) return;
  var list = getLocalNotifs(uid);
  list.unshift({
    id: n.id || ('n' + Date.now()),
    type: n.type || 'sistema',
    title: n.title || 'Notificação',
    body: n.body || '',
    link: n.link || 'notificacoes.html',
    read: false,
    createdAtMs: n.createdAtMs || Date.now()
  });
  setLocalNotifs(uid, list);
  updateNotifBadge();
}

async function fsAddNotification(userId, data) {
  if (!userId) return;
  try {
    if (typeof firebase !== 'undefined' && firebase.firestore) {
      var nid = 'NT' + Math.random().toString(36).slice(2, 6).toUpperCase() + Date.now().toString(36).toUpperCase().slice(-4);
      await firebase.firestore().collection('notifications').doc(nid).set({
        userId: userId,
        type: data.type || 'sistema',
        title: data.title || 'Notificação',
        body: data.body || '',
        link: data.link || 'notificacoes.html',
        read: false,
        createdAt: firebase.firestore.FieldValue.serverTimestamp(),
        createdAtMs: Date.now()
      });
      console.log('[Bloxzuh] notificação ID=', nid);
      return;
    }
  } catch (e) { console.warn(e); }
  addLocalNotif(userId, data);
}

async function fsGetMyNotifications(limit, reportFailure) {
  var u = null;
  try { u = firebase.auth().currentUser; } catch (e) {}
  if (!u) return getLocalNotifs(null);
  var list = [];
  try {
    var query = firebase.firestore().collection('notifications').where('userId', '==', u.uid);
    var snap = await (limit === null ? query : query.limit(limit || 50)).get();
    snap.forEach(function (doc) {
      var d = doc.data();
      list.push({
        id: doc.id, type: d.type, title: d.title, body: d.body,
        link: d.link, read: !!d.read, createdAtMs: d.createdAtMs || 0
      });
    });
  } catch (e) {
    if (reportFailure) throw e;
    console.warn(e);
  }
  getLocalNotifs(u.uid).forEach(function (n) {
    if (!list.some(function (x) { return x.id === n.id; })) list.push(n);
  });
  list.sort(function (a, b) { return (b.createdAtMs || 0) - (a.createdAtMs || 0); });
  return list;
}

async function fsMarkNotifRead(id, reportFailure) {
  var u = null;
  try { u = firebase.auth().currentUser; } catch (e) {}
  if (!u || !id) return;
  var local = getLocalNotifs(u.uid).some(function (n) { return n.id === id; });
  try { await firebase.firestore().collection('notifications').doc(id).update({ read: true }); } catch (e) {
    if (reportFailure && !local) throw e;
  }
  setLocalNotifs(u.uid, getLocalNotifs(u.uid).map(function (n) {
    if (n.id === id) n.read = true; return n;
  }));
  updateNotifBadge();
}

async function fsMarkAllNotifsRead() {
  var user = firebase.auth().currentUser;
  if (!user) return;
  var localIds = new Set(getLocalNotifs(user.uid).map(function (n) { return n.id; }));
  var db = firebase.firestore();
  var snap = await db.collection('notifications').where('userId', '==', user.uid).get();
  var unread = snap.docs.filter(function (doc) { return doc.data().read !== true; });
  for (var i = 0; i < unread.length; i += 400) {
    var batch = db.batch();
    unread.slice(i, i + 400).forEach(function (doc) { batch.update(doc.ref, { read: true }); });
    await batch.commit();
  }
  setLocalNotifs(user.uid, getLocalNotifs(user.uid).map(function (n) {
    return localIds.has(n.id) ? { ...n, read: true } : n;
  }));
  updateNotifBadge();
}

function setBadgeCount(count) {
  count = Number(count) || 0;
  var btn = document.getElementById('notifBellBtn');
  if (!btn) return;

  // garante overflow e position
  btn.style.position = 'relative';
  btn.style.overflow = 'visible';
  var wrap = btn.parentElement;
  if (wrap) { wrap.style.position = 'relative'; wrap.style.overflow = 'visible'; }

  var badge = document.getElementById('notifBadge');
  if (!badge) {
    badge = document.createElement('span');
    badge.id = 'notifBadge';
    badge.className = 'badge-count';
    btn.appendChild(badge);
  }

  if (count > 0) {
    badge.className = 'badge-count show';
    badge.textContent = count > 99 ? '99+' : String(count);
    badge.style.cssText = [
      'display:flex',
      'align-items:center',
      'justify-content:center',
      'position:absolute',
      'top:-4px',
      'right:-6px',
      'min-width:17px',
      'height:17px',
      'padding:0 4px',
      'background:#ef4444',
      'color:#ffffff',
      'font-size:10px',
      'font-weight:800',
      'line-height:1',
      'border-radius:999px',
      'border:2px solid #12121a',
      'z-index:999',
      'pointer-events:none',
      'box-sizing:border-box',
      'visibility:visible',
      'opacity:1'
    ].join('!important;') + '!important;';
  } else {
    badge.className = 'badge-count';
    badge.textContent = '';
    badge.style.cssText = 'display:none!important';
  }
}

var _notifUnsub = null;
var _notifPoll = null;
function countUnreadFromSnap(snap, uid) {
  var unread = 0;
  var ids = {};
  snap.forEach(function (doc) {
    ids[doc.id] = true;
    var d = doc.data() || {};
    if (d.read !== true) unread++;
  });
  getLocalNotifs(uid).forEach(function (n) {
    if (n.read !== true && !ids[n.id]) unread++;
  });
  return unread;
}
function startNotifRealtime(uid) {
  if (_notifUnsub) { try { _notifUnsub(); } catch (e) {} _notifUnsub = null; }
  if (_notifPoll) { clearInterval(_notifPoll); _notifPoll = null; }
  if (!uid) {
    setBadgeCount(0);
    return;
  }
  if (!firebase.firestore) {
    setBadgeCount(getLocalNotifs(uid).filter(function (n) { return n.read !== true; }).length);
    return;
  }
  // poll backup a cada 12s
  function poll() {
    fsGetMyNotifications(80).then(function (list) {
      setBadgeCount(list.filter(function (n) { return n.read !== true; }).length);
    }).catch(function () {});
  }
  poll();
  _notifPoll = setInterval(poll, 12000);
  try {
    _notifUnsub = firebase.firestore().collection('notifications')
      .where('userId', '==', uid)
      .onSnapshot(function (snap) {
        setBadgeCount(countUnreadFromSnap(snap, uid));
      }, function (err) {
        console.warn('[Bloxzuh] notif realtime', err);
        poll();
      });
  } catch (e) {
    console.warn(e);
    poll();
  }
}

function updateNotifBadgeOnce(uid) {
  setBadgeCount(getLocalNotifs(uid).filter(function (n) { return n.read !== true; }).length);
  if (!uid) return;
  fsGetMyNotifications(50).then(function (list) {
    setBadgeCount(list.filter(function (n) { return n.read !== true; }).length);
  }).catch(function () {});
}

function updateNotifBadge() {
  var u = null;
  try { u = firebase.auth && firebase.auth().currentUser; } catch (e) {}
  if (u) startNotifRealtime(u.uid);
  else {
    if (_notifUnsub) { try { _notifUnsub(); } catch (e) {} _notifUnsub = null; }
    setBadgeCount(0);
  }
}

function notificationPreviewLink(link) {
  try {
    var url = new URL(link || '/notificacoes', location.origin);
    if (url.origin === location.origin && /^https?:$/.test(url.protocol)) {
      return url.pathname + url.search + url.hash;
    }
  } catch (e) {}
  return '/notificacoes';
}

function setupNotifBell() {
  var btn = document.getElementById('notifBellBtn');
  var panel = document.getElementById('notifPanel');
  if (!btn || !panel || btn.dataset.bound === '1') return;
  btn.dataset.bound = '1';

  var closeButton = panel.querySelector('.notif-close');
  var filters = Array.from(panel.querySelectorAll('[data-notif-filter]'));
  var status = document.getElementById('notifPreviewStatus');
  var list = document.getElementById('notifPreviewList');
  var markAll = document.getElementById('notifPreviewReadAll');
  var feedback = document.getElementById('notifPreviewFeedback');
  var groups = { anuncio: ['anuncio', 'pergunta', 'resposta'], mediacao: ['mediacao'], venda: ['venda', 'compra'] };
  var categories = Object.keys(groups);
  var selected = new Set(categories);
  var account;
  var items = [];
  var state = 'loading';
  var request = 0;
  var saving = false;

  function render() {
    var allSelected = selected.size === categories.length;
    var entries = state === 'ready' ? items.filter(function (item) {
      return !item.read && (allSelected || categories.some(function (key) {
        return selected.has(key) && groups[key].includes(item.type);
      }));
    }).slice(0, 12) : [];
    markAll.disabled = saving || state !== 'ready' || !items.some(function (item) { return !item.read; });
    filters.forEach(function (button) {
      var key = button.dataset.notifFilter;
      button.setAttribute('aria-pressed', String(key === 'todos' ? allSelected : selected.has(key)));
    });
    list.replaceChildren();
    list.hidden = entries.length === 0;
    status.hidden = entries.length > 0;
    if (!entries.length) {
      var messages = {
        loading: 'Carregando notificações…',
        guest: 'Entre na sua conta para ver suas notificações.',
        error: 'Não foi possível carregar as notificações. Feche e abra o painel para tentar novamente.',
        ready: selected.size === 0 ? 'Selecione um tipo de notificação.' : allSelected ? 'Nenhuma notificação pendente.' : 'Nenhuma notificação pendente nos filtros selecionados.'
      };
      status.textContent = messages[state];
      if (state === 'guest') {
        var signIn = document.createElement('a');
        signIn.href = '/login';
        signIn.textContent = 'Entrar na GoathStore';
        status.append(signIn);
      }
      return;
    }
    entries.forEach(function (entry) {
      var row = document.createElement('li');
      var link = document.createElement('a');
      var title = document.createElement('strong');
      var description = document.createElement('span');
      var time = document.createElement('small');
      var dismiss = document.createElement('button');
      var icon = document.createElement('i');
      link.className = 'notif-preview-item unread';
      link.href = notificationPreviewLink(entry.link);
      title.textContent = entry.title || 'Notificação';
      description.textContent = entry.body || '';
      time.textContent = timeAgo(entry.createdAtMs);
      link.append(title, description, time);
      link.addEventListener('click', function () {
        if (entry.read) return;
        entry.read = true;
        link.classList.remove('unread');
        fsMarkNotifRead(entry.id).catch(function () {});
      });
      dismiss.type = 'button';
      dismiss.className = 'notif-dismiss';
      dismiss.setAttribute('aria-label', 'Remover notificação: ' + title.textContent);
      dismiss.disabled = saving;
      icon.className = 'fas fa-xmark';
      icon.setAttribute('aria-hidden', 'true');
      dismiss.append(icon);
      dismiss.addEventListener('click', function () { save(entry); });
      row.append(link, dismiss);
      list.append(row);
    });
  }

  async function load() {
    var current = ++request;
    items = [];
    state = account === null ? 'guest' : 'loading';
    render();
    if (!account) return;
    try {
      var notifications = await fsGetMyNotifications(null, true);
      if (current !== request) return;
      items = notifications;
      state = 'ready';
    } catch (e) {
      if (current !== request) return;
      items = getLocalNotifs(account.uid);
      state = items.length ? 'ready' : 'error';
    }
    render();
  }

  async function save(entry) {
    if (saving || !account) return;
    var uid = account.uid;
    var hadFocus = panel.contains(document.activeElement);
    saving = true;
    feedback.hidden = true;
    markAll.disabled = true;
    list.querySelectorAll('button').forEach(function (button) { button.disabled = true; });
    try {
      if (entry) await fsMarkNotifRead(entry.id, true);
      else await fsMarkAllNotifsRead();
    } catch (error) {
      if (account?.uid === uid) {
        feedback.textContent = 'Não foi possível concluir. Tente novamente.';
        feedback.hidden = false;
      }
    } finally {
      saving = false;
      if (!panel.hidden && account?.uid === uid) {
        await load();
        if (hadFocus && document.activeElement === document.body && !panel.hidden) closeButton.focus();
      }
    }
  }

  function position() {
    if (panel.hidden) return;
    var rect = btn.getBoundingClientRect();
    panel.style.setProperty('--notif-top', Math.ceil(rect.bottom + 10) + 'px');
    panel.style.setProperty('--notif-right', Math.max(12, document.documentElement.clientWidth - rect.right) + 'px');
  }

  function close(restoreFocus) {
    if (panel.hidden) return;
    request++;
    panel.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    if (restoreFocus) btn.focus();
  }

  document.body.append(panel);
  btn.addEventListener('click', function () {
    if (!panel.hidden) { close(false); return; }
    feedback.hidden = true;
    panel.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    position();
    load();
    closeButton.focus();
  });
  closeButton.addEventListener('click', function () { close(true); });
  markAll.addEventListener('click', function () { save(); });
  filters.forEach(function (button) {
    button.addEventListener('click', function () {
      var key = button.dataset.notifFilter;
      if (key === 'todos') selected = new Set(selected.size === categories.length ? [] : categories);
      else if (selected.has(key)) selected.delete(key);
      else selected.add(key);
      render();
    });
  });
  ['pointerdown', 'focusin'].forEach(function (eventName) {
    document.addEventListener(eventName, function (event) {
      if (!panel.contains(event.target) && !btn.contains(event.target)) close(false);
    }, true);
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && !panel.hidden) {
      event.preventDefault();
      close(true);
    }
  });
  window.addEventListener('resize', position);
  window.addEventListener('scroll', position, { passive: true });

  try {
    firebase.auth().onAuthStateChanged(function (user) {
      account = user;
      startNotifRealtime(user && user.uid);
      if (!panel.hidden) load();
    });
  } catch (e) { account = null; }
}

window.timeAgo = timeAgo;
window.fsAddNotification = fsAddNotification;
window.fsGetMyNotifications = fsGetMyNotifications;
window.fsMarkNotifRead = fsMarkNotifRead;
window.fsMarkAllNotifsRead = fsMarkAllNotifsRead;
window.setupNotifBell = setupNotifBell;
window.updateNotifBadge = updateNotifBadge;

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', setupNotifBell);
} else {
  setupNotifBell();
}
setTimeout(setupNotifBell, 800);

console.log('[Bloxzuh] notificacoes v-notif-readable');

window.__bzNotifBoot = true;
setInterval(function () {
  try {
    if (typeof updateNotifBadge === 'function' && firebase.auth && firebase.auth().currentUser) {
      /* keep realtime; poll already in startNotifRealtime */
    }
  } catch (e) {}
}, 30000);
