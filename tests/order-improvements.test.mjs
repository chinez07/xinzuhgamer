// JavaScript / order-improvements.test.mjs / Node.js / proteção da entrega, chat e perfis.
import test from 'node:test';import assert from 'node:assert/strict';
import {marketMessage,marketWalletState,marketDeliveryWallet,marketPublicProfile,marketHelp,marketCancelHelp,marketResolveHelp,marketChangeStatus,marketChatImage} from '../workers/market-core.mjs';
const buyer={uid:'buyer',name:'Comprador'},seller={uid:'seller',name:'Vendedor'},admin={uid:'cQaqR7WBJVZGodL23p6Csi7vrEn2'};
const order={code:'BZ1',secureVersion:1,adId:'AD1',buyerUid:'buyer',sellerUid:'seller',status:'pago',paymentVerified:true,paidAtMs:Date.now()-2*86400000,total:10,price:10,quantity:1,feePercent:9.99,itemIndex:null};
function memory(patch={}){const rows=new Map(Object.entries({'orders/BZ1':{...order},'marketOrderProofs/BZ1':{...order},'ads/AD1':{sales:0},'financialWallets/seller':{secureVersion:1,secureSaldoCents:0,securePendingItems:[{orderId:'BZ1',cents:900,releaseAtMs:1,released:false}]},...patch}));let commits=0;return {rows,get commits(){return commits;},async get(path){return {path,data:structuredClone(rows.get(path))||null,version:1};},async commit(changes){commits++;for(const {doc,patch}of changes)rows.set(doc.path,{...rows.get(doc.path),...structuredClone(patch)});}};}
test('Ten days alone cannot release a pending delivery',async()=>{const db=memory();assert.equal((await marketDeliveryWallet(db,db.rows.get('financialWallets/seller'))).available,0);assert.equal(marketWalletState({secureVersion:1,securePendingItems:[{cents:900,releaseAtMs:1,released:false}]}).available,0);});
test('Buyer completion unlocks eligibility but never bypasses the ten-day period',async()=>{const db=memory();await marketChangeStatus(db,buyer,'BZ1','concluido');assert.equal(marketWalletState(db.rows.get('financialWallets/seller')).available,900);const item=db.rows.get('financialWallets/seller').securePendingItems[0];assert.equal(marketWalletState({secureVersion:1,securePendingItems:[{...item,releaseAtMs:Date.now()+86400000}]}).available,0);});
test('Previously completed orders can be checked lazily without changing the order',async()=>{const db=memory({'orders/BZ1':{...order,status:'concluido'}});const state=await marketDeliveryWallet(db,db.rows.get('financialWallets/seller'));assert.equal(state.available,900);assert.equal(db.commits,0);});
test('Marcar em entrega avisa o comprador uma vez e aponta para o pedido',async()=>{
  const db=memory();
  await marketChangeStatus(db,seller,'BZ1','em_entrega');
  await marketChangeStatus(db,seller,'BZ1','em_entrega');
  const notices=[...db.rows].filter(([path])=>path.startsWith('notifications/')).map(([,data])=>data);
  assert.equal(notices.length,1);
  assert.equal(notices[0].type,'compra');
  assert.equal(notices[0].userId,buyer.uid);
  assert.match(notices[0].body,/confirme o recebimento/);
  assert.equal(notices[0].link,'pedido.html?id=BZ1');
});
test('O pedido distingue confirmação pendente, prazo, análise e crédito da carteira',()=>{
  const releaseAtMs=Date.now()+1000;
  const wallet={securePendingItems:[{orderId:'BZ1',releaseAtMs,released:false}]};
  const complete={...order,status:'concluido'};
  const {sellerRelease}=globalThis.ZuhStoreReportPolicy;
  assert.equal(sellerRelease(order,wallet,releaseAtMs+1).status,'receipt');
  assert.equal(sellerRelease(complete,wallet,releaseAtMs-1).status,'protection');
  assert.equal(sellerRelease(complete,wallet,releaseAtMs).status,'updating');
  wallet.securePendingItems[0].released=true;
  assert.equal(sellerRelease(complete,wallet,releaseAtMs).status,'released');
  assert.equal(sellerRelease(complete,{...wallet,securityHold:true},releaseAtMs).status,'review');
});
test('O relógio atualiza o rótulo de Pix expirado sem alterar pedidos pagos',()=>{
  const {visibleOrderStatus}=globalThis.ZuhStoreReportPolicy;
  const pending={status:'aguardando_pagamento',mpPaymentId:'123',paymentExpiresAtMs:1000};
  assert.equal(visibleOrderStatus(pending,999),'aguardando_pagamento');
  assert.equal(visibleOrderStatus(pending,1000),'expirado');
  assert.equal(visibleOrderStatus({...pending,mpPaymentId:''},1000),'aguardando_pagamento');
  assert.equal(visibleOrderStatus({...pending,status:'pago'},1000),'pago');
});
test('Read acknowledgement with nothing unread performs no write',async()=>{const db=memory({'orders/BZ1':{...order,messages:[{senderUid:'seller',read:true,createdAtMs:1}]}});await marketMessage(db,buyer,{orderId:'BZ1'},true);await marketMessage(db,buyer,{orderId:'BZ1'},true);assert.equal(db.commits,0);});
test('Read cursor never advances past the visible incoming message and repeated acknowledgements are no-ops',async()=>{const db=memory({'orders/BZ1':{...order,buyerLastIncomingAtMs:200}});await marketMessage(db,buyer,{orderId:'BZ1',upToMs:100},true);assert.equal(db.rows.get('orders/BZ1').buyerReadAtMs,100);await marketMessage(db,buyer,{orderId:'BZ1',upToMs:100},true);assert.equal(db.commits,1);});
test('Messages remain writable after 250 legacy messages; retries do not duplicate sends',async()=>{const db=memory({'orders/BZ1':{...order,messages:Array.from({length:250},()=>({text:'histórico'}))}});const input={orderId:'BZ1',text:'Nova mensagem',requestId:'request_unique_123'};await marketMessage(db,buyer,input);await marketMessage(db,buyer,input);assert.equal([...db.rows.keys()].filter(k=>k.includes('/messages/')).length,1);assert.equal(db.rows.get('orders/BZ1').messages.length,250);await assert.rejects(marketMessage(db,buyer,{...input,text:'Diferente'}));});
test('Chat images reject URLs, SVG, forged MIME and oversize content',()=>{for(const image of ['https://example.test/x.jpg','data:image/svg+xml;base64,PHN2Zz4=','data:image/png;base64,aHRtbA==','data:image/png;base64,'+'A'.repeat(300000)])assert.throws(()=>marketChatImage(image));assert.equal(marketChatImage('data:image/png;base64,iVBORw0KGgo='),'data:image/png;base64,iVBORw0KGgo=');});
test('Public profiles never return email, experimental preferences or unknown private fields',()=>{assert.deepEqual(marketPublicProfile('alice',{displayName:'Alice',photo:'photo',email:'private@example.test',experimentalBg:'secret',cpf:'private'}),{uid:'alice',displayName:'Alice',photo:'photo'});});
test('A purchase help request blocks withdrawals and only admin resolution removes its own hold',async()=>{const db=memory();const ticket=await marketHelp(db,buyer,{orderId:'BZ1',reason:'O produto ainda não foi entregue.'});const wallet=db.rows.get('financialWallets/seller');assert.equal(marketWalletState(wallet).blocked,true);assert.equal(db.rows.get('orders/BZ1').supportOpenId,ticket.id);await assert.rejects(marketChangeStatus(db,buyer,'BZ1','concluido'));await assert.rejects(marketResolveHelp(db,seller,{ticketId:ticket.id,resolution:'Tudo resolvido',releaseHold:true}));await db.commit([{doc:{path:'financialWallets/seller'},patch:{securityHold:true}}]);await marketResolveHelp(db,admin,{ticketId:ticket.id,resolution:'Conferência concluída com os participantes.',releaseHold:true});assert.equal(db.rows.get('orders/BZ1').supportOpenId,'');assert.equal(marketWalletState(db.rows.get('financialWallets/seller')).blocked,true);});
test('Outsiders cannot request a hold on another order',async()=>{const db=memory();await assert.rejects(marketHelp(db,{uid:'intruder'},{orderId:'BZ1',reason:'Tentativa indevida de bloqueio'}));assert.equal(db.commits,0);});

