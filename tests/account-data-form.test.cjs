const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {test} = require('node:test');

test('The CEP form ignores stale results and keeps a street entered by hand',async()=>{
  const input = value => ({value});
  const address = {
    elements:{cep:input(''),street:input(''),district:input(''),city:input(''),state:{value:'',add(){}},country:input('Brasil')},
    querySelector:()=>({}),reset(){}
  };
  const cep = address.elements.cep;
  const elements = {
    sellerPersonalForm:{elements:{cpf:input('')},querySelector:()=>({}),reset(){}},
    sellerAddressForm:address,sellerCepStatus:{classList:{toggle(){}}}
  };
  const requests = new Map();
  let timer;
  const context = {
    window:{},document:{getElementById:id=>elements[id]},Option:function(){},
    firebase:{auth:()=>({onAuthStateChanged(){}})},
    setTimeout(callback){timer=callback;return 1;},clearTimeout(){},publicErrorMessage:e=>e.message,
    bloxzuhMarketApi(path,{cep}){return new Promise(resolve=>requests.set(cep,resolve));}
  };
  vm.runInNewContext(fs.readFileSync('js/account-data.js','utf8'),context);
  cep.value='01001000';
  cep.oninput();
  const old=timer();
  cep.value='68760000';
  cep.oninput();
  const next=timer();
  address.elements.street.value='Preenchida à mão';
  requests.get('68760000')({city:'Marapanim',state:'PA',country:'Brasil',street:'',district:''});
  await next;
  requests.get('01001000')({city:'São Paulo',state:'SP',country:'Brasil',street:'Praça da Sé',district:'Sé'});
  await old;
  assert.equal(cep.value,'68760-000');
  assert.equal(address.elements.city.value,'Marapanim');
  assert.equal(address.elements.state.value,'PA');
  assert.equal(address.elements.country.value,'Brasil');
  assert.equal(address.elements.street.value,'Preenchida à mão');
  assert.equal(address.elements.district.value,'');
});
