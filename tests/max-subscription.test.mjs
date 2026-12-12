// JavaScript / max-subscription.test.mjs / Node.js 22+ SQLite / Clube MAX.
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash, createHmac} from 'node:crypto';
import fs from 'node:fs';
import {handleMaxRequest, maxMembership, maxPaymentState, maxProfileInput, maxUser, maxValidCPF, MAX_PERIOD} from '../workers/max-core.mjs';

test('A configuração de homologação aceita apenas sessões do Firebase novo', async () => {
  const env = {FIREBASE_PROJECT_ID:'goathstore-br',FIREBASE_AUTH_API_KEY:'test-api-key'};
  const requestFor = project => {
    const claims = Buffer.from(JSON.stringify({aud:project,iss:'https://securetoken.google.com/'+project,sub:'buyer'})).toString('base64url');
    return new Request('https://worker.test/',{headers:{Authorization:'Bearer header.'+claims+'.signature'}});
  };
  const lookup = async url => {
    assert.equal(new URL(url).searchParams.get('key'),'test-api-key');
    return Response.json({users:[{localId:'buyer',emailVerified:true}]});
  };
  assert.equal((await maxUser(requestFor('goathstore-br'),lookup,env)).uid,'buyer');
  await assert.rejects(maxUser(requestFor('xinzuhgamer-87ff5'),lookup,env),{status:401});
  await assert.rejects(maxUser(requestFor('goathstore-br'),lookup,{FIREBASE_PROJECT_ID:'goathstore-br'}),{status:503});
});

function database() {
  const sql = new DatabaseSync(':memory:');
  function prepare(text, args = []) {
    return {bind(...values) {return prepare(text, values);},
      async run() {sql.prepare(text).run(...args); return {success: true};},
      async first() {return sql.prepare(text).get(...args) || null;},
      async all() {return {results: sql.prepare(text).all(...args)};}};
  }
  return {sql, prepare, async batch(statements) {sql.exec('BEGIN'); try {const rows = []; for (const s of statements) rows.push(await s.run()); sql.exec('COMMIT'); return rows;} catch (e) {sql.exec('ROLLBACK'); throw e;}}};
}
function token(uid = 'alice', aud = 'xinzuhgamer-87ff5') {return 'header.' + Buffer.from(JSON.stringify({aud, iss: 'https://securetoken.google.com/xinzuhgamer-87ff5', sub: uid})).toString('base64url') + '.signature';}
function fixture(verifiedUsers = [], orderPrefix = 'ORD') {
  const db = database(), payments = new Map(), accountByPayment = new Map();
  const env = {MAX_DB: db, MAX_SALES_ENABLED: 'true', MP_ACCESS_TOKEN: 'mock-token'};
  let created = 0;
  const fetcher = async (url, options = {}) => {
    if (url.includes('identitytoolkit')) {
      const body = JSON.parse(options.body);
      const uid = JSON.parse(Buffer.from(body.idToken.split('.')[1], 'base64url').toString()).sub;
      return Response.json({users: [{localId: uid, email: uid + '@example.test', emailVerified: verifiedUsers.includes(uid), displayName: 'Loja ' + uid}]});
    }
    const authorization = options.headers?.Authorization;
    if (url === 'https://api.mercadolibre.com/users/me') {
      return Response.json({id: authorization === 'Bearer dedicated-token' ? 200 : 100});
    }
    if (options.method === 'POST') {
      const body = JSON.parse(options.body);
      if (url.endsWith('/v1/orders')) {
        if (!/^[A-Za-z0-9_-]{1,64}$/.test(body.external_reference)) return Response.json({errors:[{code:'invalid_external_reference'}]},{status:400});
        const charge = body.transactions.payments[0];
        const order = {...body,id:orderPrefix+String(++created).padStart(12,'0'),user_id:authorization === 'Bearer dedicated-token' ? '200' : '100',
          country_code:'BRA',status:'action_required',status_detail:'waiting_transfer',transactions:{payments:[{
            ...charge,status:'action_required',status_detail:'waiting_transfer',date_of_expiration:new Date(Date.now()+30*60000).toISOString(),
            payment_method:{...charge.payment_method,qr_code:'orders-pix',qr_code_base64:'orders-base64'}
          }]}};
        payments.set(order.id,order);
        accountByPayment.set(order.id,authorization);
        return Response.json(order);
      }
      const payment = {id: ++created, status: 'pending', currency_id: 'BRL', live_mode: true, ...body,
        collector_id: authorization === 'Bearer dedicated-token' ? 200 : 100,
        point_of_interaction: {transaction_data: {qr_code: 'mock-pix', qr_code_base64: 'mock-base64'}}};
      payments.set(String(payment.id), payment);
      accountByPayment.set(String(payment.id), authorization);
      return Response.json(payment);
    }
    const id = url.split('/').at(-1);
    return payments.has(id) && accountByPayment.get(id) === authorization
      ? Response.json(payments.get(id)) : Response.json({error: 'not-found'}, {status: 404});
  };
  async function call(path, body, uid = 'alice', method = body ? 'POST' : 'GET', extraHeaders = {}) {
    const headers = {'Content-Type': 'application/json', ...extraHeaders};
    if (uid) headers.Authorization = 'Bearer ' + token(uid);
    const response = await handleMaxRequest(new Request('https://worker.example/max/' + path, {method, headers, body: body ? JSON.stringify(body) : undefined}), env, fetcher);
    return {status: response.status, body: await response.json()};
  }
  async function checkout(id = crypto.randomUUID()) {return call('checkout', {cpf: '11144477735', requestId: id, acceptedTerms: true, amount: .01});}
  function approve(id, extra = {}) {
    const record = payments.get(String(id));
    if (String(id).startsWith('ORD')) {
      const status = {status:'processed',status_detail:'accredited'};
      Object.assign(record.transactions.payments[0],status,{paid_amount:'45.00'});
      Object.assign(record,status,{total_paid_amount:'45.00',last_updated_date:new Date().toISOString()},extra);
      return;
    }
    Object.assign(record,{status:'approved',date_approved:new Date().toISOString()},extra);
  }
  return {db, env, payments, fetcher, call, checkout, approve, get created() {return created;}};
}

