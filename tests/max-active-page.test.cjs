// JavaScript / max-active-page.test.cjs / Node.js / checkout oculto durante qualquer acesso MAX ativo.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../js/max-page.js'),'utf8');
const html=fs.readFileSync(path.join(__dirname,'../plano-max.html'),'utf8');
function page() {
  const nodes=new Map(),links=[{},{}];
  function el(id) {if(!nodes.has(id)) nodes.set(id,{hidden:true,textContent:'',value:'',removeAttribute(){}});return nodes.get(id);}
  const context=vm.createContext({el,document:{querySelectorAll:()=>links},memberActive:false,salesEnabled:true,uid:'alice',polling:null,cover:'',theme:{},
    firebase:{auth:()=>({currentUser:{displayName:'Alice'}})},BloxzuhStoreTheme:require('../js/store-theme.js'),
    date:()=> '27/11/2026, 04:14',scheduleMembershipRefresh(){},showBackgrounds(){},scheduleFields(){},clearInterval(){},encodeURIComponent});
  vm.runInContext(source.slice(source.indexOf('  function setMemberAction('),source.indexOf('  async function reloadAccount(')),context);
  return {context,el,links};
}
test('The initial HTML waits for account status before offering a trial or showing the guest panel',()=>{
  const actions=[...html.matchAll(/<a[^>]*data-max-member-action>([^<]+)<\/a>/g)].map(match=>match[1]);
  assert.deepEqual(actions,['Minha assinatura MAX','Minha assinatura MAX']);
  assert.match(html,/<div id="maxGuest"[^>]* hidden>/);
  assert.match(html,/<div id="maxTrial"[^>]* hidden>/);
});
test('Only an inactive account confirmed as eligible sees the trial action',()=>{
  const p=page();
  p.context.renderMember({member:{active:false},trialEligible:true});
  assert.equal(p.el('maxTrial').hidden,false);
  assert.ok(p.links.every(link=>link.textContent==='Experimentar 10 dias grátis'));
  p.context.renderMember({member:{active:false},trialEligible:false});
  assert.equal(p.el('maxTrial').hidden,true);
  assert.ok(p.links.every(link=>link.textContent==='Assinar o MAX'));
});
test('Paid and trial members see MAX ativo, expiry and settings with checkout and QR hidden',()=>{
  for(const testAccess of [false,true]) {
    const p=page(); p.context.renderMember({member:{active:true,testAccess,expiresAt:Date.now()+86400000},trialEligible:true});
    assert.match(p.el('maxState').textContent,/MAX ativo/);assert.match(p.el('maxState').textContent,/27\/11\/2026/);
    assert.equal(p.el('maxCheckout').hidden,true);assert.equal(p.el('maxGenerate').disabled,true);
    assert.equal(p.el('maxPayment').hidden,true);assert.equal(p.el('maxTrial').hidden,true);assert.equal(p.el('maxSettings').hidden,false);
    assert.ok(p.links.every(l=>l.textContent==='MAX ativo · Gerenciar'));
  }
});
test('Server-confirmed expiry shows purchase again and preserves the closed-sales restriction',()=>{
  const p=page();p.context.renderMember({member:{active:true,expiresAt:Date.now()+1000}});
  p.context.renderMember({member:{active:false,expiresAt:Date.now()-1000},trialEligible:false});
  assert.equal(p.el('maxCheckout').hidden,false);assert.equal(p.el('maxGenerate').disabled,false);assert.equal(p.el('maxSettings').hidden,true);
  p.context.salesEnabled=false;p.context.renderMember({member:{active:false}});
  assert.equal(p.el('maxCheckout').hidden,true);assert.equal(p.el('maxGenerate').disabled,true);
});
test('Resume checks the stored payment and reopens its QR code',async()=>{
  const p=page(),calls=[];
  Object.assign(p.context,{revision:1,paymentId:'ORD12345678',paymentStatus:()=> 'aguardando pagamento',setInterval:()=>1,
    message(){},api:async path=>{calls.push(path);return {paymentId:'ORD12345678',status:'pending',qrCode:'existing-code',qrBase64:'mock'};}});
  p.el('maxPayment').scrollIntoView=()=>{};
  vm.runInContext(source.slice(source.indexOf('  async function checkPayment('),source.indexOf("  el('maxCheckoutForm').addEventListener")),p.context);
  await p.context.checkPayment(true);
  assert.deepEqual(calls,['payment?id=ORD12345678&resume=1']);
  assert.equal(p.el('maxPayment').hidden,false);
  assert.equal(p.el('maxPixCode').value,'existing-code');
});
