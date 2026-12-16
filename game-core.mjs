export const catalog = Object.fromEntries([
['Camiseta',10],['Pantalones',22],['Vaqueros',28],['Falda',16],['Vestido',30],['Camisa',18],['Blusa',17],['Jersey',24],['Sudadera',25],['Chaqueta',35],['Abrigo',45],['Pantalones cortos',15],['Calcetines',5],['Pijama',20],['Bañador',19],['Zapatillas',32],['Zapatos',38],['Botas',40],['Sandalias',21],['Gorra',8],['Bufanda',12],['Guantes',9],['Cinturón',11],['Bolso',26],['Gafas de sol',14],['Sombrero',13],['Mochila',27],['Corbata',9],['Collar',12],['Pendientes',7]
].map(([name,price],i)=>[String(i+1).padStart(2,'0'),{name,price}]));
export const productCode = raw => /^ES-TIENDA:(\d{2}|X[0-9A-F]{8})$/i.exec(String(raw??'').trim())?.[1].toUpperCase();
export const roomCatalog = r => ({...catalog,...(r?.extraProducts||{})});
const validPrice = n => Number.isInteger(n)&&n>0&&n<=10000;
const validName = s => typeof s==='string'&&s.trim().length>0&&s.trim().length<=60;
const validProduct = p => !!p&&validName(p.name)&&validPrice(p.price);
export const total = (items,products=catalog) => Object.entries(items||{}).reduce((s,[id,q])=>s+(products[id]?.price||0)*q,0);
export const validItems = (items,products=catalog) => !!items && Object.keys(items).length>0 && Object.entries(items).every(([id,q])=>validProduct(products[id]) && Number.isInteger(q)&&q>0&&q<=20);
export const openOrder = o => o && ['waiting','terminal','cash'].includes(o.status);
export const myOpen = (r,u) => Object.entries(r.orders||{}).find(([,o])=>o.buyer===u&&openOrder(o));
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
  if(!host&&!(r.round>0&&uid===r.cashier))fail('Solo el organizador o la caja puede crear productos.');
  if(!/^X[0-9A-F]{8}$/.test(a.id)||!validProduct(a))fail('Nombre o precio no válido.');
  r.extraProducts ||= {};
  if(Object.keys(r.extraProducts).length>=200)fail('Límite de productos adicionales.');
  if(r.extraProducts[a.id])fail('Código ocupado. Intenta de nuevo.');
  r.extraProducts[a.id]={name:a.name.trim(),price:a.price};return r;
 }
 if(a.type==='round'){
  if(!host)fail('Solo el organizador.');
  if(Object.values(r.orders).some(openOrder))fail('Hay compras pendientes.');
  const ids=Object.keys(r.players).filter(id=>!r.players[id].spectator);
  if(ids.length<2)fail('Se necesitan al menos dos jugadores.');
  const pool=ids.filter(id=>id!==r.cashier); const choices=pool.length?pool:ids;
  r.cashier=choices[Math.min(choices.length-1,Math.floor(a.random*choices.length))]; r.round=(r.round||0)+1; delete r.active; return r;
 }
 if(!r.round)fail('Espera al inicio de la partida.');
 if(a.type==='manualCharge'){
  if(uid!==r.cashier||p.spectator)fail('Solo la caja puede crear un cobro.');
  const b=r.players[a.buyer];
  if(!b||b.spectator||a.buyer===uid||myOpen(r,a.buyer))fail('Cliente no disponible o con una compra pendiente.');
  if(r.active)fail('Termina o cancela el pedido activo primero.');
  if(!validProduct(a)||!a.id||r.orders[a.id]||!a.token)fail('Cobro no válido.');
  r.orders[a.id]={buyer:a.buyer,cashier:uid,round:r.round,manual:{name:a.name.trim(),price:a.price},total:a.price,status:'terminal',created:now,token:a.token,expires:now+120000};
  r.active=a.id;return r;
 }
 if(a.type==='submit'){
  if(p.spectator||uid===r.cashier||myOpen(r,uid))fail('No puedes enviar otra compra.');
  if(!validItems(a.items,roomCatalog(r)))fail('La cesta no es válida.');
  if(r.orders[a.id])fail('Pedido duplicado.');
  r.orders[a.id]={buyer:uid,cashier:r.cashier,round:r.round,items:a.items,total:total(a.items,roomCatalog(r)),status:'waiting',created:now};return r;
 }
 const o=r.orders[a.id];
 if(!o||o.round!==r.round)fail('Pedido no disponible.');
 const cashier=uid===r.cashier&&o.cashier===uid;
 const buyer=uid===o.buyer;
 if(a.type==='cancel'){
  if(!(buyer||cashier)||!openOrder(o))fail('No puedes cancelar este pedido.');
  o.status='cancelled';delete o.token;delete o.expires;if(r.active===a.id)delete r.active;return r;
 }
 if(a.type==='activate'){
  if(!cashier||!openOrder(o))fail('Pedido no disponible para esta caja.');
  if(r.active&&r.active!==a.id)fail('Termina o cancela el pedido activo primero.');
  r.active=a.id;o.status='terminal';o.token=a.token;o.expires=now+120000;return r;
 }
 if(a.type==='cash'){
  if(!buyer||r.active!==a.id||o.status!=='terminal')fail('Espera a que la caja abra el pedido.');
  if(p.cash<o.total)fail('No tienes suficiente efectivo.');
  if(!Number.isInteger(a.tender)||a.tender<o.total||a.tender>p.cash)fail('Importe entregado no válido.');
  o.status='cash';o.tender=a.tender;delete o.token;delete o.expires;return r;
 }
 if(a.type==='back'){
  if(!buyer||o.status!=='cash'||r.active!==a.id)fail('No puedes cambiar el pago.');
  o.status='waiting';delete o.tender;delete r.active;return r;
 }
 if(a.type==='payCard'||a.type==='payCash'){
  if(r.active!==a.id||!(o.manual?validProduct(o.manual)&&o.total===o.manual.price:validItems(o.items,roomCatalog(r))&&o.total===total(o.items,roomCatalog(r))))fail('Pedido no válido.');
  if(a.type==='payCard'&&(!buyer||o.status!=='terminal'||a.token!==o.token||now>=o.expires))fail('QR incorrecto o caducado.');
  if(a.type==='payCash'&&(!cashier||o.status!=='cash'))fail('El cliente no ha solicitado efectivo.');
  const method=a.type==='payCard'?'card':'cash'; const b=r.players[o.buyer], c=r.players[o.cashier];
  if(!b||!c||b[method]<o.total)fail('Saldo insuficiente.');
  if(method==='cash'&&(!Number.isInteger(o.tender)||o.tender<o.total||o.tender>b.cash))fail('Efectivo no válido.');
  b[method]-=o.total;c[method]+=o.total;o.status='paid';o.method=method;o.paidAt=now;delete o.token;delete o.expires;delete r.active;return r;
 }
 fail('Acción desconocida.');
}
