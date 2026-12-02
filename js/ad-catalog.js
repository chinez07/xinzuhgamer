// JavaScript / ad-catalog.js / navegador e Node.js / jogos, experiências e produtos.
(function (root) {
  'use strict';
  var robloxGameArtwork = {
    '99 Nights in the Forest':'99-nights-in-the-forest',
    'Anime Vanguards':'anime-vanguards',
    'Arsenal':'arsenal',
    'BedWars':'bedwars',
    'Bee Swarm Simulator':'bee-swarm-simulator',
    'Blue Lock: Rivals':'blue-lock-rivals',
    'Build A Boat For Treasure':'build-a-boat-for-treasure',
    'Catalog Avatar Creator':'catalog-avatar-creator',
    "Dandy's World":'dandys-world',
    'Dead Rails':'dead-rails',
    'DOORS':'doors',
    'Dress to Impress':'dress-to-impress',
    'Evade':'evade',
    'Fisch':'fisch',
    'Fish It!':'fish-it',
    'Forsaken':'forsaken',
    'Grand Piece Online':'grand-piece-online',
    'Greenville':'greenville',
    'Jailbreak':'jailbreak',
    'Jujutsu Shenanigans':'jujutsu-shenanigans',
    'King Legacy':'king-legacy',
    'RIVALS':'rivals',
    'Steal a Brainrot':'steal-a-brainrot',
    'The Strongest Battlegrounds':'the-strongest-battlegrounds',
    'Tower Defense Simulator':'tower-defense-simulator',
    'Volleyball Legends':'volleyball-legends',
    'Vox Seas':'vox-seas',
    'Welcome to Bloxburg':'welcome-to-bloxburg'
  };
  var robloxSections = ['Adopt Me','Blade Ball','Blox Fruits','Brookhaven','Grow a Garden','Murder Mystery 2','Pet Simulator',...Object.keys(robloxGameArtwork)];
  var games = {
    'Roblox': {id:'roblox', sections:['Roblox geral',...robloxSections.sort((a,b)=>a.localeCompare(b,'pt-BR')),'Outros jogos'], products:['Conta','Robux','Item','Serviço','Outros']},
    'Free Fire': {id:'freefire', sections:[], products:['Conta','Diamantes','Item','Serviço','Outros']},
    'Valorant': {id:'valorant', sections:[], products:['Conta','Valorant Points','Item','Serviço','Outros']},
    'League of Legends': {id:'lol', sections:[], products:['Conta','Riot Points','Item','Serviço','Outros']},
    'Fortnite': {id:'fortnite', sections:[], products:['Conta','V-Bucks','Item','Serviço','Outros']},
    'CS2': {id:'cs2', sections:[], products:['Conta','Skin','Item','Serviço','Outros']},
    'Genshin Impact': {id:'genshin', sections:[], products:['Conta','Cristais Gênesis','Item','Serviço','Outros']},
    'Outros jogos': {id:'outros', sections:[], products:['Conta','Moedas','Item','Serviço','Outros']},
    'Assinatura': {id:'premium', sections:[], products:['Assinatura','Gift card','Outros']}
  };
  function get(game) {return games[game] || games['Outros jogos'];}
  var subscriptionServices=['Netflix','Prime Video','Disney+','HBO Max','Spotify','YouTube Premium',
    'Crunchyroll','PlayStation Plus','Xbox Game Pass','Discord Nitro','Outras assinaturas'];
  // O catálogo público detalha a seção e conserva os tipos aceitos pela publicação.
  var productGroups = {
    roblox:{labels:{Conta:'Contas Roblox',Robux:'Robux','Serviço':'Serviços e Up'}},
    freefire:{
      labels:{Codiguin:'Codiguin',Conta:'Contas Free Fire',Diamantes:'Diamantes Free Fire','Likes / Curtidas':'Likes / Curtidas',Outros:'Outros','Passe Booyah':'Passe Booyah','Serviço':'Serviços'},
      sections:{Codiguin:'Item','Likes / Curtidas':'Serviço','Passe Booyah':'Item'}
    },
    valorant:{
      labels:{Coach:'Coach, Guias e eBooks',Conta:'Contas','Contas (email não confirmado)':'Contas (email não confirmado)',Elojob:'Elojob','Valorant Points':'Valorant Points e Presentes'},
      sections:{Elojob:'Serviço',Coach:'Serviço','Contas (email não confirmado)':'Conta'},
      legacySections:{'Guias e eBooks':'Item'},
      aliases:{'Guias e eBooks':'Coach'}
    },
    lol:{
      labels:{Coach:'Coach, Guias e eBooks',Conta:'Contas','Contas (email não confirmado)':'Contas (email não confirmado)','Riot Points':'Riot Points e Presentes','Serviço':'Serviços e Boosting','Teamfight Tactics':'Teamfight Tactics'},
      sections:{Coach:'Serviço','Contas (email não confirmado)':'Conta','Teamfight Tactics':'Outros'},
      legacySections:{'Guias e eBooks':'Item',Boosting:'Serviço'},
      aliases:{'Guias e eBooks':'Coach',Boosting:'Serviço'}
    },
    fortnite:{
      labels:{Conta:'Contas Fortnite',Outros:'Outros','Trajes e cosméticos':'Skins Fortnite','V-Bucks':'V-Bucks Fortnite'},
      sections:{'Trajes e cosméticos':'Item'},
      aliases:{Item:'Outros','Serviço':'Outros','Passe de Batalha':'Outros','Clube Fortnite':'Outros'}
    },
    genshin:{
      labels:{Conta:'Contas','Contas Reroll':'Contas Reroll','Serviço':'Serviços'},
      sections:{'Contas Reroll':'Conta'},
      aliases:{'Cristais Gênesis':'Serviço','Bênção da Lua Nova':'Serviço','Passe de Batalha':'Serviço',Item:'Serviço',Outros:'Serviço'}
    },
    cs2:{
      labels:{'Boost de Patente':'Boost de Patente',Conta:'Contas e outros',Skin:'Skins'},
      sections:{'Boost de Patente':'Serviço'},
      aliases:{Caixas:'Conta',Adesivos:'Conta',Chaveiros:'Conta',Item:'Conta','Serviço':'Conta',Outros:'Conta'}
    },
    outros:{labels:{Conta:'Contas de outros jogos',Moedas:'Moedas de jogos',Item:'Itens de outros jogos','Serviço':'Serviços de outros jogos',Outros:'Outros'}},
    premium:{
      labels:{...Object.fromEntries(subscriptionServices.slice(0,-1).map(name=>[name,name])),
        'Gift card':'Gift Cards','Outras assinaturas':'Outras assinaturas'},
      sections:Object.fromEntries(subscriptionServices.map(name=>[name,'Assinatura'])),
      aliases:{Assinatura:'Outras assinaturas'}
    }
  };
  function productGroup(category) {
    return Object.hasOwn(productGroups,category)?productGroups[category]:null;
  }
  function productFilter(category, type, section) {
    var group=productGroup(category);
    if (!group) return type;
    if (category==='premium'&&type==='Assinatura'&&typeof section==='string') {
      var service=subscriptionServices.find(name=>name.toLowerCase()===section.trim().toLowerCase());
      if(service)return service;
    }
    if (group.sections&&Object.hasOwn(group.sections,section)&&group.sections[section]===type) return section;
    if (group.legacySections&&Object.hasOwn(group.legacySections,section)&&group.legacySections[section]===type) return group.aliases[section];
    if (Object.hasOwn(group.labels,type)) return type;
    if (group.aliases&&Object.hasOwn(group.aliases,type)) return group.aliases[type];
    return category==='freefire'&&type==='Item'?'Outros':'';
  }
  function robloxExperienceLabel(value) {
    if(value==='Pet Simulator')return 'Pet Simulator 99';
    if(value==='Outros jogos')return 'Outros jogos Roblox';
    return value;
  }
  function matchesRobloxExperience(ad, experience) {
    if (!experience || ad.section===experience) return true;
    return ad.section==='Outros jogos' && Object.hasOwn(robloxGameArtwork,experience) &&
      String(ad.experienceName||'').trim().toLowerCase()===experience.toLowerCase();
  }
  function productFields(category, selection, section) {
    var sections=productGroup(category)?.sections;
    if (sections&&Object.hasOwn(sections,selection)) return {productType:sections[selection],section:selection};
    return {productType:selection,section:sections&&Object.hasOwn(sections,section)?'':section};
  }
  function productLabel(category, type, section) {
    var labels=productGroup(category)?.labels,filter=productFilter(category,type,section);
    return labels&&Object.hasOwn(labels,filter)?labels[filter]:type;
  }
  function validate(data) {
    if(data.category && !['Jogos','Assinaturas'].includes(data.category)) return 'Selecione Jogos ou Assinaturas.';
    if(data.category && (data.category==='Assinaturas') !== (data.subcategory==='Assinatura')) return 'O tipo de categoria não corresponde ao produto selecionado.';
    if (!games[data.subcategory]) return 'Selecione um jogo da lista ou Outros jogos.';
    if (data.subcategory === 'Outros jogos' && !String(data.gameName || '').trim()) return 'Informe o nome do jogo.';
    if (!get(data.subcategory).products.includes(data.productType)) return 'Escolha um tipo de produto válido para o jogo.';
    if (data.subcategory === 'Roblox' && data.productType === 'Robux' && data.section !== 'Roblox geral') return 'Robux pertence a Roblox geral. Não selecione Blox Fruits ou outra experiência para vender Robux.';
    if (data.subcategory === 'Roblox' && !String(data.section || '').trim()) return 'Escolha a experiência do Roblox ou Outros jogos.';
    if (data.subcategory === 'Roblox' && data.section === 'Outros jogos' && !String(data.experienceName || '').trim()) return 'Informe o nome da experiência do Roblox.';
    return '';
  }
  function reviewText(data) {
    var invalid=validate(data);
    if(invalid)return {decision:'rejected',reason:invalid};
    var title=String(data.title||'').trim(),desc=String(data.desc||'').trim();
    if(title.length>80||desc.length>8000)return {decision:'rejected',reason:'Use até 80 caracteres no título e 8.000 na descrição.'};
    if(title.length<5||desc.length<10)return {decision:'rejected',reason:'Informe um título e uma descrição que expliquem o produto anunciado.'};
    if(root.BloxzuhContentPolicy && (root.BloxzuhContentPolicy.hasContact(title)||root.BloxzuhContentPolicy.hasContact(desc)))return {decision:'rejected',reason:'Remova telefones e contatos externos do título e da descrição.'};
    var currencyOffer=/^(?:vendo?\s+|venda\s+de\s+|comprar\s+)?(?:\d+[.,\d]*\s*)?robux\b/i.test(title);
    if(data.subcategory==='Roblox' && currencyOffer && (data.productType!=='Robux'||data.section!=='Roblox geral'))return {decision:'rejected',reason:'O título oferece Robux. Selecione produto Robux e Roblox geral.'};
    var aliases={'Free Fire':/\bfree\s*fire\b/i,'Valorant':/\bvalorant\b/i,'League of Legends':/\bleague of legends\b/i,'Fortnite':/\bfortnite\b/i,'CS2':/\bcs2\b/i,'Genshin Impact':/\bgenshin(?: impact)?\b/i,'Roblox':/\broblox\b/i};
    var game=data.subcategory;
    if(aliases[game])for(var other in aliases){if(other!==game && aliases[other].test(title) && !aliases[game].test(title) && !/^\s*(?:não|nao)\b/i.test(title))return {decision:'rejected',reason:'O título indica '+other+', mas a categoria selecionada é '+game+'. Corrija a categoria ou o anúncio.'};}
    if(desc.length<25 || /^(?:produto (?:bom|top)|teste|vendo conta|chama|mais informa[çc][õo]es|descri[çc][ãa]o)[.!\s]*$/i.test(desc))return {decision:'review',reason:'A descrição está vaga. Explique o que está incluído e como será entregue.'};
    return {decision:'approved',reason:'Verificações básicas do texto concluídas; a compatibilidade detalhada ainda depende da análise e revisão.'};
  }
  root.BloxzuhAdCatalog = {games:games, get:get, validate:validate,reviewText:reviewText,
    productGroup:productGroup,productFilter:productFilter,productFields:productFields,productLabel:productLabel,
    robloxExperienceLabel:robloxExperienceLabel,robloxGameArtwork:robloxGameArtwork,matchesRobloxExperience:matchesRobloxExperience};
  if (typeof module === 'object' && module.exports) module.exports = root.BloxzuhAdCatalog;
})(typeof window !== 'undefined' ? window : globalThis);
