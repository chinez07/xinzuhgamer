// Favoritos separados por conta neste navegador.
var favoriteUid = '';
var favoriteSessionReady = false;
function getFavoriteAccount() {
  return favoriteUid && window.firebase?.auth?.().currentUser?.uid === favoriteUid ? favoriteUid : '';
}
function favoriteStorageKey(uid) {
  return 'bloxzuh-favs:' + uid;
}
function notifyFavoriteChange(accountChanged) {
  syncFavButtonsIn();
  window.dispatchEvent(new CustomEvent('zuhstore:favorites-change',{detail:{accountChanged:!!accountChanged}}));
}
function getFavIds() {
  var uid = getFavoriteAccount();
  if (!uid) return [];
  try {
    var ids = JSON.parse(localStorage.getItem(favoriteStorageKey(uid)) || '[]');
    return Array.isArray(ids) ? ids.map(String) : [];
  } catch (e) {
    return [];
  }
}
function setFavIds(ids) {
  var uid = getFavoriteAccount();
  if (!uid) return;
  localStorage.setItem(favoriteStorageKey(uid), JSON.stringify(ids.map(String)));
}
function isFav(id) {
  return getFavIds().indexOf(String(id)) >= 0;
}
function toggleFav(id, btnEl) {
  if (!getFavoriteAccount()) {
    window.location.assign('/login?redirect=' + encodeURIComponent(location.pathname + location.search + location.hash));
    return false;
  }
  id = String(id);
  var favs = getFavIds();
  var i = favs.indexOf(id);
  var on;
  if (i >= 0) {
    favs.splice(i, 1);
    on = false;
  } else {
    favs.push(id);
    on = true;
  }
  setFavIds(favs);
  updateAllFavButtons(id, on);
  if (btnEl) applyFavBtn(btnEl, on);
  window.dispatchEvent(new CustomEvent('zuhstore:favorites-change'));
  return on;
}
function applyFavBtn(btn, on) {
  if (!btn) return;
  btn.classList.toggle('is-fav', !!on);
  var icon = btn.querySelector('i');
  if (icon) {
    icon.className = on ? 'fas fa-heart' : 'far fa-heart';
  }
  btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  btn.title = on ? 'Remover dos favoritos' : 'Adicionar aos favoritos';
}
function updateAllFavButtons(id, on) {
  document.querySelectorAll('.fav[data-id], .fav-btn[data-id]').forEach(function (b) {
    if (b.getAttribute('data-id') === id) applyFavBtn(b, on);
  });
}
function syncFavButtonsIn(rootEl) {
  var root = rootEl || document;
  root.querySelectorAll('.fav[data-id], .fav-btn[data-id]').forEach(function (b) {
    applyFavBtn(b, isFav(b.getAttribute('data-id')));
  });
}
window.getFavIds = getFavIds;
window.getFavoriteAccount = getFavoriteAccount;
window.isFav = isFav;
window.toggleFav = toggleFav;
window.syncFavButtonsIn = syncFavButtonsIn;
window.firebase?.auth?.().onAuthStateChanged(function (user) {
  favoriteSessionReady = true;
  favoriteUid = user?.uid || '';
  notifyFavoriteChange(true);
});
window.addEventListener('storage', function(event) {
  var uid = getFavoriteAccount();
  if (uid && (event.key === null || event.key === favoriteStorageKey(uid))) notifyFavoriteChange(false);
});
window.addEventListener('pageshow', function(event) {
  if (event.persisted) notifyFavoriteChange(true);
});
