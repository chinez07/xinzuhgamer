import {identityReviewerUid} from './manual-identity.mjs';
import {staffDecisionEvent} from './staff-case-queue.mjs';

const withdrawalStaffId = /^[A-Za-z0-9_-]{1,128}$/;

function withdrawalStaffError(message,status=400) {
  throw Object.assign(new Error(message),{status});
}

function withdrawalPixMask(value) {
  const key=typeof value==='string' ? value.trim() : '';
  return key.length>4 ? '•••• '+key.slice(-4) : key ? '••••' : '';
}

function withdrawalView(id,data,legacy=false) {
  return {
    id, legacyRecord:legacy, userId:data.userId||'', userName:data.userName||data.nome||'Solicitante',
    amount:Number(data.amount ?? data.valor)||0, fee:Number(data.fee)||0,
    createdAtMs:Number(data.createdAtMs)||0, availableAtMs:Number(data.availableAtMs)||0,
    status:legacy?'legacy':data.status||'unknown',
    mode:data.mode==='turbo'?'turbo':'normal', pixMasked:withdrawalPixMask(data.pixKey||data.pix),
    pixType:data.pixType||'', decisionReason:data.decisionReason||'',
    approvedAtMs:Number(data.approvedAtMs)||0, approvedBy:data.approvedBy||'',
    rejectedAtMs:Number(data.rejectedAtMs)||0, rejectedBy:data.rejectedBy||'',
    paidAtMs:Number(data.paidAtMs)||0, paidBy:data.paidBy||'',
    paymentReferenceSuffix:typeof data.paymentReferenceSuffix==='string'?data.paymentReferenceSuffix:''
  };
}

function withdrawalWalletView(wallet) {
  if(wallet?.secureVersion!==1) return null;
  const available=wallet.secureSaldoCents;
  const reservedTotal=wallet.secureWithdrawnCents;
  if(!Number.isSafeInteger(available)||available<0||
     !Number.isSafeInteger(reservedTotal)||reservedTotal<0) return null;
  return {
    available,
    reservedTotal,
    securityHold:wallet.securityHold===true,
    supportHolds:Array.isArray(wallet.supportHoldTickets)?wallet.supportHoldTickets.length:0
  };
}

function withdrawalDebitCents(record) {
  const amount=Math.round(Number(record.amount)*100);
  const fee=Math.round(Number(record.fee ?? 0)*100);
  if(!Number.isSafeInteger(amount)||amount<100||amount>200_000||
     !Number.isSafeInteger(fee)||fee<0||fee>200) withdrawalStaffError('Valores do saque exigem conferência.',409);
  return amount+fee;
}

async function withdrawalDetail(db,id,legacy) {
  const {data}=await db.get((legacy?'withdrawals/':'secureWithdrawals/')+id);
  if(!data) withdrawalStaffError('Saque não encontrado.',404);
  const uid=data.userId;
  const [profile,wallet,identity]=withdrawalStaffId.test(uid||'') ? await Promise.all([
    db.get('profiles/'+uid),db.get('financialWallets/'+uid),db.get('identityVerifications/'+uid)
  ]) : [{},{},{}];
  const balance=withdrawalWalletView(wallet.data);
  const name=[profile.data?.displayName,profile.data?.name,data.userName,data.nome]
    .find(value=>typeof value==='string'&&value.trim())||'Solicitante';
  const photo=profile.data?.photo||profile.data?.photoURL||'';
  const verified=identity.data?.status==='approved';
  return {
    ...withdrawalView(id,data,legacy), userName:name,
    photo:typeof photo==='string'&&/^https:\/\//i.test(photo)?photo:'',
    identityStatus:identity.data?.status||'not_started',
    available:balance?balance.available/100:null,
    securityHold:balance?.securityHold||false,
    supportHolds:balance?.supportHolds||0,
    canApprove:!legacy&&data.secureVersion===1&&data.status==='processando'&&verified&&Boolean(balance)&&!balance.securityHold&&!balance.supportHolds,
    canReject:!legacy&&data.secureVersion===1&&data.status==='processando'&&Boolean(balance),
    canRecordPaid:!legacy&&data.secureVersion===1&&data.status==='aprovado'&&verified&&Boolean(balance)&&!balance.securityHold&&!balance.supportHolds&&Number(data.availableAtMs)>0&&Number(data.availableAtMs)<=Date.now()
  };
}

