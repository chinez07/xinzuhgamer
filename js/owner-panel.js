(function () {
  const el = id => document.getElementById(id);
  const navigation = el('ownerNavigation');
  const records = el('ownerRecords');
  const status = el('ownerListStatus');
  const search = el('ownerSearch');
  const withdrawalControls=el('ownerWithdrawalControls');
  const withdrawalSource=el('ownerWithdrawalSource');
  const withdrawalState=el('ownerWithdrawalState');
  const more=el('ownerMoreWithdrawals');
  const withdrawalDialog=el('ownerWithdrawalDialog');
  const withdrawalDetail=el('ownerWithdrawalDetail');
  const withdrawalFeedback=el('ownerWithdrawalFeedback');
  const money = new Intl.NumberFormat('pt-BR', {style:'currency',currency:'BRL'});
  const date = new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Fortaleza'});
  const withdrawalStates={processando:'Aguardando análise',aprovado:'Aprovado',recusado:'Recusado',pago:'Pago',legacy:'Registro antigo'};
  const identityStates={approved:'Identidade verificada',in_review:'Verificação em análise',rejected:'Identidade reprovada',expired:'Verificação expirada',not_started:'Identidade não verificada'};
  const tabs = {
    orders:{label:'pedidos',collections:['orders'],fields:['id','code','adTitle','buyerName','buyerUid','sellerName','sellerUid','status'],render:renderOrder},
    finance:{label:'resumo financeiro'},
    withdrawals:{label:'saques',fields:['id','userId','userName','status','mode'],render:renderWithdrawal},
    ads:{label:'anúncios',collections:['ads'],fields:['id','title','sellerName','sellerUid','status','category','subcategory'],render:renderAd},
    decisions:{label:'decisões',fields:['caseId','actor','actorCode','areaLabel','decisionLabel'],render:renderDecision}
  };
  let requestNumber = 0;
  let activeTab;
  let rows = [];
  let nextPage = '';
  let loading = false;
  let loadedMore = false;
  let unsubscribe;
  let timer;
  let detailVersion = 0;
  let deciding = false;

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
    const mode = record.mode === 'turbo' ? 'Turbo' : 'Normal';
    const details = [record.userName,mode,record.createdAtMs&&date.format(record.createdAtMs)].filter(Boolean).join(' · ');
    const card=row(money.format(record.amount)+' · #'+record.id,details,withdrawalStates[record.status]||'Em conferência',
      [button('Ver detalhes',()=>openWithdrawal(record))]);
    card.dataset.withdrawalStatus=record.status;
    return card;
  }

  async function staffAdminApi(path,body) {
    const user=firebase.auth().currentUser;
    if(!user) throw Error('Entre novamente para continuar.');
    const response=await fetch('https://bloxzuh-pix.hskkaj48.workers.dev/market/staff/'+path,{
      method:body?'POST':'GET',
      headers:{Authorization:'Bearer '+await user.getIdToken(),...(body?{'Content-Type':'application/json'}:{})},
      body:body?JSON.stringify(body):undefined
    });
    const data=await response.json();
    if(!response.ok) throw Error(data.error||'Não foi possível consultar a Administração.');
    return data;
  }
  const withdrawalsApi=(suffix='',body)=>staffAdminApi('withdrawals'+suffix,body);
  const financeFrom=el('ownerFinanceFrom'),financeTo=el('ownerFinanceTo');
  const financeDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Fortaleza',year:'numeric',month:'2-digit',day:'2-digit'});
  const financeMoney=value=>value===null?'Em conferência':money.format(value/100);
  function resetFinancePeriod() {
    const today=Date.now();
    financeFrom.value=financeDay.format(today-29*86400000);
    financeTo.value=financeDay.format(today);
  }
  async function loadFinance(version) {
    if(!financeFrom.value||!financeTo.value)resetFinancePeriod();
    const period=new URLSearchParams({from:financeFrom.value,to:financeTo.value});
    try {
      const {totals,rows}=await staffAdminApi('finance?'+period);
      if(version!==requestNumber)return;
      const summary=node('dl','','owner-finance-totals');
      const confirmedFees=rows.some(entry=>entry.processorFeeCents!==null);
      const reconciled=totals.orders>totals.unreconciled;
      const metrics=[['Receita bruta',totals.grossCents],['Tarifa Mercado Pago',confirmedFees||!rows.length?totals.processorFeeCents:null],['Líquido conciliado',reconciled||!rows.length?totals.netCents:null],['Reembolsos e estornos',totals.refundCents]];
      for(const [label,value] of metrics) {
        const card=node('div');
        card.append(node('dt',label),node('dd',financeMoney(value)));
        summary.append(card);
      }
      records.append(summary);
      const incomplete=totals.unreconciled+totals.excluded;
      status.textContent=totals.orders===1?'1 pedido no período':`${totals.orders} pedidos no período`;
      if(incomplete)records.append(node('p',`${incomplete} ${incomplete===1?'registro exige':'registros exigem'} conferência. O líquido soma apenas os pedidos conciliados.`, 'owner-finance-note'));
      if(!rows.length)return;
      const list=node('div','','owner-finance-list');
      const moreFinance=button('Mostrar mais pedidos',()=>appendRows());
      let offset=0;
      function appendRows() {
        for(const entry of rows.slice(offset,offset+25)) {
          const card=node('article','','owner-finance-order');
          const header=node('header');
          const title=node('strong',entry.title||'Pedido');
          const link=node('a','#'+entry.code);
          link.href='/pedido?id='+encodeURIComponent(entry.code);
          header.append(title,link,node('small',date.format(entry.paidAtMs)));
          const breakdown=node('dl','','owner-finance-breakdown');
          const columns=[['Pago pelo comprador',entry.totalCents],['Comissão original',entry.commissionCents],['Adicional VIP',entry.priorityFeeCents],['Tarifa Mercado Pago',entry.processorFeeCents],['Líquido',entry.netCents]];
          if(entry.refundedCents||entry.status!=='paid')columns.push(['Estornado',entry.refundedCents]);
          for(const [label,value] of columns) {
            const item=node('div'); item.append(node('dt',label),node('dd',financeMoney(value))); breakdown.append(item);
          }
          card.append(header,breakdown);
          if(entry.status!=='paid')card.append(node('p',entry.status==='refunded'?'Estorno integral':'Ajuste em conferência','owner-finance-note'));
          if(entry.netCents===null) {
            const action=button('Consultar Mercado Pago',async()=>{
              action.disabled=true;
              try {
                const result=await staffAdminApi('finance/sync?'+new URLSearchParams({order:entry.code}),{});
                if(version!==requestNumber)return;
                if(result.netCents!==null)await load('finance');
                else status.textContent='O Mercado Pago ainda não informou todos os valores para conciliar este pedido.';
              } catch(error) {if(version===requestNumber)status.textContent=publicErrorMessage(error);}
              finally {action.disabled=false;}
            });
            card.append(action);
          }
          list.append(card);
        }
        offset+=25;
        moreFinance.hidden=offset>=rows.length;
      }
      records.append(list,moreFinance);
      appendRows();
    } catch(error) {if(version===requestNumber)status.textContent=publicErrorMessage(error);}
  }
  const areaLabels={ads:'Anúncios',identity:'Verificação de identidade',chat:'Moderação de chat',support:'Suporte',withdrawals:'Saques'};
  const decisionLabels={approved:'Aprovado',rejected:'Recusado',finished:'Concluído',cancelled:'Cancelado',forwarded:'Encaminhado',paid:'Pagamento registrado'};

  function decisionDetails(item) {
    return [item.actor,item.actorCode,item.createdAtMs&&date.format(item.createdAtMs)].filter(Boolean).join(' · ');
  }

  function renderDecision(item) {
    return row(item.areaLabel+' · #'+item.caseId,decisionDetails(item),item.decisionLabel);
  }

  async function loadDecisions(append=false) {
    if(loading||activeTab!=='decisions')return;
    const version=requestNumber;
    loading=more.disabled=true;
    status.textContent='Carregando histórico…';
    try{
      const params=new URLSearchParams();
      if(append&&nextPage)params.set('page',nextPage);
      const page=await staffAdminApi('decisions?'+params);
      if(version!==requestNumber)return;
      const decisions=page.decisions.map(item=>({...item,areaLabel:areaLabels[item.area]||item.area,decisionLabel:decisionLabels[item.decision]||item.decision}));
      rows=append?rows.concat(decisions):decisions;
      nextPage=page.nextPageToken;
      search.disabled=false;
      render();
      if(!rows.length)status.textContent='Nenhuma decisão registrada no novo histórico.';
    }catch(error){if(version===requestNumber)status.textContent=publicErrorMessage(error);}
    finally{if(version===requestNumber)loading=more.disabled=false;}
  }

  function withdrawalFacts(record) {
    const facts=node('dl','','withdrawal-facts');
    const total=Math.round(record.amount*100+record.fee*100)/100;
    const description=[
      ['Solicitação','#'+record.id],
      ['Status',withdrawalStates[record.status]||'Em conferência'],
      ['Valor a transferir',money.format(record.amount)],
      ['Taxa',money.format(record.fee)],
      ['Total do pedido',money.format(total)],
      ['Saldo disponível agora',record.available===null?'Indisponível':money.format(record.available)],
      ['Identidade',identityStates[record.identityStatus]||'Em conferência'],
      ['Bloqueios',[record.securityHold?'Bloqueio de segurança':'',record.supportHolds?record.supportHolds+' de mediação':''].filter(Boolean).join(' · ')||'Nenhum identificado'],
      ['Pix', [record.pixType,record.pixMasked].filter(Boolean).join(' · ')||'Indisponível'],
      ['Solicitado em',record.createdAtMs?date.format(record.createdAtMs):'Indisponível'],
      ['Disponível para registrar pagamento',record.availableAtMs?date.format(record.availableAtMs):'Indisponível']
    ];
    if(record.approvedAtMs) description.push(['Aprovação',date.format(record.approvedAtMs)+' · '+record.approvedBy]);
    if(record.rejectedAtMs) description.push(['Recusa',date.format(record.rejectedAtMs)+' · '+record.rejectedBy],['Motivo',record.decisionReason]);
    if(record.paidAtMs) description.push(['Registro de pagamento',date.format(record.paidAtMs)+(record.paidBy?' · '+record.paidBy:'')]);
    if(record.paymentReferenceSuffix) description.push(['Final da referência',record.paymentReferenceSuffix]);
    for(const [label,value] of description) {
      const group=node('div');
      group.append(node('dt',label),node('dd',value));
      facts.append(group);
    }
    return facts;
  }

  async function openWithdrawal(row) {
    const version=++detailVersion;
    withdrawalDetail.replaceChildren();
    withdrawalFeedback.textContent='Consultando a solicitação…';
    if(!withdrawalDialog.open) withdrawalDialog.showModal();
    try {
      const params=new URLSearchParams({id:row.id,legacy:row.legacyRecord?'1':'0'});
      const {record}=await withdrawalsApi('/detail?'+params);
      if(version!==detailVersion||!withdrawalDialog.open)return;
      const profile=node('div','','withdrawal-profile');
      const avatar=node('span',record.userName.charAt(0).toUpperCase(),'withdrawal-avatar');
      if(record.photo) {
        const image=node('img');
        image.alt='';
        image.onload=()=>avatar.replaceChildren(image);
        image.src=record.photo;
      }
      const identity=node('div');
      identity.append(node('strong',record.userName));
      if(record.userId){
        const link=node('a','Ver perfil');
        link.href='/perfil?'+new URLSearchParams({uid:record.userId});
        identity.append(link);
      }
      profile.append(avatar,identity);
      const actions=node('div','','staff-dialog-actions');
      if(record.canApprove) actions.append(button('Aprovar saque',()=>decideWithdrawal(record,'approve',actions)));
      if(record.canReject) actions.append(button('Recusar saque',()=>decideWithdrawal(record,'reject',actions)));
      if(record.canRecordPaid) actions.append(button('Registrar pagamento',()=>decideWithdrawal(record,'paid',actions)));
      withdrawalDetail.append(profile,withdrawalFacts(record),actions);
      withdrawalFeedback.textContent=record.legacyRecord?'Registro antigo. Use o histórico para conferência.':'';
    } catch(error) {
      if(version===detailVersion) withdrawalFeedback.textContent=publicErrorMessage(error);
    }
  }

  async function decideWithdrawal(record,action,actions) {
    if(deciding)return;
    const options={
      approve:{heading:'Aprovar saque',description:'A aprovação libera a etapa de pagamento. A transferência Pix é feita separadamente.',action:'Confirmar aprovação'},
      reject:{heading:'Recusar saque',description:'O valor reservado e a taxa voltam ao saldo da conta. O solicitante poderá ler o motivo.',action:'Confirmar recusa',reject:true},
      paid:{heading:'Registrar transferência conferida',description:'Confira o comprovante e o titular antes de registrar uma transferência já realizada.',action:'Confirmar pagamento registrado',input:'Referência da transferência',min:12,max:80}
    };
    const item=options[action],caseLabel='#'+record.id+' · '+money.format(record.amount)+'. ';
    const answer=await ZuhStaffDecision.open({...item,description:caseLabel+item.description});
    if(answer===null||!withdrawalDialog.open)return;
    deciding=true;
    actions.querySelectorAll('button').forEach(control=>{control.disabled=true;});
    withdrawalFeedback.textContent='Registrando a decisão…';
    try {
      await withdrawalsApi('/decision',{id:record.id,action,confirmed:true,reason:action==='reject'?answer:'',reference:action==='paid'?answer:''});
      await openWithdrawal(record);
      await loadWithdrawals(false,true);
    } catch(error) {
      withdrawalFeedback.textContent=publicErrorMessage(error);
      actions.querySelectorAll('button').forEach(control=>{control.disabled=false;});
    } finally {deciding=false;}
  }

  function renderAd(ad) {
    const stock = ad.items?.length ? ad.items.reduce((sum,item) => sum + (Number(item.stock) || 0),0) : ad.stock;
    const actions = [];
    const review = node('p','','owner-record-details');
    review.hidden = true;
    review.setAttribute('role','status');
    if(ad.moderationCheckedAtMs && ad.status!=='pendente'){
      actions.push(button('Ver decisão da moderação',async ({currentTarget:control})=>{
        control.disabled=true;
        review.hidden=false;
        review.textContent='Buscando decisão…';
        try{
          const {decision}=await staffAdminApi('decisions/ad?'+new URLSearchParams({id:ad.id}));
          review.textContent=decision?[decisionLabels[decision.decision],decisionDetails(decision)].join(' · '):'Nenhum responsável registrado para esta revisão.';
        }catch(error){review.textContent=publicErrorMessage(error);}
        finally{control.disabled=false;}
      }));
    }
    if (ad.status === 'pendente') actions.push(button('Revisar imagens',() => {
      document.querySelector('[data-staff-area="moderation"]').click();
    }));
    if (['ativo','pausado'].includes(ad.status)) {
      const pause = ad.status === 'ativo';
      actions.push(button(pause ? 'Pausar' : 'Ativar',event =>
        update(event.currentTarget,'ads',ad.id,{status:pause ? 'pausado' : 'ativo'},ad.status)));
    }
    const card = row(ad.title || 'Anúncio',[ad.id,'Estoque ' + (stock ?? '—'),ad.sellerName || ad.sellerUid].filter(Boolean).join(' · '),
      ad.status || 'Sem status',actions);
    card.firstElementChild.append(review);
    return card;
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
    const filter=activeTab==='withdrawals'&&!withdrawalState.disabled?withdrawalState.value:'';
    const matches = rows.filter(record => (!filter||record.status===filter) && tab.fields.some(field =>
      String(record[field] ?? '').toLocaleLowerCase('pt-BR').includes(query)));
    records.replaceChildren(...matches.map(tab.render));
    status.textContent = matches.length ? matches.length + ' de ' + rows.length + ' registros carregados' : 'Nenhum registro encontrado.';
    more.hidden=!['withdrawals','decisions'].includes(activeTab)||!nextPage;
  }

  async function loadWithdrawals(append=false,quiet=false) {
    if(loading||activeTab!=='withdrawals')return;
    const version=requestNumber;
    const legacy=withdrawalSource.value==='legacy';
    const params=new URLSearchParams({legacy:legacy?'1':'0'});
    if(append&&nextPage)params.set('cursor',nextPage);
    loading=true;
    more.disabled=true;
    if(!quiet)status.textContent='Carregando saques…';
    try {
      const response=await withdrawalsApi('?'+params);
      if(version!==requestNumber)return;
      const merged=new Map(append?rows.map(item=>[item.id,item]):[]);
      response.records.forEach(item=>merged.set(item.id,item));
      rows=[...merged.values()];
      nextPage=response.next;
      loadedMore=append;
      search.disabled=false;
      if(!quiet||!withdrawalDialog.open)render();
    }catch(error){
      if(version===requestNumber)status.textContent=publicErrorMessage(error);
    }finally{
      if(version===requestNumber){loading=false;more.disabled=false;}
    }
  }

  async function load(key) {
    const version = ++requestNumber;
    const tab = tabs[key];
    if (activeTab !== key) search.value = '';
    activeTab = key;
    unsubscribe?.();
    clearInterval(timer);
    loading=false;
    loadedMore=false;
    nextPage='';
    rows=[];
    more.hidden=true;
    el('ownerFinance').hidden=key!=='finance';
    el('ownerToolbar').hidden=key==='finance';
    withdrawalControls.hidden=key!=='withdrawals';
    withdrawalState.disabled=withdrawalSource.value==='legacy';
    navigation.querySelectorAll('button').forEach(control => {
      if (control.dataset.ownerTab === key) control.setAttribute('aria-current','true');
      else control.removeAttribute('aria-current');
    });
    el('ownerSearchLabel').textContent = 'Pesquisar ' + tab.label;
    records.replaceChildren();
    status.textContent = 'Carregando ' + tab.label + '…';
    search.disabled = true;
    if(key==='finance')return loadFinance(version);
    if(key==='decisions')return loadDecisions();
    if(key==='withdrawals'){
      timer=setInterval(()=>{
        if(!document.hidden&&!loadedMore&&!withdrawalDialog.open)loadWithdrawals(false,true);
      },20_000);
      return loadWithdrawals();
    }
    try {
      const db = firebase.firestore();
      unsubscribe=db.collection(tab.collections[0]).orderBy('createdAtMs','desc').limit(120).onSnapshot(snapshot=>{
        if(version!==requestNumber)return;
        rows=snapshot.docs.map(doc=>({...doc.data(),id:doc.id}));
        search.disabled=false;
        render();
      },error=>{if(version===requestNumber)status.textContent=publicErrorMessage(error);});
    } catch (error) {
      if (version === requestNumber) status.textContent = publicErrorMessage(error);
    }
  }

  search.oninput = render;
  el('ownerFinanceForm').onsubmit=event=>{event.preventDefault();load('finance');};
  withdrawalSource.onchange=()=>load('withdrawals');
  withdrawalState.onchange=render;
  more.onclick=()=>activeTab==='decisions'?loadDecisions(true):loadWithdrawals(true);
  el('ownerWithdrawalClose').onclick=()=>{if(!deciding)withdrawalDialog.close();};
  withdrawalDialog.addEventListener('cancel',event=>{if(deciding)event.preventDefault();});
  withdrawalDialog.addEventListener('close',()=>{
    detailVersion++;
    withdrawalDetail.replaceChildren();
    if(activeTab==='withdrawals')render();
  });
  navigation.onclick = event => {
    const key = event.target.closest('button[data-owner-tab]')?.dataset.ownerTab;
    if (activeTab && Object.hasOwn(tabs,key)) load(key);
  };
  el('ownerRefresh').onclick = () => { if (activeTab) load(activeTab); };
  window.ZuhStoreOwnerPanel = {
    open:() => load('orders'),
    clear() {
      requestNumber++;
      unsubscribe?.();
      clearInterval(timer);
      if(withdrawalDialog.open)withdrawalDialog.close();
      activeTab = null;
      rows = [];
      search.value = '';
      resetFinancePeriod();
      records.replaceChildren();
      status.textContent = '';
    }
  };
})();
