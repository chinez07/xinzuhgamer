// JavaScript / firestore-rules.integration.mjs / Node.js + Firestore Emulator / nenhuma conexão com produção.
import {test,before,after,beforeEach} from 'node:test';
import fs from 'node:fs';
import {deepEqual} from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(new URL('../.local-preview/rules-tools/package.json',import.meta.url));
const {initializeTestEnvironment,assertSucceeds,assertFails}=require('@firebase/rules-unit-testing');
const {doc,setDoc,getDoc,updateDoc,collection,query,where,limit,getDocs,writeBatch}=require('firebase/firestore');
let env;
const admin='cQaqR7WBJVZGodL23p6Csi7vrEn2';
const ad={sellerUid:'seller',sellerName:'Vendedor',title:'Conta Roblox Blox Fruits',desc:'Conta com os itens descritos e entrega pelo chat.',category:'Jogos',subcategory:'Roblox',section:'Blox Fruits',gameName:'',experienceName:'',productType:'Conta',cover:'https://i.ibb.co/test/cover.jpg',gallery:[],imageFrame:{},stock:1,price:10,sales:0,sold:0,status:'ativo',moderationReviewId:'IRAPPROVED'};
const receipt={...Object.fromEntries(['sellerUid','title','desc','category','subcategory','section','gameName','experienceName','productType','cover','gallery','imageFrame'].map(k=>[k,ad[k]])),decision:'approved'};
before(async()=>{env=await initializeTestEnvironment({projectId:'demo-bloxzuh-moderation',firestore:{host:'127.0.0.1',port:8089,rules:fs.readFileSync(new URL('../firestore.rules',import.meta.url),'utf8')}});});
after(async()=>{await env?.cleanup();});
beforeEach(async()=>{await env.clearFirestore();await env.withSecurityRulesDisabled(async c=>{const db=c.firestore();await setDoc(doc(db,'ads/EXISTING'),ad);await setDoc(doc(db,'imageReviews/IRAPPROVED'),receipt);await setDoc(doc(db,'imageReviews/IRPENDING'),{...receipt,decision:'review'});});});
const db=(uid,claims={email_verified:true})=>env.authenticatedContext(uid,claims).firestore();
test('Team assignments, identity photos and access logs are server-only',async()=>{
  const paths=['identityManual/seller','identityAudit/log','staffAccess/seller','staffAudit/log'];
  await env.withSecurityRulesDisabled(async context=>{
    for(const path of paths)await setDoc(doc(context.firestore(),path),{test:true});
  });
  for(const uid of ['seller',admin]){
    for(const path of paths){
      await assertFails(getDoc(doc(db(uid),path)));
      await assertFails(updateDoc(doc(db(uid),path),{test:false}));
    }
  }
});
test('Sellers can save a pending ad before analysis but cannot create an active ad',async()=>{
  const pending={...ad,status:'pendente',moderationReviewId:'',moderationRevision:'REV_new_123456789',moderationReason:''};
  await assertSucceeds(setDoc(doc(db('seller'),'ads/NEW'),pending));
  await assertFails(setDoc(doc(db('seller',{email_verified:false}),'ads/UNVERIFIED'),pending));
  await assertFails(setDoc(doc(db('seller',{}),'ads/NO_EMAIL_CLAIM'),pending));
  await assertFails(setDoc(doc(db('seller'),'ads/ACTIVE'),ad));
  await assertFails(setDoc(doc(db('attacker'),'ads/STOLEN'),pending));
  await assertFails(updateDoc(doc(db('seller'),'ads/NEW'),{status:'ativo',moderationReviewId:'IRAPPROVED'}));
  await assertFails(updateDoc(doc(db('seller'),'ads/NEW'),{moderationReason:'Aprovado'}));
});
test('New ads require the seller identity when the private publishing policy is enabled',async()=>{
  const pending={...ad,status:'pendente',moderationReviewId:'',moderationRevision:'REV_policy_123456789',moderationReason:''};
  const policy='settings/security';
  const status='identityVerifications/seller';
  await assertSucceeds(getDoc(doc(db('seller'),policy)));
  await env.withSecurityRulesDisabled(async c=>{
    await setDoc(doc(c.firestore(),policy),{requireSellerIdentity:true,exemptOwner:false});
    await setDoc(doc(c.firestore(),status),{status:'in_review'});
  });
  await assertSucceeds(getDoc(doc(db('seller'),policy)));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(),policy)));
  await assertFails(updateDoc(doc(db(admin),policy),{requireSellerIdentity:false}));
  await assertFails(updateDoc(doc(db('seller'),status),{status:'approved'}));
  await assertFails(setDoc(doc(db('seller'),'ads/PENDING_IDENTITY'),pending));
  await assertFails(setDoc(doc(db(admin),'ads/OWNER_PENDING'),{...pending,sellerUid:admin}));
  await env.withSecurityRulesDisabled(async c=>{
    await setDoc(doc(c.firestore(),status),{status:'approved'});
    await setDoc(doc(c.firestore(),policy),{requireSellerIdentity:true,exemptOwner:true});
  });
  await assertSucceeds(setDoc(doc(db('seller'),'ads/APPROVED_IDENTITY'),pending));
  await assertFails(setDoc(doc(db('seller',{email_verified:false}),'ads/UNVERIFIED_EMAIL'),pending));
  await assertFails(setDoc(doc(db('seller'),'ads/EXTRA_FIELDS'),{...pending,approvedIdentity:true}));
  await assertFails(setDoc(doc(db('seller'),'ads/ALREADY_REVIEWED'),{...pending,moderationCheckedAtMs:100}));
  await assertSucceeds(setDoc(doc(db(admin),'ads/EXEMPT_OWNER'),{...pending,sellerUid:admin}));
});
test('Pending ads cannot become public or active through the seller client',async()=>{
  const pending={...ad,status:'pendente',moderationReviewId:'',moderationRevision:'REV_pending_123456',moderationReason:''};
  await assertSucceeds(setDoc(doc(db('seller'),'ads/PENDING'),pending));
  await assertFails(updateDoc(doc(db('seller'),'ads/PENDING'),{status:'ativo'}));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(),'ads/PENDING')));
  await assertSucceeds(getDoc(doc(db('seller'),'ads/PENDING')));
  await assertSucceeds(getDoc(doc(db(admin),'ads/PENDING')));
  await assertFails(setDoc(doc(db('seller'),'imageReviews/FAKE'),receipt));
  await assertFails(updateDoc(doc(db('seller'),'imageReviews/IRPENDING'),{decision:'approved'}));
});
test('An administrator can atomically approve a pending review and the ad',async()=>{
  await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),'ads/PENDING'),{...ad,status:'pendente',moderationReviewId:'IRPENDING'}));
  const database=db(admin),batch=writeBatch(database);
  batch.update(doc(database,'imageReviews/IRPENDING'),{decision:'approved',reviewedBy:admin,reviewedAtMs:Date.now(),reason:'Imagens conferidas'});
  batch.update(doc(database,'ads/PENDING'),{status:'ativo'});
  await assertSucceeds(batch.commit());
  await assertSucceeds(getDoc(doc(env.unauthenticatedContext().firestore(),'ads/PENDING')));
});
test('Public queries are limited to active ads and preserve seller storefront queries',async()=>{
  const publicDb=env.unauthenticatedContext().firestore();
  await assertSucceeds(getDocs(query(collection(publicDb,'ads'),where('sellerUid','==','seller'),where('status','==','ativo'))));
  await assertFails(getDocs(collection(publicDb,'ads')));
});
test('Dashboard and purchase queries return only the signed-in account’s orders and ads',async()=>{
  await env.withSecurityRulesDisabled(async context=>{
    const database=context.firestore();
    await setDoc(doc(database,'orders/SALE'),{sellerUid:'seller',buyerUid:'buyer',status:'pago'});
    await setDoc(doc(database,'orders/UNRELATED'),{sellerUid:'other',buyerUid:'other-buyer',status:'pago'});
    await setDoc(doc(database,'ads/PENDING'),{...ad,status:'pendente'});
  });
  const listedIds=async(uid,path,field,value)=>(
    await getDocs(query(collection(db(uid),path),where(field,'==',value),limit(80)))
  ).docs.map(document=>document.id).sort();
  deepEqual(await listedIds('seller','ads','sellerUid','seller'),['EXISTING','PENDING']);
  deepEqual(await listedIds('seller','orders','sellerUid','seller'),['SALE']);
  deepEqual(await listedIds('buyer','orders','buyerUid','buyer'),['SALE']);
  deepEqual(await listedIds('new-account','orders','sellerUid','new-account'),[]);
  await assertFails(listedIds('seller','orders','sellerUid','other'));
  await assertFails(listedIds('buyer','orders','buyerUid','other-buyer'));
  await assertFails(getDocs(collection(db('seller'),'orders')));
});
test('Legacy ads can be paused without forging an approval but cannot change media',async()=>{
  const legacy={...ad};delete legacy.moderationReviewId;
  await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),'ads/LEGACY'),legacy));
  await assertSucceeds(updateDoc(doc(db('seller'),'ads/LEGACY'),{status:'pausado'}));
  await assertFails(updateDoc(doc(db('seller'),'ads/LEGACY'),{status:'ativo'}));
  await assertFails(updateDoc(doc(db('seller'),'ads/LEGACY'),{cover:'https://i.ibb.co/new.jpg'}));
});
test('Financial invariants remain server-only after moderation changes',async()=>{
  await assertFails(updateDoc(doc(db('seller'),'ads/EXISTING'),{sales:100,sold:100}));
  await assertFails(setDoc(doc(db('seller'),'wallets/seller'),{saldo:1000}));
  await assertFails(setDoc(doc(db('buyer'),'orders/FAKE'),{buyerUid:'buyer',sellerUid:'seller',status:'pago'}));
});
test('Raw phone numbers are denied in public questions and masked text can be saved',async()=>{
  const question={adId:'EXISTING',sellerUid:'seller',userUid:'buyer',userId:'buyer',text:'Me chama no 1 1 9 9 9 9 9 1 2 3 4',reply:''};
  await assertFails(setDoc(doc(db('buyer'),'adQuestions/PHONE'),question));
  await assertSucceeds(setDoc(doc(db('buyer'),'adQuestions/MASKED'),{...question,text:'Me chama no * * * * * * * * * * *'}));
  await assertFails(updateDoc(doc(db('seller'),'adQuestions/MASKED'),{reply:'(11) 99999-1234',replyUid:'seller'}));
  await assertSucceeds(updateDoc(doc(db('seller'),'adQuestions/MASKED'),{reply:'Contato: ***********',replyUid:'seller'}));
});