test('A mediação padrão exige 24 horas a partir do Pix, mesmo após vencer a entrega',async()=>{
  const policy=globalThis.ZuhStoreReportPolicy;
  const now=Date.now(),paidAtMs=now-2*3600000;
  const shortDelivery={...order,paidAtMs,deliveryDueAtMs:paidAtMs+3600000};
  const db=memory({'orders/BZ1':shortDelivery});
  const request={orderId:'BZ1',reason:'Preciso de ajuda com o pedido.'};
  assert.equal(policy.mediationOpensAt(shortDelivery),paidAtMs+24*3600000);
  await assert.rejects(marketHelp(db,buyer,request),/24 horas/);
  db.rows.set('orders/BZ1',{...shortDelivery,paidAtMs:undefined});
  await assert.rejects(marketHelp(db,buyer,request),/confirmação do pagamento/);
  db.rows.set('orders/BZ1',{...shortDelivery,paidAtMs:now-24*3600000});
  assert.equal((await marketHelp(db,buyer,request)).ok,true);
});

test('Order reports expire exactly 30 days after delivery while an open case remains accessible',async()=>{
  const completedAtMs=Date.now()-30*86400000;
  const completed={...order,status:'concluido',completedAtMs};
  const policy=globalThis.ZuhStoreReportPolicy;
  assert.equal(policy.canReport(completed,completedAtMs+30*86400000-1),true);
  assert.equal(policy.canReport(completed,completedAtMs+30*86400000),false);
  assert.equal(policy.canReport({...completed,completedAtMs:undefined}),false);
  const db=memory({'orders/BZ1':completed});
  const reason='Preciso de ajuda com o pedido.';
  await assert.rejects(marketHelp(db,buyer,{orderId:'BZ1',reason}),{status:409});
  assert.equal(db.commits,0);
  assert.equal((await marketHelp(db,buyer,{reason})).ok,true);
  db.rows.set('orders/BZ1',{...completed,supportOpenId:'TK1'});
  assert.deepEqual(await marketHelp(db,buyer,{orderId:'BZ1',reason}),{ok:true,id:'TK1',existing:true});
});

