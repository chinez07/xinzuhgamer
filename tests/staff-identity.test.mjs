import assert from 'node:assert/strict';
import {test} from 'node:test';
import {identityReviewerUid,manualIdentity,purgeManualIdentity} from '../workers/manual-identity.mjs';
import {staffOperations} from '../workers/staff-operations.mjs';
import {accountData} from '../workers/account-data.mjs';
import {accountCodePattern,getOrCreateAccountCode} from '../workers/account-code.mjs';

const owner={uid:identityReviewerUid,emailVerified:true};
const seller={uid:'seller',emailVerified:true};
const support={uid:'supporter',emailVerified:true};
const env={MANUAL_IDENTITY_ENABLED:'true',MANUAL_IDENTITY_KEY:Buffer.alloc(32,4).toString('base64')};
const photo=Buffer.from([255,216,255,224,1,255,217]).toString('base64');
const currentPhotos={document:photo,documentBack:photo,selfie:photo,noticeVersion:4};
const privateAddress={cep:'01001000',street:'Rua de teste',number:'1',complement:'',district:'Centro',city:'São Paulo',state:'SP',country:'Brasil'};
async function draft(db,user,cpf='52998224725'){
  const personal={name:'Pessoa de teste',cpf,birthDate:'1990-02-28'};
  await accountData(db,env,user,'personal',personal);
  await accountData(db,env,user,'address',privateAddress);
  return {personal,address:privateAddress};
}

function dataStore(initial={}) {
  const entries=new Map(Object.entries({'identityOps/cleanup':{lastSuccessAtMs:Date.now()},...initial}));
  return {
    entries,
    get:async path=>({path,data:entries.get(path)||null}),
    getMany:async paths=>paths.map(path=>({path,data:entries.get(path)||null})),
    staffCaseReviewers:async role=>[...entries].filter(([path,data])=>path.startsWith('staffAccess/')&&data.roles.includes(role)).map(([path])=>path.split('/')[1]),
    recentCollection:async name=>({documents:[...entries].filter(([path])=>path.startsWith(name+'/')).map(([path,data])=>({path,data})),nextPageToken:''}),
    adModerators:async ()=>[...entries].filter(([path,data])=>path.startsWith('staffAccess/')&&data.roles.includes('moderation')).map(([path])=>path.split('/')[1]),
    reviewQueue:async ()=>[...entries].filter(([path,data])=>path.startsWith('ads/')&&data.status==='pendente').map(([path,data])=>({path,data})),
    commit:async changes=>{
      for(const {doc,patch} of changes)entries.set(doc.path,{...entries.get(doc.path),...patch});
    },
    list:async name=>({
      documents:[...entries].filter(([path])=>path.startsWith(name+'/')).map(([path,data])=>({path,data})),
      nextPageToken:''
    }),
    manualIdentityQueue:async (now,expired)=>
      [...entries].filter(([path,row])=>path.startsWith('identityManual/')&&row.expiresAtMs>0&&
        (expired?row.expiresAtMs<=now:row.expiresAtMs>now)).map(([path,data])=>({path,data}))
  };
}

function call(handler,db,user,prefix,route,body) {
  const path='/market/'+prefix+'/'+route;
  const request=new Request('https://example.com'+path,body===undefined?undefined:{method:'POST',body:JSON.stringify(body)});
  return handler(db,user,request,new URL(request.url).pathname);
}

const identity=(db,user,route,body,config=env)=>
  call((db,user,request,path)=>manualIdentity(db,user,config,request,path),db,user,'identity',route,body);
const staff=(db,user,route,body)=>call((db,user,request,path)=>staffOperations(db,user,request,path,env),db,user,'staff',route,body);