const dedicatedConfig = {
  MAX_MP_USE_DEDICATED_ACCOUNT: 'true',MAX_MP_ACCESS_TOKEN: 'dedicated-token',
  MAX_MP_ACCOUNT_ID: '200',MAX_MP_WEBHOOK_SECRET: 'dedicated-signing-secret'
};

test('The temporary public offer prices ordinary accounts at R$2 and restores R$45 when it ends', async () => {
  const f = fixture();
  Object.assign(f.env,dedicatedConfig,{MAX_PUBLIC_OFFER_UNTIL:String(Date.now()+60000)});
  assert.equal((await f.call('config')).body.price,2);
  assert.equal((await f.call('me',null,'bob')).body.checkoutPrice,2);
  const order = await f.call('checkout',{cpf:'11144477735',requestId:crypto.randomUUID(),acceptedTerms:true,expectedPrice:2},'bob');
  assert.equal(order.body.price,2);
  f.env.MAX_PUBLIC_OFFER_UNTIL=String(Date.now()-1000);
  assert.equal((await f.call('config')).body.price,45);
  assert.equal((await f.call('me',null,'bob')).body.checkoutPrice,45);
  assert.equal((await f.call('payment?id='+order.body.paymentId,null,'bob')).body.price,2);
});

test('The expiring R$2 offer is private and its order can settle after the offer ends', async () => {
  const f = fixture(['alice','bob']);
  const emailHash = createHash('sha256').update('alice@example.test').digest('hex');
  Object.assign(f.env, dedicatedConfig, {MAX_CHECKOUT_TEST_OFFER: emailHash+':'+(Date.now()+60000)});
  const request = {cpf:'11144477735',requestId:crypto.randomUUID(),acceptedTerms:true,expectedPrice:2};
  assert.equal((await f.call('config')).body.price,45);
  assert.equal((await f.call('me')).body.checkoutPrice,2);
  assert.equal((await f.call('me',null,'bob')).body.checkoutPrice,45);
  assert.equal((await f.call('checkout',request,'bob')).status,409);
  assert.equal((await f.checkout()).status,409);
  assert.equal(f.created,0);
  const order = await f.call('checkout',request);
  assert.equal(order.status,200);
  assert.equal(order.body.price,2);
  const id = order.body.paymentId;
  const payment = f.payments.get(id);
  assert.equal(payment.total_amount,'2.00');
  assert.match(payment.external_reference,/^MAX-ORDER_QA-/);
  f.env.MAX_CHECKOUT_TEST_OFFER = emailHash+':'+(Date.now()-1000);
  assert.equal((await f.call('me')).body.checkoutPrice,45);
  f.approve(id,{total_paid_amount:'2.00'});
  const event = {type:'order',user_id:'200',live_mode:true,data:{id,status:'processed',status_detail:'accredited'}};
  const url = 'webhook/dedicated?data.id='+id;
  assert.equal((await f.call(url,event,null,'POST',webhookHeaders(id))).status,409);
  payment.transactions.payments[0].paid_amount='2.00';
  assert.equal((await f.call(url,event,null,'POST',webhookHeaders(id))).status,200);
  const member = await f.call('payment?id='+id);
  assert.equal(member.body.member.active,true);
  assert.equal(member.body.price,2);
});

