import {identityCrypt} from './private-encryption.mjs';
import {prepareAccountReview,completeAccountReview,readAccountReview} from './account-data.mjs';
import {distributeStaffCases,staffCasePath,staffCaseAssignment,staffDecisionEvent} from './staff-case-queue.mjs';

export const identityReviewerUid='cQaqR7WBJVZGodL23p6Csi7vrEn2';
export const identityReviewerRole='identity';
const reviewLifetime=7*86400000;
// Three encrypted JPEG strings must fit into one Firestore document.
const maxPhotoBytes=240*1024;
const manualPhotoFields=['document','documentBack','selfie'];
const manualNoticeVersion=4;
export const manualIdentityRequestLimit=manualPhotoFields.length*Math.ceil(maxPhotoBytes/3)*4+200;

function manualError(message,status=400) {
  throw Object.assign(Error(message),{status});
}

export function manualIdentityEnabled(env) {
  return env.MANUAL_IDENTITY_ENABLED==='true'&&/^[A-Za-z0-9+/]{43}=$/.test(env.MANUAL_IDENTITY_KEY||'');
}

async function cleanupReady(db) {
  const {data}=await db.get('identityOps/cleanup');
  const age=Date.now()-(data?.lastSuccessAtMs||0);
  return age>=0&&age<=90*60000;
}

async function manualBody(request,maxBytes) {
  const reader=request.body?.getReader();
  if(!reader)manualError('Requisição vazia.');
  const decoder=new TextDecoder();
  let text='',size=0;
  for(;;) {
    const {value,done}=await reader.read();
    if(done)break;
    size+=value.byteLength;
    if(size>maxBytes){await reader.cancel();manualError('Arquivos muito grandes.',413);}
    text+=decoder.decode(value,{stream:true});
  }
  try{return JSON.parse(text+decoder.decode());}catch{manualError('Dados inválidos.');}
}

function jpegBytes(value) {
  if(typeof value!=='string'||value.length>Math.ceil(maxPhotoBytes/3)*4||!/^[A-Za-z0-9+/]+={0,2}$/.test(value))manualError('Envie uma foto JPEG válida.');
  let bytes;
  try{bytes=Uint8Array.from(atob(value),char=>char.charCodeAt(0));}catch{manualError('Envie uma foto JPEG válida.');}
  if(bytes.length<5||bytes.length>maxPhotoBytes||bytes[0]!==255||bytes[1]!==216||bytes[2]!==255||
     bytes.at(-2)!==255||bytes.at(-1)!==217)manualError('Envie uma foto JPEG válida de até 240 KB.');
  return bytes;
}

async function manualKey(env) {
  const bytes=Uint8Array.from(atob(env.MANUAL_IDENTITY_KEY),char=>char.charCodeAt(0));
  return crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['encrypt','decrypt']);
}

async function manualCommit(db,changes) {
  try{await db.commit(changes);}
  catch(error){if(error.conflict)manualError('A solicitação mudou. Atualize a página.',409);throw error;}
}

async function manualAudit(db,uid,actorUid,action,requestId) {
  return {
    doc:await db.get('identityAudit/'+crypto.randomUUID()),
    patch:{uid,actorUid,action,requestId,atMs:Date.now()}
  };
}

async function finishManualReview(db,review,decision,reason,actorUid,actorName='') {
  const uid=review.path.split('/').at(-1);
  const state=await db.get('identityVerifications/'+uid);
  const matches=state.data?.requestId===review.data.requestId&&state.data.status==='in_review';
  if(!matches&&decision!=='expired')manualError('A solicitação mudou. Atualize a página.',409);
  const updatedAtMs=Date.now();
  await manualCommit(db,[
    {doc:review,patch:{document:'',documentBack:'',selfie:'',expiresAtMs:0,status:decision,updatedAtMs}},
    ...(matches?[{doc:state,patch:{status:decision,reason,updatedAtMs}}]:[]),
    ...(matches&&review.data.noticeVersion===manualNoticeVersion?
      await completeAccountReview(db,uid,review.data.requestId,decision):[]),
    await manualAudit(db,uid,actorUid,decision,review.data.requestId),
    ...(['approved','rejected'].includes(decision)?[staffDecisionEvent({uid:actorUid,name:actorName},'identity',review.data.requestId,decision,updatedAtMs)]:[])
  ]);
}

export async function purgeManualIdentity(db,now=Date.now()) {
  const expired=await db.manualIdentityQueue(now,true);
  for(const {path} of expired) {
    const review=await db.get(path);
    if(review.data?.expiresAtMs>0&&review.data.expiresAtMs<=now) {
      try {
        await finishManualReview(db,review,'expired','O prazo de análise venceu. Você pode enviar novas fotos.','system');
      }catch(error){if(error.status!==409)throw error;}
    }
  }
  const state=await db.get('identityOps/cleanup');
  await manualCommit(db,[{doc:state,patch:{lastSuccessAtMs:Date.now()}}]);
}

