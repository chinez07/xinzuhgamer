// JavaScript / max-core.mjs / Cloudflare Workers + D1 / Clube MAX Bloxzuh.
export const MAX_PRICE = 45;
export const MAX_TRIAL_PERIOD = 10 * 24 * 60 * 60 * 1000;
export const MAX_PERIOD = 30 * 24 * 60 * 60 * 1000;
const PROJECT = 'xinzuhgamer-87ff5';
const FIREBASE_KEY = 'AIzaSyCaBMtonCi3KKKCvr8MuaMbsNOC14960Is';
const initialized = new WeakMap();
const dedicatedMaxPrefix = 'MAX-DEDICATED:';
const maxOrderPrefix = 'MAX-ORDER:';
const maxTestOrderPrefix = maxOrderPrefix + 'QA-';
const maxTestPrice = 2;
const dedicatedMaxWebhook = '/max/webhook/dedicated';
const paymentIdPattern = /^\d{1,32}$/;
const orderIdPattern = /^ORD[A-Z0-9]{8,61}$/i;
const maxPixDuration = 30 * 60_000;
const maxOpenStatuses = "'pending', 'in_process', 'authorized'";

function maxError(message, status = 400) {throw Object.assign(new Error(message), {status});}
function maxJSON(value, status = 200) {
  return new Response(JSON.stringify(value), {status, headers: {
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization'
  }});
}
async function maxInit(db) {
  if (!db) maxError('O Clube MAX ainda está sendo preparado.', 503);
  if (!initialized.has(db)) {
    const ready = db.batch([
      db.prepare('CREATE TABLE IF NOT EXISTS max_intents (reference TEXT PRIMARY KEY, uid TEXT NOT NULL, request_id TEXT NOT NULL, created_at INTEGER NOT NULL, payment_id TEXT UNIQUE, UNIQUE(uid, request_id))'),
      db.prepare('CREATE TABLE IF NOT EXISTS max_payments (payment_id TEXT PRIMARY KEY, uid TEXT NOT NULL, reference TEXT NOT NULL UNIQUE, status TEXT NOT NULL, paid_at INTEGER, created_at INTEGER NOT NULL, live INTEGER NOT NULL DEFAULT 0)'),
      db.prepare('CREATE INDEX IF NOT EXISTS max_payments_user ON max_payments(uid)'),
      db.prepare("CREATE TABLE IF NOT EXISTS max_profiles (uid TEXT PRIMARY KEY, shop_name TEXT NOT NULL DEFAULT '', cover TEXT NOT NULL DEFAULT '', schedule_json TEXT NOT NULL DEFAULT '[]', offline_message TEXT NOT NULL DEFAULT '', updated_at INTEGER NOT NULL)"),
      db.prepare("CREATE TABLE IF NOT EXISTS max_test_grants (uid TEXT PRIMARY KEY, starts_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, reason TEXT NOT NULL, revoked_at INTEGER, created_at INTEGER NOT NULL)"),
      db.prepare("CREATE TABLE IF NOT EXISTS max_themes (uid TEXT PRIMARY KEY, theme_json TEXT NOT NULL, updated_at INTEGER NOT NULL)")
    ]).catch(e => {initialized.delete(db); throw e;});
    initialized.set(db, ready);
  }
  await initialized.get(db);
}
export function maxMembership(events, now = Date.now()) {
  const unique = new Map();
  for (const event of events) unique.set(String(event.payment_id), event);
  let expiresAt = 0;
  const eligible = [...unique.values()].filter(e => e.status === 'approved' && e.live === 1 && Number.isFinite(e.paid_at) && e.paid_at > 0)
    .sort((a, b) => a.paid_at - b.paid_at || String(a.payment_id).localeCompare(String(b.payment_id)));
  for (const event of eligible) expiresAt = Math.max(expiresAt, event.paid_at) + MAX_PERIOD;
  return {active: expiresAt > now, expiresAt: expiresAt || null};
}
async function maxMember(db, uid) {
  const {results} = await db.prepare('SELECT payment_id, status, live, paid_at FROM max_payments WHERE uid = ?').bind(uid).all();
  const paid = maxMembership(results);
  // A courtesy test never extends, fabricates or changes a paid period.
  if (paid.active) return paid;
  const grant = await db.prepare('SELECT starts_at, expires_at, revoked_at FROM max_test_grants WHERE uid = ?').bind(uid).first();
  const now = Date.now();
  if (grant && grant.revoked_at === null && Number.isFinite(grant.starts_at) && Number.isFinite(grant.expires_at) && grant.starts_at <= now && grant.expires_at > now) {
    return {active: true, expiresAt: grant.expires_at, testAccess: true};
  }
  return paid;
}
export async function maxReadMember(db, uid) {
  await maxInit(db);
  return maxMember(db, uid);
}
async function maxTrialEligible(db, uid) {
  const used = await db.prepare('SELECT uid FROM max_test_grants WHERE uid = ?').bind(uid).first();
  const paid = await db.prepare('SELECT payment_id FROM max_payments WHERE uid = ? AND paid_at IS NOT NULL LIMIT 1').bind(uid).first();
  return !used && !paid;
}
export async function maxUser(request, fetcher, env = {}) {
  const project = env.FIREBASE_PROJECT_ID || PROJECT;
  const apiKey = env.FIREBASE_AUTH_API_KEY || (project === PROJECT ? FIREBASE_KEY : '');
  if (!apiKey) maxError('A autenticação está temporariamente indisponível.', 503);
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token || token.length > 15000) maxError('Entre na sua conta para continuar.', 401);
  let claims;
  try {claims = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));} catch {maxError('Sessão inválida. Entre novamente.', 401);}
  if (claims.aud !== project || claims.iss !== 'https://securetoken.google.com/' + project || !claims.sub) maxError('Sessão inválida.', 401);
  const response = await fetcher('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + encodeURIComponent(apiKey), {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({idToken: token})
  });
  const data = await response.json();
  const user = data.users && data.users[0];
  if (!response.ok || !user || user.localId !== claims.sub || user.disabled) maxError('Sua sessão expirou. Entre novamente.', 401);
  return {uid: user.localId, email: user.email || '', emailVerified: user.emailVerified===true, name: user.displayName || 'Assinante GoathStore'};
}
export function maxValidCPF(value) {
  const cpf = String(value || '').replace(/\D/g, '');
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1+$/.test(cpf)) return false;
  for (let length = 9; length <= 10; length++) {
    let sum = 0;
    for (let i = 0; i < length; i++) sum += Number(cpf[i]) * (length + 1 - i);
    const digit = (sum * 10 % 11) % 10;
    if (digit !== Number(cpf[length])) return false;
  }
  return true;
}
export function maxThemeInput(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) maxError('Tema da loja inválido.');
  const accent = String(value.accent || '#a78bfa');
  if (!/^#[0-9a-f]{6}$/i.test(accent)) maxError('Escolha uma cor válida para a loja.');
  const backgrounds = {};
  for (const key of ['backgroundDesktop', 'backgroundMobile']) {
    const image = String(value[key] || '');
    if (image.length > 500000 || (image && !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image))) maxError('O fundo deve ser JPG, PNG ou WebP de até 500 KB após a compressão.');
    backgrounds[key] = image;
  }
  const panels = {};
  if (value.panelColor !== undefined) {
    if (typeof value.panelColor !== 'string' || !/^#[0-9a-f]{6}$/i.test(value.panelColor)) maxError('Escolha uma cor válida para os painéis.');
    panels.panelColor = value.panelColor.toLowerCase();
  }
  if (value.panelTransparency !== undefined) {
    if (typeof value.panelTransparency !== 'number' || !Number.isInteger(value.panelTransparency) || value.panelTransparency < 0 || value.panelTransparency > 100) maxError('A transparência deve estar entre 0% e 100%.');
    panels.panelTransparency = value.panelTransparency;
  }
  return {accent: accent.toLowerCase(), ...backgrounds, ...panels};
}
async function maxReadTheme(db, uid) {
  const row = await db.prepare('SELECT theme_json FROM max_themes WHERE uid = ?').bind(uid).first();
  return row ? JSON.parse(row.theme_json) : {accent: '#a78bfa', backgroundDesktop: '', backgroundMobile: ''};
}
export function maxProfileInput(body) {
  const shopName = String(body.shopName || '').trim();
  const cover = String(body.cover || '');
  const offlineMessage = String(body.offlineMessage || '').trim();
  if (!shopName || shopName.length > 40) maxError('O nome da loja deve ter entre 1 e 40 caracteres.');
  if (offlineMessage.length > 500) maxError('A mensagem de ausência deve ter até 500 caracteres.');
  if (cover.length > 350000 || (cover && !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(cover))) maxError('Envie uma capa em JPG, PNG ou WebP de até 350 KB após a compressão.');
  const schedule = body.schedule;
  if (!Array.isArray(schedule) || schedule.length !== 7) maxError('Informe os horários dos sete dias da semana.');
  const clean = schedule.map(day => {
    if (!day || typeof day.open !== 'boolean') maxError('Horário inválido.');
    if (!day.open) return {open: false, start: '09:00', end: '18:00'};
    const valid = value => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
    if (!valid(day.start) || !valid(day.end) || day.start >= day.end) maxError('O horário de encerramento deve ser posterior ao de abertura.');
    return {open: true, start: day.start, end: day.end};
  });
  return {shopName, cover, offlineMessage, schedule: clean, ...(body.theme === undefined ? {} : {theme: maxThemeInput(body.theme)})};
}
async function maxPublic(db, uid, compact = false) {
  const member = await maxMember(db, uid);
  if (!member.active) return {uid, ...member};
  if (compact) {
    const brief = await db.prepare('SELECT shop_name FROM max_profiles WHERE uid = ?').bind(uid).first();
    return {uid, ...member, shopName: brief?.shop_name || ''};
  }
  const row = await db.prepare('SELECT shop_name, cover, schedule_json, offline_message FROM max_profiles WHERE uid = ?').bind(uid).first();
  return {uid, ...member, shopName: row?.shop_name || '', cover: row?.cover || '',
    schedule: row ? JSON.parse(row.schedule_json) : [], offlineMessage: row?.offline_message || '', theme: await maxReadTheme(db, uid)};
}
function maxSalesEnabled(env) {
  const dedicated = env.MAX_MP_USE_DEDICATED_ACCOUNT === 'true';
  const token = dedicated ? env.MAX_MP_ACCESS_TOKEN : env.MP_ACCESS_TOKEN;
  return !!env.MAX_DB && env.MAX_SALES_ENABLED === 'true' && !!token && !token.startsWith('TEST-') &&
    (!dedicated || (token !== env.MP_ACCESS_TOKEN && !!env.MAX_MP_WEBHOOK_SECRET && paymentIdPattern.test(env.MAX_MP_ACCOUNT_ID || '')));
}

