// JavaScript / market-security.test.mjs / Node.js / invariantes financeiras sem pagamentos reais.
import test from 'node:test';
import assert from 'node:assert/strict';
import {marketFinanceReport,marketHelp,marketVipResponseTarget,marketQuote,marketWalletState,marketCheckPayment,marketSettle,marketWithdraw,marketChangeStatus,marketReview,marketMessage,marketHandle} from '../workers/market-core.mjs';
import {firestoreValue,firestoreDecode} from '../workers/firestore-service.mjs';
const buyer={uid:'buyer',name:'Comprador',email:'buyer@example.test'},seller={uid:'seller',name:'Vendedor',email:'seller@example.test'};
const ad={sellerUid:'seller',sellerName:'Vendedor',status:'ativo',price:20,stock:5,visibility:'prata',title:'Item'};
const order={secureVersion:1,code:'BZTEST',adId:'ADTEST',buyerUid:'buyer',sellerUid:'seller',total:20,price:20,quantity:1,feePercent:9.99,itemIndex:null,status:'aguardando_pagamento',mpPaymentId:'123'};
const payment={id:123,external_reference:'BZTEST',metadata:{bloxzuh_order:'BZTEST',buyer_uid:'buyer'},transaction_amount:20,currency_id:'BRL',payment_method_id:'pix',status:'approved',live_mode:true,date_approved:new Date().toISOString()};
function memory(initial={}) {
  const rows=new Map(Object.entries(initial).map(([key,value])=>[key,{data:structuredClone(value),version:1}]));
  return {rows,async withdrawalsForQuota(uid){return [...rows].filter(([path,entry])=>path.startsWith('secureWithdrawals/')&&entry.data.userId===uid).map(([,entry])=>entry.data);},async get(path){const entry=rows.get(path);return {path,data:entry?structuredClone(entry.data):null,version:entry?.version||null};},async commit(changes){
    for(const {doc} of changes) if((rows.get(doc.path)?.version||null)!==doc.version) {const error=Error('conflict');error.conflict=true;throw error;}
    for(const {doc,patch} of changes) {const previous=rows.get(doc.path);rows.set(doc.path,{data:{...previous?.data,...structuredClone(patch)},version:(previous?.version||0)+1});}
  }};
}
function dbWithOrder(){return memory({'ads/ADTEST':ad,'orders/BZTEST':order,'marketOrderProofs/BZTEST':Object.fromEntries(['code','adId','buyerUid','sellerUid','total','price','quantity','feePercent','itemIndex'].map(key=>[key,order[key]]))});}
test('Preço, taxa, vendedor e estoque vêm do anúncio; entrada manipulada é ignorada',()=>{
  const quote=marketQuote(ad,{price:.01,total:.01,feePercent:0,sellerUid:'buyer',quantity:2},buyer);
  assert.equal(quote.total,40);assert.equal(quote.feePercent,9.99);
  assert.throws(()=>marketQuote(ad,{quantity:-1},buyer));assert.throws(()=>marketQuote(ad,{quantity:6},buyer));assert.throws(()=>marketQuote(ad,{},seller));
});
test('Anúncio dinâmico exige item e usa preço e estoque próprios',()=>{
  const dynamic={...ad,model:'dinamico',items:[{name:'A',price:9,stock:1},{name:'B',price:25,stock:0}]};
  assert.throws(()=>marketQuote(dynamic,{},buyer));assert.throws(()=>marketQuote(dynamic,{itemIndex:1},buyer));
  assert.equal(marketQuote(dynamic,{itemIndex:0,price:.01},buyer).price,9);
});
test('Pagamento falso, de teste, de outro comprador ou de valor menor não libera pedido',()=>{
  for(const patch of [{transaction_amount:.01},{currency_id:'USD'},{live_mode:false},{external_reference:'OTHER'},{metadata:{bloxzuh_order:'BZTEST',buyer_uid:'intruder'}},{id:999}]) assert.throws(()=>marketCheckPayment({...payment,...patch},order,'123'));
});
test('Pedidos forjados antes da migração não possuem comprovante privado e não geram reputação',async()=>{
  const db=memory({'orders/BZTEST':{...order,status:'concluido',paymentVerified:true},'ads/ADTEST':ad});
  await assert.rejects(marketReview(db,buyer,{orderId:'BZTEST',stars:5}),/registro financeiro/);
  await assert.rejects(marketSettle(db,payment,'BZTEST'),/registro financeiro/);
  assert.equal((await db.get('financialWallets/seller')).data,null);
});
test('Confirmações repetidas e concorrentes creditam e baixam estoque uma única vez',async()=>{
  const db=dbWithOrder();
  await Promise.all([marketSettle(db,payment,'BZTEST'),marketSettle(db,payment,'BZTEST')]);
  await marketSettle(db,payment,'BZTEST');
  const wallet=(await db.get('financialWallets/seller')).data;
  assert.equal(wallet.securePendingItems.length,1);assert.equal(wallet.securePendingItems[0].cents,1800);
  assert.equal((await db.get('ads/ADTEST')).data.stock,4);
  const paidOrder=(await db.get('orders/BZTEST')).data;
  assert.equal(paidOrder.paymentVerified,true);
  assert.equal(paidOrder.releaseEarliestAtMs,wallet.securePendingItems[0].releaseAtMs);
});
test('Status pendente não cria saldo nem libera chat',async()=>{
  const db=dbWithOrder();assert.equal((await marketSettle(db,{...payment,status:'pending'},'BZTEST')).approved,false);
  assert.equal((await db.get('financialWallets/seller')).data,null);
  await assert.rejects(marketMessage(db,buyer,{orderId:'BZTEST',text:'mensagem'}));
});
test('O financeiro separa a tarifa real, deixa tarifa ausente em aberto e ajusta estorno integral',async()=>{
  const db=dbWithOrder();
  db.marketPaidOrders=async()=>[(await db.get('orders/BZTEST')).data];
  db.getMany=paths=>Promise.all(paths.map(path=>db.get(path)));
  const dates=new URLSearchParams({from:'2026-12-01',to:'2026-12-03'});
  await marketSettle(db,payment,'BZTEST');
  assert.equal((await marketFinanceReport(db,dates)).rows[0].netCents,null);
  const fees={fee_details:[{type:'mercadopago_fee',fee_payer:'collector',amount:.20},{type:'application_fee',fee_payer:'collector',amount:1}]};
  await marketSettle(db,{...payment,...fees},'BZTEST');
  const {totals}=await marketFinanceReport(db,dates);
  assert.deepEqual(totals,{orders:1,grossCents:200,processorFeeCents:20,netCents:180,refundCents:0,unreconciled:0,excluded:0});
  await marketSettle(db,{...payment,status:'refunded',charges_details:[{name:'mercadopago_fee',accounts:{from:'collector'},amounts:{original:.20,refunded:.18}}]},'BZTEST');
  const refund=(await marketFinanceReport(db,dates)).totals;
  assert.deepEqual(refund,{orders:1,grossCents:0,processorFeeCents:2,netCents:-2,refundCents:2000,unreconciled:0,excluded:0});
});
test('O comprador não consegue consultar o financeiro da Administração',async()=>{
  const response=await marketHandle(new Request('https://worker.test/market/staff/finance?from=2026-12-01&to=2026-12-03'),{},
    {db:{},auth:async()=>buyer,rate:async()=>{}});
  assert.equal(response.status,403);
});
test('VIP é opcional, calculado pelo servidor e limitado a R$ 4,90',()=>{
  assert.equal(marketQuote({...ad,price:15},{vipPlan:'priority'},buyer).total,15.3);
  assert.equal(marketQuote({...ad,price:200},{vipPlan:'priority'},buyer).priorityFeeCents,398);
  assert.equal(marketQuote({...ad,price:1000},{vipPlan:'priority'},buyer).priorityFeeCents,490);
  assert.equal(marketQuote(ad,{},buyer).priorityFeeCents,0);
  assert.throws(()=>marketQuote(ad,{vipPlan:'priority',expectedTotal:20},buyer),/preço mudou/);
  assert.throws(()=>marketQuote({...ad,deliveryHours:24},{expectedDeliveryHours:1},buyer),/prazo de entrega mudou/);
});
test('Pix VIP conserva o repasse e abre mediação prioritária por atraso só após o vencimento',async()=>{
  const terms={subtotal:20,total:20.40,vipPlan:'priority',priorityFeeCents:40,deliveryHours:1};
  const secured={...order,...terms};
  const proof=Object.fromEntries(Object.keys({...terms,code:0,adId:0,buyerUid:0,sellerUid:0,price:0,quantity:0,feePercent:0,itemIndex:0}).map(key=>[key,secured[key]]));
  const db=memory({'ads/ADTEST':ad,'orders/BZTEST':secured,'marketOrderProofs/BZTEST':proof});
  const paidAt=Date.now()-5000;
  await marketSettle(db,{...payment,transaction_amount:20.40,date_approved:new Date(paidAt).toISOString()},'BZTEST');
  const doc=await db.get('orders/BZTEST');
  assert.equal(doc.data.sellerNet,18);
  assert.equal(doc.data.deliveryDueAtMs,paidAt+3600000);
  const details={orderId:'BZTEST',kind:'delivery_delay',chatReviewNotice:1,reason:'Não recebi até o prazo informado.'};
  await assert.rejects(marketHelp(db,buyer,details),/ainda não foi atingido/);
  await db.commit([{doc,patch:{deliveryDueAtMs:Date.now()-1000}}]);
  await assert.rejects(marketHelp(db,seller,details),/ainda não foi atingido/);
  const result=await marketHelp(db,buyer,details);
  const ticket=(await db.get('supportTickets/'+result.id)).data;
  assert.equal(ticket.vipPriority,true);
  assert.equal(ticket.kind,'delivery_delay');
  assert.ok(ticket.vipResponseTargetAtMs>ticket.createdAtMs);
  db.getMany=paths=>Promise.all(paths.map(path=>db.get(path)));
  db.marketPaidOrders=async()=>[(await db.get('orders/BZTEST')).data];
  const {rows}=await marketFinanceReport(db,new URLSearchParams({from:'2026-12-01',to:'2026-12-03'}));
  assert.equal(rows[0].commissionCents,200);
  assert.equal(rows[0].priorityFeeCents,40);
  assert.equal(rows[0].grossCents,240);
});
test('A meta de primeira resposta VIP acumula quatro horas úteis sem contar o fim de semana',()=>{
  assert.equal(new Date(marketVipResponseTarget(Date.parse('2026-12-04T19:00:00Z'))).toISOString(),'2026-12-07T14:00:00.000Z');
});
test('Saldo antigo gravável pelo cliente não vira saldo comprovado',()=>{
  const state=marketWalletState({saldo:999999,pending:999999,pendingItems:[{amount:50000,releaseAtMs:1}]});
  assert.equal(state.available,0);assert.equal(state.pending,0);
});
test('Liberação usa dez dias do servidor e não duplica ao consultar novamente',()=>{
  const now=Date.now(),data={secureVersion:1,secureSaldoCents:100,securePendingItems:[{cents:1800,releaseAtMs:now+10000,released:false,deliveryConfirmed:true}]};
  assert.equal(marketWalletState(data,now).available,100);
  const state=marketWalletState(data,now+10001);assert.equal(state.available,1900);
  assert.equal(marketWalletState({...data,secureSaldoCents:state.available,securePendingItems:state.items},now+20000).available,1900);
});
test('Limites de saque permitem o teto por modalidade e recusam um centavo acima antes de debitar',async()=>{
  for (const [mode,amount,fee] of [['normal',2000,0],['turbo',1500,2]]) {
    const db=memory({'financialWallets/seller':{secureVersion:1,secureSaldoCents:400000}});
    const input={amount,pixKey:'teste@example.test',cpf:'52998224725',mode};
    await assert.rejects(marketWithdraw(db,seller,{...input,amount:amount+0.01}),/Limite por saque/);
    assert.equal((await db.get('financialWallets/seller')).data.secureSaldoCents,400000);
    assert.equal((await marketWithdraw(db,seller,input)).fee,fee);
    assert.equal((await db.get('financialWallets/seller')).data.secureSaldoCents,400000-(amount+fee)*100);
  }
});
test('Saques concorrentes não gastam o mesmo saldo; valor e taxa são imutáveis no cliente',async()=>{
  const db=memory({'financialWallets/seller':{secureVersion:1,secureSaldoCents:1000,securePendingItems:[]}});
  const input={amount:8,pixKey:'teste@example.test',cpf:'52998224725',mode:'turbo',fee:0};
  const results=await Promise.allSettled([marketWithdraw(db,seller,input),marketWithdraw(db,seller,input)]);
  assert.equal(results.filter(item=>item.status==='fulfilled').length,1);
  assert.equal((await db.get('financialWallets/seller')).data.secureSaldoCents,0);
  const withdrawal=[...db.rows].find(([key])=>key.startsWith('secureWithdrawals/'))[1].data;
  assert.equal(withdrawal.fee,2);assert.equal(withdrawal.status,'processando');
});
test('Saldo em análise ou não comprovado não permite saque',async()=>{
  for(const wallet of [{saldo:500},{secureVersion:1,secureSaldoCents:50000,securityHold:true}]) {
    const db=memory({'financialWallets/seller':wallet});await assert.rejects(marketWithdraw(db,seller,{amount:1,pixKey:'pix',cpf:'52998224725'}));
    assert.equal([...db.rows.keys()].filter(key=>key.startsWith('secureWithdrawals/')).length,0);
  }
});
test('Cota diária é separada por modalidade, respeita o MAX e inclui saques anteriores do mesmo dia',async()=>{
  const wallet={secureVersion:1,secureSaldoCents:10000},now=Date.now();
  const db=memory({'financialWallets/seller':wallet,'secureWithdrawals/OLD':{userId:seller.uid,mode:'normal',createdAtMs:now}});
  const input={amount:1,pixKey:'pix',cpf:'52998224725'};
  await assert.rejects(marketWithdraw(db,seller,input),/limite diário de saques Normal/);
  await marketWithdraw(db,seller,{...input,mode:'turbo'});
  await assert.rejects(marketWithdraw(db,seller,{...input,mode:'turbo'}),/limite diário de saques Turbo/);
  const premium={member:{active:true,expiresAt:now+60000}};
  const requests=await Promise.allSettled([marketWithdraw(db,seller,input,premium),marketWithdraw(db,seller,input,premium)]);
  assert.equal(requests.filter(result=>result.status==='fulfilled').length,1);
  await marketWithdraw(db,seller,{...input,mode:'turbo'},premium);
  await assert.rejects(marketWithdraw(db,seller,{...input,mode:'turbo'},premium),/limite diário/);
  const nextDay=memory({'financialWallets/seller':{...wallet,withdrawalDay:'2000-01-01',withdrawalNormalUsed:2,withdrawalTurboUsed:2}});
  const reset=await marketWithdraw(nextDay,seller,input);
  assert.equal(reset.withdrawalLimits.normalUsed,1);
  assert.equal(reset.withdrawalLimits.turboUsed,0);
});
test('Saque por e-mail consome o código no primeiro saque e dispensa novo código no mesmo dia',async()=>{
  const db=memory({'financialWallets/seller':{secureVersion:1,secureSaldoCents:2000}});
  const env={WITHDRAWAL_EMAIL_ENABLED:'true',WITHDRAWAL_EMAIL_API_KEY:'fake',WITHDRAWAL_EMAIL_FROM:'ZuhStore <saque@example.test>',WITHDRAWAL_CODE_SECRET:'aa'.repeat(32)};
  const input={amount:3,pixKey:'pix@example.test',cpf:'52998224725',email:buyer.email};
  let email;
  const deps={db,rate:async()=>{},readMember:async()=>({active:true,expiresAt:Date.now()+60000}),auth:async()=>({...seller,emailVerified:true}),async fetcher(url,init){
    assert.equal(url,'https://api.resend.com/emails');
    email=JSON.parse(init.body);
    return new Response(null,{status:200});
  }};
  function post(path,body,settings=env,customDeps=deps) {
    return marketHandle(new Request('https://worker.test/market/withdraw'+path,{method:'POST',body:JSON.stringify(body)}),settings,customDeps);
  }
  assert.equal((await post('/code',input,{})).status,404);
  assert.equal((await post('',input,{WITHDRAWAL_EMAIL_ENABLED:'true'})).status,503);
  assert.equal((await post('/code',input,env,{...deps,auth:async()=>seller})).status,403);
  assert.equal((await post('',input)).status,403);
  const issued=await post('/code',input);
  assert.equal(issued.status,200);
  const {challengeId}=await issued.json();
  assert.deepEqual(email.to,[seller.email]);
  assert.ok(!email.text.includes(input.cpf)&&!email.text.includes(input.pixKey));
  assert.equal((await post('/code',input)).status,429);
  const code=email.text.match(/\b\d{6}\b/)[0], confirmed={...input,challengeId,code};
  assert.equal((await post('',{...confirmed,pixKey:'outro@example.test'})).status,403);
  assert.equal((await post('',{...confirmed,amount:4})).status,403);
  assert.equal((await db.get('financialWallets/seller')).data.secureSaldoCents,2000);
  const results=await Promise.all([post('',confirmed),post('',confirmed)]);
  assert.deepEqual(results.map(response=>response.status).sort(),[200,409]);
  assert.equal((await db.get('financialWallets/seller')).data.secureSaldoCents,1700);
  assert.equal((await db.get('withdrawalChallenges/seller')).data.digest,'');
  assert.equal((await post('',input)).status,200);
  assert.equal((await post('',{...input,mode:'turbo'})).status,200);
  const challengeDoc=await db.get('withdrawalChallenges/seller');
  await db.commit([{doc:challengeDoc,patch:{verifiedDay:'2000-01-01'}}]);
  assert.equal((await post('',{...input,mode:'turbo'})).status,403);
});
test('Comprador e vendedor não conseguem aprovar Pix ou concluir pedido não pago',async()=>{
  const db=dbWithOrder();
  for(const user of [buyer,seller,{uid:'intruder'}]) for(const status of ['pago','concluido','aprovado']) await assert.rejects(marketChangeStatus(db,user,'BZTEST',status));
  assert.equal((await db.get('orders/BZTEST')).data.status,'aguardando_pagamento');
});
test('Só vendedor inicia entrega e só comprador confirma conclusão após Pix real',async()=>{
  const db=dbWithOrder();await marketSettle(db,payment,'BZTEST');
  await assert.rejects(marketChangeStatus(db,buyer,'BZTEST','em_entrega'));
  await marketChangeStatus(db,seller,'BZTEST','em_entrega');
  await assert.rejects(marketChangeStatus(db,seller,'BZTEST','concluido'));
  await marketChangeStatus(db,buyer,'BZTEST','concluido');
  assert.equal((await db.get('orders/BZTEST')).data.status,'concluido');
});
test('Avaliação exige conclusão verificada e só pode ser criada uma vez por participante',async()=>{
  const db=dbWithOrder();await assert.rejects(marketReview(db,buyer,{orderId:'BZTEST',stars:5}));
  await marketSettle(db,payment,'BZTEST');await marketChangeStatus(db,buyer,'BZTEST','concluido');
  const input={orderId:'BZTEST',stars:5,comment:'Ótimo'};
  const result=await Promise.allSettled([marketReview(db,buyer,input),marketReview(db,buyer,input)]);
  assert.equal(result.filter(item=>item.status==='fulfilled').length,1);
  assert.equal((await db.get('ads/ADTEST')).data.ratingCount,1);
});
test('Chat ignora remetente fornecido pelo cliente e bloqueia terceiros',async()=>{
  const db=dbWithOrder();await marketSettle(db,payment,'BZTEST');
  await assert.rejects(marketMessage(db,{uid:'intruder'},{orderId:'BZTEST',text:'x'}));
  await marketMessage(db,buyer,{orderId:'BZTEST',text:'Olá',senderUid:'seller'});
  const messages=[...db.rows].filter(([key])=>key.startsWith('orders/BZTEST/messages/'));assert.equal(messages.length,1);assert.equal(messages[0][1].data.senderUid,'buyer');
});
test('Estorno bloqueia saque mesmo que a carteira tenha saldo',async()=>{
  const db=dbWithOrder();await marketSettle(db,payment,'BZTEST');
  await marketSettle(db,{...payment,status:'refunded',transaction_amount_refunded:20},'BZTEST');
  assert.equal((await db.get('financialWallets/seller')).data.securityHold,true);
  assert.equal((await db.get('orders/BZTEST')).data.status,'reembolsado');
});
test('Rotas antigas não oferecem alternativa sem autenticação; origem externa é recusada',async()=>{
  let calls=0;
  const auth=async()=>{calls++;const error=Error('Sessão inválida');error.status=401;throw error;};
  for(const path of ['/create-pix','/status?paymentId=123','/old/create-pix','/payout']) {
    const response=await marketHandle(new Request('https://worker.test'+path),{},{auth});assert.equal(response.status,401);
  }
  assert.equal(calls,4);
  const response=await marketHandle(new Request('https://worker.test/create-pix',{headers:{Origin:'https://evil.test'}}),{},{auth});
  assert.equal(response.status,403);assert.equal(response.headers.get('Access-Control-Allow-Origin'),null);
});
test('Codificação Firestore preserva campos financeiros, arrays, booleanos e nulos',()=>{
  const data={saldo:123.45,cents:12345,items:[{cents:800,released:false}],name:'Bloxzuh',value:null};
  assert.deepEqual(firestoreDecode(firestoreValue(data)),data);
  assert.throws(()=>firestoreValue({value:NaN}));
});
test('O endereço temporário exato é autorizado, sem permitir o domínio abandonado ou outros projetos Pages',async()=>{
  for (const origin of ['https://xinzuhgamer.pages.dev','https://bloxzuh.store','https://www.bloxzuh.store','https://other.pages.dev','https://xinzuhgamer.pages.dev.evil.test']) {
    const response=await marketHandle(new Request('https://worker.test/market/wallet',{method:'OPTIONS',headers:{Origin:origin}}),{});
    assert.equal(response.status,origin==='https://xinzuhgamer.pages.dev'?204:403);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'),origin==='https://xinzuhgamer.pages.dev'?origin:null);
  }
});
