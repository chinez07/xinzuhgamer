const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const read=p=>fs.readFileSync(p,'utf8');
const ReviewReputation=require('../js/review-reputation.js');
test('Team shortcut only appears after the server confirms a role for the current account',async()=>{
 const link={hidden:true},auth={currentUser:null,onAuthStateChanged(refresh){this.refresh=refresh;}},window={};
 let finish;
 const request=new Promise(resolve=>{finish=resolve;});
 const box={window,firebase:{auth:()=>auth},document:{querySelectorAll:()=>[link]},bloxzuhMarketApi:()=>request};
 vm.runInNewContext(read('js/staff-access-link.js'),box);
 await auth.refresh();
 assert.equal(link.hidden,true);
 auth.currentUser={uid:'previous'};
 const pending=auth.refresh();
 auth.currentUser={uid:'current'};
 finish({owner:true});
 await pending;
 assert.equal(link.hidden,true);
 box.bloxzuhMarketApi=async()=>({owner:false,support:false,moderation:false});
 await auth.refresh();
 assert.equal(link.hidden,true);
 box.bloxzuhMarketApi=async()=>({support:true});
 await auth.refresh();
 assert.equal(link.hidden,false);
 box.bloxzuhMarketApi=async()=>({identity:true});
 await auth.refresh();
 assert.equal(link.hidden,false);
 auth.currentUser=null;
 await auth.refresh();
 assert.equal(link.hidden,true);
});
function biography({profile={bio:'Cloud bio'},readError=false,writeError=false}={}) {
 const storage=new Map([['xinzuh-bio-alice','Stale local bio']]),writes=[];
 const source=read('js/firebase-auth.js'),box={auth:{currentUser:{uid:'alice'}},localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},fsGetProfile:async()=>{if(readError)throw Error('offline');return profile},fsSaveProfile:async data=>{if(writeError)throw Error('offline');writes.push(data)}};
 vm.runInNewContext(source.slice(source.indexOf('async function getBio()'),source.indexOf('async function deactivateAccountLocal')),box);
 return {box,storage,writes};
}
test('Biography loads from cloud on another device and clears stale local content for an empty cloud value',async()=>{
 const f=biography();assert.equal(await f.box.getBio(),'Cloud bio');assert.equal(f.storage.get('xinzuh-bio-alice'),'Cloud bio');
 const empty=biography({profile:{bio:''}});assert.equal(await empty.box.getBio(),'');
});
test('Biography cache changes only after cloud save succeeds and preserves unrelated profile fields',async()=>{
 const f=biography();await f.box.saveBio(' New bio ');assert.deepEqual(JSON.parse(JSON.stringify(f.writes)),[{bio:'New bio'}]);assert.equal(f.storage.get('xinzuh-bio-alice'),'New bio');
 const failed=biography({writeError:true});await assert.rejects(failed.box.saveBio('Not saved'),/offline/);assert.equal(failed.storage.get('xinzuh-bio-alice'),'Stale local bio');
});
test('Biography read failures are not silently treated as empty cloud data',async()=>{await assert.rejects(biography({readError:true}).box.getBio(),/offline/)});
test('Removing a gallery image keeps pending upload files aligned with the remaining images',()=>{
 const source=read('anunciar.html'),state={gallery:['old','newA','newB'],galleryFiles:[{index:1,file:'A'},{index:2,file:'B'}]},box={state,renderGallery(){}};
 vm.runInNewContext(source.slice(source.indexOf('    function removeGalleryImage('),source.indexOf('    function renderGallery(')),box);
 box.removeGalleryImage(0);assert.deepEqual(JSON.parse(JSON.stringify(state)),{gallery:['newA','newB'],galleryFiles:[{index:0,file:'A'},{index:1,file:'B'}]});
 box.removeGalleryImage(0);assert.deepEqual(JSON.parse(JSON.stringify(state)),{gallery:['newB'],galleryFiles:[{index:0,file:'B'}]});
});
test('Ad summary renders markup as text rather than executable HTML',()=>{
 const source=read('anunciar.html'),box={};vm.runInNewContext(source.slice(source.indexOf('    function escapeSummary('),source.indexOf('    function goStep(')),box);
 assert.equal(box.escapeSummary('<img src=x onerror="alert(1)">'), '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
});
test('Dashboard approval uses actual positive and negative reviews',()=>{
 const source=read('painel.html'),node={textContent:''},box={ReviewReputation,cacheReviews:[],document:{getElementById:()=>node}};
 vm.runInNewContext(source.slice(source.indexOf('    function renderAverageRating('),source.indexOf('    async function loadReviews(')),box);
 box.renderAverageRating();assert.equal(node.textContent,'—');box.cacheReviews=[{stars:5},{stars:4},{stars:2},{stars:3},{stars:9}];box.renderAverageRating();assert.equal(node.textContent,'67%');
});
test('Wallet countdown shows expired pending funds without making network requests',()=>{
 const source=read('painel.html'),now=Date.now();
 const timers=[{at:now+60000,confirmed:'false'},{at:now-1000,confirmed:'false'},{at:now-1000,confirmed:'true'}].map(({at,confirmed})=>({getAttribute:()=>at,dataset:{deliveryConfirmed:confirmed}}));
 const box={cacheWallet:{pendingItems:[]},document:{getElementById:()=>({querySelectorAll:()=>timers})},releaseCountdown:()=> '1m',syncSellerEverything:()=>assert.fail('O contador não consulta a carteira')};
 vm.runInNewContext(source.slice(source.indexOf('    function paintPendingCountdowns('),source.indexOf('    function renderPendingWallet(')),box);
 box.paintPendingCountdowns();
 assert.deepEqual(timers.map(timer=>timer.textContent),['Aguardando confirmação do comprador · Proteção termina em 1m','Aguardando confirmação do comprador','Aguardando atualização do saldo']);
 box.cacheWallet.securityHold=true;
 box.paintPendingCountdowns();
 assert.ok(timers.every(timer=>timer.textContent==='Saque em análise'));
});
test('Wallet reads share a request and a failed read can recover on the next refresh',async()=>{
 const source=read('painel.html');
 let rejectLoad,reads=0;
 const request=new Promise((_,reject)=>{rejectLoad=reject;});
 const wallet={saldo:123,pendingItems:[]};
 const box={walletLoad:null,walletUnavailable:false,cacheWallet:{},fsGetWallet:()=>++reads===1?request:Promise.resolve(wallet)};
 vm.runInNewContext(source.slice(source.indexOf('    function refreshWallet('),source.indexOf('    function showPanel(')),box);
 const pending=box.refreshWallet();assert.equal(box.refreshWallet(),pending);
 rejectLoad(Error('offline'));
 await pending;
 assert.equal(box.walletUnavailable,true);
 await box.refreshWallet();
 assert.equal(box.walletUnavailable,false);
 assert.equal(box.cacheWallet,wallet);
 assert.equal(reads,2);
});
test('Public profile preserves neutral reviews and calculates approval from binary votes',()=>{
 const source=read('perfil.html'),box={ReviewReputation};vm.runInNewContext(source.slice(source.indexOf('      function statsOf('),source.indexOf('      // padrão: recebido como vendedor')),box);
 assert.equal(box.statsOf([]).pct,null);
 const stats=box.statsOf([{stars:4},{stars:3},{stars:1}]);
 assert.equal(stats.pct,50);assert.equal(stats.neu,1);
});
test('Order review submits only the two supported choices through the existing API',async()=>{
 const source=read('js/order-chat.js');
 const form={}, result={}, requests=[];
 const handler=source.split(/\r?\n/).find(line=>line.includes("$('reviewForm').onsubmit"));
 const box={
   $:id=>({reviewForm:form,reviewResult:result,reviewComment:{value:'Feedback'}}[id]),
   FormData:class { constructor(form){this.form=form} get(name){return this.form[name]} },
   state:{id:'order-1'},
   api:async (path,payload)=>requests.push([path,payload]),
   toast:message=>{throw Error(message)}
 };
 vm.runInNewContext(handler,box);
 const event={preventDefault(){},submitter:{},currentTarget:{}};
 await form.onsubmit(event);
 assert.equal(requests.length,0);
 for(const reviewVote of ['positive','negative']){
   event.currentTarget.reviewVote=reviewVote;
   await form.onsubmit(event);
 }
 assert.deepEqual(requests.map(([path,payload])=>[path,payload.stars]),[
   ['/market/review',5],['/market/review',1]
 ]);
});