function maxIsDedicated(reference) {
  return reference.startsWith(dedicatedMaxPrefix) || reference.startsWith(maxOrderPrefix);
}

function maxOrderExternalReference(reference) {
  return reference.replace(':', '_');
}

function maxOrderPrice(reference) {
  return reference.startsWith(maxTestOrderPrefix) ? maxTestPrice : MAX_PRICE;
}

function maxPublicPrice(env) {
  const endsAt = env.MAX_PUBLIC_OFFER_UNTIL || '';
  return env.MAX_MP_USE_DEDICATED_ACCOUNT === 'true' && /^\d{13}$/.test(endsAt) && Number(endsAt) > Date.now()
    ? maxTestPrice : MAX_PRICE;
}

async function maxCheckoutPrice(env, user) {
  const publicPrice = maxPublicPrice(env);
  if (publicPrice !== MAX_PRICE) return publicPrice;
  const offer = /^([a-f0-9]{64}):(\d{13})$/.exec(env.MAX_CHECKOUT_TEST_OFFER || '');
  if (!offer || Date.now() >= Number(offer[2]) || !user.emailVerified || !user.email ||
      env.MAX_MP_USE_DEDICATED_ACCOUNT !== 'true') return MAX_PRICE;
  const email = new TextEncoder().encode(user.email.trim().toLowerCase());
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', email));
  const hash = [...digest].map(value => value.toString(16).padStart(2, '0')).join('');
  return hash === offer[1] ? maxTestPrice : MAX_PRICE;
}

