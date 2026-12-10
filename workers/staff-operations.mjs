import '../js/ad-catalog.js';
import '../js/content-policy.js';
import {identityReviewerUid, identityReviewerRole, manualIdentityEnabled} from './manual-identity.mjs';
import {accountCodePattern} from './account-code.mjs';
import {distributeStaffCases,staffCasePath,staffCaseAssignment,staffDecisionEvent} from './staff-case-queue.mjs';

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

async function decisionActors(db,decisions) {
  const ids=[...new Set(decisions.map(row=>row.actorUid).filter(uid=>uid&&uid!=='automatic'))];
  const profiles=new Map((await db.getMany(ids.map(uid=>'profiles/'+uid),['displayName','name','accountCode']))
    .map(({path,data})=>[path.split('/').at(-1),data]));
  return decisions.map(({actorUid,actorName,...decision})=>{
    if(actorUid==='automatic')return {...decision,actor:'IA da GoathStore',actorCode:''};
    const profile=profiles.get(actorUid);
    const name=actorName&&!['Assinante GoathStore','Assinante ZuhStore'].includes(actorName)?actorName:profile?.displayName||profile?.name;
    return {...decision,actor:name||'Conta da equipe',actorCode:profile?.accountCode||actorUid};
  });
}

function moderationAssignmentPath(id) {
  return 'adModerationAssignments/'+id;
}

function moderationAssignee(ad, assignment) {
  return assignment?.revision===(ad.moderationRevision||'') ? assignment.uid : '';
}

function moderationImages(ad) {
  return [...new Set([ad.cover,...(ad.gallery||[]),ad.imageFrame?.image,ad.imageFrame?.backgroundImage].filter(Boolean))];
}

async function moderationQueue(db,user,all,dispatch) {
  const queue=(await db.reviewQueue()).map(({path,data})=>({id:path.split('/').at(-1),ad:data}))
    .sort((a,b)=>(Number(a.ad.createdAtMs)||0)-(Number(b.ad.createdAtMs)||0)||a.id.localeCompare(b.id));
  const candidates=[...new Set(await db.adModerators())].filter(uid=>uid!==staffOwnerUid).sort();
  const paths=queue.map(({id})=>moderationAssignmentPath(id));
  const loadAssignments=async()=>new Map((await db.getMany(paths)).map(doc=>[doc.path,doc]));
  let assignments=await loadAssignments();
  const eligible=(uid,ad)=>candidates.includes(uid)&&uid!==ad.sellerUid;
  if(dispatch&&queue.length){
    for(let attempt=0;attempt<3;attempt++){
      const counts=new Map(candidates.map(uid=>[uid,0]));
      for(const {id,ad} of queue){
        const uid=moderationAssignee(ad,assignments.get(moderationAssignmentPath(id))?.data);
        if(eligible(uid,ad))counts.set(uid,counts.get(uid)+1);
      }
      const changes=[];
      for(const {id,ad} of queue){
        const doc=assignments.get(moderationAssignmentPath(id));
        const assigned=moderationAssignee(ad,doc?.data);
        if(eligible(assigned,ad))continue;
        const uid=candidates.reduce((best,candidate)=>eligible(candidate,ad)&&
          (!best||counts.get(candidate)<counts.get(best))?candidate:best,'') || staffOwnerUid;
        if(assigned===uid)continue;
        if(counts.has(uid))counts.set(uid,counts.get(uid)+1);
        const patch={uid,revision:ad.moderationRevision||'',assignedAtMs:Date.now()};
        changes.push({doc,patch});
      }
      if(!changes.length)break;
      try {
        await db.commit(changes);
        for(const {doc,patch} of changes)assignments.set(doc.path,{...doc,data:patch});
        break;
      }catch(error){
        if(!error.conflict)throw error;
        assignments=await loadAssignments();
      }
    }
  }
  const assignedQueue=queue.map(({id,ad})=>({id,ad,uid:moderationAssignee(ad,assignments.get(moderationAssignmentPath(id))?.data)}));
  const names=new Map();
  if(all){
    const uids=[...new Set(assignedQueue.map(row=>row.uid).filter(uid=>uid&&uid!==staffOwnerUid))];
    for(const doc of await db.getMany(uids.map(uid=>'profiles/'+uid),['displayName','name'])){
      const name=doc.data?.displayName||doc.data?.name;
      if(typeof name==='string')names.set(doc.path.split('/').at(-1),name.trim().slice(0,100));
    }
  }
  return {ads:assignedQueue.filter(({ad,uid})=>all||(uid===user.uid&&(uid===staffOwnerUid||ad.sellerUid!==user.uid))).map(({id,ad,uid})=>({
    id,title:ad.title,sellerName:ad.sellerName||'Vendedor',category:[ad.subcategory,ad.section,ad.productType].filter(Boolean).join(' · '),
    imageCount:moderationImages(ad).length,createdAtMs:Number(ad.createdAtMs)||0,
    canDecide:uid===user.uid,
    assignee:uid===user.uid?'Minha fila':uid===staffOwnerUid?'Administração':uid?(names.get(uid)||'Moderador '+uid.slice(-5)):'Aguardando distribuição'
  }))};
}

