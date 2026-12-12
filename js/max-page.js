// JavaScript / max-page.js / navegadores atuais / compra e configuração do Clube MAX.
(function () {
  var api = BloxzuhMax.api;
  var uid = '', revision = 0, polling = null, paymentId = '', cover = '', salesEnabled = false, memberActive = false, membershipTimer = null;
  var pendingPix = false, pixCountdown = null, checkoutPrice = 45;
  var theme = BloxzuhStoreTheme.normalize(), backgroundJobs = 0;
  var days = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
  function el(id) {return document.getElementById(id);}
  function message(text, error) {el('maxMessage').hidden = !text; el('maxMessage').textContent = text; el('maxMessage').className = 'max-message' + (error ? ' error' : '');}
  function paymentStatus(value) {return ({pending: 'aguardando pagamento', in_process: 'em análise', approved: 'aprovado', rejected: 'recusado', cancelled: 'cancelado', expired: 'vencido', refunded: 'estornado', charged_back: 'contestado', test_payment: 'pagamento de teste'})[value] || 'aguardando confirmação';}
  function date(value) {return new Date(value).toLocaleString('pt-BR', {timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short'});}
  function requestKey() {return 'bloxzuh-max-checkout-' + uid;}
  function clearRequest() {try {localStorage.removeItem(requestKey());} catch (e) {}}
  function requestId() {
    var id = ''; try {id = localStorage.getItem(requestKey()) || '';} catch (e) {}
    if (!id) {id = crypto.randomUUID(); try {localStorage.setItem(requestKey(), id);} catch (e) {}}
    return id;
  }
  function scheduleFields(value) {
    var box = el('maxSchedule'); box.textContent = '';
    days.forEach(function (day, i) {
      var selected = value && value.length === 7 ? value[i] : {open: i > 0 && i < 6, start: '09:00', end: '18:00'};
      var row = document.createElement('div'); row.className = 'max-schedule-row';
      var label = document.createElement('label');
      var check = document.createElement('input'); check.type = 'checkbox'; check.checked = selected.open; check.dataset.maxDay = i;
      label.appendChild(check); label.appendChild(document.createTextNode(' ' + day)); row.appendChild(label);
      ['start', 'end'].forEach(function (kind) {var input = document.createElement('input'); input.type = 'time'; input.value = selected[kind] || (kind === 'start' ? '09:00' : '18:00'); input.dataset.maxTime = kind; input.disabled = !check.checked; input.setAttribute('aria-label', (kind === 'start' ? 'Abertura ' : 'Encerramento ') + day); row.appendChild(input);});
      check.addEventListener('change', function () {row.querySelectorAll('input[type=time]').forEach(function (input) {input.disabled = !check.checked;});});
      box.appendChild(row);
    });
  }
  function previewTheme() {
    theme.accent = el('maxAccent').value;
    theme.panelColor = el('maxPanelColor').value;
    theme.panelTransparency = Number(el('maxPanelTransparency').value);
    el('maxPanelTransparencyValue').textContent = theme.panelTransparency + '%';
    BloxzuhStoreTheme.apply(el('maxThemePreview'), theme);
    el('maxThemePreviewName').textContent = el('maxShopName').value || 'Minha loja MAX';
    document.querySelectorAll('[data-max-accent]').forEach(function (button) {button.setAttribute('aria-pressed', String(button.dataset.maxAccent === theme.accent));});
  }
  function showBackgrounds() {
    ['Desktop', 'Mobile'].forEach(function (kind) {
      var image = el('maxBackground' + kind + 'Preview'), value = theme['background' + kind];
      image.hidden = !value;
      if (value) image.src = value; else image.removeAttribute('src');
    });
    previewTheme();
  }
  el('maxAccent').addEventListener('input', previewTheme);
  el('maxPanelColor').addEventListener('input', previewTheme);
  el('maxPanelTransparency').addEventListener('input', previewTheme);
  el('maxResetPanels').addEventListener('click', function () {el('maxPanelColor').value = '#16161f'; el('maxPanelTransparency').value = '4'; previewTheme();});
  el('maxShopName').addEventListener('input', previewTheme);
  document.querySelectorAll('[data-max-accent]').forEach(function (button) {button.addEventListener('click', function () {el('maxAccent').value = button.dataset.maxAccent; previewTheme();});});
  el('maxResetAccent').addEventListener('click', function () {el('maxAccent').value = '#a78bfa'; previewTheme();});
  ['Desktop', 'Mobile'].forEach(function (kind) {
    el('maxRemoveBackground' + kind).addEventListener('click', function () {theme['background' + kind] = ''; showBackgrounds();});
    el('maxBackground' + kind).addEventListener('change', async function (event) {
      var file = event.target.files && event.target.files[0], expected = revision;
      if (!file || !uid) return;
      if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 5 * 1024 * 1024) {message('O fundo deve ser JPG, PNG ou WebP de até 5 MB.', true); event.target.value = ''; return;}
      backgroundJobs++; el('maxSave').disabled = true;
      try {
        var source = await new Promise(function (resolve, reject) {var reader = new FileReader(); reader.onload = function () {resolve(reader.result);}; reader.onerror = reject; reader.readAsDataURL(file);});
        var image = new Image(); await new Promise(function (resolve, reject) {image.onload = resolve; image.onerror = reject; image.src = source;});
        var limit = kind === 'Desktop' ? 1600 : 1280, scale = Math.min(1, limit / Math.max(image.width, image.height));
        var canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(image.width * scale)); canvas.height = Math.max(1, Math.round(image.height * scale));
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
        var output = canvas.toDataURL('image/jpeg', .78);
        if (output.length > 500000) output = canvas.toDataURL('image/jpeg', .5);
        if (output.length > 500000) output = canvas.toDataURL('image/jpeg', .3);
        if (output.length > 500000) throw new Error('Escolha uma imagem mais simples para o fundo.');
        if (expected !== revision) return;
        theme['background' + kind] = output; showBackgrounds();
        message('Fundo pronto na prévia. Clique em “Salvar loja e perfil” para publicar.');
      } catch (e) {if (expected === revision) message(e.message || 'Não foi possível preparar o fundo.', true);}
      finally {backgroundJobs--; el('maxSave').disabled = backgroundJobs > 0; event.target.value = '';}
    });
  });
  function scheduleMembershipRefresh(member) {
    clearTimeout(membershipTimer); membershipTimer = null;
    if (!member.active || !Number.isFinite(member.expiresAt)) return;
    var expected = revision;
    membershipTimer = setTimeout(function () {
      if (expected !== revision || !uid) return;
      if (Date.now() < member.expiresAt) {scheduleMembershipRefresh(member); return;}
      reloadAccount(expected).catch(function () {scheduleMembershipRefresh(member);});
    }, Math.min(2147483647, Math.max(15000,member.expiresAt - Date.now() + 1000)));
  }
  function setMemberAction(text) {
    document.querySelectorAll('[data-max-member-action]').forEach(function (link) {link.textContent = text;});
  }
  function updateCheckout() {
    el('maxCheckout').hidden = memberActive || !salesEnabled || pendingPix;
    el('maxGenerate').disabled = memberActive || !salesEnabled || pendingPix;
  }
  function showPendingPix(pending) {
    pendingPix = !!pending;
    el('maxPending').hidden = !pending;
    el('maxCheckExisting').hidden = !pending;
    if (pending) {
      paymentId = pending.payment_id;
      el('maxPending').textContent = 'Você tem um Pix pendente. Consulte a cobrança antes de gerar outro Pix.';
    }
    updateCheckout();
  }
  function renderMember(data) {
    var member = data.member;
    var active = memberActive = !!member.active;
    var canStartTrial = !active && data.trialEligible === true;
    scheduleMembershipRefresh(member);
    el('maxSettings').hidden = !active;
    el('maxTrial').hidden = !canStartTrial;
    el('maxState').textContent = active ? (member.testAccess ? 'MAX ativo · Teste gratuito até ' : 'MAX ativo · Assinatura até ') + date(member.expiresAt) + ' · horário de Brasília' : 'Sua conta ainda não tem uma assinatura MAX ativa.';
    if (active) {el('maxPayment').hidden = true; clearInterval(polling); polling = null; clearInterval(pixCountdown); pixCountdown = null;}
    setMemberAction(active ? 'MAX ativo · Gerenciar' : canStartTrial ? 'Experimentar 10 dias grátis' : salesEnabled ? 'Assinar o MAX' : 'Minha assinatura MAX');
    var nextPrice = data.checkoutPrice === 2 ? 2 : 45;
    if (nextPrice !== checkoutPrice) el('maxAgree').checked = false;
    checkoutPrice = nextPrice;
    var amount = 'R$ ' + checkoutPrice;
    el('maxCheckoutTitle').textContent = 'Pix de ' + amount + ' · 30 dias';
    el('maxAgreePrice').textContent = amount;
    el('maxGenerate').textContent = 'Gerar Pix de ' + amount + ' · 30 dias';
    el('maxRenewNote').textContent = active ? 'Seus benefícios estão ativos. A opção de assinar ou renovar será liberada após o vencimento. Não há cobrança automática.' : 'Assine ou renove por ' + amount + ' por 30 dias. O período começa na aprovação do Pix, sem cobrança automática.';
    if (active) {
      var settings = data.settings || member;
      el('maxShopName').value = settings.shopName || firebase.auth().currentUser.displayName || '';
      el('maxOffline').value = settings.offlineMessage || '';
      cover = settings.cover || '';
      theme = BloxzuhStoreTheme.normalize(settings.theme || member.theme);
      el('maxAccent').value = theme.accent; el('maxPanelColor').value = theme.panelColor; el('maxPanelTransparency').value = String(theme.panelTransparency); showBackgrounds();
      el('maxCoverPreview').hidden = !cover;
      if (cover) el('maxCoverPreview').src = cover; else el('maxCoverPreview').removeAttribute('src');
      scheduleFields(settings.schedule);
      el('maxMyStore').href = 'loja.html?uid=' + encodeURIComponent(uid);
      el('maxMyProfile').href = 'perfil.html?uid=' + encodeURIComponent(uid);
    }
    var pending = !active && (data.payments || []).find(function (p) {return ['pending', 'in_process', 'authorized'].indexOf(p.status) >= 0;});
    showPendingPix(pending);
    if (!active && !pending && data.payments && data.payments[0] && data.payments[0].status === 'expired') {
      clearRequest();
      showExpiredPix();
    }
  }
  async function reloadAccount(expected) {
    var data = await api('me', {auth: true});
    if (expected !== revision) return;
    renderMember(data);
  }
  el('maxStartTrial').addEventListener('click', async function () {
    if (!uid) return;
    var expected = revision;
    el('maxStartTrial').disabled = true;
    try {
      await api('trial', {auth: true, method: 'POST', body: {}});
      if (expected !== revision) return;
      await reloadAccount(expected);
      if (expected === revision) message('Seus 10 dias grátis começaram! Personalize sua loja abaixo. Não há cobrança automática.');
    } catch (e) {if (expected === revision) {message(e.message, true); if (e.status === 409) await reloadAccount(expected);}}
    finally {el('maxStartTrial').disabled = false;}
  });
  async function checkPayment(resume) {
    if (!paymentId || !uid) return;
    var expected = revision, requestedPayment = paymentId;
    var data = await api('payment?id=' + encodeURIComponent(requestedPayment) + (resume ? '&resume=1' : ''), {auth: true});
    if (expected !== revision || requestedPayment !== paymentId) return;
    if (!el('maxPixPayable').hidden) {
      el('maxPaymentState').textContent = 'Status do Pix: ' + paymentStatus(data.status);
    }
    if (data.status === 'approved' && data.member.active) {
      clearInterval(polling); polling = null; clearInterval(pixCountdown); pixCountdown = null; clearRequest();
      message('Pagamento confirmado! Agora personalize sua loja MAX.');
      el('maxPayment').hidden = true;
      await reloadAccount(expected);
    } else if (['rejected', 'cancelled', 'expired', 'refunded', 'charged_back', 'test_payment'].indexOf(data.status) >= 0) {
      clearInterval(polling); polling = null; clearRequest();
      if (data.status === 'expired') {
        showExpiredPix();
        message('');
      } else {
        clearInterval(pixCountdown); pixCountdown = null;
        el('maxPayment').hidden = true;
        message('Este Pix não ativou a assinatura. Status: ' + paymentStatus(data.status) + '.', true);
      }
      await reloadAccount(expected);
    } else if (resume) {
      if (data.qrCode || data.qrBase64) {
        message('');
        showPayment(data);
      } else {
        var expiration = Date.parse(data.expiresAt || '');
        if (Number.isFinite(expiration) && expiration <= Date.now()) showExpiredPix();
        else message('Status do Pix: ' + paymentStatus(data.status) + '.');
      }
    }
  }
  function showExpiredPix() {
    clearInterval(pixCountdown); pixCountdown = null;
    el('maxPayment').hidden = false;
    el('maxPixPayable').hidden = true;
    el('maxQr').removeAttribute('src');
    el('maxPixCode').value = '';
    el('maxPaymentTitle').textContent = 'Pix expirado';
    el('maxPixExpiry').textContent = '00:00';
    el('maxPixExpiry').classList.add('expired');
    el('maxPaymentState').textContent = 'O prazo para pagar terminou.';
  }
  function showPayment(data) {
    paymentId = data.paymentId;
    showPendingPix({payment_id:data.paymentId});
    el('maxPayment').hidden = false;
    el('maxPaymentTitle').textContent = data.price ? 'Pix de R$ ' + data.price + ' · Pague pelo aplicativo do seu banco' : 'Pague pelo aplicativo do seu banco';
    el('maxPixPayable').hidden = false;
    el('maxQr').hidden = !data.qrBase64;
    if (data.qrBase64) el('maxQr').src = 'data:image/png;base64,' + data.qrBase64;
    el('maxPixCode').value = data.qrCode || '';
    el('maxPaymentState').textContent = 'Aguardando pagamento. A assinatura só será ativada após a confirmação.';
    var expiration = Date.parse(data.expiresAt || '');
    var timer = el('maxPixExpiry');
    clearInterval(pixCountdown); pixCountdown = null;
    timer.textContent = '';
    timer.classList.remove('expired');
    clearInterval(polling);
    var refreshing = false;
    function refreshPix() {
      if (refreshing) return;
      refreshing = true;
      return checkPayment().catch(function () {
        if (pendingPix && !el('maxPixPayable').hidden) el('maxPaymentState').textContent = 'Não foi possível consultar agora. Use “Consultar Pix pendente”.';
      }).finally(function () {refreshing = false;});
    }
    function tick() {
      var seconds = Math.ceil((expiration - Date.now()) / 1000);
      if (seconds <= 0) {
        showExpiredPix();
        refreshPix();
      } else {
        timer.textContent = 'Pague em até ' + String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
      }
    }
    polling = setInterval(function () {
      if (document.visibilityState === 'visible') refreshPix();
    }, 7000);
    if (Number.isFinite(expiration)) {pixCountdown = setInterval(tick, 1000); tick();}
    el('maxPayment').scrollIntoView({behavior: 'smooth', block: 'start'});
  }
  el('maxCheckoutForm').addEventListener('submit', async function (event) {
    event.preventDefault();
    if (!uid || pendingPix) return;
    if (memberActive) {message('Seu MAX já está ativo. A renovação será liberada após o vencimento.'); return;}
    var expected = revision;
    el('maxGenerate').disabled = true; message('Gerando seu Pix de R$ ' + checkoutPrice + '…');
    try {
      var data = await api('checkout', {auth: true, method: 'POST', body: {requestId: requestId(), cpf: el('maxCPF').value, acceptedTerms: el('maxAgree').checked, expectedPrice: checkoutPrice}});
      if (expected !== revision) return;
      el('maxCPF').value = '';
      message('Pix gerado. Confira o valor e pague no aplicativo do seu banco.');
      if (data.qrCode || data.qrBase64) showPayment(data);
      else {paymentId = data.paymentId; await checkPayment(true);}
    } catch (e) {if (expected !== revision) return; if (e.status === 409) {clearRequest(); await reloadAccount(expected).catch(function () {});} message(e.message, true);} finally {if (expected === revision) updateCheckout();}
  });
  [el('maxCheckNow'), el('maxCheckExisting')].forEach(function (button) {button.addEventListener('click', async function () {
    button.disabled = true; try {await checkPayment(button === el('maxCheckExisting'));} catch (e) {message(e.message, true);} finally {button.disabled = false;}
  });});
  el('maxCopy').addEventListener('click', async function () {
    try {await navigator.clipboard.writeText(el('maxPixCode').value); el('maxCopy').textContent = 'Código copiado';}
    catch (e) {el('maxPixCode').focus(); el('maxPixCode').select(); message('Selecione e copie o código Pix acima.');}
  });
  el('maxCoverFile').addEventListener('change', async function (event) {
    var file = event.target.files && event.target.files[0];
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 5 * 1024 * 1024) {message('A capa deve ser JPG, PNG ou WebP de até 5 MB.', true); event.target.value = ''; return;}
    try {
      var data = await new Promise(function (resolve, reject) {var reader = new FileReader(); reader.onload = function () {resolve(reader.result);}; reader.onerror = reject; reader.readAsDataURL(file);});
      var image = new Image();
      await new Promise(function (resolve, reject) {image.onload = resolve; image.onerror = reject; image.src = data;});
      var canvas = document.createElement('canvas'); canvas.width = 1200; canvas.height = 360;
      var scale = Math.max(canvas.width / image.width, canvas.height / image.height);
      canvas.getContext('2d').drawImage(image, (canvas.width - image.width * scale) / 2, (canvas.height - image.height * scale) / 2, image.width * scale, image.height * scale);
      cover = canvas.toDataURL('image/jpeg', .72);
      if (cover.length > 350000) cover = canvas.toDataURL('image/jpeg', .4);
      if (cover.length > 350000) throw new Error('A imagem continua muito grande. Escolha uma capa mais simples.');
      el('maxCoverPreview').src = cover; el('maxCoverPreview').hidden = false;
      message('Prévia da capa pronta. Clique em “Salvar loja e perfil” para publicá-la.');
    } catch (e) {message(e.message || 'Não foi possível abrir essa imagem.', true);} finally {event.target.value = '';}
  });
  el('maxRemoveCover').addEventListener('click', function () {cover = ''; el('maxCoverPreview').hidden = true; el('maxCoverPreview').removeAttribute('src');});
  el('maxSettingsForm').addEventListener('submit', async function (event) {
    event.preventDefault(); if (backgroundJobs) return; var expected = revision; el('maxSave').disabled = true;
    try {
      var schedule = [...el('maxSchedule').children].map(function (row) {return {open: row.querySelector('input[type=checkbox]').checked, start: row.querySelector('[data-max-time=start]').value, end: row.querySelector('[data-max-time=end]').value};});
      await api('profile', {method: 'PUT', auth: true, body: {shopName: el('maxShopName').value, cover: cover, schedule: schedule, offlineMessage: el('maxOffline').value, theme: theme}});
      if (expected === revision) message('Sua loja e seu perfil MAX foram salvos e já estão disponíveis.');
    } catch (e) {message(e.message, true);} finally {el('maxSave').disabled = false;}
  });
  var configuration = api('config').then(function (config) {
    salesEnabled = config.salesEnabled;
    var price = 'R$ ' + (config.price === 2 ? 2 : 45);
    el('maxPublicPrice').textContent = price;
    document.querySelectorAll('[data-max-sales-status]').forEach(function (element) {element.textContent = salesEnabled ? 'Clube MAX disponível' : 'Assinaturas temporariamente indisponíveis';});
    el('maxSalesNote').textContent = salesEnabled ? price + ' por 30 dias, com pagamento manual.' : 'Estamos finalizando a ativação das assinaturas. Nenhuma cobrança pode ser gerada por enquanto.';
  }).catch(function () {el('maxSalesNote').textContent = 'O Clube MAX está temporariamente indisponível. Tente novamente mais tarde.';});
  auth.onAuthStateChanged(async function (user) {
    revision++; clearTimeout(membershipTimer); membershipTimer = null; memberActive = false; pendingPix = false; el('maxCheckout').hidden = true; el('maxGenerate').disabled = true; var expected = revision; uid = user ? user.uid : ''; theme = BloxzuhStoreTheme.normalize(); el('maxAccent').value = theme.accent; el('maxPanelColor').value = theme.panelColor; el('maxPanelTransparency').value = String(theme.panelTransparency); showBackgrounds(); clearInterval(polling); polling = null; clearInterval(pixCountdown); pixCountdown = null; paymentId = ''; cover = '';
    el('maxCPF').value = ''; el('maxAgree').checked = false;
    setMemberAction(user ? 'Minha assinatura MAX' : 'Entrar para ver opções');
    el('maxAccountLoading').hidden = true;
    el('maxManagement').hidden = !user; el('maxGuest').hidden = !!user;
    el('maxPayment').hidden = true; el('maxSettings').hidden = true; el('maxTrial').hidden = true; message('');
    el('maxRenewNote').textContent = '';
    el('maxPending').hidden = true; el('maxCheckExisting').hidden = true;
    if (!user) return;
    el('maxState').textContent = 'Consultando sua assinatura…';
    try {
      await configuration;
      if (expected === revision) await reloadAccount(expected);
    } catch (e) {
      if (expected !== revision) return;
      el('maxState').textContent = 'Não foi possível consultar sua assinatura.';
      message(e.message, true);
    }
  });
})();
