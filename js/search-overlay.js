/**
 * Busca pública da ZuhStore
 * Anúncios · Usuários · Categorias — mínimo 3 letras
 */
(function () {
  var CATS = [
    { id: 'freefire', name: 'Free Fire', href: 'anuncios.html?cat=freefire' },
    { id: 'roblox', name: 'Roblox', href: 'anuncios.html?cat=roblox' },
    { id: 'valorant', name: 'Valorant', href: 'anuncios.html?cat=valorant' },
    { id: 'lol', name: 'League of Legends', href: 'anuncios.html?cat=lol' },
    { id: 'fortnite', name: 'Fortnite', href: 'anuncios.html?cat=fortnite' },
    { id: 'genshin', name: 'Genshin Impact', href: 'anuncios.html?cat=genshin' },
    { id: 'cs2', name: 'CS2', href: 'anuncios.html?cat=cs2' },
    { id: 'outros', name: 'Outros jogos', href: 'anuncios.html?cat=outros' },
    { id: 'premium', name: 'Assinaturas', href: 'anuncios.html?cat=premium' }
  ];

  var adsCache = null;
  var profilesCache = null;
  var debounceT = null, searchVersion = 0, previousFocus = null, restoringFocus = false, searchAnchor = null;
  var searchStylesReady, searchDataReady;
  var searchLabel = 'Buscar anúncios, usuários e categorias';
  var searchTriggerSelector = '#homeSearch, #btnOpenSearch, [data-open-search]';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function loadSearchStyles() {
    if (!searchStylesReady) {
      searchStylesReady = new Promise(function (resolve) {
        var style = document.createElement('link');
        style.rel = 'stylesheet';
        style.href = '/css/search-overlay.css?v=busca-global-1';
        style.onload = function () { resolve(true); };
        style.onerror = function () {
          style.remove();
          searchStylesReady = null;
          resolve(false);
        };
        document.head.append(style);
      });
    }
    return searchStylesReady;
  }

  function ensureOverlay() {
    if (document.getElementById('bzSearchOverlay')) return;
    var el = document.createElement('dialog');
    el.id = 'bzSearchOverlay';
    el.setAttribute('aria-label',searchLabel);
    el.innerHTML =
      '<div class="bz-search-panel">' +
        '<div class="bz-search-bar zuh-search-field">' +
          '<span class="zuh-search-icon" aria-hidden="true"></span>' +
          '<input type="search" id="bzSearchInput" aria-label="Buscar anúncios, usuários e categorias" placeholder="Anúncio, usuário ou categoria" autocomplete="off" enterkeyhint="search">' +
          '<button type="button" class="bz-search-close" id="bzSearchClose" aria-label="Fechar busca">Esc</button>' +
        '</div>' +
        '<div class="bz-search-body" id="bzSearchBody">' +
          '<div class="bz-search-empty">' +
            '<div class="bz-search-empty-icon"><i class="fas fa-keyboard"></i></div>' +
            '<strong>Comece a digitar</strong>' +
            '<p>Digite ao menos 3 letras para buscar.</p>' +
          '</div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(el);

    el.addEventListener('cancel',function(event){event.preventDefault();closeSearch();});
    document.addEventListener('pointerdown',function(event){if(el.open&&!el.contains(event.target)&&!event.target.closest(searchTriggerSelector))closeSearch(false);},true);
    document.addEventListener('keydown',function(event){if(el.open&&event.key==='Escape'){event.preventDefault();closeSearch();}});
    window.addEventListener('resize',positionSearch);
    window.addEventListener('scroll',positionSearch,{passive:true});
    document.getElementById('bzSearchClose').onclick = closeSearch;
    el.addEventListener('click', function (e) {
      if (e.target === el) {var box=el.getBoundingClientRect();if(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom)closeSearch();}
    });
    document.getElementById('bzSearchInput').addEventListener('input', onInput);
    document.getElementById('bzSearchInput').addEventListener('keydown', function (e) {
      if(e.key==='Enter' && this.value.trim().length>=3){e.preventDefault();location.href='/anuncios?q='+encodeURIComponent(this.value.trim());}
    });
  }

  function positionSearch(force) {
    var overlay=document.getElementById('bzSearchOverlay');if(!overlay||(!overlay.open&&force!==true))return;
    var box=searchAnchor&&searchAnchor.getBoundingClientRect(),width,left,top;
    var anchored=!!box&&searchAnchor.classList.contains('search-box')&&box.top>=60&&box.bottom<window.innerHeight-100;
    var headerAnchored=!!box&&searchAnchor.classList.contains('zuh-header-search')&&box.bottom>0&&box.top>=0;
    overlay.classList.toggle('bz-search-anchored',anchored);
    if(searchAnchor)searchAnchor.classList.toggle('home-search-replaced',anchored);
    if(anchored){
      width=box.width;left=box.left;top=box.top;
      overlay.style.setProperty('--bz-search-bar-height',box.height+'px');
    }else if(headerAnchored){
      width=Math.min(540,window.innerWidth-20);
      left=Math.max(10,Math.min(box.left,window.innerWidth-width-10));
      top=box.bottom+8;
    }else{width=Math.min(720,window.innerWidth-20);left=(window.innerWidth-width)/2;top=80;}
    overlay.style.position='fixed';overlay.style.width=width+'px';overlay.style.left=left+'px';overlay.style.top=top+'px';
    overlay.style.setProperty('--bz-search-space',Math.max(180,window.innerHeight-top-12)+'px');
  }

  async function openSearch(prefill, anchor) {
    if(restoringFocus)return;
    if (!await loadSearchStyles()) return;
    ensureOverlay();
    var ov = document.getElementById('bzSearchOverlay');
    if(ov.open)return;
    previousFocus=anchor?.matches('[data-open-search]') ? anchor : document.activeElement;
    searchAnchor=anchor || null;
    if(searchAnchor?.matches('[data-open-search]'))searchAnchor.setAttribute('aria-expanded','true');
    positionSearch(true);ov.show();
    var inp = document.getElementById('bzSearchInput');
    if (typeof prefill==='string') inp.value = prefill;
    inp.focus({preventScroll:true});
    if ((inp.value || '').trim().length >= 3) runSearch(inp.value.trim());
    else showEmpty();
  }

  function closeSearch(restoreFocus) {
    var ov = document.getElementById('bzSearchOverlay');
    searchVersion++;clearTimeout(debounceT);
    restoringFocus=true;
    if (ov && ov.open) ov.close();
    if(searchAnchor)searchAnchor.classList.remove('home-search-replaced');
    if(searchAnchor?.matches('[data-open-search]'))searchAnchor.setAttribute('aria-expanded','false');
    if(restoreFocus!==false && previousFocus && previousFocus.isConnected)previousFocus.focus({preventScroll:true});
    restoringFocus=false;
  }

  function categoryIcon(id) {
    var covers = {freefire:'freefire-capa.jpg',outros:'outros-jogos-capa.jpg',premium:'assinaturas-capa.jpg'};
    return '/assets/categorias/' + (Object.hasOwn(covers,id) ? covers[id] : id + '.jpg');
  }

  function showEmpty() {
    var featured=CATS;
    document.getElementById('bzSearchBody').innerHTML='<div class="bz-discover"><section><h2 class="bz-sec">Explorar categorias</h2>'+featured.map(function(c){return '<a class="bz-item bz-category" href="'+esc(c.href)+'"><img src="'+esc(categoryIcon(c.id))+'" alt=""><span class="t">'+esc(c.name)+'</span><span class="bz-arrow" aria-hidden="true">↗</span></a>';}).join('')+'</section><section><h2 class="bz-sec">Encontre na ZuhStore</h2><a class="bz-item" href="/anuncios"><span class="bz-av" aria-hidden="true">↗</span><span><span class="t">Todos os anúncios</span><span class="s">Explore as ofertas disponíveis</span></span></a><a class="bz-item" href="/categorias"><span class="bz-av" aria-hidden="true">▦</span><span><span class="t">Todas as categorias</span><span class="s">Escolha seu jogo ou produto</span></span></a><a class="bz-item" href="/favoritos"><span class="bz-av" aria-hidden="true">♡</span><span><span class="t">Meus favoritos</span><span class="s">Volte aos anúncios que você salvou</span></span></a></section></div><p class="bz-search-hint">Digite pelo menos 3 letras para buscar anúncios, usuários e categorias.</p>';
  }

  function onInput() {
    var q = (document.getElementById('bzSearchInput').value || '').trim();
    clearTimeout(debounceT);searchVersion++;
    if (q.length < 3) {
      showEmpty();
      return;
    }
    document.getElementById('bzSearchBody').innerHTML =
      '<div class="bz-search-empty"><p>Buscando…</p></div>';
    debounceT = setTimeout(function () { runSearch(q); }, 220);
  }

  async function loadAds() {
    if (adsCache) return adsCache;
    if (window.adsDataLive && window.adsDataLive.length) {
      adsCache = window.adsDataLive;
      return adsCache;
    }
    try {
      if (typeof fsGetPublicAds === 'function') {
        adsCache = await fsGetPublicAds(80, {throwOnError:true});
      } else {
        var db = await ensurePublicSearchData();
        var snapshot = await db.collection('ads').where('status', '==', 'ativo').limit(80).get();
        adsCache = snapshot.docs.map(function (doc) {
          var data = doc.data();
          return {
            id: doc.id, title: data.title, price: data.price, cover: data.cover,
            seller: data.sellerName, sellerUid: data.sellerUid, sellerPhoto: data.sellerPhoto,
            categoryLabel: data.gameName || data.subcategory || data.category,
            visibility: data.visibility
          };
        });
      }
      return adsCache;
    } catch (e) {}
    return [];
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = src;
      script.onload = resolve;
      script.onerror = function () { script.remove(); reject(new Error('Não foi possível carregar a busca.')); };
      document.head.append(script);
    });
  }

  function ensurePublicSearchData() {
    if (!searchDataReady) {
      searchDataReady = (async function () {
        var sdk = 'https://www.gstatic.com/firebasejs/10.7.1/';
        if (!window.firebase) await loadScript(sdk + 'firebase-app-compat.js');
        if (!window.firebase.firestore) await loadScript(sdk + 'firebase-firestore-compat.js');
        if (!window.firebase.apps.length) {
          if (!window.ZuhFirebaseConfig) await loadScript('/js/firebase-config.js?v=1');
          window.firebase.initializeApp(window.ZuhFirebaseConfig);
        }
        return window.firebase.firestore();
      })().catch(function (error) { searchDataReady = null; throw error; });
    }
    return searchDataReady;
  }

  async function loadProfiles(ads) {
    if (profilesCache) return profilesCache;
    var map = {};
    try {
      ads.forEach(function (a) {
        var uid = a.sellerUid || (a.raw && a.raw.sellerUid) || '';
        if (!uid) return;
        if (!map[uid]) {
          map[uid] = {
            uid: uid,
            name: a.seller || (a.raw && a.raw.sellerName) || 'Vendedor',
            photo: a.sellerPhoto || (a.raw && a.raw.sellerPhoto) || ''
          };
        }
      });
    } catch (e) {}
    try {
      var response=await fetch('https://bloxzuh-pix.hskkaj48.workers.dev/market/public-profiles');
      if(!response.ok)throw Error('Busca de perfis indisponível.');
      (await response.json()).profiles.forEach(function(p){var name=p.displayName||p.name||'';if(name)map[p.uid]={uid:p.uid,name:name,photo:p.photo||p.photoURL||''};});
      profilesCache = Object.values(map);
    } catch (e) {}
    return profilesCache || Object.values(map);
  }

  function visOf(ad) {
    return String(ad.visibility || (ad.raw && ad.raw.visibility) || 'prata').toLowerCase();
  }

  async function runSearch(q) {
    var version=++searchVersion;
    q = q.toLowerCase();
    var body = document.getElementById('bzSearchBody');
    try {
      var ads = await loadAds();
      var users = await loadProfiles(ads);
      if(version!==searchVersion||!document.getElementById('bzSearchOverlay').open)return;

      var catHits = CATS.filter(function (c) {
        return c.name.toLowerCase().indexOf(q) >= 0 || c.id.indexOf(q) >= 0;
      });

      var adHits = ads.filter(function (a) {
        var st = (a.raw && a.raw.status) || a.status || 'ativo';
        if (st !== 'ativo') return false;
        var t = (a.title || '').toLowerCase();
        var s = (a.seller || '').toLowerCase();
        var c = (a.categoryLabel || a.category || '').toLowerCase();
        return t.indexOf(q) >= 0 || s.indexOf(q) >= 0 || c.indexOf(q) >= 0;
      });
      // Diamante no topo da busca
      adHits.sort(function (a, b) {
        var da = visOf(a) === 'diamante' ? 1 : 0;
        var db = visOf(b) === 'diamante' ? 1 : 0;
        if (db !== da) return db - da;
        return 0;
      });
      adHits = adHits.slice(0, 20);

      var userHits = users.filter(function (u) {
        return (u.name || '').toLowerCase().indexOf(q) >= 0;
      }).slice(0, 12);

      if (!catHits.length && !adHits.length && !userHits.length) {
        body.innerHTML =
          '<div class="bz-search-empty">' +
            '<div class="bz-search-empty-icon"><i class="fas fa-search"></i></div>' +
            '<strong>Nada encontrado</strong>' +
            '<p>Tente outro termo.</p>' +
          '</div>';
        return;
      }

      var html = '';
      if (catHits.length) {
        html += '<div class="bz-sec">Categorias</div>';
        catHits.forEach(function (c) {
          html += '<a class="bz-item" href="' + esc(c.href) + '">' +
            '<img src="'+esc(categoryIcon(c.id))+'" alt="">' +
            '<div><div class="t">' + esc(c.name) + '</div><div class="s">Categoria</div></div></a>';
        });
      }
      if (userHits.length) {
        html += '<div class="bz-sec">Usuários</div>';
        userHits.forEach(function (u) {
          var href = 'perfil.html?uid=' + encodeURIComponent(u.uid) + '&name=' + encodeURIComponent(u.name);
          var av = u.photo
            ? '<img src="' + esc(u.photo) + '" alt="">'
            : '<div class="bz-av">' + esc((u.name || '?').charAt(0).toUpperCase()) + '</div>';
          html += '<a class="bz-item" href="' + href + '">' + av +
            '<div><div class="t">' + esc(u.name) + '</div><div class="s">Ver perfil</div></div></a>';
        });
      }
      if (adHits.length) {
        html += '<div class="bz-sec">Anúncios</div>';
        adHits.forEach(function (a) {
          var href = 'anuncio.html?id=' + encodeURIComponent(a.id);
          var cover = a.cover
            ? '<img src="' + esc(a.cover) + '" alt="">'
            : '<div class="bz-av"><i class="fas fa-box"></i></div>';
          var badge = visOf(a) === 'diamante' ? '<span class="bz-badge">Destaque</span>' : '';
          var price = 'R$ ' + (Number(a.price) || 0).toFixed(2).replace('.', ',');
          html += '<a class="bz-item" href="' + href + '">' + cover +
            '<div style="min-width:0;flex:1"><div class="t">' + esc(a.title) + badge + '</div>' +
            '<div class="s">' + esc(a.seller || '') + ' · ' + esc(a.categoryLabel || a.category || '') + '</div></div>' +
            '<div class="price">' + price + '</div></a>';
        });
      }
      body.innerHTML = html;
    } catch (e) {
      console.warn(e);
      if(version!==searchVersion||!document.getElementById('bzSearchOverlay').open)return;
      body.innerHTML = '<div class="bz-search-empty"><p>Erro ao buscar. Tente de novo.</p></div>';
    }
  }

  function addHeaderSearch() {
    var logo = document.querySelector('.header-content > a.logo, .top > a.logo, .community-header .header-inner > .community-logo, .order-top > .order-logo');
    if (!logo) return null;
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'zuh-header-search zuh-search-field';
    button.setAttribute('data-open-search', '');
    button.setAttribute('aria-label', searchLabel);
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-keyshortcuts', '/');
    button.innerHTML = '<span class="zuh-search-icon" aria-hidden="true"></span><span class="zuh-header-search-label">Buscar na ZuhStore</span><kbd aria-hidden="true">/</kbd>';
    logo.after(button);
    return button;
  }

  function wireTriggers() {
    var home = document.getElementById('homeSearch');
    var homeAnchor = home?.closest('.search-box');
    var header = home ? null : addHeaderSearch();
    document.querySelectorAll('.header-icon-btn[title="Buscar"], #btnOpenSearch, [data-open-search]').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        if (document.getElementById('bzSearchOverlay')?.open) closeSearch();
        else openSearch('', btn);
      });
    });
    if (home || header) {
      document.addEventListener('keydown', function (event) {
        if (event.key !== '/' || event.defaultPrevented || event.repeat || event.isComposing ||
            event.altKey || event.ctrlKey || event.metaKey ||
            event.target.closest?.('input, textarea, select, [contenteditable], [role="textbox"]') ||
            document.querySelector('dialog[open]')) return;
        event.preventDefault();
        openSearch(home?.value || '', homeAnchor || header);
      });
    }
    if (home) {
      loadSearchStyles();
      var suggestions = ['Buscar Roblox', 'Buscar Free Fire', 'Buscar Valorant', 'Buscar contas e itens'];
      var suggestionIndex = 0;
      var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
      window.setInterval(function () {
        if (document.hidden || reducedMotion.matches || home.value ||
            document.activeElement === home || document.getElementById('bzSearchOverlay')?.open) return;
        home.placeholder = suggestions[suggestionIndex];
        suggestionIndex = (suggestionIndex + 1) % suggestions.length;
        home.animate?.([{opacity: .4, transform: 'translateY(3px)'}, {opacity: 1, transform: 'translateY(0)'}], {duration: 230, easing: 'ease-out'});
      }, 3200);
      home.addEventListener('focus', function () {
        if(restoringFocus)return;
        openSearch(home.value || '', homeAnchor);
      });
      home.addEventListener('click', function () {
        openSearch(home.value || '', homeAnchor);
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', wireTriggers);
  } else {
    wireTriggers();
  }

  window.bloxzuhOpenSearch = openSearch;
  window.bloxzuhCloseSearch = closeSearch;
})();