function maxMPToken(env, reference) {
  const token = maxIsDedicated(reference) ? env.MAX_MP_ACCESS_TOKEN : env.MP_ACCESS_TOKEN;
  if (!token) maxError('A conta deste Pix está temporariamente indisponível.', 503);
  return token;
}

async function maxMPRequest(fetcher, url, options, operation, errorMessage, errorStatus = 502) {
  let response;
  try {
    response = await fetcher(url, {...options, headers:{Accept:'application/json', ...options.headers}, redirect:'manual'});
    if (response.ok) {
      const data = await response.json();
      if (data && typeof data === 'object' && !Array.isArray(data)) return data;
    }
    console.warn('max_mercado_pago_failure',{operation,httpStatus:response.status});
  } catch (error) {
    console.warn('max_mercado_pago_failure',{operation,httpStatus:response?.status || 0,kind:error?.name || 'Error'});
  }
  maxError(errorMessage,errorStatus);
}

async function maxMP(env, fetcher, record) {
  const token = maxMPToken(env, record.reference);
  const resource = record.reference.startsWith(maxOrderPrefix) ? 'orders' : 'payments';
  return maxMPRequest(fetcher,'https://api.mercadopago.com/v1/' + resource + '/' + encodeURIComponent(record.payment_id),
    {headers: {Authorization: 'Bearer ' + token}},'consultar_pix','Não foi possível consultar o Pix no Mercado Pago. Tente novamente.');
}