async function moderationCase(db,id,user,owner) {
  if(typeof id!=='string'||!staffIdentifier.test(id))staffError('Anúncio inválido.',400);
  const [ad,assignment]=await Promise.all([db.get('ads/'+id),db.get(moderationAssignmentPath(id))]);
  if(!ad.data||ad.data.status!=='pendente')staffError('O anúncio mudou. Atualize a fila.',409);
  const isAssigned=moderationAssignee(ad.data,assignment.data)===user.uid;
  if(!owner&&(!isAssigned||ad.data.sellerUid===user.uid))staffError('Este anúncio não está na sua fila.');
  return {ad,assignment,isAssigned};
}

async function staffBody(request) {
  const raw=await request.text();
  if(raw.length>14000)staffError('Requisição muito grande.',413);
  try{return JSON.parse(raw);}catch{staffError('Dados inválidos.',400);}
}

async function staffTarget(db, identifier) {
  if(typeof identifier!=='string'||!staffIdentifier.test(identifier))staffError('Informe um código de conta ou UID válido.',400);
  const accountCode=identifier.toUpperCase();
  const byCode=accountCode.startsWith('ZS-');
  if(byCode&&!accountCodePattern.test(accountCode))staffError('Confira o código copiado no painel.',400);
  const uid=byCode?(await db.get('accountCodeClaims/'+accountCode)).data?.uid:identifier;
  if(!uid)staffError('Conta não encontrada. Confira o código ou UID informado.',404);
  if(!staffIdentifier.test(uid))staffError('Conta inválida.',400);
  return {uid,accountCode:byCode?accountCode:''};
}

function chatReviewAllowed(ticket,user,owner) {
  return ticket?.status==='aberto'&&typeof ticket.orderId==='string'&&staffIdentifier.test(ticket.orderId)&&
    (owner||(ticket.chatReviewNotice===1&&![ticket.buyerUid,ticket.sellerUid,ticket.userId].includes(user.uid)));
}

function ticketQueueRow(path,data,role) {
  return {id:path.split('/').at(-1),data,revision:String(data.createdAtMs||0),createdAtMs:Number(data.createdAtMs)||0,
    excluded:[data.userId,data.buyerUid,data.sellerUid],
    ownerOnly:role==='chatReview'?data.chatReviewNotice!==1:data.status!=='aberto'};
}

async function assignedTicketPage(db,request,user,role) {
  const params=new URL(request.url).searchParams;
  const cursor=params.get('page')||'';
  if(cursor.length>1000)staffError('Página inválida.',400);
  const vip=role==='chatReview'&&params.get('queue')==='vip';
  if(vip&&cursor&&!/^\d{1,15}:TK[A-Za-z0-9_-]{1,126}$/.test(cursor))staffError('Página inválida.',400);
  const page=vip?await db.vipMediationPage(40,cursor):await db.list('supportTickets',40,cursor);
  const candidates=page.documents.filter(({data})=>role==='chatReview'?chatReviewAllowed(data,user,true)&&(data.vipPriority===true)===vip:
    ['aberto','encerrado','cancelado'].includes(data.status));
  const assigned=await distributeStaffCases(db,role,candidates.map(({path,data})=>ticketQueueRow(path,data,role)),staffOwnerUid);
  const rows=assigned.filter(item=>(item.assignment?.forwardedAtMs?staffOwnerUid:item.assignment?.uid)===user.uid);
  return {nextPageToken:page.nextPageToken,rows};
}