function webhookHeaders(id, secret = dedicatedConfig.MAX_MP_WEBHOOK_SECRET) {
  const ts = String(Date.now()), requestId = 'test-request-id';
  const signature = createHmac('sha256', secret).update(`id:${id};request-id:${requestId};ts:${ts};`).digest('hex');
  return {'x-signature': `ts=${ts},v1=${signature}`, 'x-request-id': requestId};
}
test('A credited Orders Pix with bank evidence reconciles without a webhook or live_mode', async () => {
  const f = fixture();
  Object.assign(f.env, dedicatedConfig);
  const {body:{paymentId}} = await f.checkout();
  const order = f.payments.get(paymentId);
  f.approve(paymentId);
  const route = 'payment?id='+paymentId;
  assert.equal((await f.call(route)).body.status,'pending');
  const method = order.transactions.payments[0].payment_method;
  method.e2e_id = 'PIXE18236120202509281610s04cf5a1234';
  for (const sandboxEvidence of [{live_mode:false},{sandboxTicket:true}]) {
    if (sandboxEvidence.sandboxTicket) method.ticket_url = 'https://www.mercadopago.com.br/sandbox/payments/123456789/ticket';
    if (sandboxEvidence.live_mode === false) order.live_mode = false;
    const denied = await f.call('payment?id='+order.id);
    assert.equal(denied.body.status,'test_payment');
    assert.equal(denied.body.member.active,false);
    delete order.live_mode;
    delete method.ticket_url;
  }
  const approved = await f.call(route);
  assert.equal(approved.body.status,'approved');
  assert.equal(approved.body.member.active,true);
  assert.equal(approved.body.member.expiresAt,Date.parse(order.last_updated_date)+MAX_PERIOD);
  assert.equal((await f.call(route)).body.member.expiresAt,approved.body.member.expiresAt);
  assert.equal(f.created,1);
});
test('A sandbox Orders ID stays ineligible even with a Pix transfer identifier', async () => {
  const f = fixture([], 'ORDTST');
  Object.assign(f.env, dedicatedConfig);
  const {body:{paymentId}} = await f.checkout();
  f.approve(paymentId);
  f.payments.get(paymentId).transactions.payments[0].payment_method.e2e_id = 'PIXE18236120202509281610s04cf5a1234';
  const result = await f.call('payment?id='+paymentId);
  assert.equal(result.body.status,'test_payment');
  assert.equal(result.body.member.active,false);
});
test('CPF validation rejects repeated digits and invalid check digits', () => {
  assert.equal(maxValidCPF('111.444.777-35'), true);
  assert.equal(maxValidCPF('11111111111'), false);
  assert.equal(maxValidCPF('11144477734'), false);
});
test('Membership uses approval timestamps, expiration, and one period per payment', () => {
  const now = Date.now(), event = {payment_id: '1', status: 'approved', live: 1, paid_at: now};
  assert.equal(maxMembership([event, event], now).expiresAt, now + MAX_PERIOD);
  assert.equal(maxMembership([event], now + MAX_PERIOD).active, false);
  assert.equal(maxMembership([{...event, status: 'refunded'}], now).active, false);
  const renewed = maxMembership([event, {...event, payment_id: '2', paid_at: now + 1000}], now);
  assert.equal(renewed.expiresAt, now + MAX_PERIOD * 2);
});
test('Checkout price is server-defined and replay does not create another payment', async () => {
  const f = fixture(), id = crypto.randomUUID();
  const one = await f.checkout(id), two = await f.checkout(id);
  assert.equal(one.status, 200); assert.equal(two.status, 200);
  assert.equal(f.created, 1);
  assert.equal(f.payments.get('1').transaction_amount, 45);
  assert.equal(f.payments.get('1').notification_url, 'https://worker.example/max/webhook');
  assert.equal(one.body.member.active, false);
  assert.equal(one.body.paymentId, two.body.paymentId);
});

test('The dedicated account applies to new MAX payments while older attempts stay on the original account', async () => {
  const f = fixture(), originalRequest = crypto.randomUUID();
  const original = await f.checkout(originalRequest);
  Object.assign(f.env, dedicatedConfig);
  assert.equal((await f.call('config')).body.salesEnabled, true);
  assert.equal((await f.checkout(originalRequest)).body.paymentId, original.body.paymentId);
  const next = await f.call('checkout',{cpf:'11144477735',requestId:crypto.randomUUID(),acceptedTerms:true},'bob');
  assert.equal(next.status, 200);
  assert.equal(f.payments.get(original.body.paymentId).collector_id, 100);
  assert.equal(f.payments.get(next.body.paymentId).user_id, '200');
  assert.equal(next.body.qrCode,'orders-pix');
  assert.equal(f.payments.get(next.body.paymentId).total_amount,'45.00');
  assert.match(f.payments.get(next.body.paymentId).external_reference,/^MAX-ORDER_[a-f0-9-]{36}$/);
  assert.equal(f.payments.get(next.body.paymentId).notification_url, undefined);
  f.approve(original.body.paymentId);
  assert.equal((await f.call('webhook', {data:{id:original.body.paymentId}}, null)).status, 200);
  assert.equal((await f.call('payment?id=' + original.body.paymentId)).body.status, 'approved');
  delete f.env.MAX_MP_USE_DEDICATED_ACCOUNT;
  assert.equal((await f.call('payment?id=' + next.body.paymentId,null,'bob')).status, 200);
  assert.equal(f.created, 2);
});

