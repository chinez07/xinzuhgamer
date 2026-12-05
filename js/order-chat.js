// JavaScript / order-chat.js / Firebase compat 10 / conversa privada com histórico paginado.
(function(){
 'use strict';
 const $=id=>document.getElementById(id),state={id:new URLSearchParams(location.search).get('id')||'',user:null,order:null,messages:new Map(),pending:new Map(),photos:new Map(),oldest:null,loading:false,readBusy:false,readThrough:0,image:'',unsubOrder:null,unsubMessages:null};
 const labels={aguardando_pagamento:'Aguardando pagamento',pago:'Pago',em_entrega:'Em entrega',concluido:'Concluído',cancelado:'Cancelado',expirado:'Pix expirado',reembolsado:'Reembolsado'};
 const staffRoles=new Map();
 const mobileOrder=matchMedia('(max-width:760px)');
 const orderDate=new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Fortaleza'});
 let sellerWallet,unsubscribeWallet,releaseTimer,pixExpiryTimer;
 const orderApp=$('orderApp');
 const chatOpen=$('mobileChatOpen');
 const chatBack=$('mobileChatBack');
 function showMobileChat(open) {
  orderApp.classList.toggle('mobile-chat-open',open);
  document.body.classList.toggle('mobile-order-chat-open',open);
  chatOpen.setAttribute('aria-expanded',String(open));
  if(open){$('chatHeading').focus({preventScroll:true});scrollBottom();}
  else chatOpen.focus({preventScroll:true});
 }
 chatOpen.setAttribute('aria-expanded','false');
 chatOpen.onclick=()=>showMobileChat(true);
 chatBack.onclick=()=>showMobileChat(false);
 mobileOrder.addEventListener('change',event=>{
  if(!event.matches&&orderApp.classList.contains('mobile-chat-open')){
   orderApp.classList.remove('mobile-chat-open');
   document.body.classList.remove('mobile-order-chat-open');
   chatOpen.setAttribute('aria-expanded','false');
  }
 });
 function toast(text){$('orderToast').textContent=text;$('orderToast').hidden=false;clearTimeout(state.toast);state.toast=setTimeout(()=>$('orderToast').hidden=true,5000);}
 function api(route,body){return window.bloxzuhMarketApi(route,body);}
 function paid(o){return o?.secureVersion===1&&o.paymentVerified===true&&['pago','em_entrega','concluido'].includes(o.status);}
 function bottom(){let el=$('chatScroll');return el.scrollHeight-el.scrollTop-el.clientHeight<90;}
 function scrollBottom(){$('chatScroll').scrollTop=$('chatScroll').scrollHeight;$('newMessages').hidden=true;acknowledge();}
 function safeImage(value){return typeof value==='string'&&(/^(https:\/\/|data:image\/(png|jpeg|webp);base64,)/i.test(value))?value:'';}
 function element(tag,text,cls){const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(cls)node.className=cls;return node;}
 function facts(label,value){const row=element('div');row.append(element('dt',label),element('dd',value));return row;}
 async function changeStatus(next){try{await api('/market/status',{orderId:state.id,status:next});}catch(e){toast(publicErrorMessage(e));}}
 function action(text,fn){const button=element('button',text);button.type='button';button.onclick=fn;$('orderActions').append(button);}
 function renderOrderNotice(){
  clearTimeout(releaseTimer);
  const order=state.order,notice=$('orderNotice');
  let title='',body='';
  if(!order)return;
  if(state.user?.uid===order.buyerUid){
   if(paid(order)&&order.status==='em_entrega'&&!order.supportOpenId){
    title='Já recebeu o produto?';
    body='Confira se está tudo certo e depois use “Confirmar recebimento”.';
   }
  }else if(paid(order)){
   const now=Date.now(),{status,releaseAt}=globalThis.ZuhStoreReportPolicy.sellerRelease(order,sellerWallet,now);
   switch(status){
    case 'review': title='Saque em análise';body='A liberação para saque depende da revisão da carteira pela equipe.';break;
    case 'released': title='Saldo liberado';body='O valor deste pedido foi creditado na sua carteira.';break;
    case 'receipt': title='Aguardando confirmação do comprador';body=releaseAt>now?'O comprador precisa confirmar o recebimento. O prazo de proteção termina em '+orderDate.format(releaseAt)+'.':'O prazo de proteção terminou. Falta o comprador confirmar o recebimento.';break;
    case 'protection': title='Aguardando o prazo de proteção';body='O comprador já confirmou o recebimento. O prazo termina em '+orderDate.format(releaseAt)+'.';break;
    default: title='Aguardando atualização do saldo';body='O recebimento foi confirmado e o prazo de proteção terminou. Consulte sua carteira para acompanhar o crédito.';
   }
   if(releaseAt>now&&['receipt','protection'].includes(status))releaseTimer=setTimeout(renderOrderNotice,Math.min(2147483647,releaseAt-now));
  }
  notice.hidden=!title;
  const text=title+' '+body;
  if(notice.dataset.message!==text){
   notice.dataset.message=text;
   notice.replaceChildren(element('strong',title),element('span',body));
  }
 }
 function updateOrder(o){
  state.order=o;const buyer=o.buyerUid===state.user.uid,canChat=paid(o);
  if(!window.zuhstoreMessageCenter){
   const orderLink=$('orderNavigation').querySelector('a');
   orderLink.href=buyer?'/compras':'/vendas';
   orderLink.textContent=buyer?'‹ Minhas compras':'‹ Minhas vendas';
  }
  chatOpen.textContent=canChat?'Abrir chat':'Chat e suporte';
  const displayStatus=globalThis.ZuhStoreReportPolicy.visibleOrderStatus(o);
  clearTimeout(pixExpiryTimer);
  const expiresAt=Number(o.paymentExpiresAtMs);
  if(displayStatus==='aguardando_pagamento'&&o.mpPaymentId&&expiresAt>Date.now())pixExpiryTimer=setTimeout(()=>updateOrder(state.order),Math.min(2147483647,expiresAt-Date.now()));
  $('orderApp').hidden=false;$('orderLoading').hidden=true;$('orderCode').textContent='#'+(o.code||state.id);$('orderTitle').textContent=o.adTitle||'Produto';$('orderStatus').textContent=labels[displayStatus]||'Em conferência';
  $('orderFacts').replaceChildren(facts('Total',new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(o.total||o.price||0)),facts('Vendedor',o.sellerName||'Vendedor'),facts('Comprador',o.buyerName||'Comprador'));
  if(o.vipPlan==='priority')$('orderFacts').append(facts('Atendimento','VIP · Primeira resposta prioritária'));
  if(o.deliveryDueAtMs)$('orderFacts').append(facts('Entrega até',new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Fortaleza'}).format(o.deliveryDueAtMs)));
  if(o.itemName)$('orderFacts').append(facts('Item',o.itemName));
  const image=safeImage(o.adCover);$('orderCover').hidden=!image;if(image)$('orderCover').src=image;
  $('adLink').href='anuncio.html?id='+encodeURIComponent(o.adId||'');$('orderActions').replaceChildren();
  if(buyer&&o.status==='aguardando_pagamento'){
   const pay=element('a',displayStatus==='expirado'?'Consultar pagamento':'Abrir pagamento Pix');pay.href='pagamento.html?id='+encodeURIComponent(state.id);$('orderActions').append(pay);
   if(!o.mpPaymentId)action('Cancelar pedido',()=>{if(confirm('Cancelar este pedido ainda sem Pix?'))changeStatus('cancelado');});
  }
  if(!buyer&&o.status==='pago'&&canChat)action('Marcar em entrega',()=>changeStatus('em_entrega'));
  if(buyer&&canChat&&['pago','em_entrega'].includes(o.status)&&!o.supportOpenId)action('Confirmar recebimento',()=>{if(confirm('Você já recebeu e conferiu o produto? A confirmação permite liberar o saldo após o prazo de proteção.'))changeStatus('concluido');});
  renderOrderNotice();
  const support=$('supportState');
  support.replaceChildren();
  if(o.supportOpenId){
   const link=element('a','Acompanhar solicitação');link.href='suporte.html?ticket='+encodeURIComponent(o.supportOpenId);support.append(link);
   if(['encerrado','cancelado'].includes(o.supportMediationStatus)){
    support.append(element('span',' A mediação terminou. A revisão do bloqueio de saque está com o proprietário.'));
   }else if(o.supportOpenedBy===state.user.uid){
    const cancel=element('button','Cancelar mediação','outline');
    cancel.type='button';
    cancel.onclick=async()=>{
     if(!confirm('Cancelar o pedido de mediação? O proprietário ainda precisa revisar o bloqueio de saque.'))return;
     cancel.disabled=true;
     try{await api('/market/help-cancel',{ticketId:o.supportOpenId});}
     catch(error){cancel.disabled=false;toast(publicErrorMessage(error));}
    };
    support.append(cancel);
   }
  }
  refreshReportAvailability();
  const partner=buyer?(o.sellerName||'Vendedor'):(o.buyerName||'Comprador');
  $('chatHeading').textContent='Chat com '+(buyer?'vendedor':'comprador');$('chatPartner').textContent=partner;$('chatPartner').setAttribute('data-max-uid',buyer?o.sellerUid:o.buyerUid);$('chatPartner').setAttribute('data-max-name','');
  if(window.zuhstoreMessageCenter){
   $('messagePartnerInitial').textContent=partner.trim().charAt(0).toUpperCase();
   $('messagePartnerInitial').hidden=!$('partnerAvatar').hidden;
   $('messageOrderCode').textContent='#'+(o.code||state.id);
   $('messageOrderCode').hidden=false;
   $('messageOrderLink').href='/pedido?id='+encodeURIComponent(state.id);
   $('messageOrderLink').hidden=false;
  }
  $('chatLocked').hidden=canChat;$('chatLocked').textContent=o.secureVersion!==1?'Este pedido antigo precisa de conferência administrativa. Use o botão de ajuda.':'O chat será liberado quando o pagamento for confirmado.';
  $('composer').hidden=!canChat;$('chatScroll').hidden=!canChat;
  const reviewed=buyer?o.reviewed:o.buyerReviewed;$('reviewBox').hidden=o.status!=='concluido';$('reviewForm').hidden=!!reviewed;$('reviewTitle').textContent=buyer?'Avaliar vendedor':'Avaliar comprador';if(reviewed)$('reviewResult').textContent='Sua avaliação foi registrada.';
  if(canChat&&!state.unsubMessages)listenMessages();
  if(!canChat&&state.unsubMessages){state.unsubMessages();state.unsubMessages=null;}
  renderMessages(false);acknowledge();
 }
 function paymentNotices(order){
  if(!paid(order)||!Number.isSafeInteger(order.paidAtMs)||order.paidAtMs<=0)return [];
  const earliest=order.releaseEarliestAtMs||order.paidAtMs+10*86400000;
  const date=new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Fortaleza'}).format(earliest);
  const notices=[
   ['system','Pagamento aprovado. Combine a entrega neste chat. Confira o produto antes de confirmar o recebimento.'],
   ['system','A primeira data possível para liberar o saldo desta venda é '+date+' (horário de Fortaleza). A liberação exige a confirmação do recebimento e depende da análise de eventuais bloqueios.']
  ];
  if(order.recoveryEmailDeclared)notices.push(['system','O vendedor declarou que a conta tem e-mail de recuperação. Confirme com ele quais dados serão entregues.']);
  if(order.creatorDeclared)notices.push(['system','O vendedor declarou que criou a conta anunciada.']);
  if(order.accountDeclared)notices.push(['system','Se tiver dúvidas sobre a procedência ou a recuperação da conta, esclareça com o vendedor antes de confirmar o recebimento.']);
  notices.push(['guidance','O vendedor deve entregar o produto nas condições anunciadas. Se houver um problema com a compra, use “Abrir mediação” quando o botão estiver disponível.']);
  return notices.map(([tone,text],index)=>({id:'payment-notice-'+index,kind:'system',tone,text,createdAtMs:order.paidAtMs}));
 }
 function mergedMessages(){
  const legacy=(state.order?.messages||[]).map((m,i)=>({...m,kind:undefined,id:'legacy-'+(m.id||i)}));
  return paymentNotices(state.order).concat(legacy,Array.from(state.messages.values())).sort((a,b)=>a.createdAtMs-b.createdAtMs||a.id.localeCompare(b.id));
 }
 function renderMessages(forceBottom){
  if(!state.order)return;const scroll=$('chatScroll'),atBottom=bottom(),oldHeight=scroll.scrollHeight,oldTop=scroll.scrollTop,fragment=document.createDocumentFragment();let day='';
  const otherRead=Number(state.order.buyerUid===state.user.uid?state.order.sellerReadAtMs:state.order.buyerReadAtMs)||0;
  const rows=mergedMessages().concat(Array.from(state.pending.values()).filter(m=>!state.messages.has('M'+m.requestId)));
  if(!rows.length)fragment.append(element('p','Nenhuma mensagem ainda. Combine a entrega por aqui.','muted'));
  rows.forEach(m=>{
   const date=new Date(Number(m.createdAtMs)||0),nextDay=date.toLocaleDateString('pt-BR');if(day!==nextDay){day=nextDay;fragment.append(element('div',nextDay,'day-separator'));}
   if(m.kind==='system'){
    const warning=['mediation','guidance'].includes(m.tone);
    const notice=element('div',undefined,'chat-system-message'+(warning?' chat-system-warning':''));
    const label=m.tone==='mediation'?'Solicitação de mediação':m.tone==='guidance'?'Orientação da compra':'Sistema';
    notice.append(element('strong',label),element('p',m.text),element('time',date.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})));
    fragment.append(notice);
    return;
   }
   const me=m.senderUid===state.user.uid,row=element('div',undefined,'message-row'+(me?' me':'')),bubble=element('div',undefined,'bubble');
   if(m.kind==='moderator'){
    row.classList.add('message-moderator');
    bubble.append(element('strong',(m.senderName||'Moderador')+' · Moderador','chat-moderator-name'),element('p',m.text),
     element('footer',date.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})));
    row.append(bubble);
    fragment.append(row);
    return;
   }
   if(m.text)bubble.append(element('p',m.text));
   if(m.image&&safeImage(m.image)){const photo=element('img');photo.className='message-photo';photo.src=m.image;photo.alt='Imagem enviada por '+(m.senderName||'participante');photo.loading='lazy';photo.onclick=()=>{$('fullImage').src=m.image;$('imageDialog').showModal();};bubble.append(photo);}
   const seenBy=state.order.buyerUid===state.user.uid?'vendedor':'comprador';
   const status=m.local?(m.failed?'Falha no envio':'Enviando…'):me?((m.read||Number(m.createdAtMs)<=otherRead)?'Visualizada pelo '+seenBy:'Enviada'):'';
   const footer=element('footer'),name=element('span',m.senderName||'Participante');name.setAttribute('data-max-uid',m.senderUid||'');name.setAttribute('data-max-name','');
   const badges=element('span',undefined,'staff-badges');
   window.renderStaffBadges(badges,staffRoles.get(m.senderUid));
   footer.append(name,badges,document.createTextNode(' · '+date.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})+(status?' · '+status:'')));bubble.append(footer);
   if(m.failed){const retry=element('button','Tentar novamente','outline');retry.type='button';retry.onclick=()=>deliver(m);bubble.append(retry);}
   const avatar=safeImage(state.photos.get(m.senderUid));if(avatar){const image=element('img');image.src=avatar;image.alt='';image.className='chat-avatar';row.append(image);}row.append(bubble);fragment.append(row);
  });
  $('messageList').replaceChildren(fragment);
  if(forceBottom||atBottom){scroll.scrollTop=scroll.scrollHeight;$('newMessages').hidden=true;}else{scroll.scrollTop=oldTop;$('newMessages').hidden=scroll.scrollHeight>oldHeight?false:$('newMessages').hidden;}
 }
 function listenMessages(){
  const ref=firebase.firestore().collection('orders').doc(state.id).collection('messages');
  state.unsubMessages=ref.orderBy('createdAtMs','desc').limit(40).onSnapshot(snapshot=>{
   snapshot.docs.forEach(doc=>{state.messages.set(doc.id,{id:doc.id,...doc.data()});if(!state.oldest||doc.data().createdAtMs<state.oldest.data().createdAtMs)state.oldest=doc;});
   if(snapshot.docs.length<40)$('loadOlder').hidden=true;renderMessages(false);acknowledge();
  },e=>toast(publicErrorMessage(e, 'Não foi possível atualizar o histórico.')));
 }
 async function older(){
  if(state.loading||!state.oldest)return;state.loading=true;$('loadOlder').disabled=true;
  try{const scroll=$('chatScroll'),height=scroll.scrollHeight,top=scroll.scrollTop,snapshot=await firebase.firestore().collection('orders').doc(state.id).collection('messages').orderBy('createdAtMs','desc').startAfter(state.oldest).limit(40).get();
   snapshot.docs.forEach(doc=>state.messages.set(doc.id,{id:doc.id,...doc.data()}));if(snapshot.docs.length)state.oldest=snapshot.docs.at(-1);$('loadOlder').hidden=snapshot.docs.length<40;renderMessages(false);scroll.scrollTop=top+(scroll.scrollHeight-height);$('newMessages').hidden=true;
  }catch(e){toast(publicErrorMessage(e));}finally{state.loading=false;$('loadOlder').disabled=false;}
 }
 async function acknowledge(){
  if(!paid(state.order)||document.visibilityState!=='visible'||!document.hasFocus()||!$('chatScroll').getClientRects().length||!bottom()||state.readBusy)return;
  const unread=mergedMessages().filter(m=>!m.kind&&m.senderUid!==state.user.uid&&!m.read),through=Math.max(0,...unread.map(m=>Number(m.createdAtMs)||0));if(through<=state.readThrough)return;
  state.readBusy=true;try{await api('/market/read',{orderId:state.id,upToMs:through});state.readThrough=through;}catch(e){}finally{state.readBusy=false;}
 }
 async function deliver(m){
  if(m.sending)return;m.sending=true;m.failed=false;renderMessages(true);
  try{await api('/market/message',{orderId:state.id,text:m.text,image:m.image||'',requestId:m.requestId});state.pending.delete(m.requestId);}catch(e){m.failed=true;toast(publicErrorMessage(e));}finally{m.sending=false;renderMessages(true);}
 }
 async function submit(event){
  event.preventDefault();if(!paid(state.order))return;const text=$('messageInput').value.trim();if(!text&&!state.image)return;
  const requestId=crypto.randomUUID(),m={id:requestId,requestId,senderUid:state.user.uid,senderName:state.user.displayName||'Você',text,image:state.image,createdAtMs:Date.now(),local:true};state.pending.set(requestId,m);$('messageInput').value='';removeImage();await deliver(m);
 }
 function removeImage(){state.image='';$('imageInput').value='';$('attachmentPreview').hidden=true;$('attachmentImage').removeAttribute('src');}
 async function chooseImage(){
  const file=$('imageInput').files[0];if(!file)return;if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>5*1024*1024){toast('Use JPG, PNG ou WebP de até 5 MB.');return;}
  try{const uri=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file);});const photo=await new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=reject;image.src=uri;});
   const canvas=document.createElement('canvas'),ratio=Math.min(1,1280/photo.width,1280/photo.height);canvas.width=Math.round(photo.width*ratio);canvas.height=Math.round(photo.height*ratio);canvas.getContext('2d').drawImage(photo,0,0,canvas.width,canvas.height);let data=canvas.toDataURL('image/webp',.8);if(data.length>280000)data=canvas.toDataURL('image/webp',.55);if(data.length>280000)throw Error('Escolha uma imagem menor.');state.image=data;$('attachmentImage').src=data;$('attachmentPreview').hidden=false;
  }catch(e){toast(publicErrorMessage(e, 'Não foi possível abrir a imagem.'));}
 }
 $('composer').onsubmit=submit;$('messageInput').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('composer').requestSubmit();}};
 $('loadOlder').onclick=older;$('newMessages').onclick=scrollBottom;$('chatScroll').onscroll=()=>{if(bottom()){$('newMessages').hidden=true;acknowledge();}};document.addEventListener('visibilitychange',acknowledge);window.addEventListener('focus',acknowledge);
 $('imageInput').onchange=chooseImage;$('removeAttachment').onclick=removeImage;$('closeImage').onclick=()=>$('imageDialog').close();
 const reportPolicy=globalThis.ZuhStoreReportPolicy;
 const reportDate=new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Fortaleza'});
 let reportBusy=false,reportExpiryTimer;
 function mayOpenMediation(order,now=Date.now()){
   const opens=reportPolicy.mediationOpensAt(order);
   return reportPolicy.canReport(order,now)&&opens!==null&&now>=opens;
 }
 function refreshReportAvailability(){
   clearTimeout(reportExpiryTimer);
   const now=Date.now(),order=state.order,end=reportPolicy.deadline(order),opens=reportPolicy.mediationOpensAt(order);
   const withinWindow=reportPolicy.canReport(order,now),available=mayOpenMediation(order,now);
   const button=$('helpButton');
   button.hidden=!order;
   button.disabled=!available&&!order?.supportOpenId;
   $('helpButtonLabel').textContent=order?.supportOpenId?'Ver mediação':available?'Abrir mediação':'Mediação indisponível';
   const hint=$('mediationAvailability');
   hint.hidden=!order||!!order.supportOpenId||available;
   hint.textContent=!withinWindow?'O prazo para abrir uma mediação terminou.':opens===null?'A mediação é liberada após a confirmação do Pix e o prazo de abertura.':'Você poderá abrir uma mediação em '+reportDate.format(opens)+'.';
   const refreshAt=Math.min(end??Infinity,opens!==null&&opens>now?opens:Infinity);
   if(withinWindow&&Number.isFinite(refreshAt))reportExpiryTimer=setTimeout(refreshReportAvailability,Math.min(2147483647,Math.max(1,refreshAt-now)));
   if(!withinWindow&&$('helpDialog').open&&!order?.supportOpenId&&!reportBusy){
     $('helpResult').textContent='O prazo para reportar um problema neste pedido terminou.';
   }
   reportCount();
 }
 window.addEventListener('focus',refreshReportAvailability);
 window.addEventListener('pageshow',refreshReportAvailability);
 function reportCount(){const length=$('helpReason').value.trim().length;$('helpCount').value=String(length);$('helpCounter').classList.toggle('is-valid',length>=10);$('reportSubmit').disabled=reportBusy||!mayOpenMediation(state.order)||length<10||length>2000;}
 function reportTicket(id){$('helpResult').replaceChildren(document.createTextNode('Solicitação '+id+' registrada. '));const link=element('a','Acompanhar resposta');link.href='suporte.html?ticket='+encodeURIComponent(id);$('helpResult').append(link);$('reportInputWrap').hidden=true;$('reportSubmit').hidden=true;$('closeHelp').textContent='Fechar';}
 function closeReport(){if(!reportBusy)$('helpDialog').close();}
 function openReport(){
   if(!state.order?.supportOpenId&&!mayOpenMediation(state.order)){refreshReportAvailability();return;}
   $('reportTitle').textContent=state.order.supportOpenId?'Acompanhar mediação':'Abrir mediação';
   $('helpResult').replaceChildren();$('reportInputWrap').hidden=false;$('reportSubmit').hidden=false;$('closeHelp').textContent='Cancelar';
   $('reportPaymentNotice').textContent=state.order?.paymentVerified&&state.order?.secureVersion===1?'Em pedidos com pagamento confirmado, a solicitação bloqueia novos saques do vendedor durante a análise. Valores já transferidos não são devolvidos automaticamente.':'O pagamento deste pedido ainda não foi confirmado pelo serviço atual. A solicitação será encaminhada para conferência e não executa cobrança nem estorno.';
   if(state.order?.supportOpenId)reportTicket(state.order.supportOpenId);
   reportCount();$('helpDialog').showModal();if(!state.order?.supportOpenId)$('helpReason').focus();
 }
 $('helpButton').onclick=openReport;
 $('helpReason').addEventListener('input',reportCount);$('closeHelp').onclick=closeReport;$('closeHelpX').onclick=closeReport;
 $('helpDialog').addEventListener('cancel',event=>{if(reportBusy)event.preventDefault();});
 $('helpDialog').addEventListener('click',event=>{if(event.target!==$('helpDialog'))return;const box=$('helpDialog').getBoundingClientRect();if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)closeReport();});
 $('helpForm').onsubmit=async event=>{
   event.preventDefault();const reason=$('helpReason').value.trim();if(reportBusy||reason.length<10||reason.length>2000||!mayOpenMediation(state.order)){refreshReportAvailability();return;}
   reportBusy=true;reportCount();$('helpReason').readOnly=true;$('closeHelp').disabled=true;$('closeHelpX').disabled=true;$('reportSubmit').textContent='Enviando…';$('helpResult').textContent='';
   try{const result=await api('/market/help',{orderId:state.id,reason,chatReviewNotice:1});reportTicket(result.id);$('helpReason').value='';}
   catch(error){$('helpResult').textContent=publicErrorMessage(error);}
   finally{reportBusy=false;$('helpReason').readOnly=false;$('closeHelp').disabled=false;$('closeHelpX').disabled=false;$('reportSubmit').textContent='Enviar para análise';reportCount();}
 };
 $('reviewForm').onsubmit=async e=>{e.preventDefault();const vote=new FormData(e.currentTarget).get('reviewVote');if(vote!=='positive'&&vote!=='negative')return;e.submitter.disabled=true;try{await api('/market/review',{orderId:state.id,stars:vote==='positive'?5:1,comment:$('reviewComment').value});$('reviewResult').textContent='Avaliação registrada.';}catch(error){toast(error.message);}finally{e.submitter.disabled=false;}};
 firebase.auth().onAuthStateChanged(async user=>{
  unsubscribeWallet?.();unsubscribeWallet=null;sellerWallet=undefined;
  if(!user){
   if(!window.zuhstoreMessageCenter)location.replace('/login?redirect='+encodeURIComponent(location.pathname+location.search));
   return;
  }
  if(window.zuhstoreMessageCenter&&!state.id)return;
  state.user=user;try{const profile=await fsGetProfile(user.uid);state.photos.set(user.uid,profile?.photo||profile?.photoURL||user.photoURL||'');}catch(e){}
  if(!/^[A-Za-z0-9_-]{1,128}$/.test(state.id)){$('orderLoading').textContent='Pedido não encontrado.';return;}
  try{const ref=firebase.firestore().collection('orders').doc(state.id),snapshot=await ref.get();if(!snapshot.exists)throw Error('Pedido não encontrado.');const o=snapshot.data();if(![o.buyerUid,o.sellerUid].includes(user.uid))throw Error('Você não tem acesso a este pedido.');
   if(firebase.auth().currentUser?.uid!==user.uid)return;
   if(o.sellerUid===user.uid)unsubscribeWallet=firebase.firestore().collection('financialWallets').doc(user.uid).onSnapshot(doc=>{
    sellerWallet=doc.data();renderOrderNotice();
   },()=>{sellerWallet=undefined;renderOrderNotice();});
   if(window.zuhstoreMessageCenter&&matchMedia('(max-width:1050px)').matches)$('summaryDetails').open=false;
   state.unsubOrder?.();state.unsubOrder=ref.onSnapshot(doc=>{if(doc.exists)updateOrder({id:doc.id,...doc.data()});},e=>toast(publicErrorMessage(e)));
   const partnerUid=user.uid===o.buyerUid?o.sellerUid:o.buyerUid;
   async function presence(){
    if(document.visibilityState!=='visible')return;
    let changed=false;
    await Promise.all([partnerUid,user.uid].map(async uid=>{
     try{
      const profile=await window.bloxzuhPublicProfile(uid),roles=profile?.staffRoles||[];
      if(roles.join(',')!==(staffRoles.get(uid)||[]).join(',')){
       staffRoles.set(uid,roles);
       changed=true;
      }
      if(uid!==partnerUid)return;
      $('partnerPresence').textContent=profile&&isUserOnline(profile)?'Online':'Offline';
      window.renderStaffBadges($('chatPartnerBadges'),roles);
      const photo=safeImage(profile?.photo||profile?.photoURL);
      if(photo&&photo!==state.photos.get(uid)){
       state.photos.set(uid,photo);
       $('partnerAvatar').src=photo;
       $('partnerAvatar').hidden=false;
       $('messagePartnerInitial').hidden=true;
       changed=true;
      }
     }catch(e){if(uid===partnerUid)$('partnerPresence').textContent='';}
    }));
    if(changed)renderMessages(false);
   }
   presence();state.presence=setInterval(presence,30000);
  }catch(e){$('orderLoading').textContent=publicErrorMessage(e);}
 });
 window.addEventListener('pagehide',()=>{state.unsubOrder?.();state.unsubMessages?.();unsubscribeWallet?.();clearInterval(state.presence);clearTimeout(reportExpiryTimer);clearTimeout(releaseTimer);clearTimeout(pixExpiryTimer);});
 window.addEventListener('pageshow',event=>{if(event.persisted)location.reload();});
})();