async function chatReviewCase(db,ticketId,user,owner,readOnly=false) {
  if(typeof ticketId!=='string'||!staffIdentifier.test(ticketId))staffError('Informe uma solicitação válida.',400);
  const ticket=await db.get('supportTickets/'+ticketId);
  if(!chatReviewAllowed(ticket.data,user,owner))staffError('Denúncia indisponível.',404);
  const assignment=staffCaseAssignment(ticketQueueRow(ticket.path,ticket.data,'chatReview'),
    await db.get(staffCasePath('chatReview',ticketId)));
  const responsible=assignment?assignment.uid===user.uid:owner;
  if(!responsible&&(!owner||!readOnly))staffError('Esta mediação não está na sua fila.');
  const orderDoc=await db.get('orders/'+ticket.data.orderId),order=orderDoc.data;
  if(!order||order.supportOpenId!==ticketId||order.buyerUid!==ticket.data.buyerUid||order.sellerUid!==ticket.data.sellerUid||
     ![order.buyerUid,order.sellerUid].includes(ticket.data.userId)||(!owner&&[order.buyerUid,order.sellerUid].includes(user.uid)))staffError('Denúncia indisponível.',404);
  return {ticket,order,orderDoc,responsible};
}

export async function chatSystemEvent(db,orderDoc,id,text,now,tone='system') {
  const doc=await db.get(orderDoc.path+'/messages/'+id);
  return {doc,patch:{kind:'system',tone,text,createdAtMs:now}};
}

export function mediationNotifications(orderDoc,eventId,title,now) {
  const {buyerUid,sellerUid}=orderDoc.data;
  const recipients=[...new Set([buyerUid,sellerUid].filter(Boolean))];
  const orderId=orderDoc.path.split('/').at(-1);
  return recipients.map((userId,index)=>({
    doc:{path:`notifications/M${eventId}-${index}`,version:null},
    patch:{userId,type:'mediacao',title,body:'Acompanhe o caso na conversa do pedido.',
      link:'/pedido?id='+encodeURIComponent(orderId),read:false,createdAtMs:now}
  }));
}

