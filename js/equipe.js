(function () {
  const el = id => document.getElementById(id);
  const node = (tag, text) => Object.assign(document.createElement(tag), {textContent:text});
  const status = el('staffStatus');
  const roleForm = el('staffRoleForm');
  el('staffLogin').href = '/login?' + new URLSearchParams({redirect:location.pathname + location.search});
  const roleNames = {support:'Suporte',moderation:'Moderação de anúncios',identity:'Verificação de identidade',chatReview:'Moderação de chat'};
  let revision = 0;
  let ownerAccess = false;
  let adQueueRevision = 0, adDetailRevision = 0;
  let moderationPresenceTimer;
  const roleInput = el('staffUid');
  const saveRoles = el('staffSaveRoles');
  let roleTarget, roleLookupTimer, roleLookupRevision = 0;
  let roleSaving = false;
  const accountCard = el('staffAccountResult');
  const accountPhoto = el('staffAccountPhoto');
  const accountProfile = el('staffAccountProfile');
  accountPhoto.onerror = () => {accountPhoto.hidden = true;};

  async function api(path, body, group = 'staff') {
    const user = firebase.auth().currentUser;
    if (!user) throw Error('Entre novamente para continuar.');
    const response = await fetch('https://bloxzuh-pix.hskkaj48.workers.dev/market/' + (group ? group + '/' : '') + path, {
      method:body === undefined ? 'GET' : 'POST',
      headers:{'Content-Type':'application/json',Authorization:'Bearer ' + await user.getIdToken()},
      body:body === undefined ? undefined : JSON.stringify(body)
    });
    const result = await response.json();
    if (!response.ok) throw Error(result.error || 'Central da equipe temporariamente indisponível.');
    return result;
  }

  function bindPage(path, list, next, field, render, empty) {
    const container = el(list);
    const button = el(next);
    let cursor = '';
    let requestNumber = 0;
    async function load(reset) {
      const version = revision;
      const request = ++requestNumber;
      const current = () => version === revision && request === requestNumber;
      button.disabled = true;
      if (reset) {
        cursor = '';
        container.replaceChildren();
      }
      try {
        let data;
        // Páginas com casos de outras pessoas podem estar vazias para esta conta.
        for (let attempt=0;attempt<4;attempt++) {
          const endpoint=typeof path==='function'?path():path;
          data = await api(endpoint + (cursor ? (endpoint.includes('?')?'&':'?')+'page='+encodeURIComponent(cursor) : ''));
          if (!current()) return;
          cursor = data.nextPageToken;
          if (path==='roles'||data[field].length||!cursor) break;
        }
        cursor = data.nextPageToken;
        button.hidden = !cursor;
        data[field].forEach(item => container.append(render(item)));
        if (!container.firstChild && !cursor) container.textContent = empty;
      } catch (error) {
        if (current()) status.textContent = publicErrorMessage(error);
      } finally {
        if (current()) button.disabled = false;
      }
    }
    button.onclick = () => load(false);
    const reload = () => load(true);
    reload.clear = () => {
      requestNumber++;
      container.replaceChildren();
      button.hidden = true;
    };
    return reload;
  }

  function advanceStaffQueue(card,containerId,moreId,message) {
    const container=el(containerId);
    card.remove();
    status.textContent=message;
    const next=container.querySelector('article button, article summary');
    if(next){
      next.focus();
      if(containerId==='staffChatReports'&&next.getAttribute('aria-expanded')!=='true')next.click();
      if(containerId==='staffTickets'&&next.matches('summary')&&!next.parentElement.open)next.click();
      return;
    }
    const more=moreId&&el(moreId);
    if(more&&!more.hidden){more.focus();more.click();return;}
    container.textContent='Nenhuma solicitação aguardando na sua fila.';
  }

  const loadMembers = bindPage('roles','staffMembers','staffMoreMembers','members', member => {
    const identifier = member.accountCode || member.uid;
    const card = node('article','');
    const edit = node('button','Editar acessos');
    edit.className = 'action';
    edit.onclick = () => {
      roleInput.value = identifier;
      roleInput.focus();
      findRoleAccount();
    };
    card.append(node('p',identifier + ' · ' + (member.roles.map(role => roleNames[role]).join(', ') || 'Revogado')),edit);
    return card;
  },'Nenhum acesso atribuído.');

  function updateRoleControls() {
    const canAssign = roleTarget?.identityStatus === 'approved' && !roleTarget.ownerAccount;
    const revokeOnly = roleTarget && !canAssign && !roleTarget.ownerAccount && roleTarget.roles.length > 0;
    el('staffRolesFields').disabled = !canAssign || roleSaving;
    saveRoles.disabled = !ownerAccess || roleSaving || (!canAssign && !revokeOnly);
    saveRoles.textContent = revokeOnly ? 'Revogar acessos' : 'Salvar acessos';
  }

  function clearRoleAccount() {
    clearTimeout(roleLookupTimer);
    roleTarget = undefined;
    roleLookupRevision++;
    accountCard.hidden = true;
    accountPhoto.hidden = true;
    accountPhoto.removeAttribute('src');
    accountProfile.hidden = true;
    accountProfile.removeAttribute('href');
    el('staffAccountStatus').textContent = '';
    for (const role of Object.keys(roleNames)) roleForm.elements[role].checked = false;
    updateRoleControls();
  }

  function showRoleAccount(account, identifier) {
    const name = account.name || 'Sem nome de usuário';
    const labels = {approved:'Identidade aprovada',in_review:'Identidade em análise',
      rejected:'Identidade não aprovada',expired:'Verificação expirada',not_started:'Identidade não verificada'};
    const approved = account.identityStatus === 'approved';
    el('staffAccountName').textContent = name;
    el('staffAccountCode').textContent = account.accountCode || identifier;
    el('staffAccountBadge').textContent = labels[account.identityStatus];
    el('staffAccountBadge').dataset.approved = String(approved);
    const restriction = el('staffAccountRestriction');
    restriction.textContent = account.ownerAccount ? 'Os cargos do proprietário são fixos.' :
      approved ? '' : 'A conta precisa de aprovação para receber cargos.';
    restriction.hidden = !restriction.textContent;
    el('staffAccountInitials').textContent = account.name ?
      account.name.split(/\s+/).slice(0,2).map(word => Array.from(word)[0]).join('').toLocaleUpperCase('pt-BR') : '?';
    if (account.photo) {
      try {
        const photo = new URL(account.photo,location.origin);
        const trusted = photo.origin === location.origin || photo.origin === 'https://i.ibb.co' ||
          (photo.protocol === 'https:' && /^lh[0-9]+\.googleusercontent\.com$/.test(photo.host));
        if (trusted && !photo.username && !photo.password) {
          accountPhoto.src = photo.href;
          accountPhoto.hidden = false;
        }
      } catch {}
    }
    if (account.profileUid) {
      accountProfile.href = '/perfil?' + new URLSearchParams({uid:account.profileUid});
      accountProfile.hidden = false;
    }
    accountCard.hidden = false;
    el('staffAccountStatus').textContent = 'Conta encontrada.';
  }

  async function findRoleAccount() {
    clearRoleAccount();
    const uid = roleInput.value.trim();
    if (!ownerAccess || !uid || !roleInput.reportValidity()) return;
    const lookup = roleLookupRevision;
    const current = () => lookup === roleLookupRevision && roleInput.value.trim() === uid && ownerAccess;
    el('staffAccountStatus').textContent = 'Buscando conta…';
    try {
      const account = await api('roles/lookup',{uid});
      if (!current()) return;
      roleTarget = {...account,uid};
      showRoleAccount(account,uid);
      for (const role of Object.keys(roleNames)) roleForm.elements[role].checked = account.roles.includes(role);
      updateRoleControls();
    } catch (error) {
      if (current()) el('staffAccountStatus').textContent = publicErrorMessage(error,'Não foi possível consultar a conta.');
    }
  }

  el('staffFindAccount').onclick = findRoleAccount;
  roleInput.oninput = () => {
    clearRoleAccount();
    if (roleInput.value.trim()) roleLookupTimer = setTimeout(findRoleAccount,350);
  };
  roleInput.onkeydown = event => {
    if (event.key === 'Enter') {event.preventDefault(); findRoleAccount();}
  };

  const loadTickets = bindPage('support','staffTickets','staffMoreTickets','tickets', ticket => {
    const card = node('article','');
    const ticketStatus = {resolvido:'Resolvida',encerrado:'Mediação encerrada',cancelado:'Mediação cancelada'};
    const pendingOwnerReview = ownerAccess && ticket.orderId && ['encerrado','cancelado'].includes(ticket.status);
    const state = node('p',ticketStatus[ticket.status] || 'Em análise');
    const reasonPreview = node('p',ticket.reason);
    card.append(node('h3',ticket.id),state,reasonPreview);
    if(pendingOwnerReview) card.append(node('strong','Aguardando revisão administrativa do bloqueio de saque'));
    if (ticket.forwarded) card.append(node('p','Encaminhada pelo suporte. '+ticket.note));
    if (ticket.orderId) card.append(node('p','Pedido ' + ticket.orderId));
    if (ticket.createdAtMs) card.append(node('time',new Date(ticket.createdAtMs).toLocaleString('pt-BR')));
    if (ownerAccess) {
      const details = node('details','');
      const content = node('div','');
      details.append(node('summary',pendingOwnerReview?'Revisar bloqueio de saque':'Ver detalhes da solicitação'),content);
      details.addEventListener('toggle',async () => {
        if (!details.open || content.childElementCount) return;
        content.textContent = 'Carregando detalhes…';
        try {
          const doc = await firebase.firestore().collection('supportTickets').doc(ticket.id).get({source:'server'});
          if (!ownerAccess || !card.isConnected) return;
          const full = doc.data();
          if (!full) throw Error('Solicitação indisponível.');
          reasonPreview.textContent = full.reason;
          content.replaceChildren();
          if (full.resolution) content.append(node('p','Resposta registrada: ' + full.resolution));
          if (full.status === 'resolvido') return;
          const form = node('form','');
          const label = node('label','Solução registrada');
          const reason = node('textarea','');
          reason.required = true;
          reason.minLength = 10;
          reason.maxLength = 2000;
          label.append(reason);
          const confirmation = node('label','');
          const check = node('input','');
          check.type = 'checkbox';
          check.required = true;
          confirmation.append(check,' Confirmo a conclusão e autorizo retirar o bloqueio desta solicitação.');
          const submit = node('button','Concluir análise');
          submit.className = 'action';
          const result = node('p','');
          result.setAttribute('role','status');
          form.append(label,confirmation,submit,result);
          form.onsubmit = async event => {
            event.preventDefault();
            if (!ownerAccess) return;
            submit.disabled = true;
            try {
              await api('help-resolve',{ticketId:ticket.id,resolution:reason.value,releaseHold:check.checked},'');
              if (card.isConnected) {
                advanceStaffQueue(card,'staffTickets','staffMoreTickets','Solicitação resolvida.');
              }
            } catch (error) { result.textContent = publicErrorMessage(error); }
            finally { submit.disabled = false; }
          };
          content.append(form);
        } catch (error) { content.textContent = publicErrorMessage(error); }
      });
      card.append(details);
    } else {
      const forward=node('button','Encaminhar à administração');
      forward.type='button';
      forward.className='action';
      const feedback=node('p','');
      feedback.setAttribute('role','status');
      forward.onclick=async ()=>{
        const note=await ZuhStaffDecision.open({heading:'Encaminhar à administração',
          description:'Registre o que você conferiu para o responsável dar continuidade.',
          action:'Confirmar encaminhamento',input:'Parecer de suporte'});
        if(note===null||!card.isConnected)return;
        forward.disabled=true;
        try{
          await api('support/forward',{id:ticket.id,note});
          if(card.isConnected)advanceStaffQueue(card,'staffTickets','staffMoreTickets','Solicitação encaminhada.');
        }catch(error){feedback.textContent=publicErrorMessage(error);forward.disabled=false;}
      };
      card.append(forward,feedback);
    }
    return card;
  },'Nenhuma solicitação.');
  el('staffRefreshTickets').onclick=loadTickets;

  roleForm.onsubmit = async event => {
    event.preventDefault();
    const target = roleTarget;
    if (!ownerAccess || saveRoles.disabled || target?.uid !== roleInput.value.trim()) return;
    const version = revision;
    roleSaving = true;
    updateRoleControls();
    try {
      const roles = target.identityStatus === 'approved' ?
        Object.keys(roleNames).filter(role => roleForm.elements[role].checked && !roleForm.elements[role].disabled) : [];
      await api('roles',{uid:target.uid,roles});
      if (version !== revision) return;
      if (target === roleTarget) {roleForm.reset(); clearRoleAccount();}
      status.textContent = 'Acessos atualizados.';
      await loadMembers();
    } catch (error) {
      if (version === revision) status.textContent = publicErrorMessage(error);
    } finally {
      if (version === revision) {roleSaving = false; updateRoleControls();}
    }
  };

  const adStatus = el('staffAdsStatus');
  const adQueue = el('staffAds');
  const adDetail = el('staffAdDetail');
  const adRefresh = el('staffRefreshAds');
  const adMoney = new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
  let moderationAds = [], selectedAd = '';

  function visibleAds() {
    return moderationAds.filter(ad => ad.canDecide);
  }

  function renderAdQueue() {
    const ads = visibleAds();
    el('staffAdsQueueTitle').textContent = 'Minha fila (' + visibleAds().length + ')';
    adQueue.replaceChildren();
    if (!ads.length) {
      adQueue.append(node('p','Nenhum anúncio nesta fila.'));
      return;
    }
    for (const ad of ads) {
      const button = node('button','');
      button.type = 'button';
      button.className = 'moderation-row';
      button.setAttribute('aria-pressed',String(ad.id === selectedAd));
      button.append(node('strong',ad.title),node('small',[ad.sellerName,ad.category].filter(Boolean).join(' · ')));
      button.onclick = () => openModerationAd(ad.id);
      adQueue.append(button);
    }
  }

  function renderModerationPhotos(sources) {
    const section = node('div','');
    const images = sources.filter(src => {
      if (typeof src !== 'string') return false;
      if (src.length <= 700000 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(src)) return true;
      try { const url = new URL(src); return url.origin === 'https://i.ibb.co' && !url.username && !url.password; } catch { return false; }
    });
    if (!images.length) return section;
    const photo = document.createElement('img');
    photo.className = 'moderation-photo';
    photo.referrerPolicy = 'no-referrer';
    const thumbnails = node('div','');
    thumbnails.className = 'moderation-thumbnails';
    function selectPhoto(index) {
      photo.src = images[index];
      photo.alt = 'Imagem ' + (index + 1) + ' de ' + images.length;
      for (const [i,button] of Array.from(thumbnails.children).entries()) {
        button.setAttribute('aria-pressed',String(i === index));
      }
    }
    images.forEach((src,index) => {
      const button = node('button','');
      button.type = 'button';
      button.setAttribute('aria-label','Mostrar imagem ' + (index + 1));
      const thumb = document.createElement('img');
      thumb.alt = '';
      thumb.src = src;
      thumb.loading = 'lazy';
      thumb.referrerPolicy = 'no-referrer';
      button.append(thumb);
      button.onclick = () => selectPhoto(index);
      thumbnails.append(button);
    });
    selectPhoto(0);
    section.append(node('h4','Fotos do anúncio'),photo,thumbnails);
    return section;
  }

  function renderModerationAd(ad, current) {
    const data = ad.details;
    const summary = node('dl','');
    summary.className = 'moderation-facts';
    const seller = node('a',data.sellerName || 'Vendedor');
    if (data.sellerUid) seller.href = '/perfil?' + new URLSearchParams({uid:data.sellerUid});
    const formatAmount = value => value === '' ? '' : adMoney.format(Number(value));
    const facts = [
      ['Vendedor',seller],['Código do anúncio',ad.id],['Categoria',data.category],['Subcategoria',data.subcategory],
      ['Jogo',data.gameName],['Experiência',data.experienceName],['Seção',data.section],['Produto',data.productType],
      ['Procedência',data.origin],['Informações da conta',data.accountInfo],['Modelo',data.model],
      ['Preço',formatAmount(data.price)],['Estoque',data.stock],['Visibilidade',data.visibility],
      ['Moldura',data.frameStyle === 'none' ? '' : data.frameStyle === 'image' ? 'Personalizada' : data.frameStyle || ''],
      ['Fundo',data.backgroundStyle === 'none' ? '' : data.backgroundStyle === 'image' ? 'Personalizado' : data.backgroundStyle || ''],
      ['Enviado em',data.createdAtMs ? new Date(Number(data.createdAtMs)).toLocaleString('pt-BR') : '']
    ];
    for (const [label,value] of facts) {
      if (value === '') continue;
      const fact = node('div','');
      const description = node('dd','');
      description.append(value instanceof Node ? value : String(value));
      fact.append(node('dt',label),description);
      summary.append(fact);
    }
    const title = node('h3',ad.title);
    title.tabIndex = -1;
    const description = node('p',ad.desc || 'Sem descrição informada.');
    description.className = 'moderation-description';
    adDetail.replaceChildren(title,summary,node('h4','Descrição'),description,renderModerationPhotos(ad.images));
    if (ad.items.length) {
      const items = node('ul','');
      for (const item of ad.items) items.append(node('li',item.name + ' · ' + formatAmount(item.price) + ' · Estoque: ' + item.stock));
      adDetail.append(node('h4','Itens do anúncio'),items);
    }
    if (ad.faq.length) {
      const faq = node('dl','');
      faq.className = 'moderation-faq';
      for (const entry of ad.faq) faq.append(node('dt',entry.q),node('dd',entry.a));
      adDetail.append(node('h4','Perguntas frequentes'),faq);
    }
    if (!ad.canDecide) return title;
    const feedback = node('p','');
    feedback.setAttribute('role','status');
    const actions = node('div','');
    actions.className = 'moderation-actions';
    for (const [decision,text] of [['approved','Aprovar anúncio'],['rejected','Reprovar anúncio']]) {
      const button = node('button',text);
      button.type = 'button';
      button.className = 'action moderation-' + decision;
      button.onclick = async () => {
        const rejected=decision==='rejected';
        const reason=await ZuhStaffDecision.open({heading:text,description:ad.title,action:rejected?'Confirmar reprovação':'Confirmar aprovação',reject:rejected});
        if(reason===null||!current())return;
        const controls = [...actions.querySelectorAll('button')];
        controls.forEach(control => control.disabled = true);
        feedback.textContent = 'Registrando decisão…';
        try {
          await api('moderation',{id:ad.id,revision:ad.revision,reviewId:ad.reviewId,decision,reason});
          if (!current()) return;
          const myQueue = moderationAds.filter(item => item.canDecide);
          const index = myQueue.findIndex(item => item.id === ad.id);
          moderationAds = moderationAds.filter(item => item.id !== ad.id);
          const next = myQueue[index + 1] || myQueue[index - 1];
          const message = decision === 'approved' ? 'Anúncio aprovado.' : 'Anúncio reprovado.';
          if (next) {
            adStatus.textContent = message + ' Próximo anúncio aberto.';
            await openModerationAd(next.id,true);
          } else await loadAds(message);
        } catch (error) {
          if (!current()) return;
          feedback.textContent = publicErrorMessage(error);
          controls.forEach(control => control.disabled = false);
        }
      };
      actions.append(button);
    }
    adDetail.append(actions,feedback);
    return title;
  }

  async function openModerationAd(id,focus=false) {
    clearTimeout(moderationPresenceTimer);
    const version = revision;
    const request = ++adDetailRevision;
    selectedAd = id;
    renderAdQueue();
    adDetail.textContent = id ? 'Carregando anúncio…' : 'Nenhum anúncio selecionado.';
    if (!id) return;
    const current = () => version === revision && request === adDetailRevision;
    try {
      const {ad} = await api('moderation/detail?' + new URLSearchParams({id}));
      if (!current()) return;
      const title = renderModerationAd(ad,current);
      if (focus) title.focus();
      if (ad.canDecide) {
        const announceReview = async () => {
          if (!current()) return;
          if (document.visibilityState === 'visible') {
            try {
              await api('moderation/start',{id:ad.id,revision:ad.revision,reviewId:ad.reviewId});
            } catch (_) {}
          }
          if (current()) moderationPresenceTimer = setTimeout(announceReview,25_000);
        };
        announceReview();
      }
    } catch (error) {
      if (current()) adDetail.textContent = publicErrorMessage(error);
    }
  }

  async function loadAds(message='') {
    const version = revision;
    const request = ++adQueueRevision;
    adDetailRevision++;
    adRefresh.disabled = true;
    adQueue.replaceChildren();
    adDetail.replaceChildren();
    adStatus.textContent = 'Carregando fila…';
    const current = () => version === revision && request === adQueueRevision;
    try {
      const {ads} = await api('moderation/queue',{});
      if (!current()) return;
      moderationAds = ads;
      adStatus.textContent = message;
      const rows = visibleAds();
      const selected = rows.find(ad => ad.id === selectedAd) || rows[0];
      await openModerationAd(selected?.id || '',Boolean(message));
    } catch (error) {
      if (current()) adStatus.textContent = publicErrorMessage(error);
    } finally {
      if (current()) adRefresh.disabled = false;
    }
  }
  adRefresh.onclick = () => loadAds();

  let identityRevision = 0;
  let identityPage = '';
  async function loadIdentityQueue(append=false) {
    const version = append ? identityRevision : ++identityRevision;
    const queue = el('staffIdentityQueue');
    const more = el('staffMoreIdentity');
    more.disabled=true;
    if(!append){identityPage='';queue.textContent = 'Consultando solicitações…';}
    try {
      let reviews;
      for(let attempt=0;attempt<4;attempt++){
        const page=await api('queue'+(identityPage?'?page='+encodeURIComponent(identityPage):''),undefined,'identity');
        if(version!==identityRevision)return;
        identityPage=page.nextPageToken;
        reviews=page.reviews;
        if(reviews.length||!identityPage)break;
      }
      if(!append||!queue.firstElementChild)queue.textContent='';
      if(!queue.firstElementChild&&!reviews.length)queue.textContent='Nenhuma solicitação aguardando revisão.';
      more.hidden=!identityPage;
      for (const {uid,requestId,createdAtMs} of reviews) {
        const card = node('article','');
        const files = node('div','');
        files.className = 'review-images identity-photos';
        const accountDetails = node('div','');
        accountDetails.className = 'identity-account-details';
        const notice = node('p','');
        notice.setAttribute('role','status');
        const toggle = node('button','Abrir revisão');
        toggle.className = 'action';
        const decisionForm = document.createElement('form');
        decisionForm.hidden = true;
        for (const [value,label] of [['approved','Aprovar identidade'],['rejected','Reprovar envio']]) {
          const button = node('button',label);
          button.className = 'action';
          button.value = value;
          decisionForm.append(button);
        }
        toggle.onclick = async () => {
          if (!decisionForm.hidden) {
            files.replaceChildren();
            accountDetails.replaceChildren();
            decisionForm.reset();
            decisionForm.hidden = true;
            toggle.textContent = 'Abrir revisão';
            return;
          }
          queue.querySelectorAll('article .identity-photos').forEach(group => {
            if (group !== files && !group.parentElement.querySelector('form').hidden) group.parentElement.querySelector('button').click();
          });
          toggle.disabled = true;
          notice.textContent = 'Carregando a revisão…';
          try {
            const photos = await api('photos',{uid,requestId},'identity');
            if (version !== identityRevision || !card.isConnected) return;
            const fields = [3,4].includes(photos.noticeVersion)
              ? [['document','Frente da identidade'],['documentBack','Verso da identidade'],['selfie','Selfie']]
              : [['document','Documento com foto'],['selfie','Selfie']];
            const images = fields.map(([field,alt]) => {
              const image = document.createElement('img');
              image.alt = alt;
              image.src = 'data:image/jpeg;base64,' + photos[field];
              return image;
            });
            const loaded = await Promise.allSettled(images.map(image => image.decode()));
            if (version !== identityRevision || !card.isConnected) return;
            const ready = loaded.every(result => result.status === 'fulfilled') &&
              (photos.noticeVersion !== 4 || Boolean(photos.account?.personal && photos.account?.address));
            if (photos.account) {
              const {personal,address} = photos.account;
              const details = node('dl','');
              const date = personal.birthDate.split('-').reverse().join('/');
              const street = [address.street,address.number,address.complement].filter(Boolean).join(', ');
              const locality = [address.district,address.city,address.state,address.cep,address.country].filter(Boolean).join(' · ');
              for (const [label,value] of [['Nome completo',personal.name],['CPF',personal.cpf],
                ['Nascimento',date],['Endereço',street],['Localidade',locality]]) {
                details.append(node('dt',label),node('dd',value));
              }
              accountDetails.append(node('h4','Dados enviados com os documentos'),details);
            }
            images.forEach((image,index) => {
              if (loaded[index].status !== 'fulfilled') return;
              const figure = document.createElement('figure');
              figure.append(image,node('figcaption',image.alt));
              files.append(figure);
            });
            decisionForm.querySelector('[value=approved]').disabled = !ready;
            toggle.textContent = 'Ocultar revisão';
            decisionForm.hidden = false;
            notice.textContent = ready ? 'Confira as fotos e compare os dados enviados com o documento.' :
              'A revisão está incompleta. Reprove o envio e explique o que deve ser corrigido.';
          } catch (error) {
            notice.textContent = publicErrorMessage(error);
          } finally {
            toggle.disabled = false;
          }
        };
        decisionForm.onsubmit = async event => {
          event.preventDefault();
          const decision = event.submitter.value;
          const rejected=decision==='rejected';
          const reason=await ZuhStaffDecision.open({heading:rejected?'Reprovar identidade':'Aprovar identidade',
            description:rejected?'O solicitante verá o motivo no painel.':'Confirme que os dados e as fotos correspondem ao solicitante.',
            action:rejected?'Confirmar reprovação':'Confirmar aprovação',reject:rejected,max:300});
          if(reason===null||version!==identityRevision||!card.isConnected||decisionForm.hidden)return;
          const buttons = [...card.querySelectorAll('button:not(:disabled)')];
          buttons.forEach(button => button.disabled = true);
          try {
            await api('decision',{uid,requestId,decision,reason},'identity');
            if(card.isConnected)advanceStaffQueue(card,'staffIdentityQueue','staffMoreIdentity','Decisão registrada. As fotos foram descartadas.');
          } catch (error) {
            notice.textContent = publicErrorMessage(error);
            buttons.forEach(button => button.disabled = false);
          }
        };
        card.append(node('h3',uid),node('p',new Date(createdAtMs).toLocaleString('pt-BR')),toggle,accountDetails,files,notice,decisionForm);
        queue.append(card);
      }
    } catch (error) {
      if (version === identityRevision) queue.textContent = publicErrorMessage(error);
    } finally {
      if(version===identityRevision)more.disabled=false;
    }
  }
  el('staffRefreshIdentity').onclick = () => loadIdentityQueue();
  el('staffMoreIdentity').onclick = () => loadIdentityQueue(true);

  let chatQueue='vip';
  const loadChatReports = bindPage(()=> 'chat-reports?queue='+chatQueue,'staffChatReports','staffMoreChatReports','reports', report => {
    const card = node('article','');
    const open = node('button','Abrir conversa');
    open.className = 'action';
    open.type = 'button';
    open.setAttribute('aria-expanded','false');
    const result = node('p','');
    result.setAttribute('role','status');
    const reviewState = node('p',report.reviewed ? 'Parecer registrado' : 'Aguardando parecer');
    const thread = document.createElement('div');
    thread.className = 'staff-chat-thread';
    thread.hidden = true;

    open.onclick = async () => {
      if (!thread.hidden) {
        thread.hidden = true;
        thread.replaceChildren();
        result.textContent = '';
        open.setAttribute('aria-expanded','false');
        open.textContent = 'Abrir conversa';
        return;
      }
      open.disabled = true;
      result.textContent = 'Carregando conversa…';
      try {
        const path = 'chat-thread?ticketId=' + encodeURIComponent(report.id);
        const firstPage = await api(path);
        if (!card.isConnected) return;
        const messages = document.createElement('ol');
        const older = node('button','Carregar mensagens anteriores');
        older.type = 'button';
        older.className = 'action';
        let cursor;
        function appendPage(page) {
          for (const message of page.messages) {
            const row = document.createElement('li');
            if (message.kind === 'moderator') row.classList.add('staff-chat-moderator');
            row.append(node('strong',message.author));
            if (message.createdAtMs) {
              row.append(node('time',new Date(message.createdAtMs).toLocaleString('pt-BR')));
            }
            if (message.text) row.append(node('p',message.text));
            if (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(message.image)) {
              const image = document.createElement('img');
              image.src = message.image;
              image.alt = 'Anexo da conversa';
              image.loading = 'lazy';
              row.append(image);
            }
            messages.append(row);
          }
          cursor = page.next;
          older.hidden = !cursor;
        }
        older.onclick = async () => {
          older.disabled = true;
          try {
            const page = await api(path + '&before=' + encodeURIComponent(cursor));
            if (older.isConnected) appendPage(page);
          } catch (error) {
            if (older.isConnected) result.textContent = publicErrorMessage(error);
          } finally {
            older.disabled = false;
          }
        };
        async function refreshMessages() {
          const page = await api(path);
          if (!messages.isConnected) return;
          join.hidden = joined || !page.canParticipate;
          reply.hidden = !joined || !page.canParticipate;
          messages.replaceChildren();
          appendPage(page);
        }
        const refresh = node('button','Atualizar mensagens');
        refresh.type = 'button';
        refresh.className = 'action';
        refresh.onclick = async () => {
          refresh.disabled = true;
          try { await refreshMessages(); result.textContent = ''; }
          catch (error) { result.textContent = publicErrorMessage(error); }
          finally { refresh.disabled = false; }
        };
        let joined=false;
        const join=node('button','Participar do chat');
        join.type='button';
        join.className='action';
        join.hidden=!firstPage.canParticipate;
        join.onclick=async ()=>{
          join.disabled=true;
          try{
            await api('chat-thread',{ticketId:report.id,action:'join'});
            joined=true;
            await refreshMessages();
            if(!reply.hidden)replyText.focus();
          }catch(error){result.textContent=publicErrorMessage(error);}
          finally{join.disabled=false;}
        };
        const reply = document.createElement('form');
        reply.hidden = true;
        const replyLabel = node('label','Mensagem pública da moderação');
        const replyText = document.createElement('textarea');
        replyText.required = true;
        replyText.maxLength = 2000;
        replyLabel.append(replyText);
        const send = node('button','Enviar para comprador e vendedor');
        send.className = 'action';
        reply.append(replyLabel,send);
        let pendingReply;
        reply.onsubmit = async event => {
          event.preventDefault();
          const text = replyText.value.trim();
          if (!text) return;
          if (pendingReply?.text !== text) pendingReply = {text,requestId:crypto.randomUUID()};
          send.disabled = true;
          try {
            await api('chat-thread',{ticketId:report.id,action:'send',...pendingReply});
            pendingReply = undefined;
            reply.reset();
            result.textContent = 'Mensagem enviada ao chat.';
            await refreshMessages();
          } catch (error) { result.textContent = publicErrorMessage(error); }
          finally { send.disabled = false; }
        };
        const form = document.createElement('form');
        const label = node('label','Parecer interno');
        const note = document.createElement('textarea');
        note.required = true;
        note.minLength = 5;
        note.maxLength = 1500;
        note.value = firstPage.note;
        label.append(note);
        const save = node('button','Salvar parecer');
        save.className = 'action';
        form.append(label,save);
        form.onsubmit = async event => {
          event.preventDefault();
          save.disabled = true;
          try {
            await api('chat-reports',{ticketId:report.id,note:note.value});
            if (form.isConnected) {
              reviewState.textContent = 'Parecer registrado';
              result.textContent = 'Parecer interno salvo.';
            }
          } catch (error) {
            if (form.isConnected) result.textContent = publicErrorMessage(error);
          } finally {
            save.disabled = false;
          }
        };
        appendPage(firstPage);
        thread.append(node('h4','Mensagens mais recentes primeiro'),refresh,messages,older);
        if(firstPage.canDecide)thread.append(join,reply,form);
        for (const [action,label] of firstPage.canDecide?[['finish','Encerrar mediação'],['cancel','Cancelar mediação']]:[]) {
          const close = node('button',label);
          close.type = 'button';
          close.className = 'action';
          close.onclick = async () => {
            const choice=await ZuhStaffDecision.open({heading:label,description:'A análise do bloqueio de saque fica com o proprietário.',action:label});
            if(choice===null||!card.isConnected)return;
            close.disabled = true;
            try {
              await api('chat-thread',{ticketId:report.id,action});
              if (card.isConnected) advanceStaffQueue(card,'staffChatReports','staffMoreChatReports',
                action==='finish'?'Mediação encerrada. A revisão do saque segue na fila de Suporte.':'Mediação cancelada. A revisão do saque segue na fila de Suporte.');
            } catch (error) {
              result.textContent = publicErrorMessage(error);
              close.disabled = false;
            }
          };
          thread.append(close);
        }
        thread.hidden = false;
        result.textContent = '';
        open.textContent = 'Fechar conversa';
        open.setAttribute('aria-expanded','true');
      } catch (error) {
        if (card.isConnected) result.textContent = publicErrorMessage(error);
      } finally {
        open.disabled = false;
      }
    };
    card.append(node('h3','Pedido ' + report.orderId));
    if(report.vipPriority)card.append(node('strong',report.firstResponseAtMs?'VIP · Primeira resposta enviada':'VIP · Aguardando primeira resposta'));
    if(report.vipPriority&&!report.firstResponseAtMs&&report.vipResponseTargetAtMs){
      const target=new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Fortaleza'}).format(report.vipResponseTargetAtMs);
      card.append(node('p',(report.vipResponseTargetAtMs<Date.now()?'Meta interna vencida em ':'Meta interna de resposta até ')+target));
    }
    if(report.deliveryDelay)card.append(node('p','Prazo de entrega vencido'));
    card.append(reviewState,node('p',report.reason),open,thread,result);
    return card;
  },'Nenhuma denúncia aberta.');
  el('staffRefreshChatReports').onclick = loadChatReports;
  el('staffChatQueue').onclick=event=>{
    const button=event.target.closest('button[data-queue]');
    if(!button||button.dataset.queue===chatQueue)return;
    chatQueue=button.dataset.queue;
    el('staffChatQueue').querySelectorAll('button').forEach(control=>{
      if(control===button)control.setAttribute('aria-current','true');
      else control.removeAttribute('aria-current');
    });
    loadChatReports();
  };

  const areas = [...document.querySelectorAll('[data-staff-area]')];
  const loadArea = {roles:loadMembers,ownerPanel:window.ZuhStoreOwnerPanel.open,support:loadTickets,moderation:loadAds,identity:loadIdentityQueue,chatReview:loadChatReports};
  const loadedAreas = new Set();
  let activeArea;

  function selectArea(area) {
    if (area?.hidden) return;
    if (activeArea === 'support' && area?.dataset.staffArea !== 'support') {
      loadTickets.clear();
      loadedAreas.delete('support');
    }
    if (activeArea === 'ownerPanel' && area?.dataset.staffArea !== 'ownerPanel') {
      window.ZuhStoreOwnerPanel.clear();
      loadedAreas.delete('ownerPanel');
    }
    if (activeArea === 'moderation' && area?.dataset.staffArea !== 'moderation') {
      adQueueRevision++;
      adDetailRevision++;
      moderationAds = [];
      selectedAd = '';
      adDetail.replaceChildren();
      el('staffAds').replaceChildren();
      loadedAreas.delete('moderation');
    }
    if (activeArea === 'identity' && area?.dataset.staffArea !== 'identity') {
      identityRevision++;
      el('staffIdentityQueue').replaceChildren();
      loadedAreas.delete('identity');
    }
    if (activeArea === 'chatReview' && area?.dataset.staffArea !== 'chatReview') {
      loadChatReports.clear();
      loadedAreas.delete('chatReview');
    }
    activeArea = area?.dataset.staffArea;
    for (const button of areas) {
      const selected = button === area;
      el(button.getAttribute('aria-controls')).hidden = !selected;
      if (selected) button.setAttribute('aria-current','true');
      else button.removeAttribute('aria-current');
    }
    if (activeArea && !loadedAreas.has(activeArea)) {
      loadedAreas.add(activeArea);
      loadArea[activeArea]();
    }
  }

  areas.forEach(area => {area.onclick = () => selectArea(area);});
  firebase.auth().onAuthStateChanged(async user => {
    const version = ++revision;
    identityRevision++;
    el('staffTools').hidden = true;
    el('staffLogin').hidden = !!user;
    areas.forEach(area => {area.hidden = true;});
    selectArea();
    ownerAccess = false;
    roleSaving = false;
    loadedAreas.clear();
    roleForm.reset();
    clearRoleAccount();
    for (const [role, id] of [['identity','staffIdentityRole'],['chatReview','staffChatReviewRole']]) {
      el(id).hidden = true;
      roleForm.elements[role].disabled = true;
    }
    ['staffMembers','staffTickets','staffAds','staffIdentityQueue'].forEach(id => el(id).replaceChildren());
    status.textContent = user ? 'Consultando acesso…' : 'Entre com sua conta da GoathStore.';
    if (!user) return;
    try {
      const {owner,support,moderation,identity,identityAssignable,chatReview,chatReviewAssignable} = await api('me');
      if (version !== revision) return;
      ownerAccess = owner === true;
      const canAssignIdentity = owner === true && identityAssignable === true;
      el('staffIdentityRole').hidden = !canAssignIdentity;
      roleForm.elements.identity.disabled = !canAssignIdentity;
      const canAssignChatReview = owner === true && chatReviewAssignable === true;
      el('staffChatReviewRole').hidden = !canAssignChatReview;
      roleForm.elements.chatReview.disabled = !canAssignChatReview;
      const access = {roles:owner,ownerPanel:owner,support,moderation,identity,chatReview};
      for (const area of areas) area.hidden = access[area.dataset.staffArea] !== true;
      const firstArea = areas.find(area => !area.hidden);
      status.textContent = firstArea ? '' : 'Sua conta não tem acesso à central.';
      el('staffTools').hidden = !firstArea;
      const requestedArea = new URLSearchParams(location.search).get('area');
      selectArea(areas.find(area => !area.hidden && area.dataset.staffArea === requestedArea) || firstArea);
    } catch (error) {
      if (version === revision) status.textContent = publicErrorMessage(error);
    }
  });
})();
