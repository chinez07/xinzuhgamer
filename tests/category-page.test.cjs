// JavaScript / category-page.test.cjs / Node.js / rotas, filtros e conteúdo das categorias.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const page=require('../js/category-page.js');
const catalog=require('../js/ad-catalog.js');
const defaults={cat:'roblox',q:'',product:'',experience:'',min:'',max:'',sort:'rel'};
test('Free Fire mantém os tipos aceitos na publicação e separa as novas subcategorias na busca',()=>{
  assert.deepEqual(Object.values(catalog.freeFireLabels),['Codiguin','Contas Free Fire','Diamantes Free Fire','Likes / Curtidas','Outros','Passe Booyah']);
  for(const selection of Object.keys(catalog.freeFireLabels)){
    const saved=catalog.freeFireFields(selection,'');
    assert.equal(catalog.validate({category:'Jogos',subcategory:'Free Fire',...saved}),'');
    assert.equal(catalog.freeFireSelection(saved.productType,saved.section),selection);
  }
  assert.equal(catalog.freeFireSelection('Item','Coleção especial'),'Outros');
  assert.equal(catalog.freeFireSelection('Serviço','Treino'),'Outros');
  assert.equal(catalog.freeFireLabel('Conta',''),'Contas Free Fire');
});
test('a imagem do cabeçalho acompanha a experiência ou o produto selecionado',()=>{
  assert.equal(page.headerArtwork(defaults),'/assets/categorias/roblox.jpg');
  assert.equal(page.headerArtwork({...defaults,product:'Conta'}),'/assets/roblox-experiences/contas-roblox.webp');
  assert.equal(page.headerArtwork({...defaults,product:'Item'}),'/assets/roblox-experiences/itens-roblox.webp');
  assert.equal(page.headerArtwork({...defaults,product:'Serviço'}),'/assets/roblox-experiences/servicos-roblox.webp');
  assert.equal(page.headerArtwork({...defaults,product:'Conta',experience:'Roblox geral'}),'/assets/roblox-experiences/roblox-geral.webp');
  assert.equal(page.headerArtwork({...defaults,experience:'Outros jogos'}),'/assets/roblox-experiences/outros-jogos-roblox.webp');
  assert.equal(page.headerArtwork({...defaults,product:'Outros'}),'/assets/roblox-experiences/outros-produtos-roblox.webp');
  assert.equal(page.headerArtwork({...defaults,cat:'freefire',product:'Outros'}),'/assets/product-art/outros.svg?v=2');
  assert.equal(page.headerArtwork({...defaults,cat:'outros'}),'/assets/categorias/outros-jogos-v3.png');
  assert.equal(page.headerArtwork({...defaults,cat:'freefire',product:'Serviço'}),'/assets/product-art/servico.svg?v=2');
  assert.equal(page.headerArtwork({...defaults,cat:'freefire',product:'Item'}),'/assets/product-art/item.svg?v=2');
  assert.equal(page.headerArtwork({...defaults,cat:'freefire',product:'Conta'}),'/assets/product-art/contas-free-fire.webp');
  assert.equal(page.headerArtwork({...defaults,cat:'freefire',product:'Codiguin'}),'/assets/product-art/codiguin-free-fire.webp');
  assert.equal(page.headerArtwork({...defaults,cat:'freefire',product:'Likes / Curtidas'}),'/assets/product-art/curtidas-free-fire.png');
  assert.equal(page.headerArtwork({...defaults,cat:'valorant',product:'Conta'}),'/assets/product-art/conta.svg?v=2');
  assert.equal(page.headerArtwork({...defaults,product:'Conta',experience:'Blox Fruits'}),'/assets/roblox-experiences/fruits.png');
  assert.equal(page.headerArtwork({...defaults,product:'Robux',experience:'Blox Fruits'}),'/assets/roblox-experiences/robux-silver.png');
  assert.equal(page.headerArtwork({...defaults,cat:'freefire',product:'Diamantes',experience:'Blox Fruits'}),'/assets/product-art/diamantes-free-fire.webp?v=2');
  assert.equal(page.headerArtwork({...defaults,cat:'valorant',product:'Valorant Points'}),'/assets/product-art/valorant-points.webp?v=2');
  assert.equal(page.headerArtwork({...defaults,cat:'fortnite',product:'V-Bucks'}),'/assets/product-art/vbucks-fortnite.webp');
  assert.equal(page.headerArtwork({...defaults,cat:'lol',product:'Riot Points'}),'/assets/product-art/riot-points.webp');
  assert.equal(page.headerArtwork({...defaults,cat:'genshin',product:'Cristais Gênesis'}),'/assets/product-art/cristais-genesis.webp');
  assert.equal(page.headerArtwork({...defaults,cat:'cs2',product:'Skin'}),'/assets/product-art/skins-cs2.webp');
  assert.equal(page.headerArtwork({...defaults,cat:'premium',product:'Gift card'}),'/assets/product-art/gift-card.webp');
  assert.equal(page.headerArtwork({...defaults,cat:'premium',product:'Assinatura'}),'/assets/product-art/assinaturas.webp');
  assert.equal(page.headerArtwork({...defaults,cat:'outros',product:'Moedas'}),'/assets/product-art/moedas-outros-jogos.webp');
  assert.equal(page.headerArtwork({...defaults,cat:'',product:'desconhecido'}),'');
});
test('links preservam filtros e textos em português ao compartilhar e recarregar',()=>{
  const params=new URLSearchParams(page.filterParams('?release=test&q=antigo',{...defaults,q:'Conta com raça V4',product:'Conta',experience:'Blox Fruits',min:'20.5',max:'200',sort:'price_asc'}));
  assert.equal(params.get('release'),'test');assert.equal(params.get('q'),'Conta com raça V4');assert.equal(params.get('produto'),'Conta');assert.equal(params.get('experiencia'),'Blox Fruits');assert.equal(params.get('min'),'20.5');assert.equal(params.get('ordem'),'price_asc');
});
test('trocar de categoria remove experiência incompatível e limpar remove filtros antigos',()=>{
  const params=new URLSearchParams(page.filterParams('?produto=Conta&experiencia=Blox+Fruits&q=antigo&min=10&max=20&ordem=sales',{...defaults,cat:'freefire'}));
  assert.deepEqual([...params.entries()],[['cat','freefire']]);
  assert.equal(page.filterParams('',{...defaults,min:'-2',max:'NaN',sort:'injetado'}),'cat=roblox');
});
test('categorias usam as imagens existentes e valores desconhecidos têm estado geral',()=>{
  assert.equal(page.info('roblox').name,'Roblox');assert.equal(page.info('premium').image,'assinaturas-vertical.png');assert.equal(page.info('unknown').name,'Todos os anúncios');
});
test('aspas nos dados do anúncio são escapadas antes de entrar em atributos HTML',()=>{
  const source=fs.readFileSync('anuncios.html','utf8'),start=source.indexOf('    function esc('),end=source.indexOf('    function createProductCard(',start),context=vm.createContext({});
  vm.runInContext(source.slice(start,end),context);
  assert.equal(context.esc('" onerror="alert(1)'), '&quot; onerror=&quot;alert(1)');
});
test('Robux não mantém filtro de experiência de outro jogo Roblox',()=>{
  const params=new URLSearchParams(page.filterParams('',{...defaults,product:'Robux',experience:'Blox Fruits'}));
  assert.equal(params.get('produto'),'Robux');assert.equal(params.has('experiencia'),false);
});