async function maxDedicatedAccountMatches(env, fetcher, token) {
  if (!paymentIdPattern.test(env.MAX_MP_ACCOUNT_ID || '') || !env.MAX_MP_WEBHOOK_SECRET ||
      token === env.MP_ACCESS_TOKEN || token.startsWith('TEST-')) maxError('Os pagamentos do Plano MAX estão temporariamente indisponíveis.', 503);
  const account = await maxMPRequest(fetcher,'https://api.mercadolibre.com/users/me',{headers:{Authorization:'Bearer ' + token}},
    'validar_conta','Não foi possível validar a conta recebedora no Mercado Pago. Tente novamente.',503);
  if (String(account.id) !== env.MAX_MP_ACCOUNT_ID) {
    console.warn('max_mercado_pago_failure',{operation:'validar_conta',reason:'conta_divergente'});
    maxError('A conta recebedora configurada para o Plano MAX não foi confirmada.',503);
  }
}

async function maxWebhookSignatureValid(request, env, id) {
  if (!env.MAX_MP_WEBHOOK_SECRET || !(paymentIdPattern.test(id) || orderIdPattern.test(id))) return false;
  const signature = new URLSearchParams((request.headers.get('x-signature') || '').split(',').map(part => part.trim()).join('&'));
  const timestamp = signature.get('ts') || '', digest = signature.get('v1') || '';
  const requestId = request.headers.get('x-request-id') || '';
  if (!/^\d{10,13}$/.test(timestamp) || !/^[a-f\d]{64}$/i.test(digest) || !/^[A-Za-z\d_-]{1,128}$/.test(requestId)) return false;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(env.MAX_MP_WEBHOOK_SECRET), {name: 'HMAC', hash: 'SHA-256'}, false, ['verify']);
  const bytes = Uint8Array.from(digest.match(/../g), pair => parseInt(pair, 16));
  const verify = resource => crypto.subtle.verify('HMAC', key, bytes, encoder.encode(`id:${resource};request-id:${requestId};ts:${timestamp};`));
  const normalized = id.toLowerCase();
  return await verify(normalized) || (normalized !== id && await verify(id));
}

export function maxPaymentState(payment, record, allowTest = false, accountId = '') {
  if (String(payment.id) !== String(record.payment_id) || payment.external_reference !== record.reference ||
      payment.metadata?.bloxzuh_max_uid !== record.uid || Number(payment.transaction_amount) !== MAX_PRICE ||
      payment.currency_id !== 'BRL' || payment.payment_method_id !== 'pix' ||
      (accountId && String(payment.collector_id) !== accountId)) maxError('O pagamento não corresponde à assinatura.', 409);
  let status = payment.status;
  const live = payment.live_mode === true || (allowTest && payment.live_mode === false);
  if (status === 'approved' && !live) status = 'test_payment';
  if (Number(payment.transaction_amount_refunded) > 0) status = 'refunded';
  const paidAt = Date.parse(payment.date_approved || '');
  if (status === 'approved' && (!Number.isFinite(paidAt) || paidAt <= 0 || paidAt > Date.now() + 300000)) maxError('Data de aprovação inválida.', 409);
  return {status, live: live ? 1 : 0, paidAt: Number.isFinite(paidAt) ? paidAt : null};
}
function maxOrderState(order, record, accountId, liveEvent = false) {
  const price = maxOrderPrice(record.reference);
  const payments = order.transactions?.payments;
  const payment = Array.isArray(payments) && payments.length === 1 ? payments[0] : null;
  if (!orderIdPattern.test(order.id) || order.id !== record.payment_id || order.external_reference !== maxOrderExternalReference(record.reference) ||
      String(order.user_id) !== accountId || order.country_code !== 'BRA' || order.type !== 'online' ||
      Number(order.total_amount) !== price || Number(payment?.amount) !== price ||
      payment.payment_method?.id !== 'pix' || payment.payment_method?.type !== 'bank_transfer') {
    maxError('O pagamento não corresponde à assinatura.', 409);
  }
  const statusIs = (status, detail = status) => [order, payment].some(item => item.status === status || item.status_detail === detail);
  const method = payment.payment_method;
  const sandboxTicket = /^https:\/\/[^/]+\/sandbox(?:\/|$)/i.test(method.ticket_url || '');
  if (order.live_mode === false || /^ORDTST/i.test(order.id) || sandboxTicket) return {status: 'test_payment', live: 0, paidAt: null};
  if (statusIs('charged_back') || order.transactions.chargebacks?.length) return {status: 'charged_back', live: 0, paidAt: null};
  if (statusIs('refunded') || statusIs('partially_refunded') || order.transactions.refunds?.some(refund => refund.status === 'processed')) {
    return {status: 'refunded', live: 0, paidAt: null};
  }
  if (statusIs('expired')) return {status: 'expired', live: 0, paidAt: null};
  if (statusIs('canceled')) return {status: 'cancelled', live: 0, paidAt: null};
  if (statusIs('failed')) return {status: 'rejected', live: 0, paidAt: null};
  const approved = [order, payment].every(item => item.status === 'processed' && item.status_detail === 'accredited');
  // Orders may omit live_mode in an authenticated lookup. A bank-issued Pix E2E ID
  // on the validated order identifies a completed transfer outside the sandbox.
  const hasPixTransfer = /^(?:PIX)?E\d{20}[A-Z0-9]{11}$/i.test(method.e2e_id || '');
  if (!approved || !(liveEvent || record.live === 1 || order.live_mode === true || hasPixTransfer)) return {status: 'pending', live: 0, paidAt: null};
  if (Number(order.total_paid_amount) !== price || Number(payment.paid_amount) !== price) {
    maxError('O valor pago não corresponde à assinatura.', 409);
  }
  const paidAt = Date.parse(order.last_updated_date || '');
  if (!Number.isFinite(paidAt) || paidAt <= 0 || paidAt > Date.now() + 300000) maxError('Data de aprovação inválida.', 409);
  return {status: 'approved', live: 1, paidAt};
}