test('Account codes remain unique under concurrent creation and work for owner-only role assignments',async()=>{
  const db=dataStore({'profiles/seller':{displayName:'Loja Azul',photo:'https://i.ibb.co/avatar.png',email:'privado@example.test'},
    'identityVerifications/seller':{status:'in_review',reason:'parecer privado'}});
  const write=db.commit;
  db.commit=async changes=>{
    if(changes.some(({doc})=>doc.path.startsWith('accountCode')&&db.entries.has(doc.path))){
      throw Object.assign(Error('conflict'),{conflict:true});
    }
    await write(changes);
  };
  const [first,second,another]=await Promise.all([
    getOrCreateAccountCode(db,seller.uid),getOrCreateAccountCode(db,seller.uid),getOrCreateAccountCode(db,support.uid)
  ]);
  assert.match(first.code,accountCodePattern);
  assert.deepEqual(first,second);
  assert.notEqual(first.code,another.code);
  assert.equal([...db.entries.keys()].filter(key=>key.startsWith('accountCodeClaims/')).length,2);
  const grant={uid:first.code.toLowerCase(),roles:['support']};
  await assert.rejects(staff(db,seller,'roles/lookup',{uid:grant.uid}),{status:403});
  assert.deepEqual(await staff(db,owner,'roles/lookup',{uid:grant.uid}),
    {profileUid:seller.uid,accountCode:first.code,photo:'https://i.ibb.co/avatar.png',
      name:'Loja Azul',identityStatus:'in_review',ownerAccount:false,roles:[]});
  await assert.rejects(staff(db,owner,'roles/lookup',{uid:'unknown'}),{status:404});
  await assert.rejects(staff(db,seller,'roles',grant),{status:403});
  await assert.rejects(staff(db,owner,'roles',{...grant,uid:'ZS-ABC'}),{status:400});
  await assert.rejects(staff(db,owner,'roles',{...grant,uid:'ZS-00000000'}),{status:404});
  await assert.rejects(staff(db,owner,'roles',grant),{status:409});
  await assert.rejects(staff(db,owner,'roles',{...grant,uid:seller.uid}),{status:409});
  db.entries.set('identityVerifications/seller',{status:'approved'});
  assert.equal((await staff(db,owner,'roles/lookup',{uid:seller.uid})).identityStatus,'approved');
  await staff(db,owner,'roles',grant);
  assert.equal((await staff(db,seller,'me')).support,true);
  assert.deepEqual((await staff(db,owner,'roles')).members,[{uid:seller.uid,roles:['support'],accountCode:first.code}]);
  const ownerCode=(await getOrCreateAccountCode(db,owner.uid)).code;
  await assert.rejects(staff(db,owner,'roles',{...grant,uid:ownerCode}),{status:400});
  db.entries.delete('identityVerifications/seller');
  await staff(db,owner,'roles',{...grant,roles:[]});
  assert.equal((await staff(db,seller,'me')).support,false);
});

test('chat reviewers can only review open, notified purchase reports and leave private notes',async()=>{
  const moderator={uid:'chat-moderator',emailVerified:true};
  const ticket={status:'aberto',orderId:'order',buyerUid:'buyer',sellerUid:'seller',userId:'buyer',chatReviewNotice:1};
  const image='data:image/jpeg;base64,'+photo;
  const message={senderUid:'buyer',text:'Preciso de ajuda.',image,createdAtMs:200,privateField:'hidden'};
  const db=dataStore({
    'identityVerifications/chat-moderator':{status:'approved'},
    'supportTickets/open':ticket,
    'supportTickets/old':{...ticket,chatReviewNotice:undefined},
    'supportTickets/closed':{...ticket,status:'resolvido'},
    'supportTickets/own':{...ticket,sellerUid:moderator.uid},
    'supportTickets/general':{status:'aberto',userId:'buyer'},
    'orders/order':{supportOpenId:'open',buyerUid:'buyer',sellerUid:'seller',
      messages:[{senderUid:'seller',text:'Mensagem anterior',createdAtMs:100}]}
  });
  db.orderChatMessages=async()=>({messages:[message],next:''});
  const grant={uid:moderator.uid,roles:['chatReview']};
  await assert.rejects(staff(db,moderator,'roles',grant),{status:403});
  await assert.rejects(staff(db,moderator,'chat-thread?ticketId=open'),{status:403});
  await staff(db,owner,'roles',grant);
  assert.equal((await staff(db,moderator,'me')).chatReview,true);
  assert.deepEqual((await staff(db,moderator,'chat-reports')).reports.map(row=>row.id),['open']);
  for(const id of ['old','closed','own','general','missing']){
    await assert.rejects(staff(db,moderator,'chat-thread?ticketId='+id),{status:404});
  }
  await assert.rejects(staff(db,moderator,'support'),{status:403});
  const report=await staff(db,moderator,'chat-thread?ticketId=open');
  assert.deepEqual(report,{next:'legacy:0',messages:[{author:'Comprador',text:message.text,image,createdAtMs:200}],note:'',canDecide:true,canParticipate:false});
  assert.equal((await staff(db,moderator,'chat-thread?ticketId=open&before=legacy%3A0')).messages[0].author,'Vendedor');
  await staff(db,moderator,'chat-reports',{ticketId:'open',note:'Conversa revisada.'});
  assert.equal(db.entries.get('chatReportReviews/open').note,'Conversa revisada.');
  assert.equal(db.entries.get('supportTickets/open').note,undefined);
  assert.equal(db.entries.get('supportTickets/open').status,'aberto');
  await staff(db,owner,'roles',{...grant,roles:[]});
  await assert.rejects(staff(db,moderator,'chat-thread?ticketId=open'),{status:403});
});

