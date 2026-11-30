import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sellerIdentity} from '../workers/seller-identity.mjs';

const sessionId='03201bf5-c5c0-4427-b556-474244f524ee';
const link='https://verify.didit.me/session/fixture';
const env={DIDIT_LIVE_ENABLED:'true',DIDIT_API_KEY:'fixture',DIDIT_WORKFLOW_ID:'workflow'};
const user={uid:'seller',emailVerified:true};

function scenario(){
  const records=new Map(),calls=[];
  const doc={session_id:sessionId,session_kind:'user',vendor_data:user.uid,workflow_id:env.DIDIT_WORKFLOW_ID,url:link,session_url:link,status:'Not Started'};
  let createResponse;
  return {records,calls,doc,
    setCreateResponse(response){createResponse=response;},
    fetcher:async(url,options)=>{
      calls.push([url,options.method]);
      if(options.body){
        const body=JSON.parse(options.body);
        assert.deepEqual(Object.keys(body).sort(),['callback','callback_method','vendor_data','workflow_id']);
        return createResponse||Response.json(doc,{status:201});
      }
      return Response.json(doc);
    },
    db:{async get(path){return {path,data:records.get(path)};},async commit(changes){for(const change of changes)records.set(change.doc.path,change.patch);}}
  };
}

test('keeps the hosted session private and synchronizes automatic and reviewed decisions',async()=>{
  const s=scenario();
  assert.deepEqual(await sellerIdentity(s.db,user,env,s.fetcher,true),{available:true,status:'pending',url:link});
  assert.equal(s.records.get('identityVerifications/seller').url,undefined);
  assert.equal((await sellerIdentity(s.db,user,env,s.fetcher,true)).url,link);
  assert.equal(s.calls.filter(([,method])=>method==='POST').length,1);
  s.doc.status='IN_REVIEW';
  assert.deepEqual(await sellerIdentity(s.db,user,env,s.fetcher,false),{available:true,status:'in_review'});
  s.doc.status='APPROVED';
  await assert.rejects(sellerIdentity(s.db,user,env,s.fetcher,false),/não inclui documento/);
  Object.assign(s.doc,{id_verifications:[{}],liveness_checks:[{}],face_matches:[{}],full_name:'dado privado'});
  assert.deepEqual(await sellerIdentity(s.db,user,env,s.fetcher,false),{available:true,status:'approved'});
  assert.deepEqual(Object.keys(s.records.get('identityVerifications/seller')).sort(),['status','updatedAtMs']);
  s.doc.vendor_data='other-user';
  await assert.rejects(sellerIdentity(s.db,user,env,s.fetcher,false),/incompatível/);
});

test('does not open verification while disabled or when the provider has no balance',async()=>{
  const s=scenario();
  assert.deepEqual(await sellerIdentity(s.db,user,{},s.fetcher,true),{available:false});
  await assert.rejects(sellerIdentity(s.db,{...user,emailVerified:false},env,s.fetcher,true),/Confirme seu e-mail/);
  assert.equal(s.calls.length,0);
  s.setCreateResponse(Response.json({code:'insufficient_credits'},{status:402}));
  assert.deepEqual(await sellerIdentity(s.db,user,env,s.fetcher,true),{available:true,status:'credits_exhausted'});
  assert.equal(s.records.size,0);
});
