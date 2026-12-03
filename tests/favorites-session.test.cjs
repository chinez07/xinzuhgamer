const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('favorites are scoped to the signed-in UID and a late result cannot restore the home section after logout', async () => {
  const storage = new Map([['bloxzuh-favs', '["legacy"]'], ['bloxzuh-favs:a', '["AD1"]']]);
  const section = {hidden:true};
  const track = {
    innerHTML:'',
    closest:() => section,
    replaceChildren() {this.innerHTML = '';},
    append() {}
  };
  const listeners = new Map();
  const auth = {onAuthStateChanged(callback) {this.update = callback;}};
  let completeAd;
  let loginUrl;
  const location = {pathname:'/',search:'',hash:'',assign(url) {loginUrl = url;}};
  const context = vm.createContext({
    firebase:{auth:() => auth},
    localStorage:{getItem:key => storage.get(key),setItem:(key,value) => storage.set(key,value)},
    document:{
      readyState:'complete', querySelector:() => null, querySelectorAll:() => [],
      getElementById:id => id === 'homeFavorites' ? track : null,
      createElement:() => ({append() {}})
    },
    location, setInterval() {},
    CustomEvent: class {constructor(type, options) {this.type=type;this.detail=options?.detail;}},
    addEventListener(name,callback) {if(!listeners.has(name))listeners.set(name,[]);listeners.get(name).push(callback);},
    dispatchEvent(event) {for(const callback of listeners.get(event.type)||[])callback(event);},
    fsGetAdById:() => new Promise(resolve => {completeAd = resolve;}),
    createProductCard:ad => ad.id
  });
  context.window = context;
  for (const file of ['favs.js','home-sections.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname,'../js',file), 'utf8'), context);
  }
  function signIn(uid) {
    auth.currentUser = uid ? {uid} : null;
    auth.update(auth.currentUser);
  }
  function ids() {return Array.from(context.getFavIds());}
  assert.deepEqual(ids(), []);
  signIn('a');
  assert.deepEqual(ids(), ['AD1']);
  assert.equal(section.hidden, false);
  signIn(null);
  assert.equal(section.hidden, true);
  assert.deepEqual(ids(), []);
  completeAd({id:'AD1',status:'ativo'});
  await new Promise(setImmediate);
  assert.equal(track.innerHTML, '');
  context.toggleFav('AD1');
  assert.match(loginUrl, /^\/login\?redirect=/);
  signIn('b');
  assert.deepEqual(ids(), []);
  context.toggleFav('AD2');
  assert.deepEqual(ids(), ['AD2']);
  signIn('a');
  assert.deepEqual(ids(), ['AD1']);
});
