// JavaScript / ad-catalog.js / navegador e Node.js / jogos, experiências e produtos.
(function (root) {
  'use strict';
  var games = {
    'Roblox': {id:'roblox', sections:['Roblox geral','Blox Fruits','Grow a Garden','Brookhaven','Adopt Me','Pet Simulator','Murder Mystery 2','Blade Ball','Outros jogos'], products:['Conta','Robux','Item','Serviço','Outros']},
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
  // O catálogo público detalha a seção e conserva os tipos aceitos pela publicação.
  var productGroups = {
    roblox:{labels:{Conta:'Contas Roblox',Robux:'Robux',Item:'Itens Roblox','Serviço':'Serviços Roblox',Outros:'Outros produtos Roblox'}},
    freefire:{
      labels:{Codiguin:'Codiguin',Conta:'Contas Free Fire',Diamantes:'Diamantes Free Fire','Likes / Curtidas':'Likes / Curtidas',Outros:'Outros','Passe Booyah':'Passe Booyah'},
      sections:{Codiguin:'Item','Likes / Curtidas':'Serviço','Passe Booyah':'Item'}
    },
    valorant:{
      labels:{Conta:'Contas Valorant','Valorant Points':'Valorant Points','Skins de armas':'Skins de armas','Passe de Batalha':'Passe de Batalha',Acessórios:'Acessórios',Elojob:'Elojob',Coach:'Coach','Guias e eBooks':'Guias e eBooks',Item:'Outros itens','Serviço':'Outros serviços Valorant',Outros:'Outros'},
      sections:{'Skins de armas':'Item','Passe de Batalha':'Item',Acessórios:'Item',Elojob:'Serviço',Coach:'Serviço','Guias e eBooks':'Item'}
    },
    lol:{
      labels:{Conta:'Contas League of Legends','Riot Points':'Riot Points','Skins de campeões':'Skins de campeões','Passes de evento':'Passes de evento',Boosting:'Boosting',Coach:'Coach','Guias e eBooks':'Guias e eBooks',Item:'Outros itens','Serviço':'Outros serviços League of Legends',Outros:'Outros'},
      sections:{'Skins de campeões':'Item','Passes de evento':'Item',Boosting:'Serviço',Coach:'Serviço','Guias e eBooks':'Item'}
    },
    fortnite:{
      labels:{Conta:'Contas Fortnite','V-Bucks':'V-Bucks Fortnite','Passe de Batalha':'Passe de Batalha','Clube Fortnite':'Clube Fortnite','Trajes e cosméticos':'Skins e cosméticos Fortnite',Item:'Outros itens','Serviço':'Serviços Fortnite',Outros:'Outros'},
      sections:{'Passe de Batalha':'Item','Clube Fortnite':'Item','Trajes e cosméticos':'Item'}
    },
    genshin:{
      labels:{Conta:'Contas Genshin Impact','Contas Reroll':'Contas Reroll','Cristais Gênesis':'Cristais Gênesis','Bênção da Lua Nova':'Bênção da Lua Nova','Passe de Batalha':'Passe de Batalha',Item:'Outros itens','Serviço':'Serviços Genshin Impact',Outros:'Outros'},
      sections:{'Contas Reroll':'Conta','Bênção da Lua Nova':'Item','Passe de Batalha':'Item'}
    },
    cs2:{
      labels:{Conta:'Contas CS2',Skin:'Skins CS2',Caixas:'Caixas',Adesivos:'Adesivos',Chaveiros:'Chaveiros','Boost de Patente':'Boost de Patente',Item:'Outros itens','Serviço':'Outros serviços CS2',Outros:'Outros'},
      sections:{Caixas:'Item',Adesivos:'Item',Chaveiros:'Item','Boost de Patente':'Serviço'}
    },
    outros:{labels:{Conta:'Contas de outros jogos',Moedas:'Moedas de jogos',Item:'Itens de outros jogos','Serviço':'Serviços de outros jogos',Outros:'Outros'}},
    premium:{labels:{Assinatura:'Assinaturas digitais','Gift card':'Gift cards',Outros:'Outros produtos digitais'}}
  };
  function productGroup(category) {
    return Object.hasOwn(productGroups,category)?productGroups[category]:null;
  }
  function productFilter(category, type, section) {
    var group=productGroup(category);
    if (!group) return type;
    if (group.sections&&Object.hasOwn(group.sections,section)&&group.sections[section]===type) return section;
    if (Object.hasOwn(group.labels,type)) return type;
    return category==='freefire'&&(type==='Item'||type==='Serviço')?'Outros':'';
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
    productGroup:productGroup,productFilter:productFilter,productFields:productFields,productLabel:productLabel};
  if (typeof module === 'object' && module.exports) module.exports = root.BloxzuhAdCatalog;
})(typeof window !== 'undefined' ? window : globalThis);