test('A dedicated MAX webhook needs the separate signature and consults only that account', async () => {
  const f = fixture();
  Object.assign(f.env, dedicatedConfig);
  const {body:{paymentId}} = await f.checkout();
  const route = 'webhook/dedicated?data.id=' + paymentId;
  assert.equal((await f.call(route, {data:{id:paymentId}}, null)).status, 401);
  assert.equal((await f.call(route, {}, null, 'POST', webhookHeaders(paymentId,'wrong-key'))).status, 401);
  assert.equal((await f.call(route, {}, null, 'POST', webhookHeaders('999'))).status, 401);
  assert.equal((await f.call('webhook', {data:{id:paymentId}}, null)).body.skipped, true);
  assert.equal((await f.call('public?uid=alice', null, null)).body.active, false);
  const event = {type:'order',user_id:'200',live_mode:true,data:{id:paymentId,status:'processed',status_detail:'accredited'}};
  assert.equal((await f.call(route, event, null, 'POST', webhookHeaders(paymentId))).status, 503);
  f.approve(paymentId);
  assert.equal((await f.call(route, {...event,live_mode:false}, null, 'POST', webhookHeaders(paymentId))).status, 200);
  assert.equal((await f.call('payment?id='+paymentId)).body.member.active,false);
  assert.equal((await f.call(route, event, null, 'POST', webhookHeaders(paymentId.toLowerCase()))).status, 200);
  assert.equal((await f.call('public?uid=alice', null, null)).body.active, true);
  f.payments.get(paymentId).status_detail='partially_refunded';
  assert.equal((await f.call(route, event, null, 'POST', webhookHeaders(paymentId))).status, 200);
  assert.equal((await f.call('public?uid=alice', null, null)).body.active, false);
});

test('The dedicated checkout cannot fall back or issue a Pix to a mismatched recipient', async () => {
  const f = fixture();
  Object.assign(f.env, dedicatedConfig, {MAX_MP_WEBHOOK_SECRET:''});
  assert.equal((await f.call('config')).body.salesEnabled, false);
  assert.equal((await f.checkout()).status, 503);
  Object.assign(f.env, dedicatedConfig, {MAX_MP_ACCOUNT_ID:'999'});
  assert.equal((await f.checkout()).status, 503);
  assert.equal(f.created, 0);
  Object.assign(f.env, dedicatedConfig);
  const {body:{paymentId}} = await f.checkout();
  f.approve(paymentId, {user_id:'100'});
  assert.equal((await f.call('payment?id='+paymentId)).status, 409);
  assert.equal((await f.call('public?uid=alice', null, null)).body.active, false);
});
test('A pending or client-declared approved payment cannot grant MAX', async () => {
  const f = fixture();
  const invoice = await f.checkout();
  const status = await f.call('payment?id=' + invoice.body.paymentId);
  assert.equal(status.body.member.active, false);
  const member = await f.call('public?uid=alice', null, null);
  assert.equal(member.body.active, false);
});
test('A signed-in owner can reopen an existing Pix from either API without issuing a new charge',async()=>{
  for(const dedicated of [false,true]){
    const f=fixture();
    if(dedicated)Object.assign(f.env,dedicatedConfig);
    const {body:invoice}=await f.checkout();
    const path='payment?id='+invoice.paymentId;
    assert.equal((await f.call(path)).body.qrCode,undefined);
    const resumed=await f.call(path+'&resume=1');
    assert.equal(resumed.body.qrCode,invoice.qrCode);
    assert.equal(resumed.body.qrBase64,invoice.qrBase64);
    assert.equal((await f.call(path+'&resume=1',null,'bob')).status,404);
    const charge=f.payments.get(invoice.paymentId);
    const pix=dedicated ? charge.transactions.payments[0] : charge;
    pix.date_of_expiration=new Date(Date.now()-1000).toISOString();
    assert.equal((await f.call(path+'&resume=1')).body.qrCode,'');
    assert.equal(f.created,1);
  }
});
test('Concurrent requests from the same account issue one Pix and allow a new one after expiration',async()=>{
  const f=fixture();
  Object.assign(f.env,dedicatedConfig);
  const replies=await Promise.all([f.checkout(),f.checkout()]);
  assert.deepEqual(replies.map(r=>r.status).sort(),[200,409]);
  const {paymentId}=replies.find(r=>r.status===200).body;
  const payment=f.payments.get(paymentId).transactions.payments[0];
  payment.date_of_expiration=new Date(Date.now()-1000).toISOString();
  const expired=await f.call('payment?id='+paymentId+'&resume=1');
  assert.equal(expired.body.status,'expired');
  assert.equal(expired.body.qrCode,'');
  assert.equal((await f.checkout()).status,200);
  assert.equal(f.created,2);
});
test('Approved Pix grants 30 days, repeated webhook/status never extends it', async () => {
  const f = fixture(), invoice = await f.checkout(); f.approve(invoice.body.paymentId);
  const first = await f.call('payment?id=' + invoice.body.paymentId);
  assert.equal(first.body.member.active, true);
  const expiry = first.body.member.expiresAt;
  await f.call('webhook', {data: {id: invoice.body.paymentId}}, null);
  await f.call('webhook', {data: {id: invoice.body.paymentId}}, null);
  const second = await f.call('payment?id=' + invoice.body.paymentId);
  assert.equal(second.body.member.expiresAt, expiry);
});
test('Paid MAX blocks a second checkout until expiry, then grants a fresh 30 days', async () => {
  const f = fixture(), one = await f.checkout(); f.approve(one.body.paymentId);
  await f.call('payment?id=' + one.body.paymentId);
  assert.equal((await f.checkout()).status,409);
  assert.equal(f.created,1);
  f.db.sql.prepare('UPDATE max_payments SET paid_at = ? WHERE uid = ?').run(Date.now()-MAX_PERIOD-1000,'alice');
  const two = await f.checkout(); assert.equal(two.status,200); f.approve(two.body.paymentId);
  const second = await f.call('payment?id=' + two.body.paymentId);
  assert.equal(second.body.member.expiresAt,Date.parse(f.payments.get(two.body.paymentId).date_approved)+MAX_PERIOD);
});

