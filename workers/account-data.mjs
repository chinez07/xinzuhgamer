import {maxValidCPF} from './max-core.mjs';
import {identityCrypt} from './manual-identity.mjs';

const accountStates = new Set('AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' '));
const accountEncoder = new TextEncoder();

function accountError(message,status=400) {
  throw Object.assign(Error(message),{status});
}

function accountText(value,limit,required=false) {
  const text=typeof value==='string'?value.trim().normalize('NFC'):'';
  if((required&&!text)||text.length>limit||/[\u0000-\u001f\u007f]/.test(text))accountError('Confira os campos preenchidos.');
  return text;
}

function accountCep(value) {
  if(typeof value!=='string'||!/^\d{5}-?\d{3}$/.test(value))accountError('Informe um CEP com oito dígitos.');
  return value.replace('-','');
}

function accountPersonal(input) {
  const name=accountText(input.name,120,true);
  const cpf=typeof input.cpf==='string'&&/^(?:\d{11}|\d{3}\.\d{3}\.\d{3}-\d{2})$/.test(input.cpf)?input.cpf.replace(/\D/g,''):'';
  if(!maxValidCPF(cpf))accountError('Informe um CPF válido.');
  const birthDate=accountText(input.birthDate,10,true);
  const date=new Date(birthDate+'T00:00:00Z');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(birthDate)||!Number.isFinite(+date)||
     date.toISOString().slice(0,10)!==birthDate||birthDate<'1900-01-01'||
     birthDate>new Date().toISOString().slice(0,10))accountError('Informe uma data de nascimento válida.');
  return {name,cpf,birthDate};
}

function accountAddress(input) {
  const state=accountText(input.state,2,true);
  if(!accountStates.has(state))accountError('Selecione um estado brasileiro.');
  return {cep:accountCep(input.cep),street:accountText(input.street,120,true),
    number:accountText(input.number,30)||'Sem número',complement:accountText(input.complement,120),
    district:accountText(input.district,100,true),city:accountText(input.city,100,true),state,country:'Brasil'};
}

async function accountDataKey(env,purpose) {
  const secret=env.MANUAL_IDENTITY_KEY;
  if(!/^[A-Za-z0-9+/]{43}=$/.test(secret||''))accountError('Dados da conta temporariamente indisponíveis.',503);
  const master=await crypto.subtle.importKey('raw',Uint8Array.from(atob(secret),character=>character.charCodeAt(0)),'HKDF',false,['deriveKey']);
  const encryption=purpose==='encryption';
  return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:accountEncoder.encode('ZuhStore account data v1'),
    info:accountEncoder.encode(purpose)},master,encryption?{name:'AES-GCM',length:256}:{name:'HMAC',hash:'SHA-256',length:256},
    false,encryption?['encrypt','decrypt']:['sign']);
}

async function accountCpfClaim(env,cpf) {
  const key=await accountDataKey(env,'cpf index');
  const signature=await crypto.subtle.sign('HMAC',key,accountEncoder.encode(cpf));
  return Array.from(new Uint8Array(signature),byte=>byte.toString(16).padStart(2,'0')).join('');
}

async function readAccountData(key,uid,field,encrypted) {
  if(!encrypted)return null;
  const base64=await identityCrypt(key,'account:'+uid+':'+field,encrypted,false);
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(base64),character=>character.charCodeAt(0))));
}

function privateAccountView(field,data) {
  if(!data||field==='address')return data;
  return {name:data.name,birthDate:data.birthDate,cpfMasked:'***.***.***-'+data.cpf.slice(-2)};
}

export async function accountData(db,env,user,field,input) {
  const key=await accountDataKey(env,'encryption'),path='accountPrivate/'+user.uid;
  if(field==='read'){
    const {data}=await db.get(path);
    const [personal,address]=await Promise.all(['personal','address'].map(name=>readAccountData(key,user.uid,name,data?.[name])));
    return {personal:privateAccountView('personal',personal),address};
  }
  const data=field==='personal'?accountPersonal(input):accountAddress(input);
  const claimPath=field==='personal'?'accountCpfClaims/'+await accountCpfClaim(env,data.cpf):'';
  const encrypted=await identityCrypt(key,'account:'+user.uid+':'+field,accountEncoder.encode(JSON.stringify(data)),true);
  for(let attempt=0;attempt<3;attempt++){
    const doc=await db.get(path);
    if(doc.data?.[field]){
      const existing=await readAccountData(key,user.uid,field,doc.data[field]);
      if(JSON.stringify(existing)===JSON.stringify(data))return {saved:true,[field]:privateAccountView(field,existing)};
      accountError('Esses dados já foram salvos. Para solicitar uma correção, fale com o suporte.',409);
    }
    const changes=[{doc,patch:{[field]:encrypted}}];
    if(claimPath){
      const claim=await db.get(claimPath);
      if(claim.data&&claim.data.uid!==user.uid)accountError('Não foi possível vincular esse CPF. Confira os dados ou fale com o suporte.',409);
      if(!claim.data)changes.push({doc:claim,patch:{uid:user.uid}});
    }
    try{
      await db.commit(changes);
      return {saved:true,[field]:privateAccountView(field,data)};
    }catch(error){
      if(!error.conflict||attempt===2)throw error;
    }
  }
}

export async function accountLookupCep(input,fetcher) {
  const cep=accountCep(input.cep);
  const response=await fetcher('https://viacep.com.br/ws/'+cep+'/json/',{signal:AbortSignal.timeout(5000)});
  if(!response.ok)accountError('Consulta de CEP temporariamente indisponível.',502);
  const result=await response.json();
  if(result?.erro)accountError('CEP não encontrado. Confira o número.',404);
  if(!accountStates.has(result?.uf)||typeof result.localidade!=='string'||!result.localidade.trim())
    accountError('Consulta de CEP temporariamente indisponível.',502);
  return {cep,street:String(result.logradouro||'').slice(0,120),district:String(result.bairro||'').slice(0,100),
    city:result.localidade.slice(0,100),state:result.uf,country:'Brasil'};
}