test('New order reports record the chat review notice from the report form',async()=>{
  const db=memory();
  const ticket=await marketHelp(db,buyer,{orderId:'BZ1',reason:'Preciso de ajuda com o pedido.',chatReviewNotice:1});
  assert.equal(db.rows.get('supportTickets/'+ticket.id).chatReviewNotice,1);
});

test('Mediation sends private notifications to both parties once per transition',async()=>{
  const db=memory(),reason='Motivo privado que só deve aparecer no chat do pedido.';
  const opened=await marketHelp(db,buyer,{orderId:'BZ1',reason});
  await marketHelp(db,buyer,{orderId:'BZ1',reason});
  const resolve={ticketId:opened.id,resolution:'Conferência concluída com os participantes.',releaseHold:true};
  await marketResolveHelp(db,admin,resolve);
  await marketResolveHelp(db,admin,resolve);
  const notices=[...db.rows].filter(([path])=>path.startsWith('notifications/')).map(([,entry])=>entry);
  assert.deepEqual(notices.map(({userId,title})=>[userId,title]),[
    ['buyer','Mediação aberta'],['seller','Mediação aberta'],
    ['buyer','Mediação concluída'],['seller','Mediação concluída']
  ]);
  assert.ok(notices.every(entry=>entry.type==='mediacao'&&entry.link==='/pedido?id=BZ1'&&!entry.read));
  assert.ok(!JSON.stringify(notices).includes(reason));
});

test('The opener can cancel mediation and the chat records the correct participant',async()=>{
  for(const [opener,other,label] of [[buyer,seller,'comprador'],[seller,buyer,'vendedor']]){
    const db=memory();
    const {id}=await marketHelp(db,opener,{orderId:'BZ1',reason:'Preciso de ajuda com o pedido.',chatReviewNotice:1});
    assert.match(db.rows.get('orders/BZ1/messages/SOpen'+id).text,new RegExp('aberto pelo '+label));
    await assert.rejects(marketCancelHelp(db,other,{ticketId:id}),{status:403});
    await marketCancelHelp(db,opener,{ticketId:id});
    assert.match(db.rows.get('orders/BZ1/messages/SClose'+id).text,new RegExp('cancelado pelo '+label));
    assert.deepEqual(db.rows.get('financialWallets/seller').supportHoldTickets,[id]);
    await marketResolveHelp(db,admin,{ticketId:id,resolution:'Mediação revista e concluída.',releaseHold:true});
    assert.match(db.rows.get('orders/BZ1/messages/SClose'+id).text,/cancelado/);
    assert.deepEqual(db.rows.get('financialWallets/seller').supportHoldTickets,[]);
  }
});

// Public profile delivery must not require a login or expose the private document.
test('Anonymous profile route returns only the public projection',async()=>{
 const {marketHandle}=await import('../workers/market-core.mjs');const db=memory({'profiles/seller':{displayName:'Loja',email:'private@example.test',experimentalBg:'private',photo:'photo',staffRoles:['owner'],identityVerified:false},
  'identityVerifications/seller':{status:'approved',reason:'private',requestId:'private-id'}});
 const response=await marketHandle(new Request('https://worker.test/market/public-profile?uid=seller'),{}, {db,rate:async()=>{},auth:async()=>{throw Error('Public route should not request credentials');}});
 assert.equal(response.status,200);assert.deepEqual((await response.json()).profile,{uid:'seller',displayName:'Loja',photo:'photo',identityVerified:true});
});

test('Public badges reflect only owner-granted roles and vanish after revocation',async()=>{
 const {marketHandle}=await import('../workers/market-core.mjs');
 const db=memory({'profiles/seller':{displayName:'Loja',staffRoles:['owner'],identityVerified:true},
  'identityVerifications/seller':{status:'in_review'},
  ['profiles/'+admin.uid]:{displayName:'Administração'},
  'staffAccess/seller':{roles:['support','chatReview','private-role'],updatedAtMs:123}});
 const profile=async uid=>{
  const response=await marketHandle(new Request('https://worker.test/market/public-profile?uid='+uid),{}, {db,rate:async()=>{}});
  assert.equal(response.status,200);
  return (await response.json()).profile;
 };
 assert.deepEqual(await profile('seller'),{uid:'seller',displayName:'Loja',identityVerified:false,staffRoles:['support','chatReview']});
 assert.deepEqual((await profile(admin.uid)).staffRoles,['owner']);
 db.rows.set('staffAccess/seller',{roles:[]});
 assert.deepEqual(await profile('seller'),{uid:'seller',displayName:'Loja',identityVerified:false});
});