test('owner assigns and revokes isolated roles with a record of each change',async () => {
  const db=dataStore({'supportTickets/ticket':{status:'aberto',reason:'Preciso de ajuda.',payerCpf:'private'},
    'identityVerifications/supporter':{status:'approved'}});
  const grant={uid:support.uid,roles:['support']};
  await assert.rejects(staff(db,support,'roles',grant),{status:403});
  await staff(db,owner,'roles',grant);
  const {tickets}=await staff(db,support,'support');
  assert.deepEqual(tickets,[{id:'ticket',orderId:'',status:'aberto',reason:'Preciso de ajuda.',createdAtMs:0,forwarded:false,note:''}]);
  await assert.rejects(staff(db,support,'moderation'),{status:403});
  await assert.rejects(staff(db,{...support,emailVerified:false},'support'),{status:403});
  await assert.rejects(identity(db,support,'queue'),{status:403});
  await staff(db,owner,'roles',{uid:support.uid,roles:[]});
  await assert.rejects(staff(db,support,'support'),{status:403});
  assert.equal([...db.entries.keys()].filter(path=>path.startsWith('staffAudit/')).length,2);
});

test('support distributes separate queues and records who forwarded a case for the owner',async()=>{
  const first={uid:'helper-a',name:'Aline',emailVerified:true};
  const second={uid:'helper-b',name:'Bruno',emailVerified:true};
  const db=dataStore({
    'profiles/helper-a':{accountCode:'ZS-ALINE'},
    'staffAccess/helper-a':{roles:['support']},
    'staffAccess/helper-b':{roles:['support']},
    'supportTickets/first':{status:'aberto',userId:'buyer',createdAtMs:1},
    'supportTickets/second':{status:'aberto',userId:'buyer',createdAtMs:2}
  });
  assert.deepEqual((await staff(db,first,'support')).tickets.map(row=>row.id),['first']);
  assert.deepEqual((await staff(db,second,'support')).tickets.map(row=>row.id),['second']);
  assert.deepEqual((await staff(db,owner,'support')).tickets,[]);
  const note='Confirme os dados deste pedido.';
  await assert.rejects(staff(db,second,'support/forward',{id:'first',note}),{status:403});
  await staff(db,first,'support/forward',{id:'first',note});
  await assert.rejects(staff(db,first,'support/forward',{id:'first',note}),{status:403});
  assert.deepEqual((await staff(db,first,'support')).tickets,[]);
  assert.equal((await staff(db,owner,'support')).tickets[0].note,note);
  await assert.rejects(staff(db,first,'decisions'),{status:403});
  const {decisions}=await staff(db,owner,'decisions');
  assert.equal(decisions.length,1);
  assert.deepEqual({area:decisions[0].area,caseId:decisions[0].caseId,decision:decisions[0].decision,
    actor:decisions[0].actor,actorCode:decisions[0].actorCode,note:decisions[0].note},
    {area:'support',caseId:'first',decision:'forwarded',actor:'Aline',actorCode:'ZS-ALINE',note:undefined});
});

