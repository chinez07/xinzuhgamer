// JavaScript / category-page.js / navegador e Node.js / navegação e filtros das categorias.
(function(root){
  'use strict';
  var categories={
    roblox:{name:'Roblox',title:'Contas, Robux e itens de Roblox',description:'Encontre contas, moedas e produtos para seus jogos favoritos do Roblox.',image:'roblox.jpg'},
    freefire:{name:'Free Fire',title:'Contas e produtos de Free Fire',description:'Explore contas, diamantes, itens e serviços para sua próxima partida.',image:'freefire-capa.jpg'},
    valorant:{name:'Valorant',title:'Contas e produtos de Valorant',description:'Escolha o tipo de produto e encontre sua próxima conquista.',image:'valorant.jpg'},
    lol:{name:'League of Legends',title:'Contas e produtos de League of Legends',description:'Explore contas, Riot Points, itens e serviços em um só lugar.',image:'lol.jpg'},
    fortnite:{name:'Fortnite',title:'Contas e produtos de Fortnite',description:'Encontre contas, V-Bucks, itens e serviços para o seu jogo.',image:'fortnite.jpg'},
    genshin:{name:'Genshin Impact',title:'Contas e produtos de Genshin Impact',description:'Explore ofertas e escolha o próximo passo da sua aventura.',image:'genshin.jpg'},
    cs2:{name:'CS2',title:'Contas, skins e produtos de CS2',description:'Filtre contas, skins, itens e serviços para encontrar o que procura.',image:'cs2.jpg'},
    premium:{name:'Assinaturas',title:'Assinaturas e produtos digitais',description:'Compare as ofertas e confira o período e as condições em cada anúncio.',image:'assinaturas-capa.jpg'},
    outros:{name:'Outros jogos',title:'Outros jogos, novas possibilidades',description:'Busque pelo nome do jogo e descubra contas, moedas, itens e serviços.',image:'outros-jogos-capa.jpg'}
  };
  function info(id){return categories[id]||{name:'Todos os anúncios',title:'Explore todas as ofertas',description:'Encontre contas, itens e produtos digitais para sua próxima conquista.',image:''};}
  function filterParams(search,values){
    var params=new URLSearchParams(search);
    ['cat','q','produto','experiencia','min','max','ordem'].forEach(function(key){params.delete(key);});
    if(values.cat)params.set('cat',values.cat);
    if(values.q.trim())params.set('q',values.q.trim());
    if(values.product)params.set('produto',values.product);
    if(values.cat==='roblox'&&values.product!=='Robux'&&values.experience)params.set('experiencia',values.experience);
    ['min','max'].forEach(function(key){var value=values[key];if(value!==''&&Number.isFinite(Number(value))&&Number(value)>=0&&(key!=='min'||Number(value)!==0))params.set(key,value);});
    if(['price_asc','price_desc','sales'].includes(values.sort))params.set('ordem',values.sort);
    return params.toString();
  }
  var experienceCovers = {
    'Blox Fruits':'fruits', 'Grow a Garden':'garden', 'Brookhaven':'brookhaven',
    'Adopt Me':'adopt', 'Pet Simulator':'pet', 'Murder Mystery 2':'mystery', 'Blade Ball':'blade'
  };
  var productIllustrations = {
    'Conta':'conta', 'Item':'item', 'Serviço':'servico', 'Outros':'outros',
    'Roblox geral':'geral', 'Outros jogos':'jogos', 'Diamantes':'diamantes',
    'Cristais Gênesis':'genesis', 'Valorant Points':'vp', 'Riot Points':'rp',
    'V-Bucks':'vbucks', 'Moedas':'moedas', 'Skin':'skin', 'Assinatura':'assinatura',
    'Gift card':'gift'
  };
  var categoryIcons = {
    roblox:{'Murder Mystery 2':'murder-mystery'},
    freefire:{Conta:'contas',Diamantes:'diamantes',Codiguin:'codiguin','Likes / Curtidas':'curtidas','Passe Booyah':'passe',Outros:'outros','Serviço':'servicos'},
    valorant:{Conta:'contas','Contas (email não confirmado)':'contas-email','Valorant Points':'vp','Skins de armas':'skins','Passe de Batalha':'passe',Acessórios:'acessorios',Elojob:'elojob',Coach:'coach-guias','Guias e eBooks':'guias',Item:'itens','Serviço':'servicos',Outros:'outros'},
    lol:{Conta:'contas','Contas (email não confirmado)':'contas-email','Teamfight Tactics':'tft','Riot Points':'rp','Skins de campeões':'skins','Passes de evento':'passes',Boosting:'boosting',Coach:'coach-guias','Guias e eBooks':'guias',Item:'itens','Serviço':'boosting',Outros:'outros'},
    fortnite:{Conta:'contas','V-Bucks':'vbucks','Passe de Batalha':'passe','Clube Fortnite':'clube','Trajes e cosméticos':'skins',Item:'itens','Serviço':'servicos',Outros:'outros'},
    genshin:{Conta:'contas','Contas Reroll':'reroll','Bênção da Lua Nova':'bencao','Passe de Batalha':'passe',Item:'itens','Serviço':'servicos',Outros:'outros'},
    cs2:{Conta:'contas',Skin:'skins',Caixas:'caixas',Adesivos:'adesivos',Chaveiros:'chaveiros','Boost de Patente':'boost',Item:'itens','Serviço':'servicos',Outros:'outros'},
    outros:{Conta:'contas',Item:'itens','Serviço':'servicos',Outros:'outros'},
    premium:{Netflix:'netflix','Prime Video':'prime-video','Disney+':'disney-plus','HBO Max':'hbo-max',Spotify:'spotify',
      'YouTube Premium':'youtube-premium',Crunchyroll:'crunchyroll','PlayStation Plus':'playstation-plus',
      'Xbox Game Pass':'xbox-game-pass','Discord Nitro':'discord-nitro','Outras assinaturas':'assinaturas'}
  };
  var robloxArtwork = {
    Conta:'contas', Robux:'robux', 'Serviço':'servicos', 'Outros jogos':'outros-jogos',
    'Blox Fruits':'blox-fruits', 'Grow a Garden':'grow-a-garden', Brookhaven:'brookhaven',
    'Adopt Me':'adopt-me', 'Pet Simulator':'pet-simulator-99', 'Blade Ball':'blade-ball'
  };
  var generalProducts;
  function listingProducts(category) {
    var catalog=root.BloxzuhAdCatalog;
    function options(id){
      return Object.entries(catalog.productGroup(id)?.labels||{}).map(function(pair){
        return {value:pair[0],label:pair[1],category:id};
      });
    }
    if(category)return options(category);
    if(!generalProducts){
      var sharedLabels={Conta:'Contas','Serviço':'Serviços'};
      var byValue=new Map();
      Object.values(catalog.games).forEach(function(game){
        options(game.id).forEach(function(option){
          if(!byValue.has(option.value))byValue.set(option.value,option);
          else if(Object.hasOwn(sharedLabels,option.value))byValue.get(option.value).label=sharedLabels[option.value];
        });
      });
      generalProducts=byValue;
    }
    return Array.from(generalProducts.values());
  }
  function categoryIcon(value, category) {
    if(category==='roblox'){
      var gameArtwork=root.BloxzuhAdCatalog?.robloxGameArtwork||{};
      if(Object.hasOwn(robloxArtwork,value))return '/assets/roblox-experiences/inicio-'+robloxArtwork[value]+'.jpg';
      if(Object.hasOwn(gameArtwork,value))return '/assets/roblox-experiences/inicio-'+gameArtwork[value]+'.jpg';
    }
    var icons=Object.hasOwn(categoryIcons,category)?categoryIcons[category]:null;
    if(!icons||!Object.hasOwn(icons,value))return '';
    var version=category==='premium'&&value!=='Outras assinaturas'?'?v=artes-1':'';
    return '/assets/category-icons/'+category+'-'+icons[value]+'.png'+version;
  }
  function selectedExperience(current) {
    return current.cat==='roblox'&&current.product!=='Robux'?current.experience:'';
  }
  function headerTitle(current, productLabel) {
    var experience=selectedExperience(current);
    experience=root.BloxzuhAdCatalog?.robloxExperienceLabel(experience)||experience;
    if(experience&&experience!=='Roblox geral')return productLabel?productLabel+' em '+experience:experience;
    return productLabel||experience||info(current.cat).title;
  }
  function artworkSource(value, category) {
    if(value==='Passe Booyah'&&category==='freefire')return '/assets/product-art/passe-booyah.webp';
    if(value==='Codiguin'&&category==='freefire')return '/assets/product-art/codiguin-free-fire.webp';
    if(value==='Likes / Curtidas'&&category==='freefire')return '/assets/product-art/curtidas-free-fire.png';
    if(value==='Conta'&&category==='freefire')return '/assets/product-art/contas-free-fire.webp';
    if(value==='Moedas'&&category==='outros')return '/assets/product-art/moedas-outros-jogos.webp';
    if(value==='Assinatura'&&category==='premium')return '/assets/product-art/assinaturas.webp';
    if(value==='Gift card'&&category==='premium')return '/assets/product-art/gift-card.webp';
    if(value==='Skin'&&category==='cs2')return '/assets/product-art/skins-cs2.webp';
    if(value==='Cristais Gênesis'&&category==='genshin')return '/assets/product-art/cristais-genesis.webp';
    if(value==='Riot Points'&&category==='lol')return '/assets/product-art/riot-points.webp';
    if(value==='V-Bucks'&&category==='fortnite')return '/assets/product-art/vbucks-fortnite.webp';
    if(value==='Diamantes'&&category==='freefire')return '/assets/product-art/diamantes-free-fire.webp?v=2';
    if(value==='Valorant Points'&&category==='valorant')return '/assets/product-art/valorant-points.webp?v=2';
    if(value==='Item'&&category==='roblox')return '/assets/roblox-experiences/itens-roblox.webp';
    if(value==='Roblox geral'&&category==='roblox')return '/assets/roblox-experiences/roblox-geral.webp';
    if(value==='Outros'&&category==='roblox')return '/assets/roblox-experiences/outros-produtos-roblox.webp';
    var experience=Object.hasOwn(experienceCovers,value)?experienceCovers[value]:'';
    var legacyType=root.BloxzuhAdCatalog?.productGroup(category)?.sections;
    var illustrationKey=legacyType&&Object.hasOwn(legacyType,value)?legacyType[value]:value;
    var illustration=Object.hasOwn(productIllustrations,illustrationKey)?productIllustrations[illustrationKey]:'';
    if(value==='Robux')return '/assets/roblox-experiences/robux-silver.png';
    if(experience)return '/assets/roblox-experiences/'+experience+'.png';
    return illustration?'/assets/product-art/'+illustration+'.svg?v=2':'';
  }
  function selectionArtwork(value, category) {
    if(!category&&value){listingProducts('');category=generalProducts.get(value)?.category||'';}
    return categoryIcon(value,category)||artworkSource(value,category);
  }
  function headerArtwork(current) {
    var image=info(current.cat).image;
    return selectionArtwork(selectedExperience(current),current.cat)||selectionArtwork(current.product,current.cat)||(image?'/assets/categorias/'+image:'');
  }
  var api={info:info,filterParams:filterParams,headerTitle:headerTitle,headerArtwork:headerArtwork,categoryIcon:categoryIcon,
    listingProducts:listingProducts};
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(!root.document)return;
  var document=root.document,$=function(id){return document.getElementById(id);},apply=function(){},initialized=false;
  function values(){return {cat:$('fCat').value,q:$('fSearch').value,product:$('fProduct').value,experience:$('fExperience').value,min:$('fMin').value,max:$('fMax').value,sort:$('fSort').value};}
  function selectValue(id,value){$(id).value=value;apply();}
  function optionArtwork(value, category) {
    var photo=selectionArtwork(value,category);
    if(!photo)return null;
    var cover=document.createElement('img');
    cover.className='listing-option-icon'+(value==='Robux'?' robux-cover':'');
    cover.src=photo;
    cover.alt='';
    cover.loading='lazy';
    return cover;
  }
  function renderOptions(container,select){
    var category=$('fCat').value;
    var options=Array.from(select.options);
    if(select.id==='fExperience')options=options.filter(function(option){return option.value!=='Roblox geral';});
    if(category==='freefire'&&container.id==='categoryProducts')options=options.filter(function(option){return option.value;});
    var key=JSON.stringify([category,options.map(function(option){return [option.value,option.textContent];})]);
    if(container.dataset.options!==key){
      container.replaceChildren();container.dataset.options=key;
      container.dataset.category=category;
      options.forEach(function(option){
        var button=document.createElement('button');
        button.type='button';
        button.dataset.value=option.value;
        var artwork=optionArtwork(option.value,category);
        if(artwork)button.append(artwork);
        button.append(option.textContent);
        button.onclick=function(){selectValue(select.id,option.value);};
        container.append(button);
      });
    }
    container.querySelectorAll('button').forEach(function(button){button.setAttribute('aria-pressed',String(button.dataset.value===select.value));});
  }
  function filterExperiences(){
    var query=$('experienceSearch').value.trim().toLocaleLowerCase('pt-BR'),matches=0;
    $('categoryExperiences').querySelectorAll('button').forEach(function(button){var visible=!button.dataset.value||button.textContent.toLocaleLowerCase('pt-BR').includes(query);button.hidden=!visible;if(visible&&button.dataset.value)matches++;});
    $('experienceEmpty').hidden=matches>0;
  }
  function chips(){
    var container=$('activeListingFilters'),current=values(),items=[];
    if(current.q.trim())items.push(['fSearch','Busca: '+current.q.trim()]);
    if(current.product)items.push(['fProduct',$('fProduct').selectedOptions[0].textContent]);
    if(current.cat==='roblox'&&current.experience)items.push(['fExperience',$('fExperience').selectedOptions[0].textContent]);
    if(current.min&&Number(current.min)>0)items.push(['fMin','A partir de R$ '+Number(current.min).toLocaleString('pt-BR')]);
    if(current.max)items.push(['fMax','Até R$ '+Number(current.max).toLocaleString('pt-BR')]);
    container.replaceChildren();items.forEach(function(item){var button=document.createElement('button');button.type='button';button.textContent=item[1]+' ×';button.setAttribute('aria-label','Remover filtro '+item[1]);button.onclick=function(){selectValue(item[0],'');};container.append(button);});
    $('openListingFilters').textContent='Filtros'+(items.length?' ('+items.length+')':'');
  }
  function quickLinks(){
    var container=$('categoryQuickLinks');renderOptions(container,$('fProduct'));
    container.setAttribute('aria-label','Tipos de produto em '+info($('fCat').value).name);
  }
  function enableQuickLinkDrag(track){
    var drag=null,suppressClick=false;
    track.addEventListener('pointerdown',function(event){
      suppressClick=false;
      if(event.pointerType!=='mouse'||event.button!==0||!event.target.closest('button')||track.scrollWidth<=track.clientWidth)return;
      drag={id:event.pointerId,x:event.clientX,left:track.scrollLeft,moved:false};
    });
    track.addEventListener('pointermove',function(event){
      if(!drag||event.pointerId!==drag.id||!event.buttons)return;
      var delta=event.clientX-drag.x;
      if(!drag.moved&&Math.abs(delta)<6)return;
      if(!drag.moved){
        drag.moved=true;
        suppressClick=true;
        track.setPointerCapture(event.pointerId);
        track.classList.add('is-dragging');
      }
      track.scrollLeft=drag.left-delta;
    });
    function end(event){
      if(drag?.id!==event.pointerId)return;
      drag=null;
      track.classList.remove('is-dragging');
    }
    root.addEventListener('pointerup',end);
    track.addEventListener('pointercancel',end);
    track.addEventListener('lostpointercapture',end);
    track.addEventListener('dragstart',function(event){event.preventDefault();});
    track.addEventListener('click',function(event){
      if(!suppressClick||event.detail===0)return;
      event.preventDefault();
      event.stopPropagation();
    },true);
  }
  function sync(){
    var current=values(),entry=info(current.cat);
    if(current.cat==='roblox'&&current.product==='Robux'){$('fExperience').value='';current.experience='';}
    $('fExperienceLabel').hidden=current.cat!=='roblox'||current.product==='Robux';
    var productLabel=current.product?$('fProduct').selectedOptions[0].textContent:'';
    var title=headerTitle(current,productLabel);
    $('categoryTitle').textContent=title;$('categoryDescription').textContent=entry.description;$('categoryCrumb').textContent=entry.name;
    document.title=(productLabel||selectedExperience(current)?title:entry.name)+' | ZuhStore';
    var img=$('categoryImage'),src=headerArtwork(current);
    img.classList.toggle('robux-cover',current.product==='Robux');
    img.classList.toggle('category-cover-full',src.endsWith('-capa.jpg'));
    img.hidden=!src;$('categoryFallback').hidden=!!src;if(src&&img.getAttribute('src')!==src)img.src=src;
    $('fSearch').placeholder=current.cat?'Buscar em '+entry.name+'…':'Buscar anúncio, jogo ou vendedor…';
    renderOptions($('categoryProducts'),$('fProduct'));renderOptions($('categoryExperiences'),$('fExperience'));filterExperiences();quickLinks();chips();
    try{var params=filterParams(root.location.search,current),next=root.BloxzuhRoutes.cleanHref('/anuncios'+(params?'?'+params:''),root.location.origin+'/');if(next!==root.location.pathname+root.location.search)root.history.replaceState(null,'',next+root.location.hash);}catch(error){}
  }
  function clearFilters(){['fSearch','fProduct','fExperience','fMin','fMax'].forEach(function(id){$(id).value='';});$('fSort').value='rel';$('experienceSearch').value='';apply();}
  function init(callback){
    apply=callback;if(initialized){sync();return;}initialized=true;
    enableQuickLinkDrag($('categoryQuickLinks'));
    var dialog=$('listingFilterDialog'),sidebar=$('listingFilters'),home=$('filterHomeSlot'),mobile=$('mobileFilterSlot');
    $('openListingFilters').onclick=function(){mobile.append(sidebar);dialog.showModal();};
    $('closeListingFilters').onclick=function(){dialog.close();};$('applyListingFilters').onclick=function(){dialog.close();};
    dialog.addEventListener('close',function(){home.append(sidebar);});
    dialog.addEventListener('click',function(event){if(event.target!==dialog)return;var box=dialog.getBoundingClientRect();if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)dialog.close();});
    root.matchMedia('(max-width:850px)').addEventListener('change',function(){if(dialog.open)dialog.close();});
    document.addEventListener('click',function(event){if(event.target.closest('[data-clear-filters]'))clearFilters();});
    $('experienceSearch').addEventListener('input',filterExperiences);sync();
  }
  api.init=init;api.sync=sync;root.BloxzuhCategoryUI=api;
})(typeof window==='undefined'?globalThis:window);
