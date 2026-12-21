export const catalog = Object.fromEntries([
['Camiseta',10],['Pantalones',22],['Vaqueros',28],['Falda',16],['Vestido',30],['Camisa',18],['Blusa',17],['Jersey',24],['Sudadera',25],['Chaqueta',35],['Abrigo',45],['Pantalones cortos',15],['Calcetines',5],['Pijama',20],['Bañador',19],['Zapatillas',32],['Zapatos',38],['Botas',40],['Sandalias',21],['Gorra',8],['Bufanda',12],['Guantes',9],['Cinturón',11],['Bolso',26],['Gafas de sol',14],['Sombrero',13],['Mochila',27],['Corbata',9],['Collar',12],['Pendientes',7]
].map(([name,price],i)=>[String(i+1).padStart(2,'0'),{name,price}]));
export const productCode = raw => /^ES-TIENDA:(\d{2}|X[0-9A-F]{8})$/i.exec(String(raw??'').trim())?.[1].toUpperCase();
export const roomCatalog = r => ({...catalog,...(r?.extraProducts||{})});
const validPrice = n => Number.isInteger(n)&&n>0&&n<=10000;
const validName = s => typeof s==='string'&&s.trim().length>0&&s.trim().length<=60;
const validProduct = p => !!p&&validName(p.name)&&validPrice(p.price);
// Foreign QR / barcode values are identifiers only, never URLs to visit.
// Store a one-way fingerprint in Firebase instead of the original payload.
const normalizedScan = raw => String(raw??'').trim();
const validExtraId = id => typeof id==='string'&&/^X[0-9A-F]{8}$/.test(id);
const validExternalKey = key => typeof key==='string'&&/^[a-f0-9]{64}$/.test(key);
export async function externalCodeKey(raw){
 const value=normalizedScan(raw);
 if(!value||value.length>4096||/^ES-(?:TIENDA|PAGO):/i.test(value))return undefined;
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
 return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
export const productByExternalKey = (r,key) => validExternalKey(key)
 ? Object.entries(r?.extraProducts||{}).find(([id,p])=>validExtraId(id)&&validProduct(p)&&p.externalKey===key)?.[0]
 : undefined;
export async function resolveProductCode(r,raw){
 const native=productCode(raw);
 if(native)return roomCatalog(r)[native]?native:undefined;
 return productByExternalKey(r,await externalCodeKey(raw));
}
// The organizer may reuse their saved extra catalog in a new room.
// Current room registrations take priority over older cached entries.
export function mergeExtraProducts(...sources){
 const out={},seen=new Set();
 for(const source of sources)for(const [id,p] of Object.entries(source||{})){
  if(Object.keys(out).length>=200)return out;
  if(!validExtraId(id)||!validProduct(p)||out[id])continue;
  const key=p.externalKey;
  if(key!==undefined&&(!validExternalKey(key)||seen.has(key)))continue;
  out[id]={name:p.name.trim(),price:p.price,...(key?{externalKey:key}:{})};
  if(key)seen.add(key);
 }
 return out;
}

export const total = (items,products=catalog) => Object.entries(items||{}).reduce((s,[id,q])=>s+(products[id]?.price||0)*q,0);
export const validItems = (items,products=catalog) => !!items && Object.keys(items).length>0 && Object.entries(items).every(([id,q])=>validProduct(products[id]) && Number.isInteger(q)&&q>0&&q<=20);
export const openOrder = o => o && ['waiting','terminal','cash'].includes(o.status);
export const myOpen = (r,u) => Object.entries(r.orders||{}).find(([,o])=>o.buyer===u&&openOrder(o));
// The old single-cashier field is readable for legacy rooms. New rounds use a
// UID-keyed map; active terminals are derived from orders, not a global lock.
export const cashierIds = r => r?.cashiers ? Object.keys(r.cashiers).filter(id=>r.cashiers[id]===true&&r.players?.[id]&&!r.players[id].spectator) : (r?.cashier&&r.players?.[r.cashier]&&!r.players[r.cashier].spectator?[r.cashier]:[]);
export const isCashier = (r,u) => cashierIds(r).includes(u);
export const activeOrderId = (r,u) => Object.entries(r?.orders||{}).find(([,o])=>o.round===r.round&&o.cashier===u&&['terminal','cash'].includes(o.status))?.[0];
export const playerIds = r => Object.keys(r?.players||{}).filter(id=>!r.players[id].spectator);
const fail = msg => {throw Error(msg)};
export function change(r,uid,a,now=Date.now()){
 if(!r) fail('La sala no existe.');
 r.players ||= {}; r.orders ||= {};
 const p=r.players[uid]; const host=r.host===uid;
 if(a.type==='join'){
  if(p)return r;
  if(r.round>0)fail('La partida ya ha empezado.');
  if(Object.keys(r.players).length>=24)fail('Sala completa.');
  r.players[uid]={name:a.name,card:r.initialCard,cash:r.initialCash,spectator:false}; return r;
 }
 if(!p)fail('No estás en esta sala.');
 if(a.type==='addProduct'){
  if(!host&&!(r.round>0&&isCashier(r,uid)))fail('Solo el organizador o la caja puede crear productos.');
  if(!validExtraId(a.id)||!validProduct(a))fail('Nombre o precio no válido.');
  r.extraProducts ||= {};
  if(Object.keys(r.extraProducts).length>=200)fail('Límite de productos adicionales.');
  if(r.extraProducts[a.id])fail('Código ocupado. Intenta de nuevo.');
  if(a.externalKey!==undefined){
   if(!validExternalKey(a.externalKey))fail('Código de producto no válido.');
   if(productByExternalKey(r,a.externalKey))fail('Este código ya está vinculado a otro producto.');
  }
  r.extraProducts[a.id]={name:a.name.trim(),price:a.price,...(a.externalKey?{externalKey:a.externalKey}:{})};return r;
 }
 if(a.type==='round'){
  if(!host)fail('Solo el organizador.');
  if(Object.values(r.orders).some(openOrder))fail('Hay compras pendientes.');
  const ids=playerIds(r);
  if(ids.length<2)fail('Se necesitan al menos dos jugadores.');
  const count=a.count??1;
  if(!Number.isInteger(count)||count<1||count>=ids.length)fail('Elige al menos una caja y deja al menos un cliente.');
  const prev=cashierIds(r), fresh=ids.filter(id=>!prev.includes(id)), repeat=ids.filter(id=>prev.includes(id));
  const selected=[];
  for(let i=0;i<count;i++){
   const pool=fresh.length?fresh:repeat;
   const rng=a.randoms?.[i]??a.random;
   if(!Number.isFinite(rng)||rng<0||rng>=1)fail('Sorteo no válido.');
   selected.push(pool.splice(Math.floor(rng*pool.length),1)[0]);
  }
  r.cashiers=Object.fromEntries(selected.map(id=>[id,true]));
  r.cashierCount=count;delete r.cashier;delete r.active;
  r.round=(r.round||0)+1;return r;
 }
 if(!r.round)fail('Espera al inicio de la partida.');
 if(a.type==='manualCharge'){
  if(!isCashier(r,uid)||p.spectator)fail('Solo la caja puede crear un cobro.');
  const b=r.players[a.buyer];
  if(!b||b.spectator||isCashier(r,a.buyer)||myOpen(r,a.buyer))fail('Cliente no disponible o con una compra pendiente.');
  if(activeOrderId(r,uid))fail('Termina o cancela el pedido activo primero.');
  if(!validProduct(a)||!a.id||r.orders[a.id]||!a.token)fail('Cobro no válido.');
  r.orders[a.id]={buyer:a.buyer,cashier:uid,round:r.round,manual:{name:a.name.trim(),price:a.price},total:a.price,status:'terminal',created:now,token:a.token,expires:now+120000};
  return r;
 }
 if(a.type==='submit'){
  if(p.spectator||isCashier(r,uid)||myOpen(r,uid))fail('No puedes enviar otra compra.');
  if(!validItems(a.items,roomCatalog(r)))fail('La cesta no es válida.');
  if(r.orders[a.id])fail('Pedido duplicado.');
  const cashiers=cashierIds(r);
  const target=a.cashier??(cashiers.length===1?cashiers[0]:null);
  if(!isCashier(r,target))fail('Elige una caja disponible.');
  r.orders[a.id]={buyer:uid,cashier:target,round:r.round,items:a.items,total:total(a.items,roomCatalog(r)),status:'waiting',created:now};return r;
 }
 const o=r.orders[a.id];
 if(!o||o.round!==r.round)fail('Pedido no disponible.');
 const cashier=isCashier(r,uid)&&o.cashier===uid;
 const buyer=uid===o.buyer;
 if(a.type==='cancel'){
  if(!(buyer||cashier)||!openOrder(o))fail('No puedes cancelar este pedido.');
  o.status='cancelled';delete o.token;delete o.expires;return r;
 }
 if(a.type==='activate'){
  if(!cashier||!['waiting','terminal'].includes(o.status))fail('Pedido no disponible para esta caja.');
  const active=activeOrderId(r,uid);
  if(active&&active!==a.id)fail('Termina o cancela el pedido activo primero.');
  if(!a.token)fail('Código de terminal no válido.');
  o.status='terminal';o.token=a.token;o.expires=now+120000;return r;
 }
 if(a.type==='cash'){
  if(!buyer||activeOrderId(r,o.cashier)!==a.id||o.status!=='terminal')fail('Espera a que la caja abra el pedido.');
  if(p.cash<o.total)fail('No tienes suficiente efectivo.');
  if(!Number.isInteger(a.tender)||a.tender<o.total||a.tender>p.cash)fail('Importe entregado no válido.');
  o.status='cash';o.tender=a.tender;delete o.token;delete o.expires;return r;
 }
 if(a.type==='back'){
  if(!buyer||o.status!=='cash'||activeOrderId(r,o.cashier)!==a.id)fail('No puedes cambiar el pago.');
  o.status='waiting';delete o.tender;return r;
 }
 if(a.type==='payCard'||a.type==='payCash'){
  if(activeOrderId(r,o.cashier)!==a.id||!(o.manual?validProduct(o.manual)&&o.total===o.manual.price:validItems(o.items,roomCatalog(r))&&o.total===total(o.items,roomCatalog(r))))fail('Pedido no válido.');
  if(a.type==='payCard'&&(!buyer||o.status!=='terminal'||a.token!==o.token||now>=o.expires))fail('QR incorrecto o caducado.');
  if(a.type==='payCash'&&(!cashier||o.status!=='cash'))fail('El cliente no ha solicitado efectivo.');
  const method=a.type==='payCard'?'card':'cash'; const b=r.players[o.buyer], c=r.players[o.cashier];
  if(!b||!c||b[method]<o.total)fail('Saldo insuficiente.');
  if(method==='cash'&&(!Number.isInteger(o.tender)||o.tender<o.total||o.tender>b.cash))fail('Efectivo no válido.');
  b[method]-=o.total;c[method]+=o.total;o.status='paid';o.method=method;o.paidAt=now;delete o.token;delete o.expires;return r;
 }
 fail('Acción desconocida.');
}
