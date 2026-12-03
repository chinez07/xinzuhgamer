import test from 'node:test';
import assert from 'node:assert/strict';
import {staffWithdrawals} from '../workers/staff-withdrawals.mjs';
import {identityReviewerUid} from '../workers/manual-identity.mjs';

const owner={uid:identityReviewerUid,emailVerified:true};
const seller={uid:'seller',emailVerified:true};
const initial={secureVersion:1,userId:seller.uid,amount:10,fee:2,status:'processando',pixKey:'12345678909',holderCpf:'12345678909',availableAtMs:1,createdAtMs:1};
const wallet={secureVersion:1,secureSaldoCents:1500,secureWithdrawnCents:2400};

function fixture(overrides={}) {
  const rows=new Map(Object.entries({
    'secureWithdrawals/W1':initial,'secureWithdrawals/W2':initial,'withdrawals/L1':initial,
    'financialWallets/seller':wallet,'identityVerifications/seller':{status:'approved'},...overrides
  }).map(([key,data])=>[key,{version:1,data}]));
  return {
    rows,
    async get(path){const row=rows.get(path);return {path,version:row?.version||null,data:row&&structuredClone(row.data)};},
    async commit(changes){
      if(changes.some(({doc})=>(rows.get(doc.path)?.version||null)!==doc.version)){
        throw Object.assign(new Error('concurrent'),{conflict:true});
      }
      for(const {doc,patch} of changes)rows.set(doc.path,{version:(doc.version||0)+1,data:{...rows.get(doc.path)?.data,...patch}});
    }
  };
}
function call(db,route,body,user=owner) {
  const request=new Request('https://test.invalid/market/staff/withdrawals'+route,{
    method:body?'POST':'GET',body:body?JSON.stringify(body):undefined
  });
  return staffWithdrawals(db,user,request,new URL(request.url).pathname);
}
const decide=(db,id,action,extra={})=>call(db,'/decision',{id,action,confirmed:true,...extra});

test('private details mask Pix and are exclusive to the verified owner',async()=>{
  const db=fixture();
  await assert.rejects(call(db,'/detail?id=W1',null,seller),{status:403});
  await assert.rejects(call(db,'/detail?id=W1',null,{...owner,emailVerified:false}),{status:403});
  const {record}=await call(db,'/detail?id=W1');
  assert.equal(record.pixMasked,'•••• 8909');
  assert.equal(record.holderCpf,undefined);
  assert.equal(record.available,15);
  assert.equal(record.identityStatus,'approved');
  const legacy=(await call(db,'/detail?id=L1&legacy=1')).record;
  assert.equal(legacy.canApprove,false);
  assert.equal(legacy.canReject,false);
  await assert.rejects(decide(db,'L1','approve'),{status:409});
});

test('approval and payment are separate, and the same transfer reference cannot be reused',async()=>{
  const db=fixture();
  await assert.rejects(decide(db,'W1','paid',{reference:'E12345678901234567890'}),{status:409});
  assert.equal((await decide(db,'W1','approve')).status,'aprovado');
  assert.equal(db.rows.get('secureWithdrawals/W1').data.paidAtMs,undefined);
  await decide(db,'W2','approve');
  const reference='E12345678901234567890';
  const actions=await Promise.allSettled([decide(db,'W1','paid',{reference}),decide(db,'W2','paid',{reference})]);
  assert.equal(actions.filter(result=>result.status==='fulfilled').length,1);
  assert.equal(actions.find(result=>result.status==='rejected').reason.status,409);
  assert.equal([...db.rows.keys()].filter(key=>key.startsWith('withdrawalPaymentRefs/')).length,1);
});

test('simultaneous refusals restore the reserved amount and fee only once',async()=>{
  const db=fixture();
  await assert.rejects(decide(db,'W1','reject',{reason:'curto'}),{status:400});
  const reason='Os dados do titular não correspondem.';
  const actions=await Promise.allSettled(Array.from({length:25},()=>decide(db,'W1','reject',{reason})));
  assert.equal(actions.filter(result=>result.status==='fulfilled').length,1);
  const updated=db.rows.get('financialWallets/seller').data;
  assert.equal(updated.secureSaldoCents,2700);
  assert.equal(updated.secureWithdrawnCents,1200);
  assert.equal(db.rows.get('secureWithdrawals/W1').data.decisionReason,reason);
});

test('security holds, unverified identity and payout window prevent inappropriate transitions',async()=>{
  const held=fixture({'financialWallets/seller':{...wallet,supportHoldTickets:['ticket']}});
  await assert.rejects(decide(held,'W1','approve'),{status:409});
  const unverified=fixture({'identityVerifications/seller':{status:'in_review'}});
  await assert.rejects(decide(unverified,'W1','approve'),{status:409});
  const future=fixture({'secureWithdrawals/W1':{...initial,status:'aprovado',availableAtMs:Date.now()+10000}});
  await assert.rejects(decide(future,'W1','paid',{reference:'E12345678901234567890'}),{status:409});
});