test('Rejected ads can be corrected only by returning to a new pending revision',async()=>{
  await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),'ads/REJECTED'),{...ad,status:'reprovado',moderationRevision:'REV_old_123456',moderationReason:'Jogo incorreto'}));
  await assertFails(updateDoc(doc(db('seller'),'ads/REJECTED'),{status:'ativo'}));
  await assertSucceeds(updateDoc(doc(db('seller'),'ads/REJECTED'),{title:'Conta corrigida',status:'pendente',moderationReviewId:'',moderationReason:'',moderationRevision:'REV_new_123456'}));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(),'ads/REJECTED')));
});

test('Complete profiles are private, including an existing email',async()=>{
  await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),'profiles/seller'),{displayName:'Loja',email:'private@example.test'}));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(),'profiles/seller')));
  await assertFails(getDoc(doc(db('buyer'),'profiles/seller')));
  await assertSucceeds(getDoc(doc(db('seller'),'profiles/seller')));
});
test('Only paid order participants can read private message documents; client writes remain denied',async()=>{
  await env.withSecurityRulesDisabled(async c=>{const database=c.firestore();await setDoc(doc(database,'orders/PAID'),{buyerUid:'buyer',sellerUid:'seller',paymentVerified:true,status:'pago'});await setDoc(doc(database,'orders/PAID/messages/M1'),{senderUid:'buyer',text:'Privado'});});
  await assertSucceeds(getDoc(doc(db('buyer'),'orders/PAID/messages/M1')));
  await assertSucceeds(getDoc(doc(db('seller'),'orders/PAID/messages/M1')));
  await assertFails(getDoc(doc(db('intruder'),'orders/PAID/messages/M1')));
  await assertFails(setDoc(doc(db('buyer'),'orders/PAID/messages/FAKE'),{text:'Forjado'}));
});
test('Support tickets are not public and cannot be resolved directly by a participant',async()=>{
  await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),'supportTickets/TK1'),{userId:'buyer',buyerUid:'buyer',sellerUid:'seller',status:'aberto'}));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(),'supportTickets/TK1')));
  await assertSucceeds(getDoc(doc(db('buyer'),'supportTickets/TK1')));
  await assertFails(updateDoc(doc(db('seller'),'supportTickets/TK1'),{status:'resolvido'}));
});