test('Joining and sending require an open, paid mediation and preserve the financial hold on closure',async()=>{
  const reviewer={uid:'reviewer',emailVerified:true,name:'Ana'};
  const ticket={status:'aberto',orderId:'order',buyerUid:'buyer',sellerUid:'seller',userId:'buyer',chatReviewNotice:1};
  const db=dataStore({
    'staffAccess/reviewer':{roles:['chatReview']},
    'orders/order':{supportOpenId:'report',buyerUid:'buyer',sellerUid:'seller',paymentVerified:true,status:'pago'},
    'supportTickets/report':ticket,
    'financialWallets/seller':{supportHoldTickets:['report']}
  });
  const action=(action,details={})=>staff(db,reviewer,'chat-thread',{ticketId:'report',action,...details});
  await staff(db,reviewer,'chat-reports');
  const send={requestId:'moderator-message-1',text:'Posso ajudar com a entrega?'};
  await assert.rejects(action('send',send),{status:409});
  await action('join');
  await action('join');
  await action('send',send);
  await action('send',send);
  await action('finish');
  const events=[...db.entries].filter(([path])=>path.startsWith('orders/order/messages/')).map(([,row])=>row);
  assert.deepEqual(events.map(row=>row.kind),['system','moderator','system']);
  assert.match(events[0].text,/Ana entrou/);
  assert.equal(events[1].senderName,'Ana');
  assert.equal(db.entries.get('supportTickets/report').status,'encerrado');
  assert.deepEqual(db.entries.get('financialWallets/seller').supportHoldTickets,['report']);
  await assert.rejects(action('send',send),{status:404});
});

test('only a linked pending advertisement can be decided by a moderator',async () => {
  const moderator={uid:'mod',name:'Moderadora Azul',emailVerified:true};
  const db=dataStore({
    'staffAccess/mod':{roles:['moderation']},
    'profiles/mod':{displayName:'Moderadora Azul'},
    'ads/ad':{status:'pendente',sellerUid:seller.uid,moderationRevision:'rev',moderationReviewId:'review',category:'Jogos',subcategory:'Free Fire',productType:'Conta',title:'Conta Free Fire',desc:'Produto digital enviado através da plataforma.',model:'dinamico',items:[{stock:1}]},
    'imageReviews/review':{decision:'review',adId:'ad',sellerUid:seller.uid,revision:'rev'}
  });
  const input={id:'ad',revision:'rev',reviewId:'review',decision:'approved',reason:''};
  await staff(db,moderator,'moderation/queue',{});
  await assert.rejects(staff(db,moderator,'moderation',{...input,revision:'old'}),{status:409});
  await staff(db,moderator,'moderation',input);
  assert.equal(db.entries.get('ads/ad').status,'ativo');
  assert.deepEqual((await staff(db,moderator,'moderation')).ads,[]);
  assert.equal(db.entries.get('imageReviews/review').reviewedBy,moderator.uid);
  const {decisions}=await staff(db,owner,'decisions');
  assert.equal(decisions[0].actor,moderator.name);
  assert.equal(decisions[0].decision,'approved');
  await assert.rejects(staff(db,moderator,'decisions/ad?id=ad'),{status:403});
  assert.deepEqual((await staff(db,owner,'decisions/ad?id=ad')).decision,{decision:'approved',actor:moderator.name,
    actorCode:moderator.uid,createdAtMs:db.entries.get('ads/ad').moderationCheckedAtMs});
  await assert.rejects(staff(db,moderator,'moderation',input),{status:409});
});

