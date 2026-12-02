// JavaScript / tests/visibility.test.cjs / Node.js 18+ / Bloxzuh.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const dbSource = read('js/firestore-db.js');
const helpers = dbSource.slice(dbSource.indexOf('function bloxzuhVisRank('), dbSource.indexOf('function normalizeAd('));
const homeSource = read('index.html');
const homeLoader = homeSource.slice(homeSource.indexOf('async function loadFirestoreAdsHome()'), homeSource.indexOf('loadFirestoreAdsHome().then'));
const listingSource = read('anuncios.html');
const filters = listingSource.slice(listingSource.indexOf('    function applyFilters()'), listingSource.indexOf('    async function loadAds()'));

function ad(id, visibility, extra = {}) {
  return { id, visibility, title: 'conta teste', category: 'premium', price: 10, status: 'ativo', ...extra };
}
function context(ads, query = '', sort = 'rel') {
  const elements = Object.fromEntries(['premiumScroll', 'featuredScroll', 'dynamicCatTitle', 'adsList', 'adsMeta'].map(id => [id, { innerHTML: '', textContent: '' }]));
  for (const [id, value] of Object.entries({fSearch: query, fCat: '', fProduct:'', fExperience:'', fMin: '', fMax: '', fSort: sort})) elements[id] = {value};
  const sandbox = vm.createContext({
    window: {}, console, setTimeout() {},
    BloxzuhAdCatalog: require('../js/ad-catalog.js'),
    localStorage: {getItem: () => 'premium'},
    document: {getElementById: id => elements[id]},
    fsGetPublicAds: async () => ads,
    adsData: ads,
    adsState: 'ready',
    createProductCard: a => '[' + a.id + ']'
  });
  vm.runInContext(helpers + '\n' + homeLoader + '\n' + filters, sandbox);
  return {sandbox, elements};
}

test('Prata never fills empty home highlights or home category carousel', async () => {
  const {sandbox, elements} = context([ad('silver', 'prata')]);
  await vm.runInContext('loadFirestoreAdsHome()', sandbox);
  assert.doesNotMatch(elements.featuredScroll.innerHTML, /\[silver\]/);
  assert.doesNotMatch(elements.premiumScroll.innerHTML, /\[silver\]/);
  vm.runInContext('applyFilters()', sandbox);
  assert.equal(elements.adsList.innerHTML, '[silver]');
});

test('a listagem distingue falha de conexão de um catálogo vazio e permite tentar novamente', async () => {
  const {sandbox,elements}=context([]);
  const dbLoader=dbSource.slice(dbSource.indexOf('async function fsGetPublicAds('),dbSource.indexOf('async function fsGetAdById('));
  const listingLoader=listingSource.slice(listingSource.indexOf('    async function loadAds()'),listingSource.indexOf("    ['fSearch','fCat'"));
  let offline=true, retry;
  sandbox.console={warn(){}};
  sandbox.getDb=()=>{
    if(offline)throw Error('offline');
    const query={where:()=>query,limit:()=>query,get:async()=>[{id:'back-online',data:()=>({})}]};
    return {collection:()=>query};
  };
  sandbox.normalizeAd=()=>ad('back-online','prata');
  elements.adsList.replaceChildren=function(){this.innerHTML='';};
  elements.listingScope={};
  elements.retryListing={addEventListener(_,callback){retry=callback;}};
  vm.runInContext(dbLoader+'\n'+listingLoader,sandbox);
  await sandbox.loadAds();
  assert.match(elements.adsList.innerHTML,/Tentar novamente/);
  sandbox.applyFilters();
  assert.match(elements.adsMeta.textContent,/Não foi possível/);
  offline=false;
  await retry();
  assert.equal(elements.adsList.innerHTML,'[back-online]');
  assert.match(elements.adsMeta.textContent,/1 anúncio/);
});

test('Home includes only active Ouro and Diamante, with Diamante first', async () => {
  const {sandbox, elements} = context([
    ad('silver', 'prata'), ad('gold', 'ouro'), ad('diamond', 'diamante'),
    ad('paused', 'diamante', {status: 'pausado'}), ad('default', undefined)
  ]);
  await vm.runInContext('loadFirestoreAdsHome()', sandbox);
  assert.equal(elements.featuredScroll.innerHTML, '[diamond][gold]');
  assert.equal(elements.premiumScroll.innerHTML, '[diamond][gold]');
});

test('Category relevance orders Diamante, Ouro, then Prata', () => {
  const {sandbox, elements} = context([ad('silver', 'prata'), ad('gold', 'ouro'), ad('diamond', 'diamante')]);
  vm.runInContext('applyFilters()', sandbox);
  assert.equal(elements.adsList.innerHTML, '[diamond][gold][silver]');
});

test('Search promotes only Diamante and preserves ordinary order for Ouro/Prata', () => {
  const {sandbox, elements} = context([ad('silver', 'prata'), ad('gold', 'ouro'), ad('diamond', 'diamante')], 'teste');
  vm.runInContext('applyFilters()', sandbox);
  assert.equal(elements.adsList.innerHTML, '[diamond][silver][gold]');
});

test('Explicit price sorting takes precedence over visibility', () => {
  const {sandbox, elements} = context([
    ad('diamond', 'diamante', {price: 30}), ad('gold', 'ouro', {price: 20}), ad('silver', 'prata', {price: 10})
  ], '', 'price_asc');
  vm.runInContext('applyFilters()', sandbox);
  assert.equal(elements.adsList.innerHTML, '[silver][gold][diamond]');
});


test('Product and Roblox experience filters separate Robux from accounts',()=>{
  const {sandbox,elements}=context([ad('account','prata',{category:'roblox',productType:'Conta',raw:{section:'Blox Fruits'}}),ad('robux','prata',{category:'roblox',productType:'Robux',raw:{section:'Outros jogos'}})]);
  elements.fCat.value='roblox';elements.fProduct.value='Robux';vm.runInContext('applyFilters()',sandbox);
  assert.match(elements.adsList.innerHTML,/\[robux\]/);assert.doesNotMatch(elements.adsList.innerHTML,/\[account\]/);
  elements.fExperience.value='Blox Fruits';vm.runInContext('applyFilters()',sandbox);assert.doesNotMatch(elements.adsList.innerHTML,/\[robux\]/);
});
test('Pending and rejected listings are never rendered in category results', () => {
  const {sandbox,elements}=context([ad('ok','prata'),ad('pending','diamante',{status:'pendente'}),ad('rejected','ouro',{status:'reprovado'}),ad('paused','diamante',{status:'pausado'})]);
  vm.runInContext('applyFilters()',sandbox);
  assert.equal(elements.adsList.innerHTML,'[ok]');
});

test('General filters match public subcategories and preserve older ads in the unfiltered list',()=>{
  const {sandbox,elements}=context([
    ad('netflix','prata',{productType:'Assinatura',raw:{section:'Netflix'}}),
    ad('legacy-genshin','prata',{category:'genshin',productType:'Cristais Gênesis'}),
    ad('legacy-premium','prata',{productType:'Outros'})
  ]);
  for(const [filter,result] of [['Netflix','[netflix]'],['Serviço','[legacy-genshin]']]){
    elements.fProduct.value=filter;
    vm.runInContext('applyFilters()',sandbox);
    assert.equal(elements.adsList.innerHTML,result);
  }
  elements.fProduct.value='';
  vm.runInContext('applyFilters()',sandbox);
  assert.match(elements.adsList.innerHTML,/\[legacy-premium\]/);
});
