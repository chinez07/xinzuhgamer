// JavaScript / market-core.mjs / Cloudflare Workers / pedidos e carteira com autoridade no servidor.
import {firestoreService} from './firestore-service.mjs';
import {maxReadMember, maxUser, maxValidCPF} from './max-core.mjs';
import {homeTrends,trendCategory} from './home-trends.mjs';
import {identityReviewerUid,manualIdentity,manualIdentityRequestLimit} from './manual-identity.mjs';
import {accountData,accountLookupCep} from './account-data.mjs';
import {getOrCreateAccountCode} from './account-code.mjs';
import {chatSystemEvent,closeChatMediation,mediationNotifications,publicStaffRoles,staffOperations} from './staff-operations.mjs';
import {staffWithdrawals} from './staff-withdrawals.mjs';
import {staffDecisionEvent} from './staff-case-queue.mjs';
import '../js/order-report-policy.js';
const MARKET_RELEASE = 10*86400000;
const marketOrderFields=['code','adId','buyerUid','sellerUid','total','price','quantity','feePercent','itemIndex','subtotal','vipPlan','priorityFeeCents','deliveryHours'];
function marketAccountNotice(ad) {
  const accountDeclared=ad?.productType==='Conta';
  return {accountDeclared,creatorDeclared:accountDeclared&&ad.origin==='Criador da Conta',
    recoveryEmailDeclared:accountDeclared&&ad.accountInfo==='Possui e-mail de recuperação'};
}
let marketRateReady;
function marketError(text,status=400) {const error=Error(text); error.status=status; throw error;}
function marketId(value) {if (!/^[A-Za-z0-9_-]{1,128}$/.test(String(value||''))) marketError('Identificador inválido.'); return String(value);}
export function marketCents(value) {const number=Number(value); if(!Number.isFinite(number)||number<0.01||number>100000) marketError('Valor inválido.'); return Math.round(number*100);}
function marketParty(order,user) {if (!order || ![order.buyerUid,order.sellerUid].includes(user.uid)) marketError('Sem permissão para este pedido.',403);}
async function marketSecure(db,order) {
  if(order?.secureVersion!==1) marketError('Este pedido antigo precisa de conferência administrativa.',409);
  const proof=await db.get('marketOrderProofs/'+marketId(order.code));
  if(!proof.data) marketError('Este pedido não tem registro financeiro comprovado.',409);
  for(const field of marketOrderFields) {
    // O checkout anterior gravava o plano padrão apenas no pedido.
    if(field==='vipPlan'&&proof.data.vipPlan===undefined&&order.vipPlan==='none')continue;
    if(proof.data[field]!==order[field])marketError('Pedido divergente do registro financeiro.',409);
  }
  if(!!order.paymentVerified!==!!proof.data.paymentVerified) marketError('Pagamento divergente do registro financeiro.',409);
  return proof;
}
export function marketQuote(ad, input, user) {
  if (!ad || ad.status!=='ativo' || !ad.sellerUid) marketError('Anúncio indisponível.',409);
  if(ad.sellerUid===user.uid) marketError('Você não pode comprar o próprio anúncio.');
  const quantity = input.quantity == null ? 1 : Number(input.quantity);
  if(!Number.isInteger(quantity)||quantity<1||quantity>100) marketError('Quantidade inválida.');
  let item=null,index=null;
  if(String(ad.model).toLowerCase()==='dinamico') {
    index=Number(input.itemIndex);
    if(input.itemIndex==null||!Number.isInteger(index)||index<0||!ad.items?.[index]) marketError('Escolha um item válido.');
    item=ad.items[index];
  }
  const stock=Number(item ? item.stock : ad.stock);
  if(!Number.isInteger(stock)||stock<quantity) marketError('Estoque insuficiente.',409);
  const cents=marketCents(item ? item.price : ad.price);
  if(cents*quantity>10000000) marketError('Pedido acima do limite.');
  const fees={prata:9.99,ouro:11.99,diamante:12.99};
  const feePercent=fees[String(ad.visibility||'prata').toLowerCase()] || fees.prata;
  const subtotalCents=cents*quantity,vipPlan=input.vipPlan??'none';
  if(!['none','priority'].includes(vipPlan))marketError('Plano adicional inválido.');
  const policy=globalThis.ZuhStoreReportPolicy;
  const priorityFeeCents=vipPlan==='priority'?policy.priorityFeeCents(subtotalCents):0;
  const totalCents=subtotalCents+priorityFeeCents;
  if(totalCents>10000000)marketError('Pedido acima do limite.');
  if(input.expectedTotal!=null&&reportedCents(input.expectedTotal)!==totalCents)marketError('O preço mudou. Atualize o checkout e confira o total.',409);
  const deliveryHours=policy.deliveryHours(ad.deliveryHours);
  if(input.expectedDeliveryHours!==undefined&&input.expectedDeliveryHours!==deliveryHours)marketError('O prazo de entrega mudou. Atualize o checkout para conferir.',409);
  return {price:cents/100,quantity,subtotal:subtotalCents/100,total:totalCents/100,feePercent,vipPlan,priorityFeeCents,deliveryHours,itemIndex:index,itemName:item ? String(item.name||item.title||'Item').slice(0,120) : ''};
}
async function marketAtomic(db, work) {
  for(let attempt=0;attempt<5;attempt++) {try {return await work();} catch(error) {if(!error.conflict||attempt===4) throw error;}}
}
async function marketRate(env,key,limit,interval=60000,message) {
  if(!env.MAX_DB) marketError('Proteção contra abuso indisponível.',503);
  if(!marketRateReady) marketRateReady=env.MAX_DB.exec('CREATE TABLE IF NOT EXISTS market_rate (key TEXT PRIMARY KEY, bucket INTEGER NOT NULL, count INTEGER NOT NULL)').catch(error=>{marketRateReady=null;throw error;});
  await marketRateReady;
  const bucket=Math.floor(Date.now()/interval);
  const row=await env.MAX_DB.prepare('INSERT INTO market_rate(key,bucket,count) VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN bucket=excluded.bucket THEN count+1 ELSE 1 END,bucket=excluded.bucket RETURNING count').bind(key,bucket).first();
  if(row.count>limit) marketError(message||(interval===60000?'Muitas tentativas. Aguarde um minuto.':'A fila de verificações atingiu o limite diário. Tente amanhã.'),429);
}
export function marketWalletState(data,now=Date.now()) {
  const wallet=data||{};
  let available=wallet.secureVersion===1 ? Number(wallet.secureSaldoCents)||0 : 0;
  let pending=0;
  const items=(wallet.securePendingItems||[]).map(item=>{
    if(!Number.isSafeInteger(item.cents)||item.cents<0) marketError('Carteira exige conferência.',409);
    if(!item.released&&item.deliveryConfirmed===true&&item.releaseAtMs<=now) {available+=item.cents; return {...item,released:true};}
    if(!item.released) pending+=item.cents;
    return item;
  });
  if(!Number.isSafeInteger(available)||available<0) marketError('Carteira exige conferência.',409);
  return {available,pending,items,withdrawn:Number(wallet.secureWithdrawnCents)||0,blocked:!!wallet.securityHold||!!wallet.supportHoldTickets?.length};
}
function marketWalletPatch(state) {return {secureVersion:1,secureSaldoCents:state.available,securePendingItems:state.items,secureWithdrawnCents:state.withdrawn,updatedAtMs:Date.now()};}
function marketNotification(uid,order,title,body,type='venda') {
  return {doc:{path:'notifications/NT'+crypto.randomUUID().replace(/-/g,''),version:null},patch:{userId:uid,type,title,body:String(body||'').slice(0,120),link:'pedido.html?id='+encodeURIComponent(order.code),read:false,createdAtMs:Date.now()}};
}
async function marketWallet(db,user,env,member) {
  return marketAtomic(db,async()=>{
    const doc=await db.get('financialWallets/'+user.uid),state=await marketDeliveryWallet(db,doc.data);
    const legacy=await db.get('wallets/'+user.uid);
    const day=marketWithdrawalDay();
    const codeRequired=env.WITHDRAWAL_EMAIL_ENABLED==='true';
    const challenge=codeRequired ? await db.get('withdrawalChallenges/'+user.uid) : null;
    const verifiedToday=codeRequired&&await marketWithdrawalVerified(challenge.data,user,day);
    const limits=await marketWithdrawalLimits(db,doc.data,user.uid,member,day);
    await db.commit([{doc,patch:{...marketWalletPatch(state),...marketWithdrawalUsage(day,limits.normalUsed,limits.turboUsed)}}]);
    return {saldo:state.available/100,pending:state.pending/100,withdrawn:state.withdrawn/100,pendingItems:state.items.map(item=>({...item,amount:item.cents/100})),securityHold:state.blocked,legacyBalanceReview:!!(legacy.data?.saldo||legacy.data?.pending),withdrawalLimits:{...limits,codeRequired,verifiedToday}};
  });
}
export function marketCheckPayment(payment,order,id) {
  if(String(payment.id)!==String(id)||String(order.mpPaymentId)!==String(id)||payment.external_reference!==order.code||payment.metadata?.bloxzuh_order!==order.code||payment.metadata?.buyer_uid!==order.buyerUid||marketCents(payment.transaction_amount)!==marketCents(order.total)||payment.currency_id!=='BRL'||payment.payment_method_id!=='pix') marketError('O pagamento não corresponde ao pedido.',409);
  if(payment.status==='approved'&&payment.live_mode!==true) marketError('Pagamento de teste não libera uma compra real.',409);
  if(Number(payment.transaction_amount_refunded)>0||['refunded','charged_back'].includes(payment.status)) return 'refunded';
  return payment.status;
}
async function marketMP(env,fetcher,id) {
  const response=await fetcher('https://api.mercadopago.com/v1/payments/'+encodeURIComponent(marketId(id)),{headers:{Authorization:'Bearer '+env.MP_ACCESS_TOKEN}});
  if(!response.ok) marketError('Não foi possível consultar o Pix.',502);
  return response.json();
}
function reportedCents(value) {
  if (!['number','string'].includes(typeof value) || String(value).trim()==='') return null;
  const cents=Math.round(Number(value)*100);
  return Number.isSafeInteger(cents)&&cents>=0 ? cents : null;
}
function marketFinancePayment(payment,status) {
  const adjusted=status==='refunded';
  const charges=Array.isArray(payment.charges_details)?payment.charges_details.filter(row=>row?.name==='mercadopago_fee'&&row.accounts?.from==='collector'):[];
  let processorFeeCents=null;
  if(charges.length) {
    const balances=charges.map(row=>{
      const original=reportedCents(row.amounts?.original),returned=reportedCents(row.amounts?.refunded);
      return original===null || (adjusted&&returned===null) || (returned??0)>original ? null : original-(returned??0);
    });
    if(balances.every(value=>value!==null))processorFeeCents=balances.reduce((sum,value)=>sum+value,0);
  } else if(!adjusted&&Array.isArray(payment.fee_details)) {
    const fees=payment.fee_details.filter(row=>row?.type==='mercadopago_fee'&&row.fee_payer==='collector').map(row=>reportedCents(row.amount));
    if(fees.length&&fees.every(value=>value!==null))processorFeeCents=fees.reduce((sum,value)=>sum+value,0);
  }
  const total=reportedCents(payment.transaction_amount);
  const refundedCents=adjusted?(payment.status==='charged_back'||payment.status==='refunded'?total:reportedCents(payment.transaction_amount_refunded)):0;
  return {processorFeeCents,refundedCents,processorUpdatedAtMs:Date.parse(payment.date_last_updated||'')||0};
}
function marketFinanceUpdate(proof,payment,status) {
  const next=marketFinancePayment(payment,status),current=proof.data.financePayment;
  if(current&&(current.processorUpdatedAtMs>next.processorUpdatedAtMs ||
    (current.refundedCents>0&&status==='approved') ||
    (current.processorUpdatedAtMs===next.processorUpdatedAtMs&&current.refundedCents===next.refundedCents&&next.processorFeeCents===null)))return current;
  return next;
}
function marketFinanceDate(value) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value||'')) marketError('Informe as datas do período.');
  const day=Date.parse(value+'T00:00:00Z');
  if(!Number.isFinite(day)||new Date(day).toISOString().slice(0,10)!==value)marketError('Informe uma data válida.');
  return day+3*3600000;
}
function marketFinanceRow(order,proof) {
  const totalCents=marketCents(proof.total);
  const priorityFeeCents=proof.priorityFeeCents??0;
  const commissionCents=totalCents-priorityFeeCents-reportedCents(order.sellerNet);
  const finance=proof.financePayment;
  const refundRecorded=order.status==='reembolsado'||finance?.refundedCents>0;
  const refundedCents=refundRecorded?(finance?.refundedCents??null):0;
  const needsReview=refundRecorded&&refundedCents!==totalCents;
  const grossCents=needsReview?null:refundRecorded?0:commissionCents+priorityFeeCents;
  const processorFeeCents=refundRecorded&&!finance?.refundedCents?null:(finance?.processorFeeCents??null);
  return {code:order.code,title:order.adTitle,paidAtMs:order.paidAtMs,totalCents,commissionCents,priorityFeeCents,refundedCents,grossCents,processorFeeCents,
    netCents:grossCents===null||processorFeeCents===null?null:grossCents-processorFeeCents,
    status:refundRecorded?(needsReview?'review':'refunded'):'paid'};
}
export async function marketFinanceReport(db,params) {
  const start=marketFinanceDate(params.get('from')),end=marketFinanceDate(params.get('to'))+86400000;
  if(end<=start||end-start>93*86400000)marketError('Escolha um período de até 93 dias.');
  const limit=500, orders=await db.marketPaidOrders(start,end,limit+1);
  if(orders.length>limit)marketError('Há mais de 500 pagamentos neste período. Escolha datas mais próximas para calcular totais completos.',422);
  const eligible=orders.filter(order=>order.secureVersion===1&&order.sellerWalletApplied===true&&reportedCents(order.sellerNet)!==null);
  const paths=eligible.map(order=>'marketOrderProofs/'+marketId(order.code));
  const references=[];
  for(let index=0;index<paths.length;index+=100) references.push(...await db.getMany(paths.slice(index,index+100),['total','paymentVerified','financePayment','priorityFeeCents']));
  const proofs=new Map(references.map(record=>[record.path,record.data]));
  const rows=eligible.flatMap(order=>{
    const proof=proofs.get('marketOrderProofs/'+order.code);
    return proof&&order.total===proof.total&&!!order.paymentVerified===!!proof.paymentVerified?[marketFinanceRow(order,proof)]:[];
  });
  const totals={orders:rows.length,grossCents:0,processorFeeCents:0,netCents:0,refundCents:0,unreconciled:0,excluded:orders.length-rows.length};
  for(const row of rows) {
    totals.grossCents+=row.grossCents??0;
    totals.processorFeeCents+=row.processorFeeCents??0;
    totals.netCents+=row.netCents??0;
    totals.refundCents+=row.refundedCents??0;
    if(row.netCents===null)totals.unreconciled++;
  }
  return {totals,rows};
}
async function marketFinanceSync(db,env,fetcher,id) {
  const initial=(await db.get('orders/'+id)).data;
  await marketSecure(db,initial);
  if(!initial.paidAtMs||!initial.mpPaymentId||reportedCents(initial.sellerNet)===null)marketError('Pedido sem pagamento confirmado.',409);
  const payment=await marketMP(env,fetcher,initial.mpPaymentId);
  return marketAtomic(db,async()=>{
    const order=(await db.get('orders/'+id)).data,proof=await marketSecure(db,order);
    const status=marketCheckPayment(payment,order,initial.mpPaymentId);
    if(payment.live_mode!==true||!['approved','refunded'].includes(status))marketError('O Mercado Pago ainda não confirmou este pagamento.',409);
    const financePayment=marketFinanceUpdate(proof,payment,status);
    if(JSON.stringify(proof.data.financePayment)!==JSON.stringify(financePayment))await db.commit([{doc:proof,patch:{financePayment}}]);
    return marketFinanceRow(order,{...proof.data,financePayment});
  });
}
export async function marketSettle(db,payment,orderId) {
  return marketAtomic(db,async()=>{
    const doc=await db.get('orders/'+marketId(orderId)),order=doc.data;
    if(!order) marketError('Pedido não encontrado.',404);
    const proof=await marketSecure(db,order);
    const status=marketCheckPayment(payment,order,payment.id);
    if(status==='refunded') {
      const wallet=await db.get('financialWallets/'+marketId(order.sellerUid));
      const financePayment=payment.live_mode===true ? marketFinanceUpdate(proof,payment,status) : (proof.data.financePayment||null);
      await db.commit([{doc,patch:{status:'reembolsado',paymentVerified:false,updatedAtMs:Date.now()}},{doc:proof,patch:{paymentVerified:false,financePayment}},{doc:wallet,patch:{securityHold:true,securityHoldReason:'Pagamento estornado: '+order.code}}]);
      return {status:'refunded',approved:false};
    }
    if(status!=='approved') return {status,approved:false};
    const financePayment=marketFinanceUpdate(proof,payment,status);
    if(order.paymentVerified) {
      if(JSON.stringify(proof.data.financePayment)!==JSON.stringify(financePayment))await db.commit([{doc:proof,patch:{financePayment}}]);
      return {status:'approved',approved:true};
    }
    if(order.sellerWalletApplied) marketError('Pagamento em conferência administrativa.',409);
    const paidAt=Date.parse(payment.date_approved||'');
    if(!Number.isFinite(paidAt)||paidAt<=0||paidAt>Date.now()+300000) marketError('Data de pagamento inválida.',409);
    const wallet=await db.get('financialWallets/'+marketId(order.sellerUid));
    const state=marketWalletState(wallet.data);
    if(state.items.length>=400) marketError('Carteira exige consolidação administrativa.',409);
    const cents=Math.round(marketCents(order.subtotal??order.total)*(1-order.feePercent/100));
    state.items.push({orderId:order.code,code:order.code,cents,releaseAtMs:paidAt+MARKET_RELEASE,released:false,deliveryConfirmed:false});
    const adDoc=await db.get('ads/'+marketId(order.adId)),ad=adDoc.data;
    const changes=[{doc:wallet,patch:marketWalletPatch(state)}];
    let stockIssue=false;
    if(ad) {
      const qty=order.quantity,patch={sold:(Number(ad.sold)||0)+qty,updatedAtMs:Date.now()};
      if(order.itemIndex!=null&&ad.items?.[order.itemIndex]) {
        const items=ad.items.map(item=>({...item}));
        stockIssue=Number(items[order.itemIndex].stock)<qty;
        items[order.itemIndex].stock=Math.max(0,(Number(items[order.itemIndex].stock)||0)-qty);
        patch.items=items; patch.stock=items.reduce((sum,item)=>sum+Math.max(0,Number(item.stock)||0),0);
      } else {stockIssue=Number(ad.stock)<qty; patch.stock=Math.max(0,(Number(ad.stock)||0)-qty);}
      if(!patch.stock) patch.status='pausado';
      changes.push({doc:adDoc,patch});
    } else stockIssue=true;
    if(stockIssue) changes[0].patch={...changes[0].patch,securityHold:true,securityHoldReason:'Estoque em conferência: '+order.code};
    const accountNotice=typeof order.accountDeclared==='boolean'?{}:marketAccountNotice(ad);
    changes.push({doc,patch:{status:'pago',paymentVerified:true,paidAtMs:paidAt,releaseEarliestAtMs:paidAt+MARKET_RELEASE,
      ...(order.deliveryHours?{deliveryDueAtMs:paidAt+order.deliveryHours*3600000}:{}),
      ...accountNotice,stockApplied:true,stockNeedsReview:stockIssue,sellerWalletApplied:true,sellerNet:cents/100,updatedAtMs:Date.now()}});
    changes.push({doc:proof,patch:{paymentVerified:true,financePayment}});
    changes.push(marketNotification(order.sellerUid,order,'Pagamento confirmado',order.adTitle));
    await db.commit(changes);
    return {status:'approved',approved:true};
  });
}
const marketWithdrawalCalendar = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'});
function marketWithdrawalDay(now=Date.now()) {return marketWithdrawalCalendar.format(now);}
async function marketWithdrawalLimits(db,wallet,uid,member,day) {
  const today=wallet?.withdrawalDay===day ? wallet : {};
  const limits={limit:member.active&&member.expiresAt>Date.now()?2:1,normalUsed:today.withdrawalNormalUsed||0,turboUsed:today.withdrawalTurboUsed||0};
  // Older wallets have no counter. Include requests already made on rollout day.
  if(wallet&&!wallet.withdrawalDay) {
    for(const item of await db.withdrawalsForQuota(uid)) {
      if(Number.isFinite(item.createdAtMs)&&marketWithdrawalDay(item.createdAtMs)===day) limits[item.mode==='turbo'?'turboUsed':'normalUsed']++;
    }
  }
  return limits;
}
function marketWithdrawalUsage(day,normalUsed,turboUsed) {return {withdrawalDay:day,withdrawalNormalUsed:normalUsed,withdrawalTurboUsed:turboUsed};}
function marketCheckWithdrawalLimit(limits,mode) {
  if(limits[mode+'Used']>=limits.limit) marketError('Você atingiu o limite diário de saques '+(mode==='turbo'?'Turbo':'Normal')+'. O limite renova à meia-noite, no horário de Brasília.',409);
}
function marketWithdrawalDetails(user,input) {
  const amount=marketCents(input.amount);
  if(amount<100) marketError('Valor mínimo de saque: R$ 1.');
  const mode=input.mode==='turbo'?'turbo':'normal',fee=mode==='turbo'?200:0;
  const limit=mode==='turbo'?150000:200000;
  if(amount>limit) marketError(mode==='turbo'?'Limite por saque Turbo: R$ 1.500,00.':'Limite por saque Normal: R$ 2.000,00.');
  const pixKey=String(input.pixKey||'').trim(),cpf=String(input.cpf||'').replace(/\D/g,'');
  if(!pixKey||pixKey.length>200||!maxValidCPF(cpf)) marketError('Confira a chave Pix e o CPF.');
  return {amount,mode,fee,pixKey,cpf,holderName:String(input.holderName||user.name).slice(0,120),pixType:String(input.pixType||'cpf').slice(0,30)};
}
function marketCheckWithdrawalBalance(state,amount,fee) {
  if(state.blocked) marketError('Saque em análise administrativa.',409);
  if(amount+fee>state.available) marketError('Saldo disponível insuficiente.',409);
}
async function marketWithdrawalKey(env,user) {
  if(!user.emailVerified||!user.email) marketError('Confirme o e-mail da sua conta para solicitar saques.',403);
  if(!env.WITHDRAWAL_EMAIL_API_KEY||!env.WITHDRAWAL_EMAIL_FROM||!/^[a-f0-9]{64}$/i.test(env.WITHDRAWAL_CODE_SECRET||'')) {
    marketError('A confirmação de saque por e-mail está indisponível no momento.',503);
  }
  return crypto.subtle.importKey('raw',Uint8Array.from(env.WITHDRAWAL_CODE_SECRET.match(/../g),part=>parseInt(part,16)),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
}
async function marketWithdrawalEmailHash(user) {
  return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(user.uid+'\n'+user.email)))));
}
async function marketWithdrawalVerified(challenge,user,day) {
  return !!(user.emailVerified&&challenge?.verifiedDay===day&&challenge.verifiedEmailHash===await marketWithdrawalEmailHash(user));
}
function marketWithdrawalProof(user,id,details,code) {
  return new TextEncoder().encode(JSON.stringify([user.uid,user.email,id,details,code]));
}
async function marketSendWithdrawalCode(db,user,input,env,fetcher,member) {
  const key=await marketWithdrawalKey(env,user);
  const details=marketWithdrawalDetails(user,input);
  const id=crypto.randomUUID(), random=new Uint32Array(1);
  do {crypto.getRandomValues(random);} while(random[0]>=4294000000);
  const code=String(random[0]%1000000).padStart(6,'0');
  const digest=btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC',key,marketWithdrawalProof(user,id,details,code)))));
  const alreadyVerified=await marketAtomic(db,async()=>{
    const now=Date.now(),doc=await db.get('withdrawalChallenges/'+user.uid);
    const day=marketWithdrawalDay(now);
    if(await marketWithdrawalVerified(doc.data,user,day)) return true;
    if(doc.data?.createdAtMs+60000>now) marketError('Aguarde um minuto para pedir outro código.',429);
    const wallet=await db.get('financialWallets/'+user.uid);
    marketCheckWithdrawalLimit(await marketWithdrawalLimits(db,wallet.data,user.uid,member,day),details.mode);
    marketCheckWithdrawalBalance(await marketDeliveryWallet(db,wallet.data),details.amount,details.fee);
    await db.commit([{doc,patch:{id,digest,attempts:0,createdAtMs:now,expiresAtMs:now+600000,issuedDay:day}}]);
  });
  if(alreadyVerified) return {verifiedToday:true};
  const sent=await fetcher('https://api.resend.com/emails',{method:'POST',signal:AbortSignal.timeout(10000),headers:{Authorization:'Bearer '+env.WITHDRAWAL_EMAIL_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({
    from:env.WITHDRAWAL_EMAIL_FROM,to:[user.email],subject:'Código para confirmar seu saque na GoathStore',
    text:`Seu código é ${code} para o saque de R$ ${(details.amount/100).toFixed(2).replace('.',',')}. Ele vale por 10 minutos. Se não solicitou o saque, ignore este e-mail. Nunca compartilhe o código.`
  })}).catch(()=>null);
  if(!sent?.ok) marketError('Não foi possível enviar o código. Aguarde um minuto e tente novamente.',503);
  return {challengeId:id};
}
export async function marketWithdraw(db,user,input,{member={},confirmation}={}) {
  const details=marketWithdrawalDetails(user,input);
  const {amount,mode,fee,pixKey,cpf,holderName,pixType}=details;
  const withdrawalId='WD'+crypto.randomUUID().replace(/-/g,'').toUpperCase();
  return marketAtomic(db,async()=>{
    const changes=[];
    const now=Date.now(),day=marketWithdrawalDay(now);
    const wallet=await db.get('financialWallets/'+user.uid);
    const limits=await marketWithdrawalLimits(db,wallet.data,user.uid,member,day);
    marketCheckWithdrawalLimit(limits,mode);
    if(confirmation) {
      const doc=await db.get('withdrawalChallenges/'+user.uid),challenge=doc.data;
      if(await marketWithdrawalVerified(challenge,user,day)) {
        if(confirmation.id||confirmation.code) marketError('O código já foi confirmado hoje. Atualize a carteira antes de solicitar outro saque.',409);
      } else {
        if(typeof confirmation.code!=='string'||!/^\d{6}$/.test(confirmation.code)||!challenge?.digest||challenge.id!==confirmation.id||challenge.issuedDay!==day||challenge.expiresAtMs<=now||challenge.attempts>=5) {
          marketError('Peça um novo código de saque.',403);
        }
        const valid=await crypto.subtle.verify('HMAC',confirmation.key,Uint8Array.from(atob(challenge.digest),char=>char.charCodeAt(0)),marketWithdrawalProof(user,challenge.id,details,confirmation.code));
        if(!valid) {
          await db.commit([{doc,patch:{attempts:challenge.attempts+1}}]);
          marketError('Código incorreto ou dados do saque alterados.',403);
        }
        changes.push({doc,patch:{digest:'',expiresAtMs:0,verifiedDay:day,verifiedEmailHash:await marketWithdrawalEmailHash(user)}});
      }
    }
    const state=await marketDeliveryWallet(db,wallet.data,now);
    marketCheckWithdrawalBalance(state,amount,fee);
    state.available-=amount+fee; state.withdrawn+=amount;
    const withdrawal=await db.get('secureWithdrawals/'+withdrawalId);
    const availableAtMs=now+(mode==='turbo'?1800000:3*86400000);
    const normalUsed=limits.normalUsed+Number(mode==='normal'),turboUsed=limits.turboUsed+Number(mode==='turbo');
    await db.commit([...changes,{doc:wallet,patch:{...marketWalletPatch(state),...marketWithdrawalUsage(day,normalUsed,turboUsed)}},{doc:withdrawal,patch:{secureVersion:1,userId:user.uid,userName:user.name,userEmail:user.email,holderName,holderCpf:cpf,pixKey,pixType,amount:amount/100,fee:fee/100,mode,status:'processando',availableAtMs,createdAtMs:now}}]);
    return {id:withdrawalId,availableAtMs,mode,fee:fee/100,withdrawalLimits:{limit:limits.limit,normalUsed,turboUsed,codeRequired:!!confirmation,verifiedToday:!!confirmation}};
  });
}
export async function marketChangeStatus(db,user,id,next) {
  return marketAtomic(db,async()=>{
    const doc=await db.get('orders/'+marketId(id)),order=doc.data;
    marketParty(order,user); await marketSecure(db,order);
    if(next===order.status) return {ok:true};
    const seller=order.sellerUid===user.uid,buyer=order.buyerUid===user.uid;
    const allowed=(next==='cancelado'&&buyer&&order.status==='aguardando_pagamento'&&!order.mpPaymentId)||(next==='em_entrega'&&seller&&order.status==='pago'&&order.paymentVerified)||(next==='concluido'&&buyer&&['pago','em_entrega'].includes(order.status)&&order.paymentVerified);
    if(!allowed) marketError('Esta alteração de pedido não é permitida.',409);
    const notice=next==='em_entrega'
      ? marketNotification(order.buyerUid,order,'Seu pedido está em entrega','Já recebeu? Confira o produto e confirme o recebimento no pedido.','compra')
      : marketNotification(order.sellerUid,order,'Pedido atualizado',next);
    const changes=[{doc,patch:{status:next,updatedAtMs:Date.now(),...(next==='concluido'?{completedAtMs:Date.now(),saleCounted:true}:{})}},notice];
    if(next==='concluido') {if(order.supportOpenId)marketError('Há uma solicitação de ajuda aberta. Aguarde a análise antes de confirmar.',409);const wallet=await db.get('financialWallets/'+order.sellerUid);if(wallet.data)changes.push({doc:wallet,patch:{securePendingItems:(wallet.data.securePendingItems||[]).map(item=>(item.orderId||item.code)===order.code?{...item,deliveryConfirmed:true}:item)}});const ad=await db.get('ads/'+marketId(order.adId)); if(ad.data) changes.push({doc:ad,patch:{sales:(Number(ad.data.sales)||0)+order.quantity,updatedAtMs:Date.now()}});}
    await db.commit(changes);
    return {ok:true};
  });
}
async function marketCreate(db,user,input) {
  const doc=await db.get('ads/'+marketId(input.adId));
  const quote=marketQuote(doc.data,input,user),code='BZ'+crypto.randomUUID().replace(/-/g,'').toUpperCase();
  const order=await db.get('orders/'+code),now=Date.now(),ad=doc.data;
  const payload={secureVersion:1,code,adId:input.adId,adTitle:String(ad.title||'').slice(0,200)+(quote.itemName?' — '+quote.itemName:''),adCover:String(ad.cover||''),sellerUid:ad.sellerUid,sellerName:String(ad.sellerName||'Vendedor'),buyerUid:user.uid,buyerName:user.name,buyerEmail:user.email,category:String(ad.category||''),...quote,status:'aguardando_pagamento',createdAtMs:now,updatedAtMs:now};
  payload.discoveryCategory=trendCategory(ad);
  Object.assign(payload,marketAccountNotice(ad));
  const proof={path:'marketOrderProofs/'+code,version:null};
  const immutable=Object.fromEntries(marketOrderFields.map(field=>[field,payload[field]]));
  await db.commit([{doc:order,patch:payload},{doc:proof,patch:{...immutable,paymentVerified:false}},marketNotification(ad.sellerUid,payload,'Novo pedido',payload.adTitle)]); return {id:code,...payload};
}
export async function marketMessage(db,user,input,read=false) {
  return marketAtomic(db,async()=>{
    const doc=await db.get('orders/'+marketId(input.orderId)),order=doc.data;
    marketParty(order,user);await marketSecure(db,order);
    if(!order.paymentVerified||!['pago','em_entrega','concluido'].includes(order.status))marketError('O chat é liberado após a confirmação real do pagamento.',409);
    const buyer=user.uid===order.buyerUid,key=buyer?'buyerReadAtMs':'sellerReadAtMs',incoming=buyer?'buyerLastIncomingAtMs':'sellerLastIncomingAtMs';
    const legacy=Array.isArray(order.messages)?order.messages:[];
    if(read){
      const limit=Math.min(Date.now(),Number(input.upToMs)||Number(order[incoming])||Date.now());
      const unread=legacy.filter(item=>item.senderUid!==user.uid&&!item.read&&Number(item.createdAtMs||0)<=limit);
      const nextRead=Math.min(limit,Number(order[incoming])||0);
      if(!unread.length&&nextRead<=Number(order[key]||0))return {ok:true,unchanged:true};
      const patch={[key]:Math.max(nextRead,Number(order[key]||0))};
      if(unread.length)patch.messages=legacy.map(item=>unread.includes(item)?{...item,read:true,readAtMs:Date.now()}:item);
      await db.commit([{doc,patch}]);return {ok:true};
    }
    const text=String(input.text||'').trim(),image=marketChatImage(input.image);
    if((!text&&!image)||text.length>2000)marketError('Envie uma mensagem de até 2000 caracteres ou uma imagem.');
    const requestId=input.requestId||crypto.randomUUID();if(!/^[A-Za-z0-9_-]{12,80}$/.test(requestId))marketError('Identificador da mensagem inválido.');
    const message=await db.get('orders/'+order.code+'/messages/M'+requestId);
    if(message.data){if(message.data.senderUid!==user.uid||message.data.text!==text||message.data.image!==image)marketError('Reenvio divergente.',409);return {ok:true,id:message.path.split('/').at(-1)};}
    const now=Date.now(),recipient=buyer?'sellerLastIncomingAtMs':'buyerLastIncomingAtMs';
    await db.commit([{doc:message,patch:{senderUid:user.uid,senderName:user.name,text,image,createdAtMs:now}},
      {doc,patch:{[recipient]:now,lastMessageAtMs:now,lastMessageSenderUid:user.uid,messageCount:(Number(order.messageCount)||0)+1,updatedAtMs:now}},
      marketNotification(buyer?order.sellerUid:order.buyerUid,order,'Nova mensagem',image&&!text?'Imagem enviada no chat':text)]);
    return {ok:true,id:message.path.split('/').at(-1)};
  });
}
export async function marketReview(db,user,input) {
  const stars=Number(input.stars),comment=String(input.comment||'').trim();
  if(!Number.isInteger(stars)||stars<1||stars>5||comment.length>500) marketError('Avaliação inválida.');
  return marketAtomic(db,async()=>{
    const doc=await db.get('orders/'+marketId(input.orderId)),order=doc.data;
    marketParty(order,user); await marketSecure(db,order);
    if(!order.paymentVerified||order.status!=='concluido') marketError('Aguarde a conclusão da compra para avaliar.',409);
    const buyer=order.buyerUid===user.uid,flag=buyer?'reviewed':'buyerReviewed';
    if(order[flag]) marketError('Este pedido já foi avaliado.',409);
    const review=await db.get('reviews/'+(buyer?'RV':'RB')+order.code),now=Date.now();
    if(review.data) marketError('Este pedido já foi avaliado.',409);
    const payload={type:buyer?'ad':'buyer',orderId:order.code,adId:order.adId,adTitle:order.adTitle,itemName:order.itemName||'',sellerUid:order.sellerUid,buyerUid:order.buyerUid,buyerName:order.buyerName,fromUid:user.uid,fromName:user.name,toUid:buyer?order.sellerUid:order.buyerUid,stars,comment,createdAtMs:now};
    const patch=buyer?{reviewed:true,reviewStars:stars,reviewComment:comment}:{buyerReviewed:true,buyerReviewStars:stars,buyerReviewComment:comment};
    const changes=[{doc:review,patch:payload},{doc,patch:{...patch,updatedAtMs:now}},marketNotification(payload.toUid,order,'Nova avaliação',stars+' estrelas')];
    if(buyer) {
      const ad=await db.get('ads/'+marketId(order.adId));
      if(ad.data) {const count=(Number(ad.data.secureRatingCount)||0)+1,sum=(Number(ad.data.secureRatingSum)||0)+stars; changes.push({doc:ad,patch:{secureRatingCount:count,secureRatingSum:sum,rating:Math.round(sum/count*10)/10,ratingCount:count}});}
    }
    await db.commit(changes); return {id:review.path.split('/')[1]};
  });
}
async function marketCreatePix(db,env,user,input,request,fetcher) {
  const id=marketId(input.orderId),doc=await db.get('orders/'+id),order=doc.data;
  marketParty(order,user); await marketSecure(db,order);
  if(order.buyerUid!==user.uid) marketError('Só o comprador pode gerar o Pix.',403);
  if(order.mpPaymentId) {const payment=await marketMP(env,fetcher,order.mpPaymentId); marketCheckPayment(payment,order,payment.id); return marketPixResponse(payment);}
  if(order.status!=='aguardando_pagamento') marketError('Pedido não está aguardando pagamento.',409);
  const cpf=String(input.cpf||order.payerCpf||'').replace(/\D/g,'');
  if(!maxValidCPF(cpf)||!user.email) marketError('Confira o CPF e o e-mail da conta.');
  const response=await fetcher('https://api.mercadopago.com/v1/payments',{method:'POST',headers:{Authorization:'Bearer '+env.MP_ACCESS_TOKEN,'Content-Type':'application/json','X-Idempotency-Key':'market-'+id},body:JSON.stringify({transaction_amount:order.total,description:'Pedido GoathStore '+id,payment_method_id:'pix',external_reference:id,metadata:{bloxzuh_order:id,buyer_uid:user.uid},payer:{email:user.email,identification:{type:'CPF',number:cpf}},date_of_expiration:new Date(Date.now()+30*60000).toISOString(),notification_url:new URL('/webhook',request.url).href})});
  const payment=await response.json();
  if(!response.ok||!payment.id) marketError('Não foi possível gerar o Pix. Confira os dados e tente novamente.',502);
  const patch={mpPaymentId:String(payment.id),pixCopyPaste:payment.point_of_interaction?.transaction_data?.qr_code||'',pixQrBase64:payment.point_of_interaction?.transaction_data?.qr_code_base64||'',paymentExpiresAtMs:Date.parse(payment.date_of_expiration),payerCpf:cpf,updatedAtMs:Date.now()};
  // Um Pix concorrente usa a mesma chave idempotente. Nunca substitui uma confirmação por dados antigos.
  await marketAtomic(db,async()=>{const current=await db.get('orders/'+id); if(current.data.mpPaymentId) {if(current.data.mpPaymentId!==patch.mpPaymentId) marketError('Pagamento divergente.',409); return;} if(current.data.status!=='aguardando_pagamento') marketError('Pedido não está aguardando pagamento.',409); await db.commit([{doc:current,patch}]);});
  return marketPixResponse(payment);
}
function marketPixResponse(payment) {return {paymentId:String(payment.id),id:String(payment.id),qr_code:payment.point_of_interaction?.transaction_data?.qr_code||'',qr_code_base64:payment.point_of_interaction?.transaction_data?.qr_code_base64||'',date_of_expiration:payment.date_of_expiration};}
export async function marketHandle(request,env,dependencies={}) {
  const fetcher=dependencies.fetcher||fetch,db=dependencies.db||firestoreService(env,fetcher),url=new URL(request.url),path=url.pathname.replace(/\/$/,'');
  const origin=request.headers.get('Origin');
  const allowed=['https://xinzuhgamer.pages.dev'];
  const headers={'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',Vary:'Origin',...(allowed.includes(origin)?{'Access-Control-Allow-Origin':origin}:{})};
  function reply(data,status=200) {return new Response(JSON.stringify(data),{status,headers});}
  try {
    if(origin&&!allowed.includes(origin)) marketError('Origem não permitida.',403);
    if(request.method==='OPTIONS') return new Response(null,{status:204,headers:{...headers,'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type, Authorization'}});
  if(path==='/market/health') return reply({service:'bloxzuh-market',configured:!!env.FIREBASE_SERVICE_ACCOUNT});
    if(Number(request.headers.get('Content-Length')||0)>(path==='/market/identity/submit'?manualIdentityRequestLimit:path==='/market/message'?320000:16000)) marketError('Requisição muito grande.',413);
    if(path==='/webhook'&&request.method==='POST') {
      // A notificação é apenas um aviso. Estado, valor e destinatário sempre vêm da API autenticada do MP.
      const text=await request.text(); if(text.length>16000) marketError('Requisição muito grande.',413);
      const body=JSON.parse(text||'{}'),paymentId=body.data?.id||url.searchParams.get('data.id');
      if(!paymentId) return reply({ok:true});
      await (dependencies.rate||marketRate)(env,'webhook:'+(request.headers.get('CF-Connecting-IP')||'unknown'),300);
      const payment=await marketMP(env,fetcher,String(paymentId));
      if(!payment.metadata?.bloxzuh_order) return reply({ok:true});
      await marketSettle(db,payment,marketId(payment.metadata.bloxzuh_order));
      return reply({ok:true});
    }
    if(request.method==='GET'&&path==='/market/home-trends') {
      await (dependencies.rate||marketRate)(env,'home-trends:'+(request.headers.get('CF-Connecting-IP')||'anonymous'),60);
      return reply(await homeTrends(db,env));
    }
    if(request.method==='GET'&&['/market/public-profile','/market/public-profiles'].includes(path)) {
      await (dependencies.rate||marketRate)(env,'public-profile:'+(request.headers.get('CF-Connecting-IP')||'anonymous'),120);
      if(path==='/market/public-profile'){
        const uid=marketId(url.searchParams.get('uid')),doc=await db.get('profiles/'+uid);
        if(!doc.data)return reply({profile:null});
        const profile=marketPublicProfile(uid,doc.data);
        const [roles,identity]=await Promise.all([publicStaffRoles(db,uid),db.get('identityVerifications/'+uid)]);
        return reply({profile:{...profile,identityVerified:identity.data?.status==='approved',
          ...(roles.length?{staffRoles:roles}:{})}});
      }
      const page=await db.list('profiles',80);return reply({profiles:page.documents.map(doc=>marketPublicProfile(doc.path.split('/').at(-1),doc.data))});
    }
    const user=await (dependencies.auth||maxUser)(request,fetcher);
    const rate=dependencies.rate||marketRate;
    if(path==='/market/withdraw-email-test') {
      if(request.method!=='POST'||user.uid!==identityReviewerUid||Date.now()>=Date.parse('2026-12-11T03:30:00Z')) {
        marketError('Teste indisponível.',404);
      }
      await marketWithdrawalKey(env,user);
      await rate(env,user.uid+':withdraw-email-test',2,3600000);
      const sent=await fetcher('https://api.resend.com/emails',{
        method:'POST',signal:AbortSignal.timeout(10000),
        headers:{Authorization:'Bearer '+env.WITHDRAWAL_EMAIL_API_KEY,'Content-Type':'application/json','Idempotency-Key':'goathstore-withdraw-email-test-2026-12-10'},
        body:JSON.stringify({
          from:env.WITHDRAWAL_EMAIL_FROM,to:[user.email],
          subject:'GoathStore | Teste de entrega do e-mail de saque',
          text:'Este é um teste de entrega do remetente da GoathStore. Nenhum saque foi solicitado e nenhum código foi gerado.'
        })
      }).catch(()=>null);
      if(!sent?.ok) return reply({error:'O Resend não aceitou o envio de teste.',providerStatus:sent?.status||null},502);
      return reply({accepted:true});
    }
    await rate(env,user.uid+':'+path,path==='/market/help'||path==='/market/identity/submit'?3:path==='/create-pix'||path==='/market/orders'||path==='/market/identity/status'?10:60);
    if(path==='/market/identity/submit'&&request.method==='POST'&&user.emailVerified)await rate(env,'identity:submit',40,86400000);
    if(path.startsWith('/market/identity/'))return reply(await manualIdentity(db,user,env,request,path));
    if(path==='/market/staff/finance'||path==='/market/staff/finance/sync') {
      if(user.uid!==identityReviewerUid)marketError('Resumo reservado à Administração.',403);
      if(path.endsWith('/sync')&&request.method==='POST')return reply(await marketFinanceSync(db,env,fetcher,marketId(url.searchParams.get('order'))));
      if(path.endsWith('/finance')&&request.method==='GET')return reply(await marketFinanceReport(db,url.searchParams));
      marketError('Rota não encontrada.',404);
    }
    if(path.startsWith('/market/staff/withdrawals'))return reply(await staffWithdrawals(db,user,request,path));
    if(path.startsWith('/market/staff/'))return reply(await staffOperations(db,user,request,path,env));
    if(path==='/market/account-code'&&request.method==='POST')return reply(await getOrCreateAccountCode(db,user.uid));
    if(path==='/market/account-data'&&request.method==='GET')return reply(await accountData(db,env,user,'read'));
    const readMember=dependencies.readMember||maxReadMember;
    if(path==='/market/wallet'&&request.method==='GET') return reply(await marketWallet(db,user,env,await readMember(env.MAX_DB,user.uid)));
    if(path==='/status'&&request.method==='GET') {
      const id=marketId(url.searchParams.get('orderId')),doc=await db.get('orders/'+id); marketParty(doc.data,user); await marketSecure(db,doc.data);
      if(!doc.data.mpPaymentId) return reply({status:doc.data.status,approved:false});
      return reply(await marketSettle(db,await marketMP(env,fetcher,doc.data.mpPaymentId),id));
    }
    if(request.method!=='POST') marketError('Rota não encontrada.',404);
    const raw=await request.text(); if(raw.length>(path==='/market/message'?320000:16000)) marketError('Requisição muito grande.',413);
    const body=JSON.parse(raw||'{}');
    if(['/market/account-data/personal','/market/account-data/address','/market/account-data/cep'].includes(path)){
      if(!body||typeof body!=='object'||Array.isArray(body))marketError('Confira os campos preenchidos.');
      const field=path.split('/').at(-1);
      if(field==='cep'){
        await rate(env,'account-cep:'+user.uid,15);
        return reply(await accountLookupCep(body,fetcher));
      }
      if(!user.emailVerified)marketError('Confirme seu e-mail antes de salvar os dados.',403);
      if(field==='personal')await rate(env,'account-personal:'+user.uid,10,86400000,'Muitas tentativas hoje. Tente novamente amanhã.');
      return reply(await accountData(db,env,user,field,body));
    }
    if(path==='/market/orders') return reply(await marketCreate(db,user,body));
    if(path==='/market/status') return reply(await marketChangeStatus(db,user,body.orderId,body.status));
    if(path==='/market/message') return reply(await marketMessage(db,user,body));
    if(path==='/market/read') return reply(await marketMessage(db,user,body,true));
    if(path==='/market/help')return reply(await marketHelp(db,user,body));
    if(path==='/market/help-cancel')return reply(await marketCancelHelp(db,user,body));
    if(path==='/market/help-resolve')return reply(await marketResolveHelp(db,user,body));
    if(path==='/market/review') return reply(await marketReview(db,user,body));
    if(path==='/market/withdraw/code') {
      if(env.WITHDRAWAL_EMAIL_ENABLED!=='true') marketError('Confirmação de saque por e-mail indisponível.',404);
      await rate(env,user.uid+':withdraw-code-hour',6,3600000,'Limite de envio atingido. Tente novamente mais tarde.');
      return reply(await marketSendWithdrawalCode(db,user,body,env,fetcher,await readMember(env.MAX_DB,user.uid)));
    }
    if(path==='/market/withdraw') {
      const confirmation=env.WITHDRAWAL_EMAIL_ENABLED==='true' ? {key:await marketWithdrawalKey(env,user),id:body.challengeId,code:body.code} : null;
      return reply(await marketWithdraw(db,user,body,{member:await readMember(env.MAX_DB,user.uid),confirmation}));
    }
    if(path==='/market/payment-data') {
      const doc=await db.get('orders/'+marketId(body.orderId)); marketParty(doc.data,user); await marketSecure(db,doc.data);
      if(doc.data.buyerUid!==user.uid||doc.data.status!=='aguardando_pagamento'||doc.data.mpPaymentId) marketError('Não é possível alterar os dados deste pagamento.',409);
      // Planos adicionais sem serviço configurado não são cobrados.
      if(body.vipPlan&&body.vipPlan!==(doc.data.vipPlan||'none')) marketError('O plano selecionado não corresponde ao pedido.',409);
      const cpf=String(body.payerCpf||'').replace(/\D/g,''); if(!maxValidCPF(cpf)) marketError('CPF inválido.');
      await db.commit([{doc,patch:{paymentMethod:'pix',payerName:String(body.payerName||user.name).slice(0,120),payerCpf:cpf,updatedAtMs:Date.now()}}]);
      return reply({ok:true});
    }
    if(path==='/create-pix') return reply(await marketCreatePix(db,env,user,body,request,fetcher));
    marketError('Rota não encontrada.',404);
  } catch(error) {
    const unavailable=path.startsWith('/market/identity/')?'Verificação de identidade temporariamente indisponível.':
      path==='/market/account-data/cep'?'A consulta de CEP está indisponível. Preencha o endereço manualmente.':
      path==='/market/account-code'?'Código da conta temporariamente indisponível.':
      path.startsWith('/market/account-data')?'Dados da conta temporariamente indisponíveis.':
      path.startsWith('/market/staff/')?'Central da equipe temporariamente indisponível.':'O serviço financeiro está temporariamente indisponível.';
    return reply({error:error.status&&error.status<500?error.message:unavailable},error.status||503);
  }
}

// Helpers de privacidade, entrega e suporte. Nunca confiam em status enviados pelo cliente.
export function marketPublicProfile(uid,data) {
  const fields=['displayName','name','photo','photoURL','avatar','photoSource','bio','memberSinceMs','createdAtMs','lastSeenMs','online'];
  return {uid,...Object.fromEntries(fields.filter(key=>Object.hasOwn(data,key)).map(key=>[key,data[key]]))};
}
export function marketChatImage(value) {
  if(!value)return '';
  if(typeof value!=='string'||value.length>290000||!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value))marketError('Imagem inválida ou grande demais. Use JPG, PNG ou WebP.');
  let bytes;try{bytes=atob(value.split(',')[1]);}catch{marketError('Imagem inválida.');}
  const mime=value.slice(11,value.indexOf(';'));
  const valid=mime==='png'?bytes.startsWith('\x89PNG\r\n\x1a\n'):mime==='jpeg'?bytes.startsWith('\xff\xd8\xff'):bytes.startsWith('RIFF')&&bytes.slice(8,12)==='WEBP';
  if(!valid)marketError('O conteúdo não corresponde ao formato da imagem.');
  return value;
}
export async function marketDeliveryWallet(db,data,now=Date.now()) {
  const wallet=data||{},items=(wallet.securePendingItems||[]).map(item=>({...item}));
  const candidates=items.filter(item=>!item.released&&!item.deliveryConfirmed&&item.releaseAtMs<=now).sort((a,b)=>(a.deliveryCheckedAtMs||0)-(b.deliveryCheckedAtMs||0)).slice(0,10);
  for(const item of candidates){
    const doc=await db.get('orders/'+marketId(item.orderId||item.code));item.deliveryCheckedAtMs=now;
    if(doc.data?.status==='concluido'&&doc.data.paymentVerified&&!doc.data.supportOpenId){await marketSecure(db,doc.data);item.deliveryConfirmed=true;}
  }
  return marketWalletState({...wallet,securePendingItems:items},now);
}
export function marketVipResponseTarget(openedAt) {
  const hour=3600000,day=24*hour,timezoneOffset=3*hour;
  let local=openedAt-timezoneOffset,remaining=4*hour;
  while(remaining>0){
    const midnight=Math.floor(local/day)*day;
    const weekday=new Date(midnight).getUTCDay();
    if(weekday>0&&weekday<6){
      const start=Math.max(local,midnight+9*hour),end=midnight+18*hour;
      const available=Math.max(0,end-start);
      if(available>=remaining)return start+remaining+timezoneOffset;
      remaining-=available;
    }
    local=midnight+day;
  }
}
export async function marketHelp(db,user,input) {
  const reason=String(input.reason||'').trim();if(reason.length<10||reason.length>2000)marketError('Descreva o problema com 10 a 2000 caracteres.');
  return marketAtomic(db,async()=>{
    let orderDoc=null,order=null,wallet=null;
    if(input.orderId){orderDoc=await db.get('orders/'+marketId(input.orderId));order=orderDoc.data;marketParty(order,user);
      if(order.supportOpenId)return {ok:true,id:order.supportOpenId,existing:true};
      const policy=globalThis.ZuhStoreReportPolicy,now=Date.now();
      if(!policy.canReport(order,now))marketError('O prazo de 30 dias para reportar um problema deste pedido terminou.',409);
      const opensAt=policy.mediationOpensAt(order);
      if(opensAt===null)marketError('A mediação fica disponível após a confirmação do pagamento e o prazo de abertura.',409);
      if(now<opensAt)marketError(`A mediação fica disponível ${order.vipPlan==='priority'?10:24} horas após a confirmação do pagamento.`,409);
      if(input.kind==='delivery_delay'&&(user.uid!==order.buyerUid||!globalThis.ZuhStoreReportPolicy.deliveryLate(order)))marketError('O prazo para pedir mediação por atraso ainda não foi atingido.',409);
      if(order.secureVersion===1){await marketSecure(db,order);if(order.paymentVerified)wallet=await db.get('financialWallets/'+marketId(order.sellerUid));}
    }
    const id='TK'+crypto.randomUUID().replace(/-/g,''),ticket=await db.get('supportTickets/'+id),now=Date.now();
    const changes=[{doc:ticket,patch:{userId:user.uid,userName:user.name,orderId:orderDoc?.path.split('/').at(-1)||'',sellerUid:order?.sellerUid||'',buyerUid:order?.buyerUid||'',reason,status:'aberto',createdAtMs:now,...(order&&input.chatReviewNotice===1?{chatReviewNotice:1}:{}),
      ...(order?.paymentVerified===true&&order?.vipPlan==='priority'&&order?.secureVersion===1?{vipPriority:true,vipQueueAtMs:now,vipResponseTargetAtMs:marketVipResponseTarget(now)}:{}),
      ...(order&&input.kind==='delivery_delay'?{kind:'delivery_delay'}:{})}}];
    if(orderDoc){
      const actor=user.uid===order.buyerUid?'pelo comprador':'pelo vendedor';
      const eventId='SOpen'+id;
      changes.push({doc:orderDoc,patch:{supportOpenId:id,supportMediationStatus:'aberto',supportOpenedBy:user.uid,updatedAtMs:now}},
        await chatSystemEvent(db,orderDoc,eventId,'Um pedido de mediação foi aberto '+actor+'. Acompanhe este chat e envie por aqui as informações que ajudam a esclarecer o caso.\n\nMotivo da solicitação\n'+reason,now,'mediation'),
        ...mediationNotifications(orderDoc,eventId,'Mediação aberta',now));
    }
    if(wallet)changes.push({doc:wallet,patch:{supportHoldTickets:[...new Set([...(wallet.data?.supportHoldTickets||[]),id])]}});
    await db.commit(changes);return {ok:true,id};
  });
}
export async function marketCancelHelp(db,user,input) {
  return marketAtomic(db,async()=>{
    const ticketId=marketId(input.ticketId),ticket=await db.get('supportTickets/'+ticketId);
    if(!ticket.data?.orderId||ticket.data.userId!==user.uid)marketError('Só quem abriu o pedido de mediação pode cancelá-lo.',403);
    const orderDoc=await db.get('orders/'+marketId(ticket.data.orderId)),order=orderDoc.data;
    marketParty(order,user);
    if(ticket.data.status==='cancelado')return {ok:true};
    if(ticket.data.status!=='aberto'||order.supportOpenId!==ticketId)marketError('Este pedido de mediação já foi encerrado.',409);
    return closeChatMediation(db,ticket,orderDoc,'cancel',user.uid===order.buyerUid?'pelo comprador':'pelo vendedor');
  });
}
export async function marketResolveHelp(db,user,input) {
  if(user.uid!=='cQaqR7WBJVZGodL23p6Csi7vrEn2')marketError('Acesso administrativo necessário.',403);
  const resolution=String(input.resolution||'').trim();if(resolution.length<10||resolution.length>2000||input.releaseHold!==true)marketError('Registre a solução e confirme que a análise foi concluída.');
  return marketAtomic(db,async()=>{
    const ticket=await db.get('supportTickets/'+marketId(input.ticketId));if(!ticket.data)marketError('Solicitação não encontrada.',404);if(ticket.data.status==='resolvido')return {ok:true};
    const resolvedAtMs=Date.now();
    const changes=[{doc:ticket,patch:{status:'resolvido',resolution,resolvedAtMs,resolvedBy:user.uid,...(ticket.data.vipPriority?{vipQueueAtMs:0}:{})}},
      staffDecisionEvent(user,'support',input.ticketId,'finished',resolvedAtMs)];
    if(ticket.data.orderId){const order=await db.get('orders/'+marketId(ticket.data.orderId));
      if(order.data?.supportOpenId===input.ticketId){
        const now=Date.now();
        changes.push({doc:order,patch:{supportOpenId:'',supportMediationStatus:'resolvido',updatedAtMs:now}});
        if(ticket.data.status==='aberto'){
          const eventId='SClose'+input.ticketId;
          changes.push(await chatSystemEvent(db,order,eventId,'A GoathStore concluiu a análise do pedido de mediação.',now),
            ...mediationNotifications(order,eventId,'Mediação concluída',now));
        }
      }
      if(order.data?.sellerUid){const wallet=await db.get('financialWallets/'+marketId(order.data.sellerUid));if(wallet.data)changes.push({doc:wallet,patch:{supportHoldTickets:(wallet.data.supportHoldTickets||[]).filter(id=>id!==input.ticketId)}});}
    }
    await db.commit(changes);return {ok:true};
  });
}
