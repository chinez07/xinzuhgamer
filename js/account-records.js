(function () {
  'use strict';
  const orderStatuses = {
    aguardando_pagamento:'Aguardando pagamento', pago:'Pago', em_entrega:'Em entrega',
    concluido:'Concluído', cancelado:'Cancelado', expirado:'Pix expirado', reembolsado:'Reembolsado'
  };
  const money = new Intl.NumberFormat('pt-BR', {style:'currency',currency:'BRL'});
  const date = new Intl.DateTimeFormat('pt-BR', {dateStyle:'short',timeZone:'America/Fortaleza'});
  const escape = value => String(value ?? '').replace(/[&<>"']/g, character =>
    ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[character]);
  const statusOf = order => {
    const status=window.ZuhStoreReportPolicy?.visibleOrderStatus(order) || order.status;
    return Object.hasOwn(orderStatuses,status) ? status : 'outro';
  };
  const normalize = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  function cover(value) {
    const trusted = typeof value === 'string' && /^(https?:\/\/|\/(?!\/)|assets\/|data:image\/(png|jpeg|webp);base64,)/i.test(value);
    return trusted
      ? '<img class="account-record-cover" width="76" height="60" loading="lazy" src="' + escape(value) + '" alt="">'
      : '<span class="account-record-cover account-record-placeholder" aria-hidden="true"><i class="fas fa-box"></i></span>';
  }

  function canChat(order) {
    return order.secureVersion === 1 && order.paymentVerified === true &&
      ['pago','em_entrega','concluido'].includes(order.status);
  }

  function orderCard(order, seller) {
    const id = encodeURIComponent(order.id);
    const status = statusOf(order);
    const partner = seller ? order.buyerName : order.sellerName;
    const day = new Date(Number(order.createdAtMs || order.paidAtMs) || 0);
    const dateLabel = day.getTime() && Number.isFinite(day.getTime()) ? '<span>' + date.format(day) + '</span>' : '';
    return '<article class="account-record" data-record-status="' + status + '">' +
      '<header class="account-record-top"><span class="account-record-status">' + (orderStatuses[status] || 'Em conferência') +
      '</span><span class="account-record-code">#' + escape(order.code || order.id) + '</span></header>' +
      '<div class="account-record-body">' + cover(order.adCover) + '<div><h2>' + escape(order.adTitle || 'Pedido') + '</h2>' +
      '<p class="account-record-meta"><strong>' + money.format(Number(order.total ?? order.price) || 0) + '</strong>' +
      (partner ? '<span>' + (seller ? 'Comprador ' : 'Vendedor ') + escape(partner) + '</span>' : '') +
      dateLabel + '</p></div></div>' +
      '<footer class="account-record-actions">' +
      (canChat(order) ? '<a class="account-record-link" href="/painel?id=' + id + '#mensagens">Abrir conversa</a>' : '') +
      '<a class="account-record-button account-record-primary" href="/pedido?id=' + id + '">' +
      (!seller && status === 'concluido' && !order.reviewed ? 'Ver pedido e avaliar' : 'Ver pedido') + '</a>' +
      (!seller && status==='aguardando_pagamento' ? '<a class="account-record-link" href="/pagamento?id='+id+'">Abrir Pix</a>' : '') + '</footer></article>';
  }

  function initOrders(seller) {
    const list = document.getElementById('list');
    const search = document.getElementById('ordersSearch');
    const filter = document.getElementById('ordersStatus');
    const result = document.getElementById('ordersResult');
    let orders = null,unsubscribe,expiryTimer;
    for (const [status, label] of Object.entries(orderStatuses)) filter.add(new Option(label, status));
    filter.add(new Option('Em conferência', 'outro'));

    function render() {
      clearTimeout(expiryTimer);
      if (!orders) return;
      const now=Date.now();
      const next=orders.reduce((earliest,order)=>{
        const at=Number(order.paymentExpiresAtMs);
        return order.status==='aguardando_pagamento'&&order.mpPaymentId&&at>now?Math.min(at,earliest):earliest;
      },Infinity);
      if(Number.isFinite(next))expiryTimer=setTimeout(render,Math.min(2147483647,next-now));
      const query = normalize(search.value.trim()).replace(/^#/, '');
      const rows = orders.filter(order => (!filter.value || filter.value === statusOf(order)) &&
        (!query || [order.adTitle, order.code, order.id, seller ? order.buyerName : order.sellerName]
          .some(value => normalize(value).includes(query))));
      result.textContent = rows.length + (rows.length === 1 ? ' pedido' : ' pedidos');
      if (!orders.length) {
        list.innerHTML = seller
          ? '<div class="empty"><p>Nenhuma venda ainda.</p><a class="account-record-button" href="/anunciar">Criar anúncio</a></div>'
          : '<div class="empty"><p>Você ainda não fez nenhum pedido.</p><a class="account-record-button" href="/anuncios">Ver anúncios</a></div>';
      } else {
        list.innerHTML = rows.length ? rows.map(order => orderCard(order,seller)).join('')
          : '<p class="empty">Nenhum pedido encontrado para esses filtros.</p>';
      }
    }

    search.addEventListener('input', render);
    filter.addEventListener('change', render);
    const stopAuth=firebase.auth().onAuthStateChanged(user => {
      unsubscribe?.();unsubscribe=null;clearTimeout(expiryTimer);
      orders = null;
      list.replaceChildren();
      if (!user) {
        location.replace('/login?redirect=' + encodeURIComponent(location.pathname));
        return;
      }
      result.textContent = 'Carregando pedidos…';
      unsubscribe=firebase.firestore().collection('orders')
        .where(seller ? 'sellerUid' : 'buyerUid', '==', user.uid).onSnapshot(snapshot=>{
        if (firebase.auth().currentUser?.uid !== user.uid) return;
        orders = snapshot.docs.map(doc => ({...doc.data(),id:doc.id}))
          .sort((a,b) => (Number(b.createdAtMs) || 0) - (Number(a.createdAtMs) || 0) || a.id.localeCompare(b.id));
        render();
      },error=>{
        if (firebase.auth().currentUser?.uid === user.uid) {
          result.textContent = publicErrorMessage(error, 'Não foi possível carregar os pedidos.');
        }
      });
    });
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)render();});
    window.addEventListener('pagehide',event=>{if(!event.persisted){stopAuth();unsubscribe?.();clearTimeout(expiryTimer);}});
  }

  window.ZuhAccountRecords = {cover,orderCard,initOrders};
})();