test('the queue distributes reviews, hides other queues and reassigns revoked roles',async()=>{
  const first={uid:'mod-a',emailVerified:true},second={uid:'mod-b',emailVerified:true};
  const listing={status:'pendente',sellerUid:seller.uid,moderationRevision:'rev',title:'Conta Roblox',sellerName:'Loja Azul',category:'Jogos',subcategory:'Roblox',price:20};
  const db=dataStore({
    'staffAccess/mod-a':{roles:['moderation','support']},'staffAccess/mod-b':{roles:['moderation']},
    'ads/first':{...listing,createdAtMs:1},'ads/second':{...listing,createdAtMs:2},
    'ads/own':{...listing,createdAtMs:3,sellerUid:first.uid}
  });
  assert.deepEqual((await staff(db,first,'moderation/queue',{})).ads.map(ad=>ad.id),['first']);
  assert.deepEqual((await staff(db,second,'moderation')).ads.map(ad=>ad.id),['second','own']);
  assert.equal((await staff(db,owner,'moderation')).ads.length,3);
  assert.deepEqual((await staff(db,owner,'moderation/queue',{})).ads,[]);
  await assert.rejects(staff(db,first,'moderation/detail?id=second'),{status:403});
  const {ad}=await staff(db,second,'moderation/detail?id=second');
  assert.equal(ad.details.sellerName,'Loja Azul');
  assert.equal(ad.details.price,20);
  const presence={id:'second',revision:'rev',reviewId:''};
  await assert.rejects(staff(db,first,'moderation/start',presence),{status:403});
  await assert.rejects(staff(db,second,'moderation/start',{...presence,revision:'stale'}),{status:409});
  assert.deepEqual(await staff(db,second,'moderation/start',presence),{started:true});
  assert.ok(db.entries.get('ads/second').moderationManualProgress.untilMs>Date.now());
  db.entries.set('staffAccess/mod-b',{roles:[]});
  assert.deepEqual((await staff(db,first,'moderation/queue',{})).ads.map(ad=>ad.id),['first','second']);
  assert.deepEqual((await staff(db,owner,'moderation')).ads.filter(ad=>ad.canDecide).map(ad=>ad.id),['own']);
});

test('identity reviewers can decide only notified sellers’ submissions while their role is active',async () => {
  const reviewer={uid:'reviewer',emailVerified:true};
  const olderSeller={uid:'olderSeller',emailVerified:true};
  const db=dataStore({'identityVerifications/reviewer':{status:'approved'}});
  const grant={uid:reviewer.uid,roles:['identity']};
  const input=currentPhotos;
  assert.equal((await identity(db,owner,'status')).canSubmit,false);
  assert.equal((await identity(db,seller,'status')).canSubmit,true);
  await assert.rejects(staff(db,reviewer,'roles',grant),{status:403});
  await staff(db,owner,'roles',grant);
  assert.deepEqual(await staff(db,reviewer,'me'),{owner:false,support:false,moderation:false,identity:true,chatReview:false});
  await assert.rejects(staff(db,reviewer,'support'),{status:403});
  await assert.rejects(staff(db,reviewer,'moderation'),{status:403});
  await assert.rejects(identity(db,{...reviewer,emailVerified:false},'queue'),{status:403});

  const sellerAccount=await draft(db,seller);
  await draft(db,olderSeller,'12345678909');
  await identity(db,seller,'submit',input);
  await assert.rejects(identity(db,reviewer,'submit',input),{status:409});
  await identity(db,olderSeller,'submit',input);
  const older=db.entries.get('identityManual/'+olderSeller.uid);
  delete older.documentBack;
  older.noticeVersion=1;
  const requestFor=uid=>({uid,requestId:db.entries.get('identityManual/'+uid).requestId});
  assert.deepEqual((await identity(db,reviewer,'queue')).reviews.map(row=>row.uid),[seller.uid]);
  await assert.rejects(identity(db,reviewer,'photos',{uid:reviewer.uid,requestId:crypto.randomUUID()}),{status:400});
  await assert.rejects(identity(db,reviewer,'photos',requestFor(olderSeller.uid)),{status:403});
  assert.deepEqual(await identity(db,owner,'photos',requestFor(olderSeller.uid)),{document:photo,selfie:photo});

  const submission=requestFor(seller.uid);
  assert.deepEqual(await identity(db,reviewer,'photos',submission),{...currentPhotos,account:sellerAccount});
  await staff(db,owner,'roles',{uid:reviewer.uid,roles:[]});
  await assert.rejects(identity(db,reviewer,'decision',{...submission,decision:'approved'}),{status:403});
  await assert.rejects(identity(db,reviewer,'photos',submission),{status:403});
  await staff(db,owner,'roles',grant);
  await identity(db,reviewer,'decision',{...submission,decision:'approved'});
  assert.equal(db.entries.get('identityManual/seller').document,'');
  assert.ok([...db.entries.values()].some(row=>row.action==='approved'&&row.actorUid===reviewer.uid));
});

