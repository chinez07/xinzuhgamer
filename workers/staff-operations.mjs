import '../js/ad-catalog.js';
import '../js/content-policy.js';
import {identityReviewerUid, identityReviewerRole, manualIdentityEnabled} from './manual-identity.mjs';

// Autorizações da equipe da loja. As atribuições são privadas e validadas no servidor.
const staffOwnerUid=identityReviewerUid;
const staffRoles=['support','moderation',identityReviewerRole];

function staffError(message,status=403) {
  throw Object.assign(new Error(message),{status});
}

async function staffBody(request) {
  const raw=await request.text();
  if(raw.length>2000)staffError('Requisição muito grande.',413);
  try{return JSON.parse(raw);}catch{staffError('Dados inválidos.',400);}
}

export async function staffOperations(db,user,request,path,env={}) {
  const owner=user.uid===staffOwnerUid;
  const roles=owner?staffRoles:user.emailVerified?(await db.get('staffAccess/'+user.uid)).data?.roles:[];
  const can=(role)=>owner||(Array.isArray(roles)&&roles.includes(role));
  if(path==='/market/staff/me'&&request.method==='GET') {
    return {owner,support:can('support'),moderation:can('moderation'),identity:can(identityReviewerRole)&&user.emailVerified===true&&manualIdentityEnabled(env),...(owner?{identityAssignable:true}:{})};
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