function maxProviderState(env, record, payment, liveEvent) {
  const dedicated = maxIsDedicated(record.reference);
  if (dedicated && !paymentIdPattern.test(env.MAX_MP_ACCOUNT_ID || '')) maxError('A conta deste Pix está temporariamente indisponível.', 503);
  if (record.reference.startsWith(maxOrderPrefix)) return maxOrderState(payment, record, env.MAX_MP_ACCOUNT_ID, liveEvent);
  return maxPaymentState(payment, record, !dedicated && env.MAX_ALLOW_TEST_PAYMENTS === 'true', dedicated ? env.MAX_MP_ACCOUNT_ID : '');
}

async function maxSync(db, env, record, payment, liveEvent = false) {
  const state = maxProviderState(env, record, payment, liveEvent);
  const orders = record.reference.startsWith(maxOrderPrefix);
  const waitingForTransfer = orders ? payment.status_detail === 'waiting_transfer' && payment.transactions.payments[0].status_detail === 'waiting_transfer' : payment.status === 'pending';
  if (state.status === 'pending' && waitingForTransfer && Date.parse(maxPixExpiration(payment, orders)) <= Date.now()) state.status = 'expired';
  // Uma consulta antiga não pode reativar um pagamento já estornado.
  await db.prepare(`UPDATE max_payments SET status = ?, live = ?, paid_at = COALESCE(paid_at, ?) WHERE payment_id = ? AND NOT (status IN ('refunded', 'charged_back') AND ? NOT IN ('refunded', 'charged_back')) AND NOT (status = 'approved' AND ? IN (${maxOpenStatuses}, 'test_payment', 'expired')) AND NOT (status = 'expired' AND ? IN (${maxOpenStatuses}))`)
    .bind(state.status, state.live, state.paidAt, record.payment_id, state.status, state.status, state.status).run();
  const saved = await db.prepare('SELECT status, live, paid_at FROM max_payments WHERE payment_id = ?').bind(record.payment_id).first();
  return {status: saved.status, live: saved.live, paidAt: saved.paid_at};
}

function maxPixExpiration(payment, orders) {
  const expiry = (orders ? payment.transactions.payments[0]?.date_of_expiration : null) || payment.date_of_expiration;
  const created = orders ? Date.parse(payment.created_date || '') : NaN;
  return expiry || (Number.isFinite(created) ? new Date(created + maxPixDuration).toISOString() : null);
}

function maxPixDetails(payment, orders, status) {
  const pix = orders ? payment.transactions.payments[0] : null;
  const transaction = pix?.payment_method || payment.point_of_interaction?.transaction_data || {};
  const expiresAt = maxPixExpiration(payment,orders);
  const expiration = Date.parse(expiresAt || '');
  const payable = status === 'pending' && (!Number.isFinite(expiration) || expiration > Date.now());
  return {expiresAt,qrCode:payable ? transaction.qr_code || '' : '',qrBase64:payable ? transaction.qr_code_base64 || '' : ''};
}

