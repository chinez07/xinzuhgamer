import assert from 'node:assert/strict';
import {test} from 'node:test';
import {accountData,accountLookupCep,prepareAccountReview,completeAccountReview} from '../workers/account-data.mjs';
import {marketHandle} from '../workers/market-core.mjs';

const env={MANUAL_IDENTITY_KEY:Buffer.alloc(32,7).toString('base64')};
const alice={uid:'alice',emailVerified:true};
const bob={uid:'bob',emailVerified:true};
const personal={name:'Pessoa de Teste',cpf:'529.982.247-25',birthDate:'1990-02-28'};
const address={cep:'68760-000',street:'Rua de Teste',number:'',complement:'',district:'Centro',city:'Marapanim',state:'PA'};

function database() {
  const rows=new Map();
  return {
    rows,
    async get(path){return {path,version:rows.get(path)?.version||null,data:rows.get(path)?.data||null};},
    async commit(changes){
      if(changes.some(({doc})=>(rows.get(doc.path)?.version||null)!==doc.version))throw Object.assign(Error('conflict'),{conflict:true});
      for(const {doc,patch} of changes)rows.set(doc.path,{version:(doc.version||0)+1,data:{...doc.data,...patch}});
    }
  };
}

test('A CPF claim is atomic across accounts and a successful retry preserves the saved data',async()=>{
  const db=database();
  await Promise.all([alice,bob].flatMap(user=>[
    accountData(db,env,user,'personal',personal),accountData(db,env,user,'address',address)
  ]));
  const outcomes=await Promise.allSettled([
    prepareAccountReview(db,env,alice.uid,'review-alice').then(db.commit),
    prepareAccountReview(db,env,bob.uid,'review-bob').then(db.commit)
  ]);
  assert.equal(outcomes.filter(r=>r.status==='fulfilled').length,1);
  assert.ok(outcomes.find(r=>r.status==='rejected').reason.conflict||
    outcomes.find(r=>r.status==='rejected').reason.status===409);
  const winner=outcomes[0].status==='fulfilled'?alice:bob;
  const loser=winner===alice?bob:alice;
  const reply=await accountData(db,env,winner,'read');
  assert.deepEqual(reply.personal,{name:personal.name,birthDate:personal.birthDate,cpfMasked:'***.***.***-25'});
  await assert.rejects(accountData(db,env,winner,'personal',{...personal,name:'Outro nome'}),{status:409});
  assert.equal((await accountData(db,env,loser,'read')).locked,false);
  await assert.rejects(prepareAccountReview(db,env,loser.uid,'another-request'),{status:409});
  const stored=JSON.stringify([...db.rows]);
  assert.ok(!stored.includes('52998224725'));
  assert.ok(!stored.includes(personal.name));
  assert.equal([...db.rows.keys()].filter(path=>path.startsWith('accountCpfClaims/')).length,1);
  await db.commit(await completeAccountReview(db,winner.uid,'review-'+winner.uid,'rejected'));
  await accountData(db,env,winner,'personal',{...personal,name:'Nome corrigido',cpf:''});
  assert.equal((await accountData(db,env,winner,'read')).personal.name,'Nome corrigido');
  await db.commit(await prepareAccountReview(db,env,loser.uid,'review-new'));
});

test('Address and personal data can be saved independently and require valid server-side fields',async()=>{
  const db=database();
  await assert.rejects(accountData(db,env,alice,'personal',{...personal,birthDate:'1990-02-31'}),{status:400});
  await assert.rejects(accountData(db,env,alice,'personal',{...personal,cpf:'111.111.111-11'}),{status:400});
  await assert.rejects(accountData(db,env,alice,'address',{...address,state:'XX'}),{status:400});
  await Promise.all([accountData(db,env,alice,'personal',personal),accountData(db,env,alice,'address',{...address,country:'Outro'})]);
  const data=await accountData(db,env,alice,'read');
  assert.equal(data.address.country,'Brasil');
  assert.equal(data.address.number,'Sem número');
  assert.equal(data.address.cep,'68760000');
  assert.equal(data.personal.cpfMasked,'***.***.***-25');
  assert.ok(!JSON.stringify([...db.rows]).includes(address.street));
});

test('A city-level CEP fills city, state and country while leaving unavailable street fields empty',async()=>{
  const address=await accountLookupCep({cep:'68760-000'},async url=>{
    assert.equal(url,'https://viacep.com.br/ws/68760000/json/');
    return Response.json({localidade:'Marapanim',uf:'PA',logradouro:'',bairro:''});
  });
  assert.deepEqual(address,{cep:'68760000',street:'',district:'',city:'Marapanim',state:'PA',country:'Brasil'});
  await assert.rejects(accountLookupCep({cep:'00000000'},async()=>Response.json({erro:true})),{status:404});
});

test('The account route uses the session UID and prevents unverified accounts from saving',async()=>{
  const db=database(),options={db,rate:async()=>{}};
  const form=new Request('https://test/market/account-data/personal',{method:'POST',body:JSON.stringify({...personal,uid:bob.uid})});
  const denied=await marketHandle(form.clone(),env,{...options,auth:async()=>({...alice,emailVerified:false})});
  assert.equal(denied.status,403);
  const saved=await marketHandle(form,env,{...options,auth:async()=>alice});
  assert.equal(saved.status,200);
  assert.ok(db.rows.has('accountPrivate/alice'));
  assert.ok(!db.rows.has('accountPrivate/bob'));
  const read=await marketHandle(new Request('https://test/market/account-data?uid=alice'),env,{...options,auth:async()=>bob});
  assert.equal(read.headers.get('Cache-Control'),'no-store');
  assert.deepEqual(await read.json(),{personal:null,address:null,status:'not_started',locked:false});
});