async function withdrawalDecision(db,user,id,body) {
  const action=body.action;
  const reason=typeof body.reason==='string'?body.reason.trim():'';
  if(!['approve','reject','paid'].includes(action)||body.confirmed!==true) withdrawalStaffError('Confirme a decisão antes de continuar.');
  if(action==='reject'&&(reason.length<10||reason.length>500)) withdrawalStaffError('Informe um motivo de 10 a 500 caracteres.');
  const reference=typeof body.reference==='string'?body.reference.trim().toUpperCase():'';
  if(action==='paid'&&!/^[A-Z0-9-]{12,80}$/.test(reference)) withdrawalStaffError('Informe a referência da transferência conferida.');
  const doc=await db.get('secureWithdrawals/'+id),record=doc.data;
  if(!record||record.secureVersion!==1||!withdrawalStaffId.test(record.userId||'')) withdrawalStaffError('Este saque exige conferência manual.',409);
  const expected=action==='paid'?'aprovado':'processando';
  if(record.status!==expected) withdrawalStaffError('O estado deste saque mudou. Abra a solicitação novamente.',409);
  const wallet=await db.get('financialWallets/'+record.userId);
  const balance=withdrawalWalletView(wallet.data);
  const debit=withdrawalDebitCents(record);
  if(!balance||balance.reservedTotal<debit) withdrawalStaffError('O saldo reservado exige conferência.',409);
  const changes=[];
  const now=Date.now();
  let patch;
  if(action==='reject') {
    const restored=balance.available+debit;
    if(!Number.isSafeInteger(restored)) withdrawalStaffError('A carteira exige conferência.',409);
    patch={status:'recusado',decisionReason:reason,rejectedAtMs:now,rejectedBy:user.uid};
    changes.push({doc:wallet,patch:{secureSaldoCents:restored,secureWithdrawnCents:balance.reservedTotal-debit,updatedAtMs:now}});
  } else {
    const identity=await db.get('identityVerifications/'+record.userId);
    if(identity.data?.status!=='approved') withdrawalStaffError('A identidade do solicitante precisa estar aprovada.',409);
    if(balance.securityHold||balance.supportHolds) withdrawalStaffError('A carteira está bloqueada. Confira o caso antes de continuar.',409);
    // Confere a versão da carteira no mesmo commit, inclusive se um bloqueio for aplicado em paralelo.
    changes.push({doc:wallet,patch:{updatedAtMs:now}});
    if(action==='approve') patch={status:'aprovado',approvedAtMs:now,approvedBy:user.uid};
    else {
      if(!Number.isFinite(record.availableAtMs)||record.availableAtMs<=0||record.availableAtMs>now) withdrawalStaffError('O prazo deste saque ainda não permite registrar o pagamento.',409);
      const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(reference));
      const key=Array.from(new Uint8Array(digest),value=>value.toString(16).padStart(2,'0')).join('');
      const payment=await db.get('withdrawalPaymentRefs/'+key);
      if(payment.data) withdrawalStaffError('A referência já foi usada em outro pagamento.',409);
      changes.push({doc:payment,patch:{withdrawalId:id,recordedAtMs:now,recordedBy:user.uid}});
      patch={status:'pago',paidAtMs:now,paidBy:user.uid,paymentReferenceSuffix:reference.slice(-6)};
    }
  }
  const title=action==='approve'?'Saque aprovado':action==='reject'?'Saque recusado':'Pagamento do saque registrado';
  changes.push({doc,patch:{...patch,updatedAtMs:now}},staffDecisionEvent(user,'withdrawals',id,action==='approve'?'approved':action==='reject'?'rejected':'paid',now),{
    doc:{path:'notifications/NT'+crypto.randomUUID().replace(/-/g,''),version:null},
    patch:{userId:record.userId,type:'venda',title,body:'Confira o saque '+id+' no painel.',link:'/painel#wallet',read:false,createdAtMs:now}
  });
  try { await db.commit(changes); }
  catch(error) { if(error.conflict) withdrawalStaffError('Os dados mudaram durante a conferência. Abra a solicitação novamente.',409); throw error; }
  return {status:patch.status};
}

export async function staffWithdrawals(db,user,request,path) {
  if(user.uid!==identityReviewerUid||user.emailVerified!==true) withdrawalStaffError('A análise de saques é exclusiva do proprietário com e-mail verificado.',403);
  const params=new URL(request.url).searchParams;
  const legacy=params.get('legacy')==='1';
  if(path==='/market/staff/withdrawals'&&request.method==='GET') {
    const cursor=params.get('cursor')||'';
    if(cursor.length>1000||(!legacy&&cursor&&!/^\d{1,16}:[A-Za-z0-9_-]{1,128}$/.test(cursor))) withdrawalStaffError('Cursor inválido.');
    const page=legacy?await db.list('withdrawals',25,cursor):await db.recentWithdrawals(25,cursor);
    return {next:page.nextPageToken||'',records:page.documents.map(({path,data})=>withdrawalView(path.split('/').at(-1),data,legacy))};
  }
  if(path==='/market/staff/withdrawals/detail'&&request.method==='GET') {
    const id=params.get('id');
    if(!withdrawalStaffId.test(id||'')) withdrawalStaffError('Saque inválido.');
    return {record:await withdrawalDetail(db,id,legacy)};
  }
  if(path==='/market/staff/withdrawals/decision'&&request.method==='POST') {
    const raw=await request.text();
    if(raw.length>2048) withdrawalStaffError('Solicitação muito grande.',413);
    let body;
    try {body=JSON.parse(raw);} catch (_) {withdrawalStaffError('Dados inválidos.');}
    if(!withdrawalStaffId.test(body?.id||'')) withdrawalStaffError('Saque inválido.');
    return withdrawalDecision(db,user,body.id,body);
  }
  withdrawalStaffError('Rota de saques não encontrada.',404);
}
