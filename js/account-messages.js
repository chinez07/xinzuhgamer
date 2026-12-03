(function () {
  'use strict';

  if (location.pathname.replace(/\/$/, '') === '/mensagens') {
    history.replaceState(null, '', '/painel' + location.search + '#mensagens');
  }

  const scripts = new Map();
  let opening;

  function loadScript(src) {
    if (scripts.has(src)) return scripts.get(src);
    const promise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.onload = resolve;
      script.onerror = () => {
        script.remove();
        scripts.delete(src);
        reject(new Error('Falha ao carregar a Central de mensagens.'));
      };
      document.head.append(script);
    });
    scripts.set(src, promise);
    return promise;
  }

  async function mount(panel) {
    if (!panel.querySelector('#messageWorkspace')) {
      const response = await fetch('/pedido?estrutura=conta-1');
      if (!response.ok) throw new Error('Falha ao carregar a Central de mensagens.');
      const source = new DOMParser().parseFromString(await response.text(), 'text/html');
      const workspace = source.getElementById('messageWorkspace');
      const order = source.getElementById('orderApp');
      const reportDialog = source.getElementById('helpDialog');
      const imageDialog = source.getElementById('imageDialog');
      if (!workspace || !order || !reportDialog || !imageDialog) throw new Error('Central de mensagens indisponível.');
      const orderView = source.createElement('div');
      orderView.id = order.id;
      orderView.className = order.className;
      orderView.hidden = true;
      orderView.append(...order.childNodes);
      order.replaceWith(orderView);
      panel.append(workspace, reportDialog, imageDialog);
    }
    await Promise.all([
      loadScript('/js/order-report-policy.js?v=1'),
      loadScript('/js/staff-badges.js?v=1')
    ]);
    await loadScript('/js/message-center.js?v=account-1');
    await loadScript('/js/order-chat.js?v=account-1');
  }

  function open() {
    if (opening) return;
    const panel = document.getElementById('panel-mensagens');
    const status = document.getElementById('accountMessagesStatus');
    status.hidden = false;
    status.textContent = 'Carregando a Central de mensagens…';
    opening = mount(panel).then(() => {
      status.hidden = true;
    }).catch(() => {
      opening = null;
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'btn btn-outline';
      retry.textContent = 'Tentar novamente';
      retry.onclick = open;
      status.replaceChildren('Não foi possível abrir a Central de mensagens. ', retry);
    });
  }

  window.ZuhAccountMessages = {open};
})();
