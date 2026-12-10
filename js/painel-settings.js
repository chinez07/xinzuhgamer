// JavaScript / painel-settings.js / navegadores atuais / configurações da própria conta no painel.
(function () {
  'use strict';
  var revision = 0, loaded = false, loading = false, identityNoticeVersion = 0;
  var accountCodeLoading = false;
  var identityRequest = 0, identitySending = false, stopIdentityWatch;
  const identityInputs = ['sellerIdentityDocument','sellerIdentityDocumentBack','sellerIdentitySelfie','sellerIdentityNotice'];
  function el(id) {return document.getElementById(id);}
  function me() {return firebase.auth().currentUser;}
  function same(uid, version) {var user = me(); return user && user.uid === uid && version === revision;}
  function message(id, text, error) {el(id).textContent = text; el(id).classList.toggle('error', !!error);}
  function errorText(error) {
    var codes = {'auth/requires-recent-login':'Saia e entre novamente para confirmar sua identidade; depois tente outra vez.', 'auth/too-many-requests':'Aguarde um pouco antes de tentar novamente.', 'auth/network-request-failed':'Não foi possível conectar. Confira sua internet.', 'auth/weak-password':'A senha precisa ter pelo menos 6 caracteres.', 'permission-denied':'Não foi possível salvar seus dados. Entre novamente e tente outra vez.'};
    return codes[error.code] || 'Não foi possível concluir agora. Tente novamente.';
  }
  function providers(user) {return (user.providerData || []).map(function (provider) {return provider.providerId;});}
  function verificationTag(id, text, verified) {
    el(id).textContent=text;
    el(id).classList.toggle('verified',verified);
  }
  function renderIdentity(result,user) {
    var status=result.status;
    var copy={approved:['Aprovada','Sua identidade foi aprovada. O envio de documentos está encerrado.'],in_review:['Em análise','Recebemos suas fotos. O resultado da revisão aparecerá aqui.'],rejected:['Não aprovada',result.reason||'Envie novas fotos da frente e do verso da identidade e uma selfie.'],expired:['Expirada','O prazo de análise encerrou. Envie novas fotos.'],not_started:['Pendente','Envie a frente e o verso da sua identidade e uma selfie.']};
    var view=result.available||status==='approved'||status==='in_review'?copy[status]:null;
    if(!view)view=['Indisponível','A verificação por documento e selfie ainda não está disponível.'];
    if(result.canSubmit===false&&status!=='approved'&&status!=='in_review') {
      view=['Envio indisponível','Esta conta administra as verificações. O envio de fotos é feito pela conta do vendedor.'];
    }
    verificationTag('sellerIdentityStatus',view[0],status==='approved');
    el('sellerIdentityNote').textContent=view[1];
    var button=el('sellerIdentityStart');
    const eligible=result.available&&result.canSubmit!==false&&result.mode==='manual'&&identityNoticeVersion===4&&
      user.emailVerified&&['not_started','rejected','expired'].includes(status);
    el('sellerIdentityDataLink').hidden=!eligible||result.accountDataReady===true;
    button.hidden=!eligible||result.accountDataReady!==true;
    if(button.hidden)clearIdentityForm();
    if(status==='in_review')watchIdentity(user);
    else {
      stopIdentityWatch?.();
      stopIdentityWatch=undefined;
    }
  }
  function watchIdentity(user) {
    if(stopIdentityWatch)return;
    const version=revision, reference=firebase.firestore().collection('identityVerifications').doc(user.uid);
    if(typeof reference.onSnapshot!=='function')return;
    stopIdentityWatch=reference.onSnapshot({includeMetadataChanges:true},snapshot=>{
      if(!same(user.uid,version)||snapshot.metadata.fromCache||snapshot.data()?.status==='in_review')return;
      loadIdentity(user);
    },()=>{stopIdentityWatch=undefined;});
  }
  function setIdentitySending(sending) {
    identitySending=sending;
    const button=el('sellerIdentitySubmit');
    button.disabled=sending;
    button.textContent=sending?'Enviando…':'Enviar para revisão';
    el('sellerIdentityStart').disabled=sending;
    el('sellerIdentityForm').setAttribute('aria-busy',String(sending));
    identityInputs.forEach(id=>{el(id).disabled=sending;});
  }
  function clearIdentityForm() {
    var form=el('sellerIdentityForm');
    form.reset();
    form.hidden=true;
    el('sellerIdentityStart').setAttribute('aria-expanded','false');
  }
  async function identityPhoto(file) {
    if(!file||file.size>15*1024*1024)throw Error('Escolha uma imagem de até 15 MB.');
    var image;
    try{image=await createImageBitmap(file);}catch{throw Error('Escolha uma imagem JPEG, PNG ou WebP que possa ser aberta.');}
    var canvas=document.createElement('canvas');
    try{
      for(var size of [1400,1120,900]){
        var ratio=Math.min(1,size/Math.max(image.width,image.height));
        canvas.width=Math.max(1,Math.round(image.width*ratio));
        canvas.height=Math.max(1,Math.round(image.height*ratio));
        var context=canvas.getContext('2d',{alpha:false});
        context.drawImage(image,0,0,canvas.width,canvas.height);
        var data=canvas.toDataURL('image/jpeg',0.8).split(',')[1];
        if(data&&data.length<=Math.floor(240*1024/3)*4)return data;
      }
    } finally {image.close();canvas.width=canvas.height=1;}
    throw Error('A câmera gerou uma imagem grande demais. Tire outra foto com boa iluminação.');
  }
  async function loadIdentity(user) {
    if(identitySending)return;
    var version=revision, uid=user.uid, request=++identityRequest;
    const current=()=>same(uid,version)&&request===identityRequest&&!identitySending;
    verificationTag('sellerIdentityStatus','Consultando…',false);
    el('sellerIdentityStart').hidden=true;
    el('sellerIdentityDataLink').hidden=true;
    el('sellerIdentityNote').textContent='';
    var continueLink=el('sellerVerificationContinue');
    var publishNote=el('sellerPublishRequirements');
    continueLink.hidden=true;
    publishNote.textContent=user.emailVerified?'':'Confirme seu e-mail para continuar.';
    if(user.emailVerified&&typeof fsAdEligibility==='function'){
      fsAdEligibility(user).then(result=>{
        if(!current())return;
        continueLink.hidden=!result.allowed;
        publishNote.textContent=result.allowed?'Sua conta pode criar anúncios.':result.reason==='review'
          ?'Aguarde a aprovação dos seus documentos para criar anúncios.'
          :'A aprovação do documento e da selfie é necessária para criar anúncios.';
      }).catch(()=>{
        if(current())publishNote.textContent='Não foi possível conferir a liberação para anunciar. Atualize a verificação e tente novamente.';
      });
    }
    try {
      var result=typeof bloxzuhMarketApi==='function'?await bloxzuhMarketApi('/market/identity/status').catch(()=>({available:false})):null;
      if(!current())return;
      if(result?.mode==='manual'){
        identityNoticeVersion=result.noticeVersion||0;
        renderIdentity(result,user);return;
      }
      var doc=await firebase.firestore().collection('identityVerifications').doc(uid).get({source:'server'});
      if(current())renderIdentity({status:doc.exists?doc.data().status:''},user);
    } catch(error) {
      if(!current())return;
      verificationTag('sellerIdentityStatus','Falha na consulta',false);
      el('sellerIdentityNote').textContent='Use Atualizar verificação para consultar de novo.';
    }
  }
  el('sellerIdentityStart').addEventListener('click',function(){
    var form=el('sellerIdentityForm');
    if(form.hidden){form.hidden=false;this.setAttribute('aria-expanded','true');el('sellerIdentityDocument').focus();}
    else clearIdentityForm();
  });
  el('sellerIdentityForm').addEventListener('submit',async function(event){
    event.preventDefault();
    var user=me(), version=revision, noticeVersion=identityNoticeVersion;
    if(!user?.emailVerified||noticeVersion!==4||!el('sellerIdentityNotice').checked||identitySending||this.hidden)return;
    identityRequest++;
    message('sellerIdentityFeedback','');
    setIdentitySending(true);
    verificationTag('sellerIdentityStatus','Enviando…',false);
    el('sellerIdentityNote').textContent='Aguarde enquanto preparamos e enviamos as fotos.';
    try{
      var photos=await Promise.all(identityInputs.slice(0,3).map(id=>identityPhoto(el(id).files[0])));
      if(!same(user.uid,version))return;
      var result=await bloxzuhMarketApi('/market/identity/submit',{document:photos[0],documentBack:photos[1],selfie:photos[2],noticeVersion:noticeVersion});
      if(!same(user.uid,version))return;
      renderIdentity(result,user);
      el('sellerVerificationContinue').hidden=true;
      el('sellerPublishRequirements').textContent='Aguarde a conclusão da análise para conferir se sua conta pode anunciar.';
    }catch(error){
      if(!same(user.uid,version))return;
      message('sellerIdentityFeedback',publicErrorMessage(error,'Não foi possível enviar. Tente novamente.'),true);
      setIdentitySending(false);
      await loadIdentity(user);
    }
    finally{if(same(user.uid,version))setIdentitySending(false);}
  });
  function render(user) {
    var ids = providers(user), labels = ids.map(function (id) {return id === 'google.com' ? 'Google' : (id === 'password' ? 'E-mail e senha' : id);});
    el('sellerDataEmail').value = user.email || '';
    el('sellerProviders').textContent = labels.join(' · ') || 'Não informado';
    el('sellerSecurityMethods').textContent = labels.join(' · ') || 'Não informado';
    var created = Date.parse(user.metadata && user.metadata.creationTime || '');
    el('sellerJoined').textContent = Number.isFinite(created) ? new Date(created).toLocaleDateString('pt-BR', {timeZone:'America/Sao_Paulo'}) : 'Não informado';
    el('sellerVerificationEmail').textContent = user.email || 'Nenhum e-mail cadastrado.';
    el('sellerEmailStatus').textContent = user.emailVerified ? 'Confirmado' : 'Pendente';
    el('sellerEmailStatus').classList.toggle('verified', !!user.emailVerified);
    el('sellerVerificationNote').textContent = user.emailVerified ? 'O endereço de e-mail desta conta está confirmado.' : 'Confirme seu endereço pelo link enviado ao e-mail e depois atualize esta verificação.';
    el('sellerSendVerification').hidden = !user.email || user.emailVerified;
    verificationTag('sellerProfileStatus',user.displayName?'Preenchidos':'Incompletos',!!user.displayName);
    verificationTag('sellerPhoneStatus',user.phoneNumber?'Confirmado':'Indisponível',!!user.phoneNumber);
    el('sellerPhoneNote').textContent=user.phoneNumber?'Número vinculado à sua conta da GoathStore.':'A confirmação por SMS ainda não está disponível nesta central.';
    el('sellerPasswordCard').hidden = ids.indexOf('password') < 0;
    el('sellerGoogleSecurity').hidden = ids.indexOf('google.com') < 0;
  }
  async function loadData() {
    var user = me(); if (!user || loaded || loading) return;
    var uid = user.uid, version = revision; loading = true; el('sellerDataSave').disabled = true;
    try {
      var profile = await fsGetProfile(uid);
      if (!same(uid, version)) return;
      el('sellerDataName').value = user.displayName || profile && profile.displayName || '';
      el('sellerDataBio').value = profile && profile.bio || '';
      loaded = true; message('sellerDataMessage','');
    } catch (error) {if (same(uid,version)) message('sellerDataMessage','Não foi possível carregar seus dados. Abra esta seção novamente para tentar outra vez.',true);}
    finally {if (version === revision) {loading = false; el('sellerDataSave').disabled = !loaded;}}
  }
  async function loadAccountCode(user) {
    var field = el('sellerAccountCode'), button = el('sellerCopyCode');
    if (field.value || accountCodeLoading) return;
    var version = revision;
    accountCodeLoading = true;
    button.disabled = true;
    message('sellerUidMessage','Carregando código…');
    try {
      var result = await bloxzuhMarketApi('/market/account-code',{});
      if (!/^ZS-[0-9A-HJKMNP-TV-Z]{8}$/.test(result.code)) throw Error('Código indisponível.');
      if (!same(user.uid,version)) return;
      field.value = result.code;
      button.textContent = 'Copiar código';
      message('sellerUidMessage','');
    } catch {
      if (!same(user.uid,version)) return;
      button.textContent = 'Tentar novamente';
      message('sellerUidMessage','Não foi possível carregar o código da conta.',true);
    } finally {
      if (same(user.uid,version)) {
        accountCodeLoading = false;
        button.disabled = false;
      }
    }
  }
  el('sellerCopyCode').addEventListener('click', async function () {
    var user = me(), field = el('sellerAccountCode');
    if (!user) return;
    if (!field.value) {await loadAccountCode(user); return;}
    var version = revision;
    try {
      await navigator.clipboard.writeText(field.value);
      if (same(user.uid,version)) message('sellerUidMessage','Código copiado.');
    } catch {
      if (!same(user.uid,version)) return;
      field.focus(); field.select();
      message('sellerUidMessage','Código selecionado. Use a opção de copiar do seu dispositivo.');
    }
  });
  el('sellerDataForm').addEventListener('submit', async function (event) {
    event.preventDefault(); var user = me(); if (!user || !loaded) return;
    var name = el('sellerDataName').value.trim(), bio = el('sellerDataBio').value.trim(), version = revision, uid = user.uid;
    if (!name || name.length > 60 || bio.length > 1000) {message('sellerDataMessage','Informe um nome de até 60 caracteres e uma biografia de até 1000.',true); return;}
    el('sellerDataSave').disabled = true;
    try {
      await fsSaveProfile({displayName:name,bio:bio});
      if (!same(uid,version)) return;
      if (user.displayName !== name) await updateDisplayName(name);
      if (!same(uid,version)) return;
      verificationTag('sellerProfileStatus','Preenchidos',true);
      try {localStorage.setItem('xinzuh-bio-' + uid,bio);} catch (e) {}
      el('painelUser').textContent = name; el('sellerAvatarFallback').textContent = name.charAt(0).toUpperCase();
      message('sellerDataMessage','Seus dados foram salvos.');
    } catch (error) {if (same(uid,version)) message('sellerDataMessage',errorText(error),true);}
    finally {if (same(uid,version)) el('sellerDataSave').disabled = false;}
  });
  el('sellerSendVerification').addEventListener('click', async function () {
    var user = me(); if (!user || user.emailVerified) return;
    var uid = user.uid, version = revision; el('sellerSendVerification').disabled = true;
    try {await user.sendEmailVerification(); if (same(uid,version)) message('sellerVerificationMessage','E-mail enviado. Confira sua caixa de entrada e o spam; depois clique em Atualizar verificação.');}
    catch (error) {if (same(uid,version)) message('sellerVerificationMessage',errorText(error),true);}
    finally {if (same(uid,version)) el('sellerSendVerification').disabled = false;}
  });
  el('sellerRefreshVerification').addEventListener('click', async function () {
    var user = me(); if (!user) return;
    var uid = user.uid, version = revision; el('sellerRefreshVerification').disabled = true;
    try {await user.reload(); await user.getIdToken(true); if (same(uid,version)) {render(me()); loadIdentity(me()); message('sellerVerificationMessage',me().emailVerified ? 'E-mail confirmado.' : 'Seu e-mail ainda está pendente de confirmação.');}}
    catch (error) {if (same(uid,version)) message('sellerVerificationMessage',errorText(error),true);}
    finally {if (same(uid,version)) el('sellerRefreshVerification').disabled = false;}
  });
  el('sellerPasswordForm').addEventListener('submit', async function (event) {
    event.preventDefault(); var user = me(); if (!user || providers(user).indexOf('password') < 0) return;
    var password = el('sellerNewPassword').value, confirmation = el('sellerConfirmPassword').value, uid = user.uid, version = revision;
    if (password.length < 6) {message('sellerPasswordMessage','A senha deve ter pelo menos 6 caracteres.',true); return;}
    if (password !== confirmation) {message('sellerPasswordMessage','As senhas não coincidem.',true); return;}
    el('sellerPasswordSave').disabled = true;
    try {await user.updatePassword(password); if (same(uid,version)) message('sellerPasswordMessage','Sua senha foi alterada.');}
    catch (error) {if (same(uid,version)) message('sellerPasswordMessage',errorText(error),true);}
    finally {el('sellerNewPassword').value = ''; el('sellerConfirmPassword').value = ''; if (same(uid,version)) el('sellerPasswordSave').disabled = false;}
  });
  firebase.auth().onAuthStateChanged(function (user) {
    revision++; loaded = false; loading = false; accountCodeLoading = false; identityNoticeVersion = 0;
    stopIdentityWatch?.(); stopIdentityWatch=undefined;
    setIdentitySending(false);
    clearIdentityForm();
    el('sellerIdentityStart').hidden=true; el('sellerIdentityStart').disabled=false;
    el('sellerIdentityDataLink').hidden=true;
    ['sellerDataName','sellerDataEmail','sellerDataBio','sellerAccountCode','sellerNewPassword','sellerConfirmPassword'].forEach(function (id) {el(id).value = '';});
    ['sellerDataMessage','sellerUidMessage','sellerVerificationMessage','sellerPasswordMessage','sellerIdentityFeedback'].forEach(function (id) {message(id,'');});
    el('sellerCopyCode').disabled = true;
    el('sellerCopyCode').textContent = 'Copiar código';
    el('sellerDataSave').disabled = true; el('sellerSendVerification').disabled = false; el('sellerRefreshVerification').disabled = false; el('sellerPasswordSave').disabled = false;
    el('sellerPasswordCard').hidden = true; el('sellerGoogleSecurity').hidden = true; el('sellerSendVerification').hidden = true;
    el('sellerVerificationContinue').hidden = true;
    if (user) {
      render(user); loadData();
      if (location.hash === '#dados') loadAccountCode(user);
      if (location.hash === '#verificacoes') loadIdentity(user);
    }
  });
  window.BloxzuhSellerSettings = {open:function (id) {
    if (!['dados','verificacoes','seguranca'].includes(id)) return;
    var user = me();
    if (user) {
      render(user);
      if (id === 'verificacoes') loadIdentity(user);
      if (id === 'dados') loadAccountCode(user);
    }
    if (id === 'dados') {loadData();window.ZuhStoreAccountData?.open();}
  }};
})();