async function maxRefreshOpenPix(db,env,fetcher,uid) {
  const {results} = await db.prepare(`SELECT * FROM max_payments WHERE uid = ? AND status IN (${maxOpenStatuses}) AND created_at <= ? ORDER BY created_at ASC LIMIT 10`)
    .bind(uid,Date.now()-maxPixDuration).all();
  for (const record of results) {
    try {await maxSync(db,env,record,await maxMP(env,fetcher,record));}
    catch (error) {if (!error.status) throw error;}
  }
}
async function maxCheckout(request, env, user, fetcher) {
  if (!maxSalesEnabled(env)) maxError('As assinaturas MAX ainda não foram abertas.', 503);
  const body = await request.json();
  if (body.acceptedTerms !== true) maxError('Confirme as condições da assinatura para gerar o Pix.');
  if (!maxValidCPF(body.cpf)) maxError('Informe um CPF válido para gerar o Pix.');
  if (!user.email) maxError('Cadastre um e-mail na sua conta antes de assinar.');
  if (!/^[a-f0-9-]{36}$/i.test(body.requestId || '')) maxError('Identificador de checkout inválido.');
  const db = env.MAX_DB;
  if ((await maxMember(db, user.uid)).active) maxError('Seu Plano MAX já está ativo. Aguarde o vencimento para assinar ou renovar.', 409);
  const price = await maxCheckoutPrice(env, user);
  const orderCheckout = env.MAX_MP_USE_DEDICATED_ACCOUNT === 'true';
  const prefix = price === maxTestPrice ? maxTestOrderPrefix : maxOrderPrefix;
  const proposedReference = orderCheckout ? prefix + crypto.randomUUID() : 'MAX:' + user.uid + ':' + body.requestId;
  const findIntent = () => db.prepare('SELECT reference, payment_id, created_at FROM max_intents WHERE uid = ? AND request_id = ?').bind(user.uid,body.requestId).first();
  let intent = await findIntent();
  const checkoutReference = intent?.reference || proposedReference;
  const expectedPrice = body.expectedPrice ?? MAX_PRICE;
  if (expectedPrice !== maxOrderPrice(checkoutReference)) maxError('O valor do Pix mudou. Confira o total e aceite as condições novamente.', 409);
  if (intent && !intent.payment_id && maxOrderPrice(checkoutReference) === maxTestPrice && price !== maxTestPrice) {
    maxError('O prazo para gerar este Pix de teste terminou.', 409);
  }
  if (!intent?.payment_id && maxIsDedicated(checkoutReference)) {
    await maxDedicatedAccountMatches(env, fetcher, maxMPToken(env, checkoutReference));
  }
  if (!intent) {
    await maxRefreshOpenPix(db,env,fetcher,user.uid);
    if ((await maxMember(db,user.uid)).active) maxError('Seu Plano MAX já está ativo.',409);
    const now = Date.now();
    await db.prepare(`INSERT INTO max_intents(reference, uid, request_id, created_at) SELECT ?, ?, ?, ?
      WHERE NOT EXISTS (SELECT 1 FROM max_payments WHERE uid = ? AND status IN (${maxOpenStatuses}))
        AND NOT EXISTS (SELECT 1 FROM max_intents WHERE uid = ? AND payment_id IS NULL AND created_at > ?)
      ON CONFLICT(uid,request_id) DO NOTHING`).bind(proposedReference,user.uid,body.requestId,now,user.uid,user.uid,now-maxPixDuration).run();
    intent = await findIntent();
    if (!intent) maxError('Já existe um Pix pendente ou em geração nesta conta. Consulte a cobrança antes de tentar outra.',409);
  }
  const {reference} = intent;
  if (expectedPrice !== maxOrderPrice(reference)) maxError('O valor do Pix mudou. Confira o total e aceite as condições novamente.', 409);
  const orders = reference.startsWith(maxOrderPrefix);
  let payment;
  if (intent.payment_id) payment = await maxMP(env, fetcher, intent);
  else {
    if (intent.created_at + maxPixDuration <= Date.now()) maxError('A tentativa anterior expirou. Gere um novo Pix.', 409);
    const token = maxMPToken(env, reference);
    const dedicated = maxIsDedicated(reference);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(reference));
    const hex = [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, '0')).join('');
    const key = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20, 32)].join('-');
    const parts = user.name.split(/\s+/);
    const payer = {email: user.email, first_name: parts[0], last_name: parts.slice(1).join(' ') || 'GoathStore',
      identification: {type: 'CPF', number: String(body.cpf).replace(/\D/g, '')}};
    const amount = maxOrderPrice(reference).toFixed(2);
    const payload = orders ? {type: 'online', processing_mode: 'automatic', total_amount: amount, external_reference: maxOrderExternalReference(reference),
      transactions: {payments: [{amount, expiration_time: 'PT30M', payment_method: {id: 'pix', type: 'bank_transfer'}}]}, payer
    } : {transaction_amount: MAX_PRICE, description: 'Clube MAX GoathStore · 30 dias', payment_method_id: 'pix',
      external_reference: reference, metadata: {bloxzuh_max_uid: user.uid}, date_of_expiration: new Date(intent.created_at + maxPixDuration).toISOString(),
      ...(!dedicated && {notification_url: new URL('/max/webhook', request.url).href}), payer};
    const resource = orders ? 'orders' : 'payments';
    payment = await maxMPRequest(fetcher,'https://api.mercadopago.com/v1/' + resource,{
      method: 'POST', headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + token, 'X-Idempotency-Key': key},
      body: JSON.stringify(payload)
    },'gerar_pix','O Mercado Pago não conseguiu gerar o Pix. Tente novamente.');
    if (!(orders ? orderIdPattern : paymentIdPattern).test(String(payment.id))) maxError('O Mercado Pago não retornou um identificador válido para o Pix.', 502);
    if (orders && payment.user_id == null) payment = await maxMP(env, fetcher, {reference, payment_id:payment.id});
    maxProviderState(env, {payment_id: String(payment.id), reference, uid: user.uid}, payment);
    await db.batch([
      db.prepare('UPDATE max_intents SET payment_id = ? WHERE reference = ?').bind(String(payment.id), reference),
      db.prepare('INSERT INTO max_payments(payment_id, uid, reference, status, created_at) VALUES(?, ?, ?, ?, ?) ON CONFLICT(payment_id) DO NOTHING')
        .bind(String(payment.id), user.uid, reference, 'pending', Date.now())
    ]);
  }
  const record = {payment_id: String(payment.id), reference, uid: user.uid};
  const state = await maxSync(db, env, record, payment);
  return {paymentId: record.payment_id, price: maxOrderPrice(reference), status: state.status, ...maxPixDetails(payment, orders, state.status), member: await maxPublic(db, user.uid)};
}
export async function handleMaxRequest(request, env, fetcher = fetch) {
  try {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/$/, '');
    if (request.method === 'OPTIONS') return maxJSON({ok: true});
    if (path === '/max/config' && request.method === 'GET') return maxJSON({price: maxPublicPrice(env), days: 30, manualRenewal: true, trialDays: 10, salesEnabled: maxSalesEnabled(env)});
    await maxInit(env.MAX_DB);
    const db = env.MAX_DB;
    if (path === '/max/public' && request.method === 'GET') {
      const uid = url.searchParams.get('uid') || '';
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(uid)) maxError('Perfil inválido.');
      return maxJSON(await maxPublic(db, uid, url.searchParams.get('compact') === '1'));
    }
    if ((path === '/max/webhook' || path === dedicatedMaxWebhook) && request.method === 'POST') {
      const dedicated = path === dedicatedMaxWebhook;
      let id = url.searchParams.get('data.id') || '';
      let liveEvent = false;
      let creditedEvent = false;
      if (dedicated) {
        if (!await maxWebhookSignatureValid(request, env, id)) maxError('Assinatura da notificação inválida.', 401);
        const event = await request.json().catch(() => null);
        if (orderIdPattern.test(id)) id = id.toUpperCase();
        liveEvent = event?.live_mode === true && event?.type === 'order' && String(event?.data?.id).toUpperCase() === id && String(event?.user_id) === env.MAX_MP_ACCOUNT_ID;
        creditedEvent = liveEvent && event.data.status === 'processed' && event.data.status_detail === 'accredited';
      } else {
        let body = {}; try {body = await request.json();} catch {}
        id = String(body?.data?.id || id || url.searchParams.get('id') || '');
      }
      if (!paymentIdPattern.test(id) && !(dedicated && orderIdPattern.test(id))) return maxJSON({ok: true, skipped: true});
      const record = await db.prepare('SELECT * FROM max_payments WHERE payment_id = ?').bind(id).first();
      if (!record || maxIsDedicated(record.reference) !== dedicated) return maxJSON({ok: true, skipped: true});
      const state = await maxSync(db, env, record, await maxMP(env, fetcher, record), liveEvent);
      if (creditedEvent && state.status === 'pending') maxError('Pagamento em sincronização.', 503);
      return maxJSON({ok: true});
    }
    const user = await maxUser(request, fetcher, env);
    if (path === '/max/me' && request.method === 'GET') {
      await maxRefreshOpenPix(db,env,fetcher,user.uid);
      const {results} = await db.prepare('SELECT payment_id, status, created_at FROM max_payments WHERE uid = ? ORDER BY created_at DESC LIMIT 10').bind(user.uid).all();
      const saved = await db.prepare('SELECT shop_name, cover, schedule_json, offline_message FROM max_profiles WHERE uid = ?').bind(user.uid).first();
      return maxJSON({member: await maxPublic(db, user.uid), trialEligible: await maxTrialEligible(db, user.uid), payments: results, checkoutPrice: await maxCheckoutPrice(env, user),
        settings: saved ? {shopName: saved.shop_name, cover: saved.cover, schedule: JSON.parse(saved.schedule_json), offlineMessage: saved.offline_message, theme: await maxReadTheme(db, user.uid)} : null});
    }
    if (path === '/max/trial' && request.method === 'POST') {
      const now = Date.now();
      // Atomic single-use claim for the authenticated UID; no client-supplied dates or UID.
      await db.prepare("INSERT INTO max_test_grants (uid, starts_at, expires_at, reason, revoked_at, created_at) SELECT ?, ?, ?, 'intro_trial_10days', NULL, ? WHERE NOT EXISTS (SELECT 1 FROM max_payments WHERE uid = ? AND paid_at IS NOT NULL) ON CONFLICT(uid) DO NOTHING")
        .bind(user.uid, now, now + MAX_TRIAL_PERIOD, now, user.uid).run();
      const grant = await db.prepare('SELECT reason, expires_at, revoked_at FROM max_test_grants WHERE uid = ?').bind(user.uid).first();
      if (!grant || grant.reason !== 'intro_trial_10days' || grant.revoked_at !== null || grant.expires_at <= now) maxError('O teste gratuito já foi utilizado ou sua conta já teve uma assinatura paga.', 409);
      return maxJSON({ok: true, member: await maxPublic(db, user.uid)});
    }
    if (path === '/max/checkout' && request.method === 'POST') return maxJSON(await maxCheckout(request, env, user, fetcher));
    if (path === '/max/payment' && request.method === 'GET') {
      const id = url.searchParams.get('id') || '';
      const record = await db.prepare('SELECT * FROM max_payments WHERE payment_id = ? AND uid = ?').bind(id, user.uid).first();
      if (!record) maxError('Pagamento não encontrado.', 404);
      const payment = await maxMP(env, fetcher, record);
      const state = await maxSync(db, env, record, payment);
      const details = url.searchParams.get('resume') === '1' ? maxPixDetails(payment,record.reference.startsWith(maxOrderPrefix),state.status) : {};
      return maxJSON({paymentId: id, price: maxOrderPrice(record.reference), status: state.status, ...details, member: await maxPublic(db, user.uid)});
    }
    if (path === '/max/profile' && request.method === 'PUT') {
      if (!(await maxMember(db, user.uid)).active) maxError('Sua assinatura MAX precisa estar ativa para salvar a loja.', 403);
      const settings = maxProfileInput(await request.json());
      const writes = [db.prepare('INSERT INTO max_profiles(uid, shop_name, cover, schedule_json, offline_message, updated_at) VALUES(?, ?, ?, ?, ?, ?) ON CONFLICT(uid) DO UPDATE SET shop_name=excluded.shop_name, cover=excluded.cover, schedule_json=excluded.schedule_json, offline_message=excluded.offline_message, updated_at=excluded.updated_at')
        .bind(user.uid, settings.shopName, settings.cover, JSON.stringify(settings.schedule), settings.offlineMessage, Date.now())];
      if (settings.theme) writes.push(db.prepare('INSERT INTO max_themes(uid, theme_json, updated_at) VALUES(?, ?, ?) ON CONFLICT(uid) DO UPDATE SET theme_json=excluded.theme_json, updated_at=excluded.updated_at')
        .bind(user.uid, JSON.stringify({...await maxReadTheme(db, user.uid), ...settings.theme}), Date.now()));
      await db.batch(writes);
      return maxJSON({ok: true, member: await maxPublic(db, user.uid)});
    }
    return maxJSON({error: 'Rota MAX não encontrada.'}, 404);
  } catch (e) {return maxJSON({error: e.status ? e.message : 'Não foi possível concluir agora. Tente novamente.'}, e.status || 500);}
}
