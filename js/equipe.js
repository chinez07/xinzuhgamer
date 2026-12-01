(function () {
  const el = id => document.getElementById(id);
  const node = (tag, text) => Object.assign(document.createElement(tag), {textContent:text});
  const status = el('staffStatus');
  const roleForm = el('staffRoleForm');
  const roleNames = {support:'Suporte',moderation:'Moderação de anúncios',identity:'Verificação de identidade'};
  let revision = 0;

  async function api(path, body, group = 'staff') {
    const user = firebase.auth().currentUser;
    if (!user) throw Error('Entre novamente para continuar.');
    const response = await fetch('https://bloxzuh-pix.hskkaj48.workers.dev/market/' + group + '/' + path, {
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
    async function load(reset) {
      const version = revision;
      button.disabled = true;
      if (reset) {
        cursor = '';
        container.replaceChildren();
      }
      try {
        const data = await api(path + (cursor ? '?page=' + encodeURIComponent(cursor) : ''));
        if (version !== revision) return;
        cursor = data.nextPageToken;
        button.hidden = !cursor;
        data[field].forEach(item => container.append(render(item)));
        if (!container.firstChild && !cursor) container.textContent = empty;
      } catch (error) {
        if (version === revision) status.textContent = publicErrorMessage(error);
      } finally {
        if (version === revision) button.disabled = false;
      }
    }
    button.onclick = () => load(false);
    return () => load(true);
  }

  const loadMembers = bindPage('roles','staffMembers','staffMoreMembers','members', member => {
    const card = node('article','');
    const edit = node('button','Editar acessos');
    edit.className = 'action';
    edit.onclick = () => {
      el('staffUid').value = member.uid;
      for (const role of Object.keys(roleNames)) roleForm.elements[role].checked = member.roles.includes(role);
      el('staffUid').focus();
    };
    card.append(node('p',member.uid + ' · ' + (member.roles.map(role => roleNames[role]).join(', ') || 'Revogado')),edit);
    return card;
  },'Nenhum acesso atribuído.');

  const loadTickets = bindPage('support','staffTickets','staffMoreTickets','tickets', ticket => {
    const card = node('article','');
    card.append(node('h3',ticket.id),node('p',ticket.status === 'resolvido' ? 'Resolvida' : 'Em análise'),
      node('p',ticket.reason));
    if (ticket.orderId) card.append(node('p','Pedido ' + ticket.orderId));
    if (ticket.createdAtMs) card.append(node('time',new Date(ticket.createdAtMs).toLocaleString('pt-BR')));
    return card;
  },'Nenhuma solicitação.');

  roleForm.onsubmit = async event => {
    event.preventDefault();
    const version = revision;
    const button = event.submitter;
    button.disabled = true;
    try {
      await api('roles',{uid:el('staffUid').value.trim(),roles:Object.keys(roleNames).filter(role => roleForm.elements[role].checked && !roleForm.elements[role].disabled)});
      if (version !== revision) return;
      roleForm.reset();
      status.textContent = 'Acessos atualizados.';
      await loadMembers();
    } catch (error) {
      if (version === revision) status.textContent = publicErrorMessage(error);
    } finally {
      button.disabled = false;
    }
  };

  async function loadAds() {
    const version = revision;
    const container = el('staffAds');
    container.textContent = 'Carregando anúncios…';
    try {
      const {ads} = await api('moderation');
      if (version !== revision) return;
      container.textContent = ads.length ? '' : 'Nenhum anúncio disponível para revisão.';
      ads.forEach(ad => {
        const card = node('article','');
        const images = node('div','');
        images.className = 'review-images';
        ad.images.forEach(src => {
          if (typeof src !== 'string') return;
          let asset;
          try { asset = new URL(src); } catch { return; }
          const privateFrame = src.length <= 700000 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(src);
          const uploadedImage = asset.origin === 'https://i.ibb.co' && !asset.username && !asset.password;
          if (!privateFrame && !uploadedImage) return;
          const image = document.createElement('img');
          image.src = src;
          image.referrerPolicy = 'no-referrer';
          image.loading = 'lazy';
          image.alt = 'Imagem do anúncio';
          images.append(image);
        });
        const label = node('label','Motivo da decisão');
        const reason = document.createElement('textarea');
        reason.maxLength = 500;
        label.append(reason);
        const result = node('p','');
        result.setAttribute('role','status');
        card.append(node('h3',ad.title),node('p',ad.desc),node('p',[ad.subcategory,ad.section,ad.productType].filter(Boolean).join(' · ')),images,label,result);
        for (const [decision,text] of [['approved','Aprovar anúncio'],['rejected','Reprovar anúncio']]) {
          const button = node('button',text);
          button.className = 'action';
          button.onclick = async () => {
            const buttons = [...card.querySelectorAll('button')];
            buttons.forEach(control => control.disabled = true);
            try {
              await api('moderation',{id:ad.id,revision:ad.revision,reviewId:ad.reviewId,decision,reason:reason.value});
              card.replaceChildren(node('p',decision === 'approved' ? 'Anúncio aprovado.' : 'Anúncio reprovado.'));
            } catch (error) {
              result.textContent = publicErrorMessage(error);
              buttons.forEach(control => control.disabled = false);
            }
          };
          card.append(button);
        }
        container.append(card);
      });
    } catch (error) {
      if (version === revision) container.textContent = publicErrorMessage(error);
    }
  }
  el('staffRefreshAds').onclick = loadAds;

  let identityRevision = 0;
  async function loadIdentityQueue() {
    const version = ++identityRevision;
    const queue = el('staffIdentityQueue');
    queue.textContent = 'Consultando solicitações…';
    try {
      const {reviews} = await api('queue',undefined,'identity');
      if (version !== identityRevision) return;
      queue.textContent = reviews.length ? '' : 'Nenhuma solicitação aguardando revisão.';
      for (const {uid,requestId,createdAtMs} of reviews) {
        const card = node('article','');
        const files = node('div','');
        files.className = 'review-images identity-photos';
        const notice = node('p','');
        notice.setAttribute('role','status');
        const toggle = node('button','Abrir fotos');
        toggle.className = 'action';
        const decisionForm = document.createElement('form');
        decisionForm.hidden = true;
        const reasonLabel = node('label','Motivo para o vendedor em caso de reprovação');
        const reason = document.createElement('textarea');
        reason.maxLength = 300;
        reasonLabel.append(reason);
        decisionForm.append(reasonLabel);
        for (const [value,label] of [['approved','Aprovar identidade'],['rejected','Reprovar envio']]) {
          const button = node('button',label);
          button.className = 'action';
          button.value = value;
          decisionForm.append(button);
        }
        toggle.onclick = async () => {
          if (!decisionForm.hidden) {
            files.replaceChildren();
            decisionForm.reset();
            decisionForm.hidden = true;
            toggle.textContent = 'Abrir fotos';
            return;
          }
          queue.querySelectorAll('article .identity-photos').forEach(group => {
            if (group !== files && !group.parentElement.querySelector('form').hidden) group.parentElement.querySelector('button').click();
          });
          toggle.disabled = true;
          notice.textContent = 'Carregando documentos…';
          try {
            const photos = await api('photos',{uid,requestId},'identity');
            if (version !== identityRevision || !card.isConnected) return;
            const images = [['document','Documento com foto'],['selfie','Selfie']].map(([field,alt]) => {
              const image = document.createElement('img');
              image.alt = alt;
              image.src = 'data:image/jpeg;base64,' + photos[field];
              return image;
            });
            const loaded = await Promise.allSettled(images.map(image => image.decode()));
            if (version !== identityRevision || !card.isConnected) return;
            const ready = loaded.every(result => result.status === 'fulfilled');
            files.append(...images.filter((image,index) => loaded[index].status === 'fulfilled'));
            decisionForm.querySelector('[value=approved]').disabled = !ready;
            toggle.textContent = 'Ocultar fotos';
            decisionForm.hidden = false;
            notice.textContent = ready ? 'Confira se o documento está legível e se o rosto corresponde à selfie.' :
              'Uma das fotos não abriu. Reprove o envio e peça uma nova imagem.';
          } catch (error) {
            notice.textContent = publicErrorMessage(error);
          } finally {
            toggle.disabled = false;
          }
        };
        decisionForm.onsubmit = async event => {
          event.preventDefault();
          const decision = event.submitter.value;
          if (decision === 'rejected' && !reason.value.trim()) {
            notice.textContent = 'Informe o motivo da reprovação.';
            reason.focus();
            return;
          }
          const buttons = [...card.querySelectorAll('button:not(:disabled)')];
          buttons.forEach(button => button.disabled = true);
          try {
            await api('decision',{uid,requestId,decision,reason:reason.value},'identity');
            card.replaceChildren(node('p','Decisão registrada. As fotos foram descartadas.'));
          } catch (error) {
            notice.textContent = publicErrorMessage(error);
            buttons.forEach(button => button.disabled = false);
          }
        };
        card.append(node('h3',uid),node('p',new Date(createdAtMs).toLocaleString('pt-BR')),toggle,files,notice,decisionForm);
        queue.append(card);
      }
    } catch (error) {
      if (version === identityRevision) queue.textContent = publicErrorMessage(error);
    }
  }
  el('staffRefreshIdentity').onclick = loadIdentityQueue;

  const areas = [...document.querySelectorAll('[data-staff-area]')];
  const loadArea = {roles:loadMembers,support:loadTickets,moderation:loadAds,identity:loadIdentityQueue};
  const loadedAreas = new Set();
  let activeArea;

  function selectArea(area) {
    if (area?.hidden) return;
    if (activeArea === 'identity' && area?.dataset.staffArea !== 'identity') {
      identityRevision++;
      el('staffIdentityQueue').replaceChildren();
      loadedAreas.delete('identity');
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
    loadedAreas.clear();
    roleForm.reset();
    el('staffIdentityRole').hidden = true;
    roleForm.elements.identity.disabled = true;
    ['staffMembers','staffTickets','staffAds','staffIdentityQueue'].forEach(id => el(id).replaceChildren());
    status.textContent = user ? 'Consultando acesso…' : 'Entre com sua conta da ZuhStore.';
    if (!user) return;
    try {
      const {owner,support,moderation,identity,identityAssignable} = await api('me');
      if (version !== revision) return;
      const canAssignIdentity = owner === true && identityAssignable === true;
      el('staffIdentityRole').hidden = !canAssignIdentity;
      roleForm.elements.identity.disabled = !canAssignIdentity;
      const access = {roles:owner,support,moderation,identity};
      for (const area of areas) area.hidden = access[area.dataset.staffArea] !== true;
      const firstArea = areas.find(area => !area.hidden);
      status.textContent = firstArea ? '' : 'Sua conta não tem acesso à central.';
      el('staffTools').hidden = !firstArea;
      selectArea(firstArea);
    } catch (error) {
      if (version === revision) status.textContent = publicErrorMessage(error);
    }
  });
})();
