// JavaScript / tests/painel-settings.test.cjs / Node.js / dados e segurança da conta no painel.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
async function settings(options={}){
 const nodes=new Map(),authListeners=[],writes=[],passwords=[],sent=[],tokens=[];
 const user={uid:'alice',email:'alice@example.test',displayName:'Alice',emailVerified:!!options.verified,phoneNumber:options.phone,providerData:[{providerId:options.google?'google.com':'password'}],metadata:{creationTime:'2026-10-01T00:00:00Z'},async sendEmailVerification(){sent.push(true)},async reload(){this.emailVerified=true},async getIdToken(force){tokens.push(force)},async updatePassword(value){if(options.recentLogin)throw {code:'auth/requires-recent-login'};passwords.push(value)}};
 function element(id){if(!nodes.has(id))nodes.set(id,{value:'',textContent:'',hidden:false,disabled:false,handlers:{},classList:{toggle(){}},setAttribute(){},reset(){},focus(){},select(){this.selected=true},addEventListener(event,fn){this.handlers[event]=fn}});return nodes.get(id)}
 const local=[],copied=[];
 const box={window:{},location:{hash:'#verificacoes'},document:{getElementById:element},firebase:{auth:()=>({currentUser:user,onAuthStateChanged:fn=>{authListeners.push(fn);fn(user)}}),firestore:()=>({collection:()=>({doc:()=>({get:async()=>({exists:!!options.identity,data:()=>({status:options.identity})})})})})},fsGetProfile:async()=>{if(options.readError)throw Error('offline');return {bio:'Bio salva',photo:'preserved'}},fsSaveProfile:async data=>writes.push(data),updateDisplayName:async name=>{user.displayName=name},localStorage:{setItem:(key,value)=>local.push([key,value])},Date,console};
 box.navigator={clipboard:{async writeText(text){if(options.clipboardBlocked)throw Error('blocked');copied.push(text)}}};
 box.bloxzuhMarketApi=async(route,input)=>{
  if(route==='/market/account-code')return options.codeApi ? options.codeApi() : {code:'ZS-8F2KM7QX'};
  return options.identityApi?.(route,input);
 };
 if(options.identityApi){
  box.createImageBitmap=async file=>({width:900,height:600,close(){}});
  box.document.createElement=()=>({getContext:()=>({drawImage(){}}),toDataURL:()=> 'data:image/jpeg;base64,AAA='});
 }
 let identityListener;
 if(options.identityApi)box.firebase.firestore=()=>({collection:()=>({doc:()=>({
  onSnapshot(metadata,listener){identityListener=listener;return ()=>{identityListener=undefined;};}
 })})});
 vm.runInNewContext(fs.readFileSync('js/painel-settings.js','utf8'),box);await new Promise(resolve=>setImmediate(resolve));
 return {user,nodes,writes,passwords,sent,tokens,local,copied,element,async openData(){box.window.BloxzuhSellerSettings.open('dados');await new Promise(resolve=>setImmediate(resolve));},identityUpdate(status){identityListener?.({metadata:{fromCache:false},data:()=>({status})});},async trigger(id,event='click'){await element(id).handlers[event].call(element(id),{preventDefault(){}})}};
}
test('The user can copy their own account ID even if profile loading failed',async()=>{
 const settingsPage=await settings({readError:true});
 await settingsPage.openData();
 assert.equal(settingsPage.element('sellerAccountCode').value,'ZS-8F2KM7QX');
 await settingsPage.trigger('sellerCopyCode');
 assert.deepEqual(settingsPage.copied,['ZS-8F2KM7QX']);
 const blocked=await settings({clipboardBlocked:true});
 await blocked.openData();
 await blocked.trigger('sellerCopyCode');
 assert.equal(blocked.element('sellerAccountCode').selected,true);
});
test('A temporary code error can be retried without displaying the internal UID',async()=>{
 let calls=0;
 const page=await settings({codeApi:async()=>{if(++calls===1)throw Error('offline');return {code:'ZS-8F2KM7QX'};}});
 await page.openData();
 assert.equal(page.element('sellerAccountCode').value,'');
 assert.equal(page.element('sellerCopyCode').textContent,'Tentar novamente');
 await page.trigger('sellerCopyCode');
 assert.equal(page.element('sellerAccountCode').value,'ZS-8F2KM7QX');
});
test('Data updates save only name and biography, preserving existing photo and email',async()=>{
 const f=await settings();assert.equal(f.element('sellerDataSave').disabled,false);assert.equal(f.element('sellerDataBio').value,'Bio salva');
 f.element('sellerDataName').value='Nova Alice';f.element('sellerDataBio').value='Nova bio';await f.trigger('sellerDataForm','submit');
 assert.deepEqual(JSON.parse(JSON.stringify(f.writes)),[{displayName:'Nova Alice',bio:'Nova bio'}]);assert.equal(f.user.displayName,'Nova Alice');
});
test('Failed reads cannot overwrite cloud data with blank fields',async()=>{
 const f=await settings({readError:true});assert.equal(f.element('sellerDataSave').disabled,true);await f.trigger('sellerDataForm','submit');assert.equal(f.writes.length,0);
});
test('Verification is based on Auth state and email is sent only after the button action',async()=>{
 const f=await settings();assert.equal(f.sent.length,0);assert.equal(f.element('sellerEmailStatus').textContent,'Pendente');
 await f.trigger('sellerSendVerification');assert.equal(f.sent.length,1);await f.trigger('sellerRefreshVerification');assert.equal(f.element('sellerEmailStatus').textContent,'Confirmado');assert.equal(f.element('sellerSendVerification').hidden,true);
 assert.deepEqual(f.tokens,[true]);
});
test('Cellphone and identity statuses reflect only the records returned by Firebase',async()=>{
 const pending=await settings();assert.equal(pending.element('sellerPhoneStatus').textContent,'Indisponível');assert.equal(pending.element('sellerIdentityStatus').textContent,'Indisponível');
 const approved=await settings({phone:'+5511999999999',identity:'approved'});assert.equal(approved.element('sellerPhoneStatus').textContent,'Confirmado');assert.equal(approved.element('sellerIdentityStatus').textContent,'Aprovada');
 assert.equal(approved.element('sellerIdentityStart').hidden,true);
 assert.equal(approved.element('sellerIdentityForm').hidden,true);
});
test('Submitting the three identity photos shows progress and closes the form for review',async()=>{
 let finishUpload,body,status='not_started';
 const upload=new Promise(resolve=>{finishUpload=resolve;});
 const f=await settings({verified:true,identityApi:async(route,input)=>{
  if(route.endsWith('/status'))return {available:true,mode:'manual',noticeVersion:4,accountDataReady:true,status};
  body=input;
  return upload;
 }});
 await f.trigger('sellerIdentityStart');
 for(const id of ['sellerIdentityDocument','sellerIdentityDocumentBack','sellerIdentitySelfie'])f.element(id).files=[{size:100}];
 f.element('sellerIdentityNotice').checked=true;
 const sending=f.trigger('sellerIdentityForm','submit');
 assert.equal(f.element('sellerIdentitySubmit').textContent,'Enviando…');
 assert.equal(f.element('sellerIdentityDocumentBack').disabled,true);
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(JSON.parse(JSON.stringify(body)),{document:'AAA=',documentBack:'AAA=',selfie:'AAA=',noticeVersion:4});
 finishUpload({available:true,mode:'manual',status:'in_review'});
 await sending;
 assert.equal(f.element('sellerIdentityStatus').textContent,'Em análise');
 assert.equal(f.element('sellerIdentityForm').hidden,true);
 assert.equal(f.element('sellerIdentityStart').hidden,true);
 status='approved';
 f.identityUpdate('approved');
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(f.element('sellerIdentityStatus').textContent,'Aprovada');
 assert.equal(f.element('sellerIdentityForm').hidden,true);
 assert.equal(f.element('sellerIdentityStart').hidden,true);
});
test('The document form points to Meus dados until the personal and address drafts are complete',async()=>{
 const f=await settings({verified:true,identityApi:async()=>({
  available:true,mode:'manual',noticeVersion:4,status:'not_started',accountDataReady:false
 })});
 assert.equal(f.element('sellerIdentityStart').hidden,true);
 assert.equal(f.element('sellerIdentityDataLink').hidden,false);
});
test('Google-only accounts never receive an email/password change form',async()=>{
 const f=await settings({google:true});assert.equal(f.element('sellerPasswordCard').hidden,true);assert.equal(f.element('sellerGoogleSecurity').hidden,false);await f.trigger('sellerPasswordForm','submit');assert.equal(f.passwords.length,0);
});
test('Password mismatch does not call Firebase; recent-login errors clear both password fields',async()=>{
 const f=await settings({recentLogin:true});f.element('sellerNewPassword').value='test-password';f.element('sellerConfirmPassword').value='different';await f.trigger('sellerPasswordForm','submit');assert.equal(f.passwords.length,0);
 f.element('sellerConfirmPassword').value='test-password';await f.trigger('sellerPasswordForm','submit');assert.equal(f.element('sellerNewPassword').value,'');assert.equal(f.element('sellerConfirmPassword').value,'');assert.match(f.element('sellerPasswordMessage').textContent,/entre novamente/);assert.equal(f.local.length,0);
});
