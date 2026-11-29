// JavaScript / ad-category-form.js / navegador / seleção progressiva de categoria e produto.
(function(root){
  root.BloxzuhAdCategoryForm=function(){
    var cat=document.getElementById('category'),game=document.getElementById('subcategory'),type=document.getElementById('productType'),section=document.getElementById('section');
    var gameName=document.getElementById('gameName'),experience=document.getElementById('experienceSelect'),experienceName=document.getElementById('experienceName');
    var origin=document.getElementById('origin'),account=document.getElementById('accountInfo');
    var catalog=root.BloxzuhAdCatalog,loadedProduct=null;
    function categoryId(){return game.value?catalog.get(game.value).id:'';}
    function isAccountProduct(){return (loadedProduct?.productType||catalog.productFields(categoryId(),type.value,'').productType)==='Conta';}
    function options(select,values,value,labels){select.replaceChildren();[''].concat(values).forEach(function(v){var opt=document.createElement('option');opt.value=v;opt.textContent=v?((labels&&labels[v])||(v==='Conta'?'Contas':v)):'Selecione';select.append(opt);});select.value=values.includes(value)?value:'';}
    function productOptions(value){
      var config=catalog.get(game.value),labels=catalog.productGroup(categoryId())?.labels;
      var choices=labels&&config.id!=='roblox'?Object.keys(labels):config.products.slice();
      if(value&&!choices.includes(value))choices.push(value);
      options(type,choices,value,labels);
    }
    function field(el,show){var label=el.closest('label');if(label)label.hidden=!show;else{el.hidden=!show;var before=el.previousElementSibling;if(before&&before.tagName==='LABEL')before.hidden=!show;}el.disabled=!show;}
    function showFields(){
      var selected=!!cat.value,hasGame=selected&&!!game.value,roblox=hasGame&&game.value==='Roblox';
      field(game,selected);field(gameName,hasGame&&game.value==='Outros jogos');field(experience,roblox);
      field(experienceName,roblox&&experience.value==='Outros jogos');
      var ready=hasGame&&(game.value!=='Outros jogos'||!!gameName.value.trim())&&(!roblox||(!!experience.value&&(experience.value!=='Outros jogos'||!!experienceName.value.trim())));
      var subcategory=catalog.productGroup(categoryId())?.sections;
      var sectionPreset=subcategory&&Object.hasOwn(subcategory,type.value);
      var accountProduct=ready&&isAccountProduct();
      field(type,ready);field(section,ready&&!!type.value&&!roblox&&game.value!=='Free Fire'&&!sectionPreset&&(!accountProduct||!!origin.value&&!!account.value));
      field(origin,accountProduct);field(account,accountProduct&&!!origin.value);
      if(roblox){section.value=experience.value;experience.disabled=type.value==='Robux';}
    }
    function resetProducts(){loadedProduct=null;productOptions('');origin.value='';account.value='';}
    function fillGames(){options(game,cat.value==='Assinaturas'?['Assinatura']:Object.keys(root.BloxzuhAdCatalog.games).filter(g=>g!=='Assinatura'),'');section.value='';gameName.value='';experienceName.value='';options(experience,[],'');resetProducts();showFields();}
    game.addEventListener('change',function(){section.value='';gameName.value='';experienceName.value='';options(experience,root.BloxzuhAdCatalog.get(game.value).sections,'');resetProducts();showFields();});
    experience.addEventListener('change',function(){experienceName.value='';resetProducts();showFields();});
    type.addEventListener('change',function(){
      loadedProduct=null;
      if(game.value==='Roblox'&&type.value==='Robux'){experience.value='Roblox geral';experienceName.value='';}
      if(!isAccountProduct()){if(!Array.from(origin.options).some(o=>o.value==='Não se aplica')){var opt=document.createElement('option');opt.value=opt.textContent='Não se aplica';origin.append(opt);}origin.value=account.value='Não se aplica';}else{origin.value='';account.value='';}
      showFields();
    });
    origin.addEventListener('change',showFields);gameName.addEventListener('input',showFields);experienceName.addEventListener('input',showFields);
    // A escolha das informações da conta também deve ser explícita.
    var blank=document.createElement('option');blank.value='';blank.textContent='Selecione';account.prepend(blank);
    var notApplicable=document.createElement('option');notApplicable.value=notApplicable.textContent='Não se aplica';origin.append(notApplicable);
    fillGames();
    return {fillGames:fillGames,load:function(data){
      cat.value=data.category||'Jogos';options(game,cat.value==='Assinaturas'?['Assinatura']:Object.keys(root.BloxzuhAdCatalog.games).filter(g=>g!=='Assinatura'),data.subcategory);
      var config=root.BloxzuhAdCatalog.get(game.value),value=data.section||'';
      options(experience,config.sections,config.sections.includes(value)?value:(value?'Outros jogos':''));gameName.value=data.gameName||'';experienceName.value=data.experienceName||(!config.sections.includes(value)?value:'');section.value=value;
      var selectedType=catalog.productFilter(categoryId(),data.productType,value)||data.productType;
      var canonical=catalog.productFields(categoryId(),selectedType,value);
      loadedProduct=canonical.productType!==data.productType||canonical.section!==value?{productType:data.productType,section:value}:null;
      productOptions(selectedType);origin.value=data.productType==='Conta'?(data.origin||''):'Não se aplica';account.value=data.productType==='Conta'?(data.accountInfo||''):'Não se aplica';
      if(game.value==='Roblox'&&type.value==='Robux'){experience.value='Roblox geral';experienceName.value='';}
      showFields();
    },read:function(){
      var fields=catalog.productFields(categoryId(),type.value,section.value.trim());
      if(loadedProduct){fields.productType=loadedProduct.productType;fields.section=section.disabled?loadedProduct.section:section.value.trim();}
      return {...fields,gameName:game.value==='Outros jogos'?gameName.value.trim():'',experienceName:game.value==='Roblox'&&experience.value==='Outros jogos'?experienceName.value.trim():''};
    }};
  };
})(window);
