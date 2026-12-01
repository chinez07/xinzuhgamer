(function () {
  const el = id => document.getElementById(id);
  const personal = el('sellerPersonalForm');
  const address = el('sellerAddressForm');
  const cep = address.elements.cep;
  const cpf = personal.elements.cpf;
  const country = address.elements.country;
  const api = (suffix, body) => bloxzuhMarketApi('/market/account-data' + suffix, body);
  const cepFields = ['street','district','city','state'];
  const autoFilled = new Map();
  const states = {
    AC:'Acre',AL:'Alagoas',AP:'Amapá',AM:'Amazonas',BA:'Bahia',CE:'Ceará',DF:'Distrito Federal',
    ES:'Espírito Santo',GO:'Goiás',MA:'Maranhão',MT:'Mato Grosso',MS:'Mato Grosso do Sul',
    MG:'Minas Gerais',PA:'Pará',PB:'Paraíba',PR:'Paraná',PE:'Pernambuco',PI:'Piauí',
    RJ:'Rio de Janeiro',RN:'Rio Grande do Norte',RS:'Rio Grande do Sul',RO:'Rondônia',
    RR:'Roraima',SC:'Santa Catarina',SP:'São Paulo',SE:'Sergipe',TO:'Tocantins'
  };
  let revision = 0;
  let loaded = false;
  let loading = false;
  let cepTimer;
  let cepRevision = 0;
  let lastCep = '';

  for (const [code,name] of Object.entries(states)) address.elements.state.add(new Option(name,code));

  function status(id,text,error=false) {
    const output = el(id);
    output.textContent = text;
    output.classList.toggle('error',error);
  }

  function formatCep(value) {
    return value.replace(/^(\d{5})(\d+)/,'$1-$2');
  }

  function formState(form,values) {
    for (const [key,value] of Object.entries(values || {})) {
      const field = key === 'cpfMasked' ? cpf : form.elements[key];
      if (field && typeof value === 'string') field.value = key === 'cep' ? formatCep(value) : value;
    }
    form.querySelector('fieldset').disabled = Boolean(values) || !firebase.auth().currentUser?.emailVerified;
    form.querySelector('button').hidden = Boolean(values);
  }

  async function open() {
    const user = firebase.auth().currentUser;
    if (!user || loading || loaded) return;
    loading = true;
    const version = revision;
    for (const id of ['sellerPersonalStatus','sellerAddressStatus']) status(id,'Consultando dados…');
    try {
      const data = await api('');
      if (version !== revision) return;
      loaded = true;
      formState(personal,data.personal);
      formState(address,data.address);
      const emailNote = user.emailVerified ? '' : 'Confirme seu e-mail na Central de Verificações para salvar.';
      status('sellerPersonalStatus',data.personal ? 'Dados pessoais salvos.' : emailNote);
      status('sellerAddressStatus',data.address ? 'Endereço salvo.' : emailNote);
    } catch (error) {
      if (version !== revision) return;
      const text = 'Não foi possível carregar os dados. Abra esta aba novamente para tentar.';
      status('sellerPersonalStatus',text,true);
      status('sellerAddressStatus',text,true);
    } finally {
      if (version === revision) loading = false;
    }
  }

  function bindSave(form,key,output,success) {
    const fieldset = form.querySelector('fieldset');
    form.onsubmit = async event => {
      event.preventDefault();
      if (fieldset.disabled) return;
      const version = revision;
      const body = Object.fromEntries(new FormData(form));
      if (key === 'address') {
        clearTimeout(cepTimer);
        cepRevision++;
        status('sellerCepStatus','');
      }
      fieldset.disabled = true;
      status(output,'Salvando…');
      try {
        const reply = await api('/' + key,body);
        if (version !== revision) return;
        formState(form,reply[key]);
        status(output,success);
      } catch (error) {
        if (version !== revision) return;
        fieldset.disabled = false;
        status(output,publicErrorMessage(error),true);
      }
    };
  }
  bindSave(personal,'personal','sellerPersonalStatus','Dados pessoais salvos.');
  bindSave(address,'address','sellerAddressStatus','Endereço salvo.');

  cpf.oninput = () => {
    const digits = cpf.value.replace(/\D/g,'').slice(0,11);
    cpf.value = digits.replace(/^(\d{3})(\d)/,'$1.$2').replace(/^(\d{3}\.\d{3})(\d)/,'$1.$2')
      .replace(/^(\d{3}\.\d{3}\.\d{3})(\d)/,'$1-$2');
  };

  cep.oninput = () => {
    const digits = cep.value.replace(/\D/g,'').slice(0,8);
    cep.value = formatCep(digits);
    if (digits === lastCep) return;
    lastCep = digits;
    clearTimeout(cepTimer);
    const version = ++cepRevision;
    for (const [field,value] of autoFilled) {
      if (address.elements[field].value === value) address.elements[field].value = '';
    }
    autoFilled.clear();
    status('sellerCepStatus','');
    if (digits.length !== 8) return;
    cepTimer = setTimeout(async () => {
      status('sellerCepStatus','Consultando CEP…');
      try {
        const result = await api('/cep',{cep:digits});
        if (version !== cepRevision) return;
        for (const field of cepFields) {
          const input = address.elements[field];
          if (input.value || !result[field]) continue;
          input.value = result[field];
          autoFilled.set(field,input.value);
        }
        country.value = result.country;
        status('sellerCepStatus',result.street && result.district
          ? 'Confira o endereço e preencha o número.' : 'Confira a cidade e o estado e complete os campos vazios.');
      } catch (error) {
        if (version === cepRevision) status('sellerCepStatus',publicErrorMessage(error,'Preencha o endereço manualmente.'),true);
      }
    },300);
  };

  firebase.auth().onAuthStateChanged(user => {
    revision++;
    cepRevision++;
    loaded = loading = false;
    clearTimeout(cepTimer);
    lastCep = '';
    autoFilled.clear();
    for (const form of [personal,address]) {
      form.reset();
      form.querySelector('fieldset').disabled = true;
      form.querySelector('button').hidden = false;
    }
    for (const id of ['sellerPersonalStatus','sellerAddressStatus','sellerCepStatus']) status(id,'');
    if (user && location.hash === '#dados') open();
  });
  window.ZuhStoreAccountData = {open};
})();