test('manual review is disabled by default, encrypts uploads and deletes photos after a decision',async () => {
  const db=dataStore();
  const input=currentPhotos;
  await assert.rejects(identity(db,seller,'submit',input,{}),{status:503});
  await assert.rejects(identity(db,{...seller,emailVerified:false},'submit',input),{status:403});
  await assert.rejects(identity(db,seller,'submit',input),/Salve os dados pessoais/);
  const sellerAccount=await draft(db,seller);
  await assert.rejects(identity(db,seller,'submit',{...input,document:'not an image'}),{status:400});
  await assert.rejects(identity(db,seller,'submit',{document:photo,selfie:photo,noticeVersion:4}),/frente e o verso/);
  await assert.rejects(identity(db,seller,'submit',{document:photo,selfie:photo,noticeVersion:2}),{status:400});
  await identity(db,seller,'submit',input);
  await assert.rejects(identity(db,seller,'submit',input),{status:409});
  const stored=db.entries.get('identityManual/seller');
  const item={uid:seller.uid,requestId:stored.requestId};
  assert.notEqual(stored.document,photo);
  assert.notEqual(stored.documentBack,photo);
  assert.notEqual(stored.selfie,stored.document);
  assert.deepEqual((await identity(db,owner,'queue')).reviews.map(row=>row.uid),[seller.uid]);
  await assert.rejects(identity(db,seller,'photos',item),{status:403});
  await assert.rejects(identity(db,support,'decision',{...item,decision:'approved'}),{status:403});
  await assert.rejects(identity(db,owner,'decision',{...item,decision:'approved'}),{status:409});
  assert.deepEqual(await identity(db,owner,'photos',item),{...currentPhotos,account:sellerAccount});
  await assert.rejects(accountData(db,env,seller,'address',privateAddress),{status:409});
  await identity(db,owner,'decision',{...item,decision:'approved'});
  assert.equal((await identity(db,seller,'status')).status,'approved');
  await assert.rejects(identity(db,seller,'submit',input),{status:409});
  await assert.rejects(accountData(db,env,seller,'personal',sellerAccount.personal),{status:409});
  assert.equal(db.entries.get('identityManual/seller').document,'');
  assert.equal(db.entries.get('identityManual/seller').selfie,'');
  assert.equal(db.entries.get('identityManual/seller').documentBack,'');
  await assert.rejects(identity(db,owner,'photos',item),{status:409});
  assert.deepEqual([...db.entries].filter(([path])=>path.startsWith('identityAudit/')).map(([,row])=>row.action),['viewed','approved']);
});

test('expired photos cannot be viewed and are cleared without approving the seller',async () => {
  const db=dataStore();
  await draft(db,seller);
  await identity(db,seller,'submit',currentPhotos);
  const stored=db.entries.get('identityManual/seller');
  stored.expiresAtMs=Date.now()-1;
  await assert.rejects(identity(db,owner,'photos',{uid:seller.uid,requestId:stored.requestId}),{status:409});
  await purgeManualIdentity(db);
  assert.equal((await identity(db,seller,'status')).status,'expired');
  assert.equal(db.entries.get('identityManual/seller').selfie,'');
  assert.equal(db.entries.get('identityManual/seller').documentBack,'');
});

test('uploads pause when cleanup stops and resume after a successful sweep',async () => {
  const db=dataStore({'identityOps/cleanup':{lastSuccessAtMs:Date.now()-91*60000}});
  const input=currentPhotos;
  assert.equal((await identity(db,seller,'status')).available,false);
  await assert.rejects(identity(db,seller,'submit',input),{status:503});
  await purgeManualIdentity(db);
  assert.equal((await identity(db,seller,'status')).available,true);
});
