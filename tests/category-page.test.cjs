// JavaScript / category-page.test.cjs / Node.js / rotas, filtros e conteúdo das categorias.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const page=require('../js/category-page.js');
const catalog=require('../js/ad-catalog.js');
const defaults={cat:'roblox',q:'',product:'',experience:'',min:'',max:'',sort:'rel'};
test('as subcategorias de cada jogo mantêm os tipos aceitos na publicação',()=>{
  assert.deepEqual(Object.values(catalog.productGroup('freefire').labels),['Codiguin','Contas Free Fire','Diamantes Free Fire','Likes / Curtidas','Outros','Passe Booyah','Serviços']);
  assert.deepEqual(Object.values(catalog.productGroup('premium').labels),[
    'Netflix','Prime Video','Disney+','HBO Max','Spotify','YouTube Premium','Crunchyroll','PlayStation Plus',
    'Xbox Game Pass','Discord Nitro','Gift Cards','Outras assinaturas'
  ]);
  for(const [game,config] of Object.entries(catalog.games)){
    for(const selection of Object.keys(catalog.productGroup(config.id).labels)){
      const section=game==='Roblox'?'Roblox geral':'';
      const saved=catalog.productFields(config.id,selection,section);
      assert.equal(catalog.validate({category:config.id==='premium'?'Assinaturas':'Jogos',subcategory:game,gameName:'Jogo de teste',...saved}),'');
      assert.equal(catalog.productFilter(config.id,saved.productType,saved.section),selection);
    }
  }
  assert.equal(catalog.productFilter('freefire','Item','Coleção especial'),'Outros');
  assert.equal(catalog.productFilter('freefire','Serviço','Treino'),'Serviço');
  assert.equal(catalog.productFilter('freefire','Serviço','Likes / Curtidas'),'Likes / Curtidas');
  assert.equal(catalog.productFilter('premium','Assinatura',' netflix '),'Netflix');
  assert.equal(catalog.productFilter('premium','Assinatura','Plataforma sem filtro específico'),'Outras assinaturas');
  assert.equal(catalog.productFilter('premium','Assinatura',''),'Outras assinaturas');
  assert.equal(catalog.productFilter('premium','Outros',''),'');
  assert.equal(catalog.productLabel('freefire','Conta',''),'Contas Free Fire');
  assert.equal(catalog.productFilter('fortnite','Item','Clube Fortnite'),'Outros');
  assert.equal(catalog.productFilter('valorant','Item','Clube Fortnite'),'');
  assert.equal(catalog.productFilter('valorant','Item','Guias e eBooks'),'Coach');
  assert.equal(catalog.productFilter('lol','Serviço','Boosting'),'Serviço');
  assert.equal(catalog.productFilter('genshin','Cristais Gênesis',''),'Serviço');
  assert.equal(catalog.productFilter('cs2','Item','Caixas'),'Conta');
  assert.equal(catalog.productFilter('cs2','Skin','AK-47'),'Skin');
});
test('a imagem do cabeçalho acompanha a experiência ou o produto selecionado',()=>{
  assert.equal(page.headerArtwork(defaults),'/assets/categorias/roblox.jpg');
  assert.equal(page.headerArtwork({...defaults,product:'Conta'}),'/assets/roblox-experiences/inicio-contas.jpg');
  assert.equal(page.headerArtwork({...defaults,product:'Item'}),'/assets/roblox-experiences/itens-roblox.webp');
  assert.equal(page.headerArtwork({...defaults,product:'Serviço'}),'/assets/roblox-experiences/inicio-servicos.jpg');
  assert.equal(page.headerArtwork({...defaults,product:'Conta',experience:'Roblox geral'}),'/assets/roblox-experiences/roblox-geral.webp');
  assert.equal(page.headerArtwork({...defaults,experience:'Outros jogos'}),'/assets/roblox-experiences/inicio-outros-jogos.jpg');
  assert.equal(page.headerArtwork({...defaults,product:'Outros'}),'/assets/roblox-experiences/outros-produtos-roblox.webp');
  assert.equal(page.headerArtwork({...defaults,cat:'freefire',product:'Outros'}),'/assets/category-icons/freefire-outros.png');
  assert.equal(page.headerArtwork({...defaults,cat:'outros'}),'/assets/categorias/outros-jogos-capa.jpg');
  assert.equal(page.headerArtwork({...defaults,cat:'freefire',product:'Serviço'}),'/assets/category-icons/freefire-servicos.png');
  assert.equal(page.headerArtwork({...defaults,cat:'freefire',product:'Item'}),'/assets/product-art/item.svg?v=2');
  assert.equal(page.headerArtwork({...defaults,cat:'freefire',product:'Conta'}),'/assets/category-icons/freefire-contas.png');
  assert.equal(page.headerArtwork({...defaults,cat:'freefire',product:'Codiguin'}),'/assets/category-icons/freefire-codiguin.png');
  assert.equal(page.headerArtwork({...defaults,cat:'freefire',product:'Likes / Curtidas'}),'/assets/category-icons/freefire-curtidas.png');
  assert.equal(page.headerArtwork({...defaults,cat:'freefire',product:'Passe Booyah'}),'/assets/category-icons/freefire-passe.png');
  assert.equal(page.headerArtwork({...defaults,cat:'valorant',product:'Conta'}),'/assets/category-icons/valorant-contas.png');
  assert.equal(page.headerArtwork({...defaults,cat:'genshin',product:'Contas Reroll'}),'/assets/category-icons/genshin-reroll.png');
  assert.equal(page.categoryIcon('Passe Booyah','freefire'),'/assets/category-icons/freefire-passe.png');
  assert.equal(page.headerArtwork({...defaults,product:'Conta',experience:'Blox Fruits'}),'/assets/roblox-experiences/inicio-blox-fruits.jpg');
  assert.equal(page.headerArtwork({...defaults,product:'Robux',experience:'Blox Fruits'}),'/assets/roblox-experiences/inicio-robux.jpg');
  assert.equal(page.headerArtwork({...defaults,cat:'freefire',product:'Diamantes',experience:'Blox Fruits'}),'/assets/category-icons/freefire-diamantes.png');
  assert.equal(page.headerArtwork({...defaults,cat:'valorant',product:'Valorant Points'}),'/assets/category-icons/valorant-vp.png');
  assert.equal(page.headerArtwork({...defaults,cat:'fortnite',product:'V-Bucks'}),'/assets/category-icons/fortnite-vbucks.png');
  assert.equal(page.headerArtwork({...defaults,cat:'lol',product:'Riot Points'}),'/assets/category-icons/lol-rp.png');
  assert.equal(page.headerArtwork({...defaults,cat:'genshin',product:'Cristais Gênesis'}),'/assets/product-art/cristais-genesis.webp');
  assert.equal(page.headerArtwork({...defaults,cat:'cs2',product:'Skin'}),'/assets/category-icons/cs2-skins.png');
  assert.equal(page.headerArtwork({...defaults,cat:'premium',product:'Gift card'}),'/assets/product-art/gift-card.webp');
  assert.equal(page.headerArtwork({...defaults,cat:'premium',product:'Assinatura'}),'/assets/product-art/assinaturas.webp');
  assert.equal(page.headerArtwork({...defaults,cat:'premium',product:'Netflix'}),'/assets/category-icons/premium-netflix.png?v=artes-1');
  assert.equal(page.headerArtwork({...defaults,cat:'outros',product:'Moedas'}),'/assets/product-art/moedas-outros-jogos.webp');
  assert.equal(page.headerArtwork({...defaults,cat:'',product:'desconhecido'}),'');
});
test('links preservam filtros e textos em português ao compartilhar e recarregar',()=>{
  const params=new URLSearchParams(page.filterParams('?release=test&q=antigo',{...defaults,q:'Conta com raça V4',product:'Conta',experience:'Blox Fruits',min:'20.5',max:'200',sort:'price_asc'}));
  assert.equal(params.get('release'),'test');assert.equal(params.get('q'),'Conta com raça V4');assert.equal(params.get('produto'),'Conta');assert.equal(params.get('experiencia'),'Blox Fruits');assert.equal(params.get('min'),'20.5');assert.equal(params.get('ordem'),'price_asc');
});
test('o título usa a subcategoria selecionada e acompanha experiências do Roblox',()=>{
  assert.equal(page.headerTitle(defaults,''),'Contas, Robux e itens de Roblox');
  assert.equal(page.headerTitle({...defaults,product:'Robux',experience:'Blox Fruits'},'Robux'),'Robux');
  assert.equal(page.headerTitle({...defaults,product:'Conta',experience:'Blox Fruits'},'Contas Roblox'),'Contas Roblox em Blox Fruits');
  assert.equal(page.headerTitle({...defaults,experience:'Brookhaven'},''),'Brookhaven');
  assert.equal(page.headerTitle({...defaults,cat:'freefire',product:'Diamantes',experience:'Brookhaven'},'Diamantes Free Fire'),'Diamantes Free Fire');
  assert.equal(page.headerArtwork({...defaults,cat:'cs2',product:'Caixas'}),'/assets/category-icons/cs2-caixas.png');
});
test('a listagem geral reutiliza as artes dos filtros por categoria',()=>{
  const options=page.listingProducts('');
  const products=options.map(option=>option.value);
  const publicProducts=new Set(Object.values(catalog.games).flatMap(game=>Object.keys(catalog.productGroup(game.id).labels)));
  assert.equal(products.length,publicProducts.size);
  assert.deepEqual(new Set(products),publicProducts);
  assert.ok(!products.includes('Assinatura'));
  assert.ok(!products.includes('Cristais Gênesis'));
  for(const option of options){
    const artwork=page.headerArtwork({...defaults,cat:'',product:option.value});
    assert.match(artwork,/\.(png|webp|jpg)(?:\?|$)/);
    assert.ok(fs.existsSync('.'+artwork.split('?')[0]),artwork);
    assert.equal(artwork,page.headerArtwork({...defaults,cat:option.category,product:option.value}));
  }
  for(const [product,cat] of [['Robux','roblox'],['Diamantes','freefire'],['Valorant Points','valorant'],['Riot Points','lol'],['V-Bucks','fortnite'],['Skin','cs2']]){
    assert.equal(page.headerArtwork({...defaults,cat:'',product}),page.headerArtwork({...defaults,cat,product}));
  }
});
test('cada subcategoria tem um arquivo de imagem próprio',()=>{
  const images=new Set();
  for(const {id,sections} of Object.values(catalog.games)){
    const selections=Object.keys(catalog.productGroup(id).labels).map(product=>({product,experience:''}));
    selections.push(...sections.map(experience=>({product:'',experience})));
    for(const selection of selections){
      const src=page.headerArtwork({...selection,cat:id}).split('?')[0];
      assert.match(src,/\.(png|webp|jpg)$/);
      assert.ok(fs.existsSync('.'+src),src);
      assert.ok(!images.has(src),src);
      images.add(src);
    }
  }
});
test('Vox Seas filtra anúncios novos e anúncios antigos cadastrados pelo nome do jogo',()=>{
  const experience='Vox Seas';
  assert.ok(catalog.get('Roblox').sections.includes(experience));
  assert.equal(page.headerArtwork({...defaults,experience}),'/assets/roblox-experiences/inicio-vox-seas.jpg');
  assert.ok(catalog.matchesRobloxExperience({section:experience},experience));
  assert.ok(catalog.matchesRobloxExperience({section:'Outros jogos',experienceName:'  VOX SEAS '},experience));
  assert.ok(!catalog.matchesRobloxExperience({section:'Outros jogos',experienceName:'Vox Seas 2'},experience));
  assert.equal(catalog.validate({category:'Jogos',subcategory:'Roblox',section:experience,productType:'Item'}),'');
});
test('trocar de categoria remove experiência incompatível e limpar remove filtros antigos',()=>{
  const params=new URLSearchParams(page.filterParams('?produto=Conta&experiencia=Blox+Fruits&q=antigo&min=10&max=20&ordem=sales',{...defaults,cat:'freefire'}));
  assert.deepEqual([...params.entries()],[['cat','freefire']]);
  assert.equal(page.filterParams('',{...defaults,min:'-2',max:'NaN',sort:'injetado'}),'cat=roblox');
});
test('categorias usam as imagens existentes e valores desconhecidos têm estado geral',()=>{
  assert.equal(page.info('roblox').name,'Roblox');assert.equal(page.info('premium').image,'assinaturas-capa.jpg');assert.equal(page.info('unknown').name,'Todos os anúncios');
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
