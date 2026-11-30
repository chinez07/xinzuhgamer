const identityApiBase='https://verification.didit.me/v3/session/';
const identityCallback='https://xinzuhgamer.pages.dev/painel?identidade=retorno#verificacoes';

function identityError(message,status=502) {
  throw Object.assign(new Error(message),{status});
}

function identityStatus(value) {
  const status=String(value||'').toLowerCase().replaceAll('_',' ');
  if(status==='approved')return 'approved';
  if(status==='in review')return 'in_review';
  if(status==='declined')return 'rejected';
  if(['expired','abandoned','kyc expired'].includes(status))return 'expired';
  if(['not started','in progress','resubmitted','awaiting user'].includes(status))return 'pending';
  identityError('O verificador respondeu com um estado desconhecido.');
}

function identityLink(value) {
  try {
    const link=new URL(value);
    if(link.origin==='https://verify.didit.me'&&!link.username&&!link.password)return link.href;
  }catch{}
  identityError('O verificador não forneceu um link válido.');
}

async function identityDidit(fetcher,env,path,body) {
  const response=await fetcher(identityApiBase+path,{
    method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(12000),
    headers:{'x-api-key':env.DIDIT_API_KEY,'Content-Type':'application/json'},
    ...(body?{body:JSON.stringify(body)}:{})
  });
  const result=await response.json().catch(()=>null);
  if(result?.code==='insufficient_credits'||result?.error_code==='insufficient_credits'||result?.error==='insufficient_credits'||response.status===402){
    return {creditsExhausted:true};
  }
  if(!response.ok||!result)identityError('A verificação de identidade está temporariamente indisponível.');
  return result;
}

function identityMatches(row,env,uid,sessionId) {
  if(row.vendor_data!==uid||row.workflow_id!==env.DIDIT_WORKFLOW_ID||
     (row.session_kind&&row.session_kind!=='user')||row.environment==='sandbox'||
     (sessionId&&row.session_id!==sessionId))identityError('O verificador retornou uma sessão incompatível.');
}

export async function sellerIdentity(db,user,env,fetcher,start,retried=false) {
  if(env.DIDIT_LIVE_ENABLED!=='true'||!env.DIDIT_API_KEY||!env.DIDIT_WORKFLOW_ID)return {available:false};
  const statusDoc=await db.get('identityVerifications/'+user.uid);
  const sessionDoc=await db.get('identitySessions/'+user.uid);
  const saved=sessionDoc.data;
  async function save(status,session) {
    try{
      await db.commit([
        {doc:sessionDoc,patch:session},
        {doc:statusDoc,patch:{status,updatedAtMs:Date.now()}}
      ]);
    }catch(error){
      if(!error.conflict||retried)throw error;
      return sellerIdentity(db,user,env,fetcher,false,true);
    }
    return {available:true,status,...(status==='pending'&&session.url?{url:session.url}:{})};
  }
  if(saved?.sessionId){
    const decision=await identityDidit(fetcher,env,encodeURIComponent(saved.sessionId)+'/decision/');
    identityMatches(decision,env,user.uid,saved.sessionId);
    const status=identityStatus(decision.status);
    if(status==='approved'&&![decision.id_verifications,decision.liveness_checks,decision.face_matches].every(checks=>checks?.length>0)){
      identityError('A decisão não inclui documento, prova de vida e comparação facial.');
    }
    if(!start||!['rejected','expired'].includes(status)){
      const url=status==='pending'?identityLink(decision.session_url||saved.url):'';
      if(status!==statusDoc.data?.status||url!==saved.url)return save(status,{sessionId:saved.sessionId,url});
      return {available:true,status,...(url?{url}:{})};
    }
  }else if(!start||statusDoc.data?.status==='approved'){
    return {available:true,status:statusDoc.data?.status||'not_started'};
  }
  if(!user.emailVerified)identityError('Confirme seu e-mail antes de iniciar a verificação.',403);
  const result=await identityDidit(fetcher,env,'',{
    workflow_id:env.DIDIT_WORKFLOW_ID,vendor_data:user.uid,callback:identityCallback,callback_method:'both'
  });
  if(result.creditsExhausted)return {available:true,status:'credits_exhausted'};
  identityMatches(result,env,user.uid);
  if(!/^[a-f0-9-]{36}$/i.test(result.session_id||''))identityError('O verificador retornou uma sessão inválida.');
  // Uma sessão criada não é prova de identidade. A aprovação só vem da consulta da decisão.
  return save('pending',{sessionId:result.session_id,url:identityLink(result.url)});
}
