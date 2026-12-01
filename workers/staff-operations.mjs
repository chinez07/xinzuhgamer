import '../js/ad-catalog.js';
import '../js/content-policy.js';
import {identityReviewerUid, identityReviewerRole, manualIdentityEnabled} from './manual-identity.mjs';

// Autorizações da equipe da loja. As atribuições são privadas e validadas no servidor.
const staffOwnerUid=identityReviewerUid;
const staffRoles=['support','moderation',identityReviewerRole,'chatReview'];
const staffIdentifier=/^[A-Za-z0-9_-]{1,128}$/;

export async function publicStaffRoles(db,uid) {
  if(uid===staffOwnerUid)return ['owner'];
  const {data}=await db.get('staffAccess/'+uid);
  return staffRoles.filter(role=>Array.isArray(data?.roles)&&data.roles.includes(role));
}

function staffError(message,status=403) {
  throw Object.assign(new Error(message),{status});
}

async function staffBody(request) {
  const raw=await request.text();
  if(raw.length>2000)staffError('Requisição muito grande.',413);
  try{return JSON.parse(raw);}catch{staffError('Dados inválidos.',400);}
}

function chatReviewAllowed(ticket,user,owner) {
  return ticket?.status==='aberto'&&typeof ticket.orderId==='string'&&staffIdentifier.test(ticket.orderId)&&
    (owner||(ticket.chatReviewNotice===1&&![ticket.buyerUid,ticket.sellerUid,ticket.userId].includes(user.uid)));
}

async function chatReviewCase(db,ticketId,user,owner) {
  if(typeof ticketId!=='string'||!staffIdentifier.test(ticketId))staffError('Informe uma solicitação válida.',400);
  const ticket=await db.get('supportTickets/'+ticketId);
  if(!chatReviewAllowed(ticket.data,user,owner))staffError('Denúncia indisponível.',404);
  const order=(await db.get('orders/'+ticket.data.orderId)).data;
  if(!order||order.supportOpenId!==ticketId||order.buyerUid!==ticket.data.buyerUid||order.sellerUid!==ticket.data.sellerUid||
     ![order.buyerUid,order.sellerUid].includes(ticket.data.userId)||(!owner&&[order.buyerUid,order.sellerUid].includes(user.uid)))staffError('Denúncia indisponível.',404);
  return {ticket,order};
}

async function chatReviewThread(db,order,orderId,before) {
  let rows,next;
  const legacy=Array.isArray(order.messages)?order.messages:[];
  if(before.startsWith('legacy:')) {
    const offset=Number(before.slice(7));
    if(!Number.isSafeInteger(offset)||offset<0||offset>=legacy.length)staffError('Página de conversa inválida.',400);
    rows=legacy.slice().sort((a,b)=>Number(b.createdAtMs)-Number(a.createdAtMs)).slice(offset,offset+12);
    next=offset+12<legacy.length?'legacy:'+(offset+12):'';
  } else {
    const match=before&&/^(\d{1,16}):([A-Za-z0-9_-]{1,128})$/.exec(before);
    if(before&&(!match||!Number.isSafeInteger(Number(match[1]))))staffError('Página de conversa inválida.',400);
    const page=await db.orderChatMessages(orderId,match?{time:Number(match[1]),id:match[2]}:null);
    if(!page.messages.length&&legacy.length)return chatReviewThread(db,order,orderId,'legacy:0');
    rows=page.messages;
    next=page.next||(legacy.length?'legacy:0':'');
  }
  return {next,messages:rows.filter(message=>message&&[order.buyerUid,order.sellerUid].includes(message.senderUid)).map(message=>({
    author:message.senderUid===order.buyerUid?'Comprador':'Vendedor',text:String(message.text||'').slice(0,2000),
    image:typeof message.image==='string'&&message.image.length<=290000&&/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/i.test(message.image)?message.image:'',
    createdAtMs:Number(message.createdAtMs)||0
  }))};
}

