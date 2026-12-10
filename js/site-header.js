(function () {
  'use strict';
  var header = document.querySelector('[data-site-header]');
  if (!header) return;
  var headerEmblem = document.body.dataset.widePage === 'plano-max'
    ? '<img src="/assets/goathstore-emblema.png" width="36" height="36" alt="" decoding="async">'
    : `<span class="site-header-emblem" aria-hidden="true">
         <img src="/assets/goathstore-emblema.png" width="36" height="36" alt="" decoding="async" fetchpriority="high">
         <i></i><i></i><i></i>
       </span>`;
  header.innerHTML = `<div class="site-header-inner">
      <a href="/" class="site-header-logo">
        ${headerEmblem}
        <span>GoathStore</span>
      </a>

      <div class="site-header-actions">
        <details class="home-category-menu" id="homeCategoryMenu">
          <summary><i class="fas fa-th-large" aria-hidden="true"></i><span>Categorias</span><span class="home-category-chevron" aria-hidden="true">⌄</span></summary>
          <div class="home-category-panel">
            <label class="home-category-filter zuh-search-field">
              <span class="zuh-search-icon" aria-hidden="true"></span>
              <input type="search" placeholder="Buscar categorias" aria-label="Buscar categorias" autocomplete="off" id="homeCategoryFilter">
            </label>
            <div class="home-category-grid" id="homeCategoryGrid">
              <a href="/categoria/roblox"><img src="/assets/categorias/roblox.jpg" alt="" width="38" height="38" loading="lazy"><span>Roblox</span></a>
              <a href="/categoria/fortnite"><img src="/assets/categorias/fortnite.jpg" alt="" width="38" height="38" loading="lazy"><span>Fortnite</span></a>
              <a href="/categoria/free-fire"><img src="/assets/categorias/freefire-capa.jpg" alt="" width="38" height="38" loading="lazy"><span>Free Fire</span></a>
              <a href="/categoria/valorant"><img src="/assets/categorias/valorant.jpg" alt="" width="38" height="38" loading="lazy"><span>Valorant</span></a>
              <a href="/categoria/league-of-legends"><img src="/assets/categorias/lol.jpg" alt="" width="38" height="38" loading="lazy"><span>League of Legends</span></a>
              <a href="/categoria/genshin-impact"><img src="/assets/categorias/genshin.jpg" alt="" width="38" height="38" loading="lazy"><span>Genshin Impact</span></a>
              <a href="/categoria/cs2"><img src="/assets/categorias/cs2.jpg" alt="" width="38" height="38" loading="lazy"><span>CS2</span></a>
              <a href="/categoria/outros-jogos"><img src="/assets/categorias/outros-jogos-capa.jpg" alt="" width="38" height="38" loading="lazy"><span>Outros jogos</span></a>
              <a href="/categoria/assinaturas"><img src="/assets/categorias/assinaturas-capa.jpg" alt="" width="38" height="38" loading="lazy"><span>Assinaturas</span></a>
            </div>
            <p id="homeCategoryEmpty" role="status" hidden>Nenhuma categoria encontrada.</p>
            <a class="home-category-all" href="/categorias">Ver todas as categorias</a>
          </div>
        </details>
        <a class="site-header-announce" href="/anunciar" aria-label="Anunciar">
          <i class="fas fa-plus" aria-hidden="true"></i>
          <span>Anunciar</span>
        </a>

        <div class="notif-wrap">
          <button class="header-icon-btn" title="Notificações" aria-label="Notificações" aria-expanded="false" aria-controls="notifPanel" type="button" id="notifBellBtn">
            <i class="fas fa-bell" aria-hidden="true"></i>
            <span class="badge-count" id="notifBadge" aria-hidden="true"></span>
          </button>
          <section class="notif-panel" id="notifPanel" aria-labelledby="notifPanelTitle" hidden>
            <div class="notif-panel-heading">
              <h2 id="notifPanelTitle">Notificações</h2>
              <div class="notif-panel-actions">
                <button type="button" id="notifPreviewReadAll" class="notif-read-all" disabled>Marcar todas como lidas</button>
                <button type="button" class="notif-close" aria-label="Fechar notificações"><i class="fas fa-xmark" aria-hidden="true"></i></button>
              </div>
            </div>
            <div class="notif-filters" role="group" aria-label="Filtrar notificações">
              <button type="button" data-notif-filter="todos" aria-label="Todas" aria-pressed="true"><i class="fas fa-layer-group" aria-hidden="true"></i><span aria-hidden="true">Todas</span></button>
              <button type="button" data-notif-filter="anuncio" aria-label="Anúncios" aria-pressed="true"><i class="fas fa-bullhorn" aria-hidden="true"></i><span aria-hidden="true">Anúncios</span></button>
              <button type="button" data-notif-filter="mediacao" aria-label="Mediações" aria-pressed="true"><i class="fas fa-envelope" aria-hidden="true"></i><span aria-hidden="true">Mediações</span></button>
              <button type="button" data-notif-filter="venda" aria-label="Vendas" aria-pressed="true"><i class="fas fa-bag-shopping" aria-hidden="true"></i><span aria-hidden="true">Vendas</span></button>
            </div>
            <div class="notif-preview">
              <p class="notif-preview-feedback" id="notifPreviewFeedback" role="status" hidden></p>
              <p class="notif-preview-status" id="notifPreviewStatus" role="status">Carregando notificações…</p>
              <ul class="notif-preview-list" id="notifPreviewList" aria-label="Notificações recentes" hidden></ul>
            </div>
            <a class="notif-panel-link" href="/notificacoes">Ver central de notificações <i class="fas fa-arrow-right" aria-hidden="true"></i></a>
          </section>
        </div>

        <a class="header-icon-btn" id="headerCart" href="/carrinho" title="Carrinho" aria-label="Carrinho">
          <i class="fas fa-shopping-cart" aria-hidden="true"></i>
          <span id="cartBadge" class="cart-quantity" hidden></span>
        </a>

        <div class="user-menu">
          <button class="header-icon-btn" id="userMenuBtn" title="Menu" aria-label="Menu" aria-expanded="false" aria-controls="userMenuDropdown" type="button">
            <i class="fas fa-bars" aria-hidden="true"></i>
          </button>
          <div class="user-menu-dropdown" id="userMenuDropdown">
          </div>
        </div>
      </div>
    </div>`;

  function wireCategoryMenu() {
    var menu = document.getElementById('homeCategoryMenu');
    if (!menu) return;
    var trigger = menu.querySelector('summary');
    var filter = document.getElementById('homeCategoryFilter');
    var links = Array.from(document.querySelectorAll('#homeCategoryGrid a'));
    var empty = document.getElementById('homeCategoryEmpty');
    var normalize = function (text) {
      return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    };
    filter.addEventListener('input', function () {
      var query = normalize(filter.value);
      links.forEach(function (link) { link.hidden = !normalize(link.textContent).includes(query); });
      empty.hidden = links.some(function (link) { return !link.hidden; });
    });
    document.addEventListener('pointerdown', function (event) {
      if (menu.open && !menu.contains(event.target)) menu.open = false;
    });
    menu.addEventListener('focusout', function (event) {
      if (event.relatedTarget && !menu.contains(event.relatedTarget)) menu.open = false;
    });
    menu.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape' || !menu.open) return;
      event.preventDefault();
      menu.open = false;
      trigger.focus();
    });
  }

  wireCategoryMenu();

  var button = header.querySelector('#userMenuBtn');
  var menu = header.querySelector('#userMenuDropdown');
  var account;

  function setMenuOpen(open) {
    menu.classList.toggle('show', open);
    button.setAttribute('aria-expanded', String(open));
  }

  function renderMenu() {
    menu.innerHTML = (account ? `
      <a class="user-menu-header" href="/painel">
        <strong></strong>
        <span>Ver minha conta</span>
      </a>
      <a href="/compras" class="user-menu-item"><i class="fas fa-shopping-bag" aria-hidden="true"></i> Minhas compras</a>
      <a href="/vendas" class="user-menu-item"><i class="fas fa-store" aria-hidden="true"></i> Minhas vendas</a>
      <a href="/painel" class="user-menu-item"><i class="fas fa-chart-line" aria-hidden="true"></i> Painel do Vendedor</a>
      <a href="/conta" class="user-menu-item"><i class="fas fa-user-cog" aria-hidden="true"></i> Minha conta</a>
      <div data-staff-entry hidden><a href="/equipe" class="user-menu-item"><i class="fas fa-users-cog" aria-hidden="true"></i> Central da equipe</a></div>
    ` : `
      <a href="/login" class="user-menu-item"><i class="fas fa-sign-in-alt" aria-hidden="true"></i> Entrar</a>
      <a href="/cadastro" class="user-menu-item"><i class="fas fa-user-plus" aria-hidden="true"></i> Criar conta</a>
    `) + `
      <a href="/favoritos" class="user-menu-item"><i class="fas fa-heart" aria-hidden="true"></i> Meus favoritos</a>
      <a href="/plano-max" class="user-menu-item"><i class="fas fa-crown" aria-hidden="true"></i> Plano MAX</a>
      <a href="/niveis" class="user-menu-item"><i class="fas fa-gem" aria-hidden="true"></i> Níveis de reputação</a>
      <a href="/ajuda" class="user-menu-item"><i class="fas fa-question-circle" aria-hidden="true"></i> Central de ajuda</a>
      <a href="/atualizacoes" class="user-menu-item"><i class="fas fa-bullhorn" aria-hidden="true"></i> Atualizações</a>
      <a href="/suporte" class="user-menu-item"><i class="fas fa-envelope" aria-hidden="true"></i> Contato e suporte</a>
    `;
    if (window.setExperimental && window.isExperimental) {
      menu.insertAdjacentHTML('beforeend', `
        <label class="user-menu-item site-header-experimental">
          <i class="fas fa-flask" aria-hidden="true"></i> Versão experimental
          <input type="checkbox" id="expToggle">
        </label>`);
      var toggle = menu.querySelector('#expToggle');
      toggle.checked = window.isExperimental();
      toggle.addEventListener('change', function () { window.setExperimental(toggle.checked); });
    }
    if (account) {
      menu.querySelector('.user-menu-header strong').textContent = 'Olá, ' + (account.displayName || localStorage.getItem('xinzuh-username') || 'Jogador') + '!';
      menu.insertAdjacentHTML('beforeend', '<button type="button" class="user-menu-item site-header-logout"><i class="fas fa-sign-out-alt" aria-hidden="true"></i> Sair</button>');
      menu.querySelector('.site-header-logout').addEventListener('click', function () { window.logoutFirebase(); });
      window.refreshStaffAccessLink?.();
    }
  }

  button.addEventListener('click', function () {
    var open = button.getAttribute('aria-expanded') === 'false';
    if (open) renderMenu();
    setMenuOpen(open);
  });
  ['pointerdown', 'focusin'].forEach(function (type) {
    document.addEventListener(type, function (event) {
      if (!menu.contains(event.target) && !button.contains(event.target)) setMenuOpen(false);
    });
  });
  header.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape' || !menu.classList.contains('show')) return;
    event.preventDefault();
    setMenuOpen(false);
    button.focus();
  });

  document.addEventListener('DOMContentLoaded', function () {
    window.firebase?.auth?.().onAuthStateChanged(function (user) {
      account = user;
      if (menu.classList.contains('show')) renderMenu();
    });
  });
})();