export async function closeChatMediation(db,ticket,orderDoc,action,actor,staff) {
  const now=Date.now(),status=action==='finish'?'encerrado':'cancelado';
  const text=action==='finish'?'A moderação encerrou a mediação.':
    'O pedido de mediação foi cancelado '+actor+'.';
  const eventId='SClose'+ticket.path.split('/').at(-1);
  const message=await chatSystemEvent(db,orderDoc,eventId,text,now);
  const notices=mediationNotifications(orderDoc,eventId,action==='finish'?'Mediação encerrada':'Mediação cancelada',now);
  await db.commit([{doc:ticket,patch:{status,mediationClosedAtMs:now,...(ticket.data?.vipPriority?{vipQueueAtMs:0}:{})}},
    {doc:orderDoc,patch:{supportMediationStatus:status,updatedAtMs:now}},message,...notices,
    ...(staff?[staffDecisionEvent(staff,'chat',ticket.path.split('/').at(-1),action==='finish'?'finished':'cancelled',now)]:[])]);
  return {ok:true};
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
  const modern=!before.startsWith('legacy:');
  return {next,messages:rows.filter(message=>message&&([order.buyerUid,order.sellerUid].includes(message.senderUid)||
    (modern&&['system','moderator'].includes(message.kind)))).map(message=>({
    author:modern&&message.kind==='system'?'Sistema':modern&&message.kind==='moderator'?(message.senderName||'Moderador')+' (Moderador)':message.senderUid===order.buyerUid?'Comprador':'Vendedor',
    ...(modern&&['system','moderator'].includes(message.kind)?{kind:message.kind}:{}),
    text:String(message.text||'').slice(0,2400),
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
  if(path==='/market/staff/decisions'&&request.method==='GET') {
    if(!owner)staffError('Histórico reservado à administração.');
    const cursor=new URL(request.url).searchParams.get('page')||'';
    if(cursor&&!/^\d{1,16}:[A-Za-z0-9_-]{1,128}$/.test(cursor))staffError('Página inválida.',400);
    const page=await db.recentCollection('staffDecisionHistory',30,cursor);
    const decisions=await decisionActors(db,page.documents.map(({path,data})=>({
      id:path.split('/').at(-1),area:data.area,caseId:data.caseId,decision:data.decision,
      actorUid:data.actorUid,actorName:data.actorName,createdAtMs:data.createdAtMs
    })));
    return {nextPageToken:page.nextPageToken,decisions};
  }
  if(path==='/market/staff/decisions/ad'&&request.method==='GET') {
    if(!owner)staffError('Histórico reservado à administração.');
    const id=new URL(request.url).searchParams.get('id');
    if(!staffIdentifier.test(id||''))staffError('Anúncio inválido.',400);
    const {data:ad}=await db.get('ads/'+id);
    if(!ad)staffError('Anúncio não encontrado.',404);
    const reviewId=ad.moderationReviewId;
    const [assignment,receipt]=await db.getMany([moderationAssignmentPath(id),
      ...(reviewId&&staffIdentifier.test(reviewId)?['imageReviews/'+reviewId]:[])]).then(rows=>{
      const docs=new Map(rows.map(doc=>[doc.path,doc.data]));
      return [docs.get(moderationAssignmentPath(id)),docs.get('imageReviews/'+reviewId)];
    });
    const isFinal=row=>['approved','rejected'].includes(row?.decision)&&
      row.reviewedAtMs>0&&row.reviewedAtMs===ad.moderationCheckedAtMs&&row.revision===(ad.moderationRevision||'');
    const result=isFinal(assignment)&&assignment.uid?{...assignment,actorUid:assignment.uid}:
      isFinal(receipt)&&receipt.adId===id&&receipt.reviewedBy?{...receipt,actorUid:receipt.reviewedBy}:null;
    const [decision]=result?await decisionActors(db,[{decision:result.decision,actorUid:result.actorUid,createdAtMs:result.reviewedAtMs}]):[];
    return {decision:decision||null};
  }
  if(path==='/market/staff/chat-reports'&&request.method==='GET') {
    if(!can('chatReview'))staffError('Este acesso é reservado à moderação de chat.');
    const page=await assignedTicketPage(db,request,user,'chatReview');
    return {nextPageToken:page.nextPageToken,reports:page.rows.map(({id,data})=>({
      id,orderId:data.orderId,reason:String(data.reason||'').slice(0,2000),createdAtMs:Number(data.createdAtMs)||0,reviewed:!!data.chatReviewedAtMs,
      vipPriority:data.vipPriority===true,firstResponseAtMs:data.firstResponseAtMs||0,vipResponseTargetAtMs:data.vipResponseTargetAtMs||0,deliveryDelay:data.kind==='delivery_delay'
    }))};
  }
  if(path==='/market/staff/chat-thread'&&request.method==='GET') {
    if(!can('chatReview'))staffError('Este acesso é reservado à moderação de chat.');
    const params=new URL(request.url).searchParams,ticketId=params.get('ticketId');
    const {ticket,order,responsible}=await chatReviewCase(db,ticketId,user,owner,true);
    const before=params.get('before')||'';
    const page=await chatReviewThread(db,order,ticket.data.orderId,before);
    const audit=await db.get('staffAudit/'+crypto.randomUUID());
    await db.commit([{doc:audit,patch:{actorUid:user.uid,ticketId,action:before?'chat_history_viewed':'chat_opened',updatedAtMs:Date.now()}}]);
    if(before)return page;
    const {data:review}=await db.get('chatReportReviews/'+ticketId);
    return {...page,note:review?.note||'',canDecide:responsible,canParticipate:responsible&&order.paymentVerified===true&&['pago','em_entrega','concluido'].includes(order.status)};
  }
  if(path==='/market/staff/chat-thread'&&request.method==='POST') {
    if(!can('chatReview'))staffError('Este acesso é reservado à moderação de chat.');
    const {ticketId,action,text,requestId}=await staffBody(request)||{};
    const {ticket,order,orderDoc}=await chatReviewCase(db,ticketId,user,owner);
    try {
      if(action==='finish'||action==='cancel')return await closeChatMediation(db,ticket,orderDoc,action,'pela moderação',user);
      if(!order.paymentVerified||!['pago','em_entrega','concluido'].includes(order.status))staffError('O chat aguarda a confirmação do pagamento.',409);
      const name=String(user.name||'Moderador').slice(0,100),now=Date.now();
      const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(ticketId+'\n'+user.uid));
      const joinId='SJoin'+Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
      const join=await chatSystemEvent(db,orderDoc,joinId,name+' entrou no chat como moderador.',now);
      if(action==='join'){
        if(!join.doc.data)await db.commit([{doc:ticket,patch:{chatActivityAtMs:now}},join]);
        return {ok:true};
      }
      if(action!=='send'||typeof text!=='string'||!text.trim()||text.length>2000||
         typeof requestId!=='string'||!/^[A-Za-z0-9_-]{12,80}$/.test(requestId))staffError('Envie uma mensagem de até 2.000 caracteres.',400);
      if(!join.doc.data)staffError('Entre no chat antes de enviar uma mensagem.',409);
      const message=await db.get(orderDoc.path+'/messages/R'+requestId);
      if(message.data){
        if(message.data.senderUid!==user.uid||message.data.text!==text.trim())staffError('Reenvio divergente.',409);
        return {ok:true};
      }
      await db.commit([{doc:ticket,patch:{chatActivityAtMs:now,...(!ticket.data.firstResponseAtMs?{firstResponseAtMs:now}:{})}},
        {doc:message,patch:{kind:'moderator',senderUid:user.uid,senderName:name,text:text.trim(),createdAtMs:now}}]);
      return {ok:true};
    }catch(error){if(error.conflict)staffError('A mediação foi atualizada. Atualize a conversa e tente novamente.',409);throw error;}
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
    const page=await assignedTicketPage(db,request,user,'support');
    return {nextPageToken:page.nextPageToken,tickets:page.rows.map(({id,data,assignment})=>({
      id,orderId:data.orderId||'',status:data.status||'',
      forwarded:!!assignment?.forwardedAtMs,note:owner?(assignment?.note||''):'',
      reason:String(data.reason||'').slice(0,2000),createdAtMs:Number(data.createdAtMs)||0
    }))};
  }
  if(path==='/market/staff/support/forward'&&request.method==='POST') {
    if(!can('support')||owner)staffError('Este acesso é reservado à equipe de suporte.');
    const {id,note}=await staffBody(request)||{};
    if(!staffIdentifier.test(id||'')||typeof note!=='string'||note.trim().length<10||note.trim().length>500)staffError('Informe um parecer de 10 a 500 caracteres.',400);
    const ticket=await db.get('supportTickets/'+id);
    if(ticket.data?.status!=='aberto')staffError('Esta solicitação já foi encerrada.',409);
    const doc=await db.get(staffCasePath('support',id));
    const saved=staffCaseAssignment(ticketQueueRow(ticket.path,ticket.data,'support'),doc);
    if(saved?.uid!==user.uid||saved.forwardedAtMs)staffError('Esta solicitação não está na sua fila.');
    const now=Date.now();
    try{
      await db.commit([{doc,patch:{forwardedAtMs:now,note:note.trim()}},
        {doc:{path:'staffAudit/'+crypto.randomUUID(),version:null},patch:{actorUid:user.uid,ticketId:id,action:'support_forwarded',updatedAtMs:now}},
        staffDecisionEvent(user,'support',id,'forwarded',now)]);
    }catch(error){if(error.conflict)staffError('A fila mudou. Atualize a lista.',409);throw error;}
    return {saved:true};
  }
  if(path==='/market/staff/moderation'&&request.method==='GET') {
    if(!can('moderation'))staffError('Este acesso é reservado à moderação.');
    return moderationQueue(db,user,owner,false);
  }
  if(path==='/market/staff/moderation/queue'&&request.method==='POST') {
    if(!can('moderation'))staffError('Este acesso é reservado à moderação.');
    return moderationQueue(db,user,false,true);
  }
  if(path==='/market/staff/moderation/detail'&&request.method==='GET') {
    if(!can('moderation'))staffError('Este acesso é reservado à moderação.');
    const id=new URL(request.url).searchParams.get('id');
    const {ad,isAssigned}=await moderationCase(db,id,user,owner);
    const data=ad.data;
    const details=Object.fromEntries(['sellerUid','sellerName','category','subcategory','gameName','experienceName','section',
      'productType','origin','accountInfo','model','price','stock','visibility','createdAtMs'].map(key=>[key,data[key]??'']));
    details.frameStyle=data.imageFrame?.style||'';
    details.backgroundStyle=data.imageFrame?.backgroundStyle||'';
    const items=(Array.isArray(data.items)?data.items:[]).slice(0,100).map(item=>({
      name:String(item?.name||'').slice(0,120),price:Number(item?.price)||0,stock:Number(item?.stock)||0
    }));
    const faq=(Array.isArray(data.faq)?data.faq:[]).slice(0,5).map(item=>({
      q:String(item?.q||'').slice(0,200),a:String(item?.a||'').slice(0,2000)
    }));
    return {ad:{id,revision:data.moderationRevision||'',reviewId:data.moderationReviewId||'',
      title:data.title,desc:data.desc,images:moderationImages(data),canDecide:isAssigned,details,items,faq}};
  }
  if(path==='/market/staff/moderation/start'&&request.method==='POST') {
    if(!can('moderation'))staffError('Este acesso é reservado à moderação.');
    const {id,revision,reviewId}=await staffBody(request)||{};
    const {ad,isAssigned}=await moderationCase(db,id,user,owner),current=ad.data;
    if(!isAssigned)staffError('Este anúncio não está na sua fila.');
    if((current.moderationReviewId||'')!==reviewId||(current.moderationRevision||'')!==revision)staffError('O anúncio mudou. Atualize a lista.',409);
    const now=Date.now(),automatic=current.moderationAutoProgress,manual=current.moderationManualProgress;
    if(automatic?.revision===revision&&automatic.untilMs>now) return {started:false};
    if(manual?.revision===revision&&manual.untilMs>now+35_000) return {started:true};
    try {
      await db.commit([{doc:ad,patch:{moderationManualProgress:{revision,untilMs:now+65_000}}}]);
    }catch(error){if(error.conflict)staffError('O anúncio mudou. Atualize a lista.',409);throw error;}
    return {started:true};
  }
  if(path==='/market/staff/moderation'&&request.method==='POST') {
    if(!can('moderation'))staffError('Este acesso é reservado à moderação.');
    const {id,revision,reviewId,decision,reason}=await staffBody(request)||{};
    if(typeof id!=='string'||!/^[\w-]{1,128}$/.test(id)||!['approved','rejected'].includes(decision)||
       typeof reason!=='string'||reason.length>500||(decision==='rejected'&&!reason.trim()))staffError('Informe uma decisão válida.',400);
    const {ad,assignment,isAssigned}=await moderationCase(db,id,user,owner),current=ad.data;
    if(!isAssigned)staffError('Este anúncio não está na sua fila.');
    if((current.moderationReviewId||'')!==reviewId||(current.moderationRevision||'')!==revision)staffError('O anúncio mudou. Atualize a lista.',409);
    const receipt=reviewId?await db.get('imageReviews/'+reviewId):null;
    if(receipt&&(receipt.data?.decision!=='review'||receipt.data.adId!==id||receipt.data.sellerUid!==current.sellerUid||
       receipt.data.revision!==revision))staffError('Revisão inválida ou já concluída.',409);
    const textCheck=globalThis.BloxzuhAdCatalog.reviewText(current);
    if(decision==='approved'&&textCheck.decision==='rejected')staffError(textCheck.reason,400);
    const stock=current.model==='dinamico'?(current.items||[]).some(item=>Number(item.stock)>0):Number(current.stock)>0;
    try {
      const reviewedAtMs=Date.now();
      await db.commit([
        ...(receipt?[{doc:receipt,patch:{decision,reviewedBy:user.uid,reviewedAtMs,reason:reason.trim()}}]:[]),
        {doc:assignment,patch:{decision,reviewedAtMs}},
        {doc:ad,patch:{status:decision==='approved'?(stock?'ativo':'pausado'):'reprovado',moderationReason:reason.trim(),moderationCheckedAtMs:reviewedAtMs,moderationManualProgress:null,moderationAutoProgress:null}},
        staffDecisionEvent(user,'ads',id,decision,reviewedAtMs)
      ]);
    }catch(error){if(error.conflict)staffError('O anúncio mudou. Atualize a lista.',409);throw error;}
    return {saved:true};
  }
  if(!owner)staffError('Apenas o proprietário pode gerenciar acessos.');
  if(path==='/market/staff/roles/lookup'&&request.method==='POST') {
    const body=await staffBody(request);
    const {uid,accountCode}=await staffTarget(db,body?.uid);
    const [{data:profile},{data:identity},{data:access}]=await Promise.all([
      db.get('profiles/'+uid),db.get('identityVerifications/'+uid),db.get('staffAccess/'+uid)
    ]);
    if(!profile&&!identity&&!access&&uid!==staffOwnerUid&&!accountCode){
      staffError('Conta não encontrada. Confira o código ou UID informado.',404);
    }
    const name=[profile?.displayName,profile?.name].find(value=>typeof value==='string'&&value.trim());
    const identityStatus=['approved','in_review','rejected','expired'].includes(identity?.status)?identity.status:'not_started';
    const photo=[profile?.photo,profile?.photoURL,profile?.avatar].find(value=>typeof value==='string'&&value.trim());
    return {profileUid:uid,accountCode:accountCode||access?.accountCode||'',photo:photo?.slice(0,2048)||'',
      name:name?.trim().slice(0,100)||'',identityStatus,ownerAccount:uid===staffOwnerUid,
      roles:staffRoles.filter(role=>Array.isArray(access?.roles)&&access.roles.includes(role))};
  }
  if(path==='/market/staff/roles'&&request.method==='GET') {
    const cursor=new URL(request.url).searchParams.get('page')||'';
    const page=await db.list('staffAccess',40,cursor);
    return {nextPageToken:page.nextPageToken,members:page.documents.map(({path,data})=>({
      uid:path.split('/').at(-1),roles:data.roles||[],...(data.accountCode?{accountCode:data.accountCode}:{})
    }))};
  }
  if(path==='/market/staff/roles'&&request.method==='POST') {
    const body=await staffBody(request);
    const roles=body?.roles;
    if(!Array.isArray(roles)||
       roles.length>staffRoles.length||!roles.every(role=>staffRoles.includes(role))||new Set(roles).size!==roles.length)staffError('Conta ou cargos inválidos.',400);
    const {uid,accountCode}=await staffTarget(db,body?.uid);
    if(uid===staffOwnerUid)staffError('Os cargos da conta de proprietário não podem ser alterados.',400);
    if(roles.length&&(await db.get('identityVerifications/'+uid)).data?.status!=='approved'){
      staffError('A identidade desta conta precisa estar aprovada para receber cargos.',409);
    }
    const previous=await db.get('staffAccess/'+uid);
    if(!roles.length&&!previous.data)return {saved:true};
    const log=await db.get('staffAudit/'+crypto.randomUUID());
    const updatedAtMs=Date.now();
    await db.commit([
      {doc:previous,patch:{roles,updatedAtMs,...(accountCode?{accountCode}:{})}},
      {doc:log,patch:{actorUid:user.uid,targetUid:uid,previousRoles:previous.data?.roles||[],roles,updatedAtMs}}
    ]);
    return {saved:true};
  }
  staffError('Rota de equipe não encontrada.',404);
}