export async function staffOperations(db,user,request,path,env={}) {
  const owner=user.uid===staffOwnerUid;
  const roles=owner?staffRoles:user.emailVerified?(await db.get('staffAccess/'+user.uid)).data?.roles:[];
  const can=(role)=>owner||(Array.isArray(roles)&&roles.includes(role));
  if(path==='/market/staff/me'&&request.method==='GET') {
    return {owner,support:can('support'),moderation:can('moderation'),identity:can(identityReviewerRole)&&user.emailVerified===true&&manualIdentityEnabled(env),chatReview:can('chatReview'),...(owner?{identityAssignable:true,chatReviewAssignable:true}:{})};
  }
  if(path==='/market/staff/chat-reports'&&request.method==='GET') {
    if(!can('chatReview'))staffError('Este acesso é reservado à moderação de chat.');
    const cursor=new URL(request.url).searchParams.get('page')||'';
    const page=await db.list('supportTickets',40,cursor);
    return {nextPageToken:page.nextPageToken,reports:page.documents.filter(({data})=>chatReviewAllowed(data,user,owner)).map(({path,data})=>({
      id:path.split('/').at(-1),orderId:data.orderId,reason:String(data.reason||'').slice(0,2000),createdAtMs:Number(data.createdAtMs)||0,reviewed:!!data.chatReviewedAtMs
    }))};
  }
  if(path==='/market/staff/chat-thread'&&request.method==='GET') {
    if(!can('chatReview'))staffError('Este acesso é reservado à moderação de chat.');
    const params=new URL(request.url).searchParams,ticketId=params.get('ticketId');
    const {ticket,order}=await chatReviewCase(db,ticketId,user,owner);
    const before=params.get('before')||'';
    const page=await chatReviewThread(db,order,ticket.data.orderId,before);
    const audit=await db.get('staffAudit/'+crypto.randomUUID());
    await db.commit([{doc:audit,patch:{actorUid:user.uid,ticketId,action:before?'chat_history_viewed':'chat_opened',updatedAtMs:Date.now()}}]);
    if(before)return page;
    const {data:review}=await db.get('chatReportReviews/'+ticketId);
    return {...page,note:review?.note||''};
  }
  if(path==='/market/staff/chat-reports'&&request.method==='POST') {
    if(!can('chatReview'))staffError('Este acesso é reservado à moderação de chat.');
    const {ticketId,note}=await staffBody(request)||{};
    if(typeof note!=='string'||note.trim().length<5||note.trim().length>1500)staffError('Escreva um parecer de 5 a 1.500 caracteres.',400);
    const {ticket}=await chatReviewCase(db,ticketId,user,owner);
    const review=await db.get('chatReportReviews/'+ticketId),audit=await db.get('staffAudit/'+crypto.randomUUID()),now=Date.now();
    try {
      await db.commit([{doc:ticket,patch:{chatReviewedAtMs:now}},
        {doc:review,patch:{actorUid:user.uid,note:note.trim(),updatedAtMs:now}},
        {doc:audit,patch:{actorUid:user.uid,ticketId,action:'chat_reviewed',updatedAtMs:now}}]);
    }catch(error){if(error.conflict)staffError('A denúncia mudou. Atualize a fila.',409);throw error;}
    return {saved:true};
  }
  if(path==='/market/staff/support'&&request.method==='GET') {
    if(!can('support'))staffError('Este acesso é reservado à equipe de suporte.');
    const cursor=new URL(request.url).searchParams.get('page')||'';
    const page=await db.list('supportTickets',40,cursor);
    return {nextPageToken:page.nextPageToken,tickets:page.documents.map(({path,data})=>({
      id:path.split('/').at(-1),orderId:data.orderId||'',status:data.status||'',
      reason:String(data.reason||'').slice(0,1000),createdAtMs:Number(data.createdAtMs)||0
    }))};
  }
  if(path==='/market/staff/moderation'&&request.method==='GET') {
    if(!can('moderation'))staffError('Este acesso é reservado à moderação.');
    const ads=await db.reviewQueue();
    return {ads:ads.filter(({data})=>data.sellerUid!==user.uid&&data.moderationReviewId).map(({path,data})=>({
      id:path.split('/').at(-1),revision:data.moderationRevision,reviewId:data.moderationReviewId,
      title:data.title,desc:data.desc,subcategory:data.subcategory,productType:data.productType,section:data.section,
      images:[data.cover,...(data.gallery||[]),data.imageFrame?.image,data.imageFrame?.backgroundImage].filter(Boolean)
    }))};
  }
  if(path==='/market/staff/moderation'&&request.method==='POST') {
    if(!can('moderation'))staffError('Este acesso é reservado à moderação.');
    const {id,revision,reviewId,decision,reason}=await staffBody(request)||{};
    if(typeof id!=='string'||!/^[\w-]{1,128}$/.test(id)||!['approved','rejected'].includes(decision)||
       typeof reason!=='string'||reason.length>500||(decision==='rejected'&&!reason.trim()))staffError('Informe uma decisão válida.',400);
    const ad=await db.get('ads/'+id),current=ad.data;
    if(!current||current.sellerUid===user.uid||current.status!=='pendente'||!current.moderationReviewId||
       current.moderationReviewId!==reviewId||current.moderationRevision!==revision)staffError('O anúncio mudou. Atualize a lista.',409);
    const receipt=await db.get('imageReviews/'+current.moderationReviewId);
    if(receipt.data?.decision!=='review'||receipt.data.adId!==id||receipt.data.sellerUid!==current.sellerUid||
       receipt.data.revision!==revision)staffError('Revisão inválida ou já concluída.',409);
    const textCheck=globalThis.BloxzuhAdCatalog.reviewText(current);
    if(decision==='approved'&&textCheck.decision==='rejected')staffError(textCheck.reason,400);
    const stock=current.model==='dinamico'?(current.items||[]).some(item=>Number(item.stock)>0):Number(current.stock)>0;
    try {
      await db.commit([
        {doc:receipt,patch:{decision,reviewedBy:user.uid,reviewedAtMs:Date.now(),reason:reason.trim()}},
        {doc:ad,patch:{status:decision==='approved'?(stock?'ativo':'pausado'):'reprovado',moderationReason:reason.trim()}}
      ]);
    }catch(error){if(error.conflict)staffError('O anúncio mudou. Atualize a lista.',409);throw error;}
    return {saved:true};
  }
  if(!owner)staffError('Apenas o proprietário pode gerenciar acessos.');
  if(path==='/market/staff/roles'&&request.method==='GET') {
    const cursor=new URL(request.url).searchParams.get('page')||'';
    const page=await db.list('staffAccess',40,cursor);
    return {nextPageToken:page.nextPageToken,members:page.documents.map(({path,data})=>({uid:path.split('/').at(-1),roles:data.roles||[]}))};
  }
  if(path==='/market/staff/roles'&&request.method==='POST') {
    const body=await staffBody(request);
    const uid=body?.uid,roles=body?.roles;
    if(typeof uid!=='string'||!/^[\w-]{1,128}$/.test(uid)||uid===staffOwnerUid||!Array.isArray(roles)||
       roles.length>staffRoles.length||!roles.every(role=>staffRoles.includes(role))||new Set(roles).size!==roles.length)staffError('Conta ou cargos inválidos.',400);
    const previous=await db.get('staffAccess/'+uid);
    const log=await db.get('staffAudit/'+crypto.randomUUID());
    const updatedAtMs=Date.now();
    await db.commit([
      {doc:previous,patch:{roles,updatedAtMs}},
      {doc:log,patch:{actorUid:user.uid,targetUid:uid,previousRoles:previous.data?.roles||[],roles,updatedAtMs}}
    ]);
    return {saved:true};
  }
  staffError('Rota de equipe não encontrada.',404);
}
