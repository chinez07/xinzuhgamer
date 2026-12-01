(function () {
  const el = id => document.getElementById(id);
  const navigation = el('ownerNavigation');
  const records = el('ownerRecords');
  const status = el('ownerListStatus');
  const search = el('ownerSearch');
  const money = new Intl.NumberFormat('pt-BR', {style:'currency',currency:'BRL'});
  const tabs = {
    orders:{label:'pedidos',collections:['orders'],fields:['id','code','adTitle','buyerName','buyerUid','sellerName','sellerUid','status'],render:renderOrder},
    withdrawals:{label:'saques',collections:['secureWithdrawals','withdrawals'],fields:['id','userId','userName','userEmail','pixKey','nome','cpf','status','mode'],render:renderWithdrawal},
    ads:{label:'anúncios',collections:['ads'],fields:['id','title','sellerName','sellerUid','status','category','subcategory'],render:renderAd}
  };
  let requestNumber = 0;
  let activeTab;
  let rows = [];

  function node(tag,text,className) {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (className) element.className = className;
    return element;
  }

  function row(title,details,state,actions = []) {
    const card = node('article','','owner-record');
    const description = node('div');
    description.append(node('strong',title),node('p',details,'owner-record-details'));
    const controls = node('div','','owner-record-actions');
    controls.append(node('span',state,'owner-record-status'),...actions);
    card.append(description,controls);
    return card;
  }

  function button(label,action) {
    const control = node('button',label,'action');
    control.type = 'button';
    control.onclick = action;
    return control;
  }

  function renderOrder(order) {
    return row('#' + (order.code || order.id) + ' · ' + (order.adTitle || 'Pedido'),
      [order.buyerName || order.buyerUid,order.sellerName || order.sellerUid].join(' → ') +
      ' · ' + money.format(Number(order.total ?? order.price) || 0),order.status || 'Sem status');
  }

  function renderWithdrawal(record) {
    const state = record.status || 'processando';
    const mode = record.mode === 'turbo' ? 'Turbo' : 'Normal';
    const canMarkPaid = !record.legacyRecord && record.secureVersion === 1 &&
      state === 'processando' && Number(record.availableAtMs) <= Date.now();
    const actions = canMarkPaid ? [button('Marcar como pago', event => {
      if (!confirm('Confirme que a transferência já foi realizada e que você conferiu o comprovante.')) return;
      update(event.currentTarget, 'secureWithdrawals', record.id, {status:'pago',paidAtMs:Date.now()});
    })] : [];
    const details = [record.userName || record.userEmail || record.userId,record.pixKey && 'Pix ' + record.pixKey,
      record.nome,record.fee && 'Taxa ' + money.format(record.fee)].filter(Boolean).join(' · ');
    return row(record.id + ' · ' + money.format(Number(record.amount) || 0),details,
      (record.legacyRecord ? 'Registro antigo · conferência necessária' : state) + ' · ' + mode,actions);
  }

  function renderAd(ad) {
    const stock = ad.items?.length ? ad.items.reduce((sum,item) => sum + (Number(item.stock) || 0),0) : ad.stock;
    const actions = [];
    if (ad.status === 'pendente') actions.push(button('Revisar imagens',() => {
      document.querySelector('[data-staff-area="moderation"]').click();
    }));
    if (['ativo','pausado'].includes(ad.status)) {
      const pause = ad.status === 'ativo';
      actions.push(button(pause ? 'Pausar' : 'Ativar',event =>
        update(event.currentTarget,'ads',ad.id,{status:pause ? 'pausado' : 'ativo'},ad.status)));
    }
    return row(ad.title || 'Anúncio',[ad.id,'Estoque ' + (stock ?? '—'),ad.sellerName || ad.sellerUid].filter(Boolean).join(' · '),
      ad.status || 'Sem status',actions);
  }

  async function update(control,collection,id,patch,expectedStatus) {
    const version = requestNumber;
    control.disabled = true;
    try {
      const db = firebase.firestore();
      const ref = db.collection(collection).doc(id);
      if (expectedStatus) {
        await db.runTransaction(async transaction => {
          const current = await transaction.get(ref);
          if (current.data()?.status !== expectedStatus) throw Error('O status mudou. Atualize a lista.');
          transaction.update(ref,patch);
        });
      } else {
        await ref.update(patch);
      }
      if (requestNumber === version) await load(activeTab);
    } catch (error) {
      if (requestNumber === version) status.textContent = publicErrorMessage(error);
      control.disabled = false;
    }
  }

  function render() {
    const tab = tabs[activeTab];
    if (!tab || search.disabled) return;
    const query = search.value.trim().toLocaleLowerCase('pt-BR');
    const matches = rows.filter(record => tab.fields.some(field =>
      String(record[field] ?? '').toLocaleLowerCase('pt-BR').includes(query)));
    records.replaceChildren(...matches.map(tab.render));
    status.textContent = matches.length ? matches.length + ' de ' + rows.length + ' registros' : 'Nenhum registro encontrado.';
  }

  async function load(key) {
    const version = ++requestNumber;
    const tab = tabs[key];
    if (activeTab !== key) search.value = '';
    activeTab = key;
    navigation.querySelectorAll('button').forEach(control => {
      if (control.dataset.ownerTab === key) control.setAttribute('aria-current','true');
      else control.removeAttribute('aria-current');
    });
    el('ownerSearchLabel').textContent = 'Pesquisar ' + tab.label;
    records.replaceChildren();
    status.textContent = 'Carregando ' + tab.label + '…';
    search.disabled = true;
    try {
      const db = firebase.firestore();
      const snapshots = await Promise.all(tab.collections.map(name => db.collection(name).limit(120).get({source:'server'})));
      if (version !== requestNumber) return;
      rows = snapshots.flatMap((snapshot,index) => snapshot.docs.map(doc =>
        ({...doc.data(),id:doc.id,legacyRecord:tab.collections[index] === 'withdrawals'})));
      rows.sort((a,b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      search.disabled = false;
      render();
    } catch (error) {
      if (version === requestNumber) status.textContent = publicErrorMessage(error);
    }
  }

  search.oninput = render;
  navigation.onclick = event => {
    const key = event.target.closest('button[data-owner-tab]')?.dataset.ownerTab;
    if (activeTab && Object.hasOwn(tabs,key)) load(key);
  };
  el('ownerRefresh').onclick = () => { if (activeTab) load(activeTab); };
  window.ZuhStoreOwnerPanel = {
    open:() => load('orders'),
    clear() {
      requestNumber++;
      activeTab = null;
      rows = [];
      search.value = '';
      records.replaceChildren();
      status.textContent = '';
    }
  };
})();