test('Another account cannot query or claim the payment', async () => {
  const f = fixture(), invoice = await f.checkout(); f.approve(invoice.body.paymentId);
  assert.equal((await f.call('payment?id=' + invoice.body.paymentId, null, 'bob')).status, 404);
  assert.equal((await f.call('me', null, 'bob')).body.member.active, false);
});
test('Wrong amount, currency, metadata, reference or payment ID cannot activate MAX', async () => {
  const record = {payment_id: '1', reference: 'MAX:alice:one', uid: 'alice'};
  const valid = {id: 1, external_reference: record.reference, metadata: {bloxzuh_max_uid: 'alice'}, transaction_amount: 45, currency_id: 'BRL', payment_method_id: 'pix', live_mode: true, status: 'approved', date_approved: new Date().toISOString()};
  for (const patch of [{transaction_amount: 1}, {currency_id: 'USD'}, {metadata: {bloxzuh_max_uid: 'bob'}}, {external_reference: 'another'}, {id: 2}, {payment_method_id: 'credit_card'}]) {
    assert.throws(() => maxPaymentState({...valid, ...patch}, record), /não corresponde/);
  }
});
test('Sandbox payments do not activate production entitlements', async () => {
  const f = fixture(), invoice = await f.checkout(); f.approve(invoice.body.paymentId, {live_mode: false});
  const checked = await f.call('payment?id=' + invoice.body.paymentId);
  assert.equal(checked.body.status, 'test_payment'); assert.equal(checked.body.member.active, false);
});
test('Refund webhook revokes benefits and leaves configuration stored', async () => {
  const f = fixture(), invoice = await f.checkout(); f.approve(invoice.body.paymentId);
  await f.call('payment?id=' + invoice.body.paymentId);
  const schedule = Array.from({length: 7}, () => ({open: true, start: '09:00', end: '18:00'}));
  assert.equal((await f.call('profile', {shopName: 'Alice Store', cover: '', schedule, offlineMessage: 'Voltamos amanhã'}, 'alice', 'PUT')).status, 200);
  Object.assign(f.payments.get(invoice.body.paymentId), {status: 'refunded', transaction_amount_refunded: 45});
  await f.call('webhook', {data: {id: invoice.body.paymentId}}, null);
  const member = await f.call('public?uid=alice', null, null);
  assert.equal(member.body.active, false); assert.equal(member.body.shopName, undefined);
  const me = await f.call('me'); assert.equal(me.body.settings.shopName, 'Alice Store');
  assert.equal((await f.call('profile', {shopName: 'changed', cover: '', schedule}, 'alice', 'PUT')).status, 403);
});
test('Profile edits require an active paid subscription, even with forged local state', async () => {
  const f = fixture();
  const schedule = Array.from({length: 7}, () => ({open: false}));
  assert.equal((await f.call('profile', {shopName: 'Fake MAX', schedule, plan: 'max', active: true}, 'alice', 'PUT')).status, 403);
});
test('A late approved response cannot reactivate a refunded payment', async () => {
  const f = fixture(), invoice = await f.checkout(); f.approve(invoice.body.paymentId);
  await f.call('payment?id=' + invoice.body.paymentId);
  Object.assign(f.payments.get(invoice.body.paymentId), {status: 'refunded', transaction_amount_refunded: 45});
  await f.call('webhook', {data: {id: invoice.body.paymentId}}, null);
  Object.assign(f.payments.get(invoice.body.paymentId), {status: 'approved', transaction_amount_refunded: 0});
  const stale = await f.call('payment?id=' + invoice.body.paymentId);
  assert.equal(stale.body.status, 'refunded'); assert.equal(stale.body.member.active, false);
});
test('Invalid or missing Firebase session is rejected', async () => {
  const f = fixture();
  assert.equal((await f.call('me', null, null)).status, 401);
  const request = new Request('https://worker.example/max/me', {headers: {Authorization: 'Bearer ' + token('alice', 'other-project')}});
  assert.equal((await handleMaxRequest(request, f.env, f.fetcher)).status, 401);
});
test('An unverified JWT payload cannot bypass Firebase token validation', async () => {
  const f = fixture();
  const request = new Request('https://worker.example/max/me', {headers: {Authorization: 'Bearer ' + token('alice')}});
  const response = await handleMaxRequest(request, f.env, async () => Response.json({error: {message: 'INVALID_ID_TOKEN'}}, {status: 400}));
  assert.equal(response.status, 401);
});
test('Combined deployment rejects unauthenticated legacy Pix while preserving MAX configuration', async () => {
  const code = fs.readFileSync(new URL('../workers/mp-pix.js', import.meta.url), 'utf8');
  const worker = (await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'))).default;
  const home = await worker.fetch(new Request('https://worker.example/market/health'), {}, {});
  assert.equal((await home.json()).service, 'bloxzuh-market');
  const create = await worker.fetch(new Request('https://worker.example/create-pix', {method: 'POST', body: '{}'}), {}, {});
  assert.equal(create.status, 401);
  const webhook = await worker.fetch(new Request('https://worker.example/webhook', {method: 'POST', body: '{}'}), {}, {});
  assert.equal((await webhook.json()).ok, true);
  const config = await worker.fetch(new Request('https://worker.example/max/config'), {}, {});
  assert.equal((await config.json()).salesEnabled, false);
});
test('Closed launch flag and missing terms prevent payment creation', async () => {
  const f = fixture(); f.env.MAX_SALES_ENABLED = 'false';
  assert.equal((await f.checkout()).status, 503); assert.equal(f.created, 0);
  f.env.MAX_SALES_ENABLED = 'true';
  assert.equal((await f.call('checkout', {cpf: '11144477735', requestId: crypto.randomUUID()})).status, 400);
  assert.equal(f.created, 0);
});
test('Profile validation rejects unsafe images, invalid times and excessive text', () => {
  const base = {shopName: 'Loja', schedule: Array.from({length: 7}, () => ({open: false})), cover: '', offlineMessage: ''};
  assert.equal(maxProfileInput(base).shopName, 'Loja');
  assert.throws(() => maxProfileInput({...base, cover: 'javascript:alert(1)'}), /capa/);
  assert.throws(() => maxProfileInput({...base, shopName: 'x'.repeat(41)}), /nome/);
  assert.throws(() => maxProfileInput({...base, offlineMessage: 'x'.repeat(501)}), /mensagem/);
  assert.throws(() => maxProfileInput({...base, schedule: Array.from({length: 7}, () => ({open: true, start: '18:00', end: '09:00'}))}), /encerramento/);
});


test('Administrative test access unlocks benefits only for its UID without payments', async () => {
  const f = fixture(); await f.call('me');
  const now = Date.now(), end = now + 7 * 86400000;
  f.db.sql.prepare('INSERT INTO max_test_grants VALUES (?, ?, ?, ?, NULL, ?)').run('alice', now - 1000, end, 'administrative_test', now);
  const me = await f.call('me');
  assert.equal(me.body.member.active, true);
  assert.equal(me.body.member.testAccess, true);
  assert.equal(me.body.member.expiresAt, end);
  assert.deepEqual(me.body.payments, []);
  assert.equal(f.created, 0);
  assert.equal((await f.call('me', null, 'bob')).body.member.active, false);
  const schedule = Array.from({length: 7}, () => ({open: false, start: '09:00', end: '18:00'}));
  assert.equal((await f.call('profile', {shopName: 'Test store', cover: '', schedule, offlineMessage: ''}, 'alice', 'PUT')).status, 200);
  assert.equal((await f.call('public?uid=alice', null, null)).body.shopName, 'Test store');
  assert.equal((await f.call('test-grants', {uid: 'bob', expiresAt: end})).status, 404);
});

test('Expired, future, and revoked administrative grants cannot unlock MAX', async () => {
  const f = fixture(); await f.call('me');
  const now = Date.now();
  const insert = f.db.sql.prepare('INSERT OR REPLACE INTO max_test_grants VALUES (?, ?, ?, ?, ?, ?)');
  for (const [start, end, revoked] of [[now - 2000, now - 1000, null], [now + 1000, now + 86400000, null], [now - 1000, now + 86400000, now]]) {
    insert.run('alice', start, end, 'administrative_test', revoked, now);
    assert.equal((await f.call('me')).body.member.active, false);
    assert.equal((await f.call('profile', {shopName: 'Test'}, 'alice', 'PUT')).status, 403);
  }
});

test('Test grants never extend paid periods or survive their own revocation', async () => {
  const f = fixture(), invoice = await f.checkout(); f.approve(invoice.body.paymentId);
  const paid = await f.call('payment?id=' + invoice.body.paymentId);
  const now = Date.now();
  f.db.sql.prepare('INSERT INTO max_test_grants VALUES (?, ?, ?, ?, NULL, ?)').run('alice', now - 1000, now + MAX_PERIOD * 2, 'administrative_test', now);
  const me = await f.call('me');
  assert.equal(me.body.member.expiresAt, paid.body.member.expiresAt);
  assert.equal(me.body.member.testAccess, undefined);
  f.db.sql.prepare('UPDATE max_test_grants SET revoked_at = ? WHERE uid = ?').run(now, 'alice');
  assert.equal((await f.call('me')).body.member.expiresAt, paid.body.member.expiresAt);
});


test('Intro trial grants exactly 10 days to the authenticated UID without CPF or payment', async () => {
  const f = fixture(), before = Date.now();
  assert.equal((await f.call('me')).body.trialEligible, true);
  const one = await f.call('trial', {uid: 'bob', days: 999, expiresAt: 9999999999999});
  assert.equal(one.status, 200);
  assert.equal(one.body.member.active, true);
  assert.equal(one.body.member.testAccess, true);
  assert.equal(one.body.member.uid, 'alice');
  const grant = f.db.sql.prepare('SELECT * FROM max_test_grants WHERE uid = ?').get('alice');
  assert.equal(grant.expires_at - grant.starts_at, 10 * 86400000);
  assert.ok(grant.starts_at >= before && grant.starts_at <= Date.now());
  assert.equal((await f.call('me')).body.trialEligible, false);
  assert.equal((await f.call('me', null, 'bob')).body.member.active, false);
  assert.equal((await f.call('trial', {}, null)).status, 401);
  assert.deepEqual((await f.call('me')).body.payments, []);
  assert.equal(f.created, 0);
  const two = await f.call('trial', {});
  assert.equal(two.status, 200);
  assert.equal(two.body.member.expiresAt, one.body.member.expiresAt);
});

test('Expired or revoked trials cannot restart and continue blocking premium writes', async () => {
  const f = fixture(); await f.call('trial', {});
  f.db.sql.prepare('UPDATE max_test_grants SET expires_at = ?').run(Date.now() - 1000);
  assert.equal((await f.call('trial', {})).status, 409);
  assert.equal((await f.call('me')).body.member.active, false);
  assert.equal((await f.call('profile', {shopName: 'Expired'}, 'alice', 'PUT')).status, 403);
  f.db.sql.prepare('UPDATE max_test_grants SET expires_at = ?, revoked_at = ?').run(Date.now() + 86400000, Date.now());
  assert.equal((await f.call('trial', {})).status, 409);
});

test('Prior paid history and administrative grants cannot claim an introductory trial', async () => {
  const f = fixture(), invoice = await f.checkout(); f.approve(invoice.body.paymentId);
  await f.call('payment?id=' + invoice.body.paymentId);
  assert.equal((await f.call('trial', {})).status, 409);
  f.db.sql.prepare("UPDATE max_payments SET status = 'refunded'").run();
  assert.equal((await f.call('trial', {})).status, 409);
  assert.equal((await f.call('me')).body.trialEligible, false);
  const g = fixture(); await g.call('me'); const now = Date.now();
  g.db.sql.prepare('INSERT INTO max_test_grants VALUES (?, ?, ?, ?, NULL, ?)').run('alice', now - 1000, now + 86400000, 'administrative_test_7days', now);
  assert.equal((await g.call('trial', {})).status, 409);
  assert.equal((await g.call('me')).body.trialEligible, false);
});

test('Trial access blocks purchase without creating an intent or charging; expiry unlocks purchase', async () => {
  const f = fixture(); await f.call('trial', {});
  assert.equal((await f.checkout()).status,409); assert.equal(f.created,0);
  assert.equal(f.db.sql.prepare('SELECT count(*) AS n FROM max_intents').get().n,0);
  f.db.sql.prepare('UPDATE max_test_grants SET expires_at = ? WHERE uid = ?').run(Date.now()-1000,'alice');
  const invoice = await f.checkout(); assert.equal(invoice.status,200); f.approve(invoice.body.paymentId);
  const paid = await f.call('payment?id=' + invoice.body.paymentId);
  const approval = Date.parse(f.payments.get(invoice.body.paymentId).date_approved);
  assert.equal(paid.body.member.expiresAt, approval + MAX_PERIOD);
  assert.equal(paid.body.member.testAccess, undefined);
});

test('Administrative test access also blocks checkout for that UID while other accounts can buy',async()=>{
  const f=fixture(); await f.call('me');const now=Date.now();
  f.db.sql.prepare('INSERT INTO max_test_grants VALUES (?, ?, ?, ?, NULL, ?)').run('alice',now-1000,now+86400000,'administrative_test',now);
  assert.equal((await f.checkout()).status,409);assert.equal(f.created,0);
  const other=await f.call('checkout',{cpf:'11144477735',requestId:crypto.randomUUID(),acceptedTerms:true},'bob');
  assert.equal(other.status,200);assert.equal(f.created,1);
});

test('Store theme saves per authenticated account and survives legacy profile updates', async () => {
  const f = fixture(); await f.call('trial', {});
  const schedule = Array.from({length: 7}, () => ({open: false, start: '09:00', end: '18:00'}));
  const theme = {accent: '#60a5fa', backgroundDesktop: 'data:image/jpeg;base64,YWJj', backgroundMobile: 'data:image/png;base64,YWJj'};
  const base = {shopName: 'Alice theme', cover: '', schedule, offlineMessage: ''};
  assert.equal((await f.call('profile', {...base, theme, uid:'bob'}, 'alice','PUT')).status,200);
  assert.deepEqual((await f.call('me')).body.settings.theme,theme);
  assert.deepEqual((await f.call('public?uid=alice',null,null)).body.theme,theme);
  assert.equal((await f.call('public?uid=bob',null,null)).body.theme,undefined);
  await f.call('profile',{...base,shopName:'Updated name'},'alice','PUT');
  assert.deepEqual((await f.call('me')).body.settings.theme,theme);
  await f.call('profile',{...base,theme:{accent:'#a78bfa',backgroundDesktop:'',backgroundMobile:''}},'alice','PUT');
  assert.equal((await f.call('me')).body.settings.theme.backgroundDesktop,'');
});

test('Expired MAX hides store theme publicly but preserves settings for renewal', async () => {
  const f = fixture(); await f.call('trial',{});
  const theme = {accent:'#f472b6',backgroundDesktop:'',backgroundMobile:''};
  const schedule = Array.from({length:7},()=>({open:false,start:'09:00',end:'18:00'}));
  await f.call('profile',{shopName:'Alice',cover:'',schedule,offlineMessage:'',theme},'alice','PUT');
  f.db.sql.prepare('UPDATE max_test_grants SET expires_at = ?').run(Date.now()-1000);
  assert.equal((await f.call('public?uid=alice',null,null)).body.theme,undefined);
  assert.deepEqual((await f.call('me')).body.settings.theme,theme);
  assert.equal((await f.call('profile',{shopName:'Alice',schedule,theme},'alice','PUT')).status,403);
});

test('Theme validation rejects CSS injection, external/SVG backgrounds and oversize files', async () => {
  const f = fixture(); await f.call('trial',{});
  const schedule = Array.from({length:7},()=>({open:false,start:'09:00',end:'18:00'}));
  const base = {shopName:'Alice',cover:'',schedule,offlineMessage:''};
  for (const theme of [{accent:'red;display:none'}, {accent:'#123'}, {accent:'#123456',backgroundDesktop:'https://example.test/bg.jpg'}, {accent:'#123456',backgroundMobile:'data:image/svg+xml;base64,YWJj'}, {accent:'#123456',backgroundDesktop:'data:image/jpeg;base64,'+'A'.repeat(500000)}]) {
    assert.equal((await f.call('profile',{...base,theme},'alice','PUT')).status,400);
  }
  assert.equal((await f.call('me')).body.settings,null);
});


test('Panel color and transparency persist per account and survive older clients', async () => {
  const f=fixture(); await f.call('trial',{});
  const schedule=Array.from({length:7},()=>({open:false,start:'09:00',end:'18:00'}));
  const body={shopName:'Panels',cover:'',schedule,offlineMessage:''};
  for (const transparency of [0,50,100]) {
    await f.call('profile',{...body,theme:{accent:'#60a5fa',panelColor:'#FFFFFF',panelTransparency:transparency}},'alice','PUT');
    const member=(await f.call('public?uid=alice',null,null)).body;
    assert.equal(member.theme.panelColor,'#ffffff');
    assert.equal(member.theme.panelTransparency,transparency);
  }
  await f.call('profile',{...body,theme:{accent:'#f472b6',backgroundDesktop:'',backgroundMobile:''}},'alice','PUT');
  assert.equal((await f.call('me')).body.settings.theme.panelTransparency,100);
  assert.equal((await f.call('me')).body.settings.theme.panelColor,'#ffffff');
  for (const theme of [{panelColor:'red;opacity:0'}, {panelTransparency:-1}, {panelTransparency:101}, {panelTransparency:'50'}, {panelTransparency:0.5}]) {
    assert.equal((await f.call('profile',{...body,theme},'alice','PUT')).status,400);
  }
  assert.equal((await f.call('me',null,'bob')).body.member.active,false);
});