export async function manualIdentity(db,user,env,request,path) {
  const enabled=manualIdentityEnabled(env);
  const method=request.method;
  if(path==='/market/identity/status'&&method==='GET') {
    const {data}=await db.get('identityVerifications/'+user.uid);
    const canSubmit=user.uid!==identityReviewerUid;
    const account=canSubmit&&!['approved','in_review'].includes(data?.status)?
      (await db.get('accountPrivate/'+user.uid)).data:null;
    return {available:enabled&&await cleanupReady(db),canSubmit,accountDataReady:!!(account?.personal&&account?.address),mode:'manual',
      noticeVersion:manualNoticeVersion,status:data?.status==='pending'?'not_started':data?.status||'not_started',
      reason:data?.status==='rejected'&&data.provider==='manual'?data.reason||'':''};
  }
  if(!enabled)manualError('A verificação manual ainda está indisponível.',503);
  if(!user.emailVerified)manualError('Confirme seu e-mail antes de enviar ou revisar fotos.',403);
  if(path==='/market/identity/submit'&&method==='POST') {
    if(user.uid===identityReviewerUid)manualError('Use uma conta de vendedor para enviar fotos.',403);
    if(!await cleanupReady(db))manualError('O envio está temporariamente pausado.',503);
    const state=await db.get('identityVerifications/'+user.uid);
    if(['approved','in_review'].includes(state.data?.status))manualError('Já existe uma verificação para esta conta.',409);
    const input=await manualBody(request,manualIdentityRequestLimit);
    if(input?.noticeVersion!==manualNoticeVersion)manualError('Atualize a página e leia o aviso sobre os dados e as fotos antes de enviar.');
    if(manualPhotoFields.some(field=>!input[field]))manualError('Envie a frente e o verso da identidade e uma selfie.');
    const key=await manualKey(env),requestId=crypto.randomUUID();
    const accountChanges=await prepareAccountReview(db,env,user.uid,requestId);
    const photos=Object.fromEntries(await Promise.all(manualPhotoFields.map(async field=>
      [field,await identityCrypt(key,user.uid+':'+requestId+':'+field,jpegBytes(input[field]),true)]
    )));
    const review=await db.get('identityManual/'+user.uid);
    const createdAtMs=Date.now();
    await manualCommit(db,[
      {doc:review,patch:{...photos,requestId,createdAtMs,expiresAtMs:createdAtMs+reviewLifetime,status:'in_review',noticeVersion:input.noticeVersion,viewedBy:''}},
      {doc:state,patch:{provider:'manual',status:'in_review',requestId,reason:'',updatedAtMs:createdAtMs}},
      ...accountChanges
    ]);
    return {available:true,mode:'manual',status:'in_review'};
  }
  const owner=user.uid===identityReviewerUid;
  if(!owner) {
    const {data}=await db.get('staffAccess/'+user.uid);
    if(!Array.isArray(data?.roles)||!data.roles.includes(identityReviewerRole))manualError('Este acesso é reservado à equipe de verificação de identidade.',403);
  }
  if(path==='/market/identity/queue'&&method==='GET') {
    const cursor=new URL(request.url).searchParams.get('page')||'';
    if(cursor&&!/^\d{1,16}:[A-Za-z0-9_-]{1,128}$/.test(cursor))manualError('Página inválida.');
    const rows=await db.manualIdentityQueue(Date.now(),false,cursor);
    const cases=rows.filter(({data})=>data.status==='in_review').map(({path,data})=>{
      const id=path.split('/').at(-1);
      return {id,revision:data.requestId,createdAtMs:Number(data.createdAtMs)||0,excluded:[id],ownerOnly:![2,3,4].includes(data.noticeVersion)};
    });
    const scoped=(await distributeStaffCases(db,identityReviewerRole,cases,identityReviewerUid))
      .filter(row=>row.id!==user.uid&&row.assignment?.uid===user.uid);
    const last=rows.at(-1);
    return {nextPageToken:rows.length===40?last.data.expiresAtMs+':'+last.path.split('/').at(-1):'',
      reviews:scoped.map(({id,revision,createdAtMs})=>({uid:id,requestId:revision,createdAtMs}))};
  }
  if(!['/market/identity/photos','/market/identity/decision'].includes(path)||method!=='POST')manualError('Rota não encontrada.',404);
  const body=await manualBody(request,2048);
  const uid=body?.uid;
  if(typeof uid!=='string'||!/^[\w-]{1,128}$/.test(uid)||uid===user.uid)manualError('Selecione a solicitação de outro usuário.');
  const review=await db.get('identityManual/'+uid);
  if(review.data?.status!=='in_review'||review.data.expiresAtMs<=Date.now()||
     review.data.requestId!==body.requestId)manualError('A solicitação está indisponível.',409);
  if(!owner&&![2,3,4].includes(review.data.noticeVersion))manualError('Esta solicitação só pode ser revisada pelo proprietário.',403);
  const saved=staffCaseAssignment({revision:review.data.requestId},await db.get(staffCasePath(identityReviewerRole,uid)));
  if(saved?saved.uid!==user.uid:!owner)manualError('Esta solicitação não está na sua fila.',403);
  if(path==='/market/identity/photos') {
    const key=await manualKey(env);
    const fields=[3,4].includes(review.data.noticeVersion)?manualPhotoFields:['document','selfie'];
    const photos=Object.fromEntries(await Promise.all(fields.map(async field=>
      [field,await identityCrypt(key,uid+':'+body.requestId+':'+field,review.data[field],false)]
    )));
    const account=review.data.noticeVersion===manualNoticeVersion?await readAccountReview(db,env,uid,body.requestId):null;
    await manualCommit(db,[
      {doc:review,patch:{viewedBy:user.uid}},
      await manualAudit(db,uid,user.uid,'viewed',body.requestId)
    ]);
    return {...photos,...(fields===manualPhotoFields?{noticeVersion:review.data.noticeVersion}:{}),...(account?{account}:{})};
  }
  const reason=typeof body.reason==='string'?body.reason.trim():'';
  if(review.data.viewedBy!==user.uid)manualError('Abra as fotos antes de decidir.',409);
  if(!['approved','rejected'].includes(body.decision)||reason.length>300||
     (body.decision==='rejected'&&!reason))manualError('Informe uma decisão válida e justifique a reprovação.');
  await finishManualReview(db,review,body.decision,reason,user.uid,user.name);
  return {saved:true};
}
