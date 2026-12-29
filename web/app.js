const API_URL = 'https://ingeco-plataforma.vercel.app/api/expedientes';
const $ = s => document.querySelector(s);
const DEV = location.search.includes('dev=1');
let DATA = null, VISTA = 'tablero', EN_FICHA = null, STATS = null;
// Estadísticas guardadas en este dispositivo: se muestran al instante y se refrescan por detrás.
const STATS_KEY = 'expedientes_stats_v1';
try { STATS = JSON.parse(localStorage.getItem(STATS_KEY) || 'null'); } catch (e) { STATS = null; }
function guardarStats(s) { STATS = s; try { localStorage.setItem(STATS_KEY, JSON.stringify(s)); } catch (e) { } }
const FICHAS = {}; // fichas ya vistas: se muestran al instante y se refrescan por detrás
const F = { q: '', etapa: '', oficina: '', quietos: false, cat: '', orden: 'dias_quieto', asc: false };

async function api(accion, payload) {
  // dev=1: lee respuestas simuladas de tests/mock (solo para desarrollo local).
  const r = DEV ? await fetch('../tests/mock/' + accion + '.json')
    : await fetch(API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ accion, payload: Object.assign({ sesion: window.INGECO_SESION || '' }, payload || {}) }) });
  const j = await r.json();
  if (!j.ok) { if (j.sin_sesion) sinAcceso(); throw new Error(j.error || 'Falló la consulta'); }
  return j;
}
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const n = esc;
const pesos = v => '$ ' + Number(v || 0).toLocaleString('es-AR', { maximumFractionDigits: 0 });
const num = v => (v === '' || v == null) ? null : Number(v);
// Ejecutado / a ejecutar (10-dic-2026): solo se puede cobrar lo ejecutado. La categoría la infiere el servidor del nombre.
const CAT = { certificado: 'Certificado', reconocimiento: 'Reconocimiento de servicio', redeterminacion: 'Redeterminación', fondo_reparo: 'Fondo de reparo', anticipo: 'Anticipo financiero', contrato: 'Contrato' };
const CAT_PL = { certificado: 'Certificados', reconocimiento: 'Reconocimientos de servicio', redeterminacion: 'Redeterminaciones', fondo_reparo: 'Fondos de reparo', anticipo: 'Anticipos financieros', contrato: 'Contratos marcados como ejecutados' };
// Certificados y reconocimientos: los más fáciles de cobrar, van resaltados.
const cobrable = e => e.categoria === 'certificado' || e.categoria === 'reconocimiento';
const esAEjecutar = e => Number(e.a_ejecutar) > 0;
// Lo que falta cobrar: en un contrato, lo ya certificado vive en las filas de sus certificados (datos viejos: el monto).
const pend = e => (e.ejecutado == null && e.a_ejecutar == null) ? Number(e.monto || 0) : Number(e.ejecutado || 0) + Number(e.a_ejecutar || 0);
// Monto que se muestra en los listados: en un contrato certificado en parte, solo lo que falta (el resto está en sus certificados).
const montoVer = e => e.ejecutado_completo ? Number(e.monto || 0) : pend(e);
function estadoContrato(e) {
  if (e.ejecutado_completo) return 'ya certificado';
  if (esAEjecutar(e)) return 'a ejecutar';
  if (e.marcado_ejecutado) return 'marcado ejecutado';
  return Number(e.monto) ? 'ejecutado' : 'sin monto';
}
function catChip(e) {
  if (!e.categoria) return '';
  if (cobrable(e)) return `<span class="cat cobrable">★ ${esc(CAT[e.categoria])}</span>`;
  if (e.categoria === 'contrato') return `<span class="cat contrato${esAEjecutar(e) ? '' : ' ok'}">Contrato · ${estadoContrato(e)}</span>`;
  return `<span class="cat">${esc(CAT[e.categoria] || e.categoria)}</span>`;
}
// Debajo del monto de un contrato con certificados: cuánto le queda y, si está ejecutado en parte, la barra.
function saldoTxt(e) {
  if (e.categoria !== 'contrato' || !Number(e.monto_certificado)) return '';
  return `<small class="saldo">${e.ejecutado_completo ? 'se cobra por su certificado' : 'es lo que falta ' + (esAEjecutar(e) ? 'ejecutar' : 'certificar') + ' de ' + pesos(e.monto)}</small>${barraEjec(e)}`;
}
// Contrato ejecutado en parte (certificados por menos que el contrato): barra con el porcentaje. Se destaca el
// porcentaje de la categoría en la que está: a ejecutar si le falta, ejecutado si se marcó.
function barraEjec(e) {
  const m = Number(e.monto), c = Number(e.monto_certificado);
  if (e.categoria !== 'contrato' || e.ejecutado_completo || !(m > 0 && c > 0 && c < m)) return '';
  const pc = Math.min(99, Math.max(1, Math.round(c / m * 100))), resto = 100 - pc, marcado = !!e.marcado_ejecutado;
  const txt = marcado ? `<b>100% ejecutado</b> · ${pc}% certificado y ${resto}% marcado` : `<b>${resto}% a ejecutar</b> · ${pc}% ya ejecutado (certificado)`;
  return `<span class="ejbar${marcado ? ' marcado' : ''}" title="${pc}% certificado"><span class="ejbar-b"><i class="c" style="width:${pc}%"></i><i class="r" style="width:${resto}%"></i></span><small>${txt}</small></span>`;
}
// El municipio lo muestra en otra oficina, pero ese pase fue por error y no se cuenta (CONFIG pases_por_error).
const paseErrorTxt = e => e.pase_error ? `<small class="pase-error">El municipio lo muestra en ${esc(bonitoOf(e.pase_error))} desde el ${esc(e.pase_error_desde || '')}, pero ese pase fue por error: no se cuenta ahí.</small>` : '';
// Las oficinas vienen con mayúsculas y tildes distintas según la fuente: se agrupan por nombre normalizado y se muestran prolijas.
const normOf = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
const MINUSC = { DE: 1, DEL: 1, Y: 1, LA: 1, EL: 1, LOS: 1, LAS: 1 };
const ACENTOS = { DIRECCION: 'Dirección', SECRETARIA: 'Secretaría', TESORERIA: 'Tesorería', CONTADURIA: 'Contaduría', FISCALIA: 'Fiscalía', ECONOMIA: 'Economía', PUBLICAS: 'Públicas' };
const bonitoOf = t => normOf(t).split(' ').map((w, i) => ACENTOS[w] || (MINUSC[w] && i ? w.toLowerCase() : w.charAt(0) + w.slice(1).toLowerCase())).join(' ');
// idestado 1 del municipio: el pase salió y la oficina todavía no lo recibió.
const sinRecibir = e => String(e.estado_pase) === '1';
const corridaTxt = c => String(c || '').replace(/(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})/, '$3/$2 $4:$5 h');
// Sin fecha del municipio: hora en que el bot vio el pase (el municipio no informa la salida).
// Texto de un pase: "Salió el 21/10/2026 a las 12:15 h de Obras Viales con destino a Planeamiento" /
// "Llegó el 22/10/2026 a las 09:40 h a Planeamiento desde Obras Viales".
// El municipio no informa la salida: la hora de salida es la hora en que el bot vio el pase (consulta cada hora).
// pendiente = la oficina todavía no lo recibió (solo el pase actual).
const elDia = (f, h) => 'el ' + esc(f) + (h ? ' a las ' + esc(h) + ' h' : '');
function pasoHtml(m, prevOf, pendiente) {
  const interno = prevOf && normOf(prevOf) === normOf(m.oficina);
  const of = '<b>' + esc(bonitoOf(m.oficina)) + '</b>' + (interno ? ' (pase interno)' : ''), prev = prevOf && !interno ? '<b>' + esc(bonitoOf(prevOf)) + '</b>' : '';
  if (normOf(m.oficina) === 'COBRADO') return '✔ Cobrado ' + elDia(m.fecha_pase);
  const fp = String(m.fecha_pase || '');
  const [rf, rh] = m.recibido_en ? String(m.recibido_en).split(' ') : (m.hora_pase ? [fp, m.hora_pase] : ['', '']);
  const salidaConocida = m.hora_detectado || pendiente || (rf && rf !== fp);
  const l = [];
  if (salidaConocida) l.push('Salió ' + elDia(fp, m.hora_detectado) + (prev ? ' de ' + prev : '') + ' con destino a ' + of);
  if (rf) l.push('Llegó ' + elDia(rf, rh) + ' a ' + of + (prev ? ' desde ' + prev : ''));
  else if (pendiente) l.push('Todavía no llegó a ' + of);
  if (!l.length) l.push('Pasó ' + elDia(fp) + (prev ? ' de ' + prev : '') + ' a ' + of);
  return l.join('<br>');
}
const semaforo = e => !e.oficina_actual ? 'gris' : (Number(e.dias_quieto) > (DATA ? DATA.umbral : Infinity) ? 'ambar' : 'teal');
const fechaKey = s => { const m = String(s || '').match(/(\d{2})\/(\d{2})\/(\d{4})/); return m ? m[3] + m[2] + m[1] : ''; };

function sinAcceso() { $('#vista').innerHTML = '<p class="vacio">Abrí este sistema desde la app INGECO.</p>'; }

const CACHE_KEY = 'expedientes_estado_v1';
function guardarCache(d) { try { localStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), d })); } catch (e) { } }
function leerCache() { try { const c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); return c && c.d ? c : null; } catch (e) { return null; } }
// Un contrato ya certificado no se lista ni se suma: lo que se cobra es su certificado, que tiene su propia fila (29-dic-2026).
// Queda aparte en d.cubiertos (filtro "Contratos ya certificados").
function prepararEstados(d) { d.estados.forEach(e => { e.ofKey = normOf(e.oficina_actual); e.ofNombre = e.oficina_actual ? bonitoOf(e.oficina_actual) : ''; }); d.cubiertos = d.estados.filter(e => e.ejecutado_completo); d.estados = d.estados.filter(e => !e.ejecutado_completo); return d; }
// Contratos cubiertos cuyo monto no da igual que sus certificados (ej. 82064: 380.684 contra 380.384): casi seguro un
// número mal tipeado en la planilla. Van aparte, en "Para revisar", y con un aviso en el contrato y en el certificado.
// Se va solo cuando se corrige la planilla.
const pesosC = v => '$ ' + Number(v || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function paraRevisar() {
  return ((DATA && DATA.cubiertos) || []).map(e => {
    let certs = []; try { certs = JSON.parse(e.certificados || '[]'); } catch (x) { }
    return { e, certs, dif: Math.round((Number(e.monto) - Number(e.monto_certificado)) * 100) / 100 };
  }).filter(r => r.dif && r.certs.length);
}
const revisarDe = exp => paraRevisar().find(r => String(r.e.expediente) === String(exp) || r.certs.some(c => String(c.clave) === String(exp)));
// Cartel corto del listado: cuánto difiere, contra qué y por qué (sin alarmar: Marcos, 29-dic-2026).
function revisarTxt(e) {
  const r = revisarDe(e.expediente);
  if (!r) return '';
  const esContrato = r.e.expediente === e.expediente, uno = r.certs.length === 1;
  const contra = esContrato ? (uno ? 'su certificado dice ' : 'sus certificados suman ') + pesos(r.e.monto_certificado)
    : 'el contrato ' + esc(r.e.expediente) + ' dice ' + pesos(r.e.monto);
  return `<small class="revisar"><b>${pesos(Math.abs(r.dif))} de diferencia:</b> ${contra}. Puede ser un número mal tipeado en la planilla.</small>`;
}
function revisarFicha(e) {
  const r = revisarDe(e.expediente);
  return r ? `<small class="revisar"><b>${pesos(Math.abs(r.dif))} de diferencia:</b> el contrato ${esc(r.e.expediente)} dice ${pesosC(r.e.monto)} y ${r.certs.length === 1 ? 'su certificado' : 'sus certificados suman'} ${pesosC(r.e.monto_certificado)}. Puede ser un número mal tipeado en la planilla. Revisar los papeles y, si están bien cargados, preguntar a la Muni.</small>` : '';
}
function revisarHtml() {
  const l = paraRevisar();
  if (!l.length) return '';
  return `<div class="card revisar-card"><h2>Para revisar</h2>
    <p>El contrato y su certificado no dan el mismo monto. Puede ser un número mal tipeado en la planilla. Revisar los papeles y, si están bien cargados, preguntar a la Muni.</p>
    <ul>${l.map(r => `<li><b>${r.e.nro_obra ? 'Obra ' + esc(r.e.nro_obra) : esc(r.e.nombre_obra)}</b> <span class="chip ambar">${pesosC(Math.abs(r.dif))} de diferencia</span>
      <div class="rv" data-exp="${esc(r.e.expediente)}"><span>Contrato <span class="exp">${esc(r.e.expediente)}</span></span><b>${pesosC(r.e.monto)}</b></div>
      ${r.certs.map(c => `<div class="rv"${buscarExp(c.clave) ? ` data-exp="${esc(c.clave)}"` : ''}><span>Certificado <span class="exp">${esc(c.expediente || 's/e')}</span></span><b>${pesosC(c.monto)}</b></div>`).join('')}</li>`).join('')}</ul>
    <p><small>No cambia los totales: se cuenta lo que dice el certificado. El aviso se va solo cuando se corrige la planilla OBRAS INGECO.</small></p></div>`;
}
const buscarExp = exp => DATA && DATA.estados.concat(DATA.cubiertos || []).find(e => String(e.expediente) === String(exp));
const listables = () => F.cat === 'cubiertos' ? DATA.cubiertos : DATA.estados;

// Primero muestra lo último que se vio (guardado en este dispositivo) y después trae lo nuevo.
function mostrarCacheSiHay() {
  const c = leerCache();
  if (!c) return false;
  DATA = prepararEstados(c.d);
  $('#corrida').textContent = 'Mostrando datos guardados, actualizando…';
  render();
  return true;
}

let ULTIMO_TXT = '';
async function cargar() {
  try {
    const nuevo = await api('estado');
    const txt = JSON.stringify(nuevo);
    const igual = DATA && txt === ULTIMO_TXT;
    ULTIMO_TXT = txt;
    guardarCache(nuevo);
    const sinDatosAntes = !DATA;
    if (!igual) { DATA = nuevo; prepararEstados(DATA); }
    $('#corrida').textContent = DATA.ultima_corrida ? 'Municipio consultado el ' + corridaTxt(DATA.ultima_corrida) : '';
    if (igual) return; // nada cambió: no se redibuja (no se pierde el scroll ni lo que estaba abierto)
    $('#avisos').innerHTML = DATA.avisos.filter(a => a.nivel === 'ERROR').map(a => `<div class="aviso">${esc(a.mensaje)}</div>`).join('');
    render();
    // Ficha abierta desde un aviso antes de tener los datos: se repinta ahora con el semáforo y la última consulta.
    if (sinDatosAntes && EN_FICHA && FICHAS[EN_FICHA]) pintarFicha(FICHAS[EN_FICHA]);
  } catch (e) {
    if (DATA) { $('#corrida').textContent = 'Sin conexión: mostrando datos guardados'; }
    else $('#vista').innerHTML = `<p class="vacio">No pude traer los datos: ${esc(e.message)}. Probá de nuevo en un rato.</p>`;
  }
}

function render() {
  if (!DATA || EN_FICHA) return; // la actualización automática no te saca de la ficha que estás mirando
  if (VISTA === 'tablero') renderTablero();
  else if (VISTA === 'lista') renderLista();
  else if (VISTA === 'indice') renderIndice();
  else if (VISTA === 'mapa') renderMapa();
  else renderStats();
}

function irALista(filtros) { Object.assign(F, { q: '', etapa: '', oficina: '', quietos: false, cat: '' }, filtros || {}); activar('lista'); }
function activar(v, sinHistorial) {
  VISTA = v; EN_FICHA = null;
  document.querySelectorAll('nav.tabs button').forEach(x => x.classList.toggle('activo', x.dataset.v === v));
  if (!sinHistorial) history.pushState({ v }, '', '#' + v);
  if (!DATA) $('#vista').innerHTML = '<p class="vacio">Cargando…</p>'; // volviendo de una ficha abierta antes de que lleguen los datos
  render(); window.scrollTo(0, 0);
}
// Botón "atrás" del celular o del navegador: vuelve a la vista anterior dentro del sistema en vez de salir.
window.addEventListener('popstate', ev => {
  const st = ev.state || { v: 'tablero' };
  if (st.v === 'ficha' && st.exp) ficha(st.exp, true); else activar(st.v || 'tablero', true);
});
// Link profundo desde un aviso de la app INGECO (?exp=241281/2026): abre esa ficha encima del tablero,
// así "Volver" (o el atrás del celular) queda en el tablero de Expedientes y no sale a la app.
const EXP_INICIAL = (() => {
  try {
    const u = new URL(location.href), exp = (u.searchParams.get('exp') || '').trim();
    u.searchParams.delete('exp'); u.hash = '#tablero';
    history.replaceState({ v: 'tablero' }, '', u.pathname + u.search + u.hash);
    return exp;
  } catch (e) { history.replaceState({ v: 'tablero' }, '', '#tablero'); return ''; }
})();

function barras(obj, total, tipo) {
  const items = Object.entries(obj).sort((a, b) => b[1].monto - a[1].monto);
  if (!items.length) return '<p class="vacio">Sin datos</p>';
  return '<div class="barras">' + items.map(([k, v]) =>
    `<div class="fila" data-k="${esc(k)}" data-tipo="${tipo}" style="cursor:pointer"><span title="${esc(v.nombre)}">${esc(v.nombre) || 'Sin dato'} <small>(${v.cant})</small></span><div class="barra"><i style="width:${total ? v.monto / total * 100 : 0}%"></i></div><b>${pesos(v.monto)}</b></div>`).join('') + '</div>';
}
function acum(obj, key, nombre, e) { const o = obj[key] = obj[key] || { nombre, monto: 0, cant: 0 }; o.monto += pend(e); o.cant++; }
function enlazarBarras() {
  document.querySelectorAll('.fila[data-k]').forEach(f => f.onclick = () => irALista(f.dataset.tipo === 'etapa' ? { etapa: f.dataset.k } : { oficina: f.dataset.k }));
}

function miniLista(items, derecha) {
  if (!items.length) return '<p class="vacio">Nada por ahora</p>';
  return '<ul class="mini">' + items.map(e => `<li data-exp="${esc(e.expediente)}"><div><span class="exp">${esc(e.expediente)}</span><b title="${esc(e.nombre_obra)}">${esc(e.nombre_obra)}</b><small>${esc(e.ofNombre || 'sin dato')}</small></div><div class="num">${derecha(e)}</div></li>`).join('') + '</ul>';
}

function renderTablero() {
  const act = DATA.estados.filter(e => e.oficina_actual);
  const porOficina = {};
  act.forEach(e => acum(porOficina, e.ofKey, e.ofNombre, e));
  const quietos = act.filter(e => Number(e.dias_quieto) > DATA.umbral).sort((a, b) => Number(b.dias_quieto) - Number(a.dias_quieto));
  const total = act.reduce((s, e) => s + pend(e), 0);
  const sinDato = DATA.estados.filter(e => !e.oficina_actual);
  const sinMonto = act.filter(e => !Number(e.monto)).length;
  const enCobro = act.filter(e => e.etapa === 'Cobro');
  $('#vista').innerHTML = `
    ${cobroHtml(act)}
    <section class="tiles">
      <div class="tile click" data-ir="{}"><small>A cobrar</small><b>${pesos(total)}</b><span>${act.length} expedientes${sinMonto ? ' · ' + sinMonto + ' sin monto cargado' : ''}</span></div>
      <div class="tile click ${quietos.length ? 'ambar' : ''}" data-ir='{"quietos":true}'><small>Quietos más de ${n(DATA.umbral)} días hábiles</small><b>${quietos.length}</b><span>${pesos(quietos.reduce((s, e) => s + pend(e), 0))}</span></div>
      <div class="tile click teal" data-ir='{"etapa":"Cobro"}'><small>En Tesorería (por cobrar)</small><b>${enCobro.length}</b><span>${pesos(enCobro.reduce((s, e) => s + pend(e), 0))}</span></div>
      ${sinDato.length ? `<div class="tile"><small>Sin dato del municipio</small><b>${sinDato.length}</b><span>no encontrados o con error</span></div>` : ''}
    </section>
    ${revisarHtml()}
    ${lineaMini(act)}
    <div class="uno">
      <div class="card"><h2>Últimos movimientos</h2><p><small>Los pases que detectó el sistema, del más reciente al más viejo.</small></p>${ultimosMovimientosHtml(DATA.ultimos_movimientos || [])}</div>
      <div class="card"><h2>Por oficina</h2><p><small>Tocá una oficina para ver sus expedientes.</small></p>${porOficinaDesplegable(act, porOficina, total)}</div>
      <div class="card"><h2>Más tiempo quietos</h2>${miniLista(quietos.slice(0, 8), e => `<b>${n(e.dias_quieto)} días quieto</b><br><small>${pesos(montoVer(e))}</small>`)}</div>
    </div>`;
  document.querySelectorAll('.tile[data-ir]').forEach(t => t.onclick = () => irALista(JSON.parse(t.dataset.ir)));
  document.querySelectorAll('.cobro-cats li').forEach(li => li.onclick = () => irALista({ cat: li.dataset.cat === 'contrato' ? 'ejecutado' : li.dataset.cat }));
  document.querySelectorAll('.mini li').forEach(li => li.onclick = () => ficha(li.dataset.exp));
  document.querySelectorAll('.of-cab').forEach(c => c.onclick = () => { const d = c.nextElementSibling; d.hidden = !d.hidden; c.classList.toggle('abierto', !d.hidden); });
  document.querySelectorAll('.of-det li').forEach(li => li.onclick = ev => { ev.stopPropagation(); ficha(li.dataset.exp); });
  document.querySelectorAll('.rv[data-exp]').forEach(d => d.onclick = () => ficha(d.dataset.exp));
  document.querySelectorAll('.movs li').forEach(li => li.onclick = () => ficha(li.dataset.exp));
  document.querySelectorAll('.lm-est[data-of]').forEach(b => b.onclick = () => irALista({ oficina: b.dataset.of }));
  const lm = $('#lm-ver'); if (lm) lm.onclick = () => activar('mapa');
}

// Arriba del tablero: lo que se puede cobrar (ejecutado) y lo que todavía no (a ejecutar), con el detalle por categoría.
function cobroHtml(act) {
  if (!act.some(e => e.categoria)) return '';   // datos guardados de antes de esta versión
  const ej = act.filter(e => Number(e.ejecutado) > 0), ae = act.filter(esAEjecutar);
  const sEj = ej.reduce((s, e) => s + Number(e.ejecutado), 0), sAe = ae.reduce((s, e) => s + Number(e.a_ejecutar), 0), tot = sEj + sAe;
  const porCat = {};
  ej.forEach(e => { const o = porCat[e.categoria] = porCat[e.categoria] || { n: 0, m: 0 }; o.n++; o.m += Number(e.ejecutado); });
  const orden = ['certificado', 'reconocimiento', 'redeterminacion', 'fondo_reparo', 'anticipo', 'contrato'];
  const pct = x => tot ? (x / tot * 100).toFixed(1) : 0;
  return `<div class="card cobro">
      <h2>¿Qué se puede cobrar?</h2>
      <div class="cobro-tiles">
        <div class="tile click ejec" data-ir='{"cat":"ejecutado"}'><small>Ejecutado · se puede cobrar</small><b>${pesos(sEj)}</b><span>${ej.length} expedientes</span></div>
        <div class="tile click aejec" data-ir='{"cat":"a_ejecutar"}'><small>A ejecutar · todavía no se cobra</small><b>${pesos(sAe)}</b><span>${ae.length} contrato${ae.length === 1 ? '' : 's'} sin certificar del todo</span></div>
      </div>
      ${tot ? `<div class="cobro-barra" title="${pct(sEj)}% ejecutado"><i class="ej" style="width:${pct(sEj)}%"></i><i class="ae" style="width:${pct(sAe)}%"></i></div>` : ''}
      ${ej.length ? `<ul class="cobro-cats">${orden.filter(k => porCat[k]).map(k => `<li data-cat="${k}" class="${k === 'certificado' || k === 'reconocimiento' ? 'cobrable' : ''}"><span>${k === 'certificado' || k === 'reconocimiento' ? '★ ' : ''}${CAT_PL[k]} <small>(${porCat[k].n})</small></span><b>${pesos(porCat[k].m)}</b></li>`).join('')}</ul>` : ''}
      <p><small>Solo se cobra lo ejecutado. Un contrato pasa a ejecutado a medida que se emiten sus certificados (o si Marcos o Agustín lo marcan). ★ = certificados y reconocimientos, los más fáciles de cobrar.</small></p>
    </div>`;
}

// Línea chica del tablero: las oficinas del camino de cobro como estaciones, con cuántos expedientes hay en cada una.
// Los enviados que todavía no recibieron se ven como un punto con borde punteado antes de la estación.
const cortoOf = t => t.replace(/^(Dirección|Secretaría|Subsecretaría) (General )?(de |del )?/i, '').replace(/^Municipal /, '').replace(/^Planeamiento y Presupuesto$/, 'Presupuesto').replace(/^Economía y Hacienda$/, 'Economía');
function lineaMini(act) {
  if (!STATS) { pedirStats(); return ''; }
  const paradas = pasosCircuito();
  if (!paradas.length) return '';
  const fuera = act.filter(e => !pasoDe(e, paradas)).length;
  const est = p => {
    const aca = act.filter(e => pasoDe(e, paradas) === p), camino = aca.filter(sinRecibir).length, n0 = aca.length - camino;
    const quieto = aca.some(e => !sinRecibir(e) && Number(e.dias_quieto) > DATA.umbral);
    const nom = p.nombre + (p.veces > 1 ? ' (' + vezTxt(p) + ')' : '');
    return `${camino ? `<span class="lm-camino" title="${camino} en camino a ${esc(cortoOf(p.nombre))}"><b>${camino}</b></span>` : ''}
      <button class="lm-est${n0 ? '' : ' vacia'}${quieto ? ' ambar' : ''}" ${aca.length ? `data-of="${esc(p.k)}"` : 'disabled'} title="${esc(nom)}: ${aca.length} expedientes">
        <span class="lm-bola">${n0 || ''}</span><span class="lm-nom">${esc(cortoOf(p.nombre))}${p.veces > 1 ? '<small class="lm-vez">' + vezTxt(p) + '</small>' : ''}</span></button>`;
  };
  return `<div class="card lm"><div class="lm-cab"><h2>Dónde están</h2><button class="lm-link" id="lm-ver">Ver cada expediente →</button></div>
    <div class="lm-linea">${paradas.map(est).join('')}<span class="lm-est fin"><span class="lm-bola">✔</span><span class="lm-nom">Cobrado</span></span></div>
    <p class="lm-ley"><small>El circuito pasa varias veces por algunas oficinas (1ª, 2ª, 3ª vez) · Número = expedientes en ese paso · <span class="lm-q"></span> alguno quieto más de ${n(DATA.umbral)} días · <span class="lm-c"></span> enviados, sin recibir${fuera ? ' · ' + fuera + ' fuera del camino habitual' : ''}</small></p></div>`;
}

// Pasos del circuito de cobro (hoja RUTAS) en orden. No es lineal: una misma oficina aparece varias veces,
// así que cada paso lleva qué vez es (vez) y cuántas veces aparece esa oficina en total (veces).
function pasosCircuito() {
  const ruta = ((STATS && STATS.rutas) || []).filter(r => String(r.tipo_contrato).trim() === '*').sort((a, b) => Number(a.orden) - Number(b.orden));
  const cuenta = {};
  const pasos = ruta.map((r, i) => { const k = normOf(r.oficina); cuenta[k] = (cuenta[k] || 0) + 1; return { i, k, nombre: bonitoOf(r.oficina), etapa: r.etapa, vez: cuenta[k], r }; });
  pasos.forEach(p => { p.veces = cuenta[p.k]; });
  return pasos;
}
const vezTxt = p => (['', '1ª', '2ª', '3ª', '4ª', '5ª'][p.vez] || p.vez + 'ª') + ' vez';
// Paso en el que está el expediente (lo calcula el bot leyendo su historia); si no coincide con la oficina, queda afuera.
function pasoDe(e, pasos) {
  const p = pasos[Number(e.paso_en_ruta) - 1];
  return p && p.k === e.ofKey ? p : null;
}

function ultimosMovimientosHtml(movs) {
  if (!movs.length) return '<p class="vacio">Todavía no hay movimientos detectados. El sistema consulta al municipio cada hora.</p>';
  return '<ul class="movs">' + movs.map(m => {
    const cobrado = normOf(m.oficina) === 'COBRADO';
    const est = buscarExp(m.expediente), errado = est && est.pase_error_curso && String(m.id_curso) === String(est.pase_error_curso);
    const dias = m.dias_en_oficina_anterior !== '' && m.dias_en_oficina_anterior != null ? ` <small>(estuvo ${n(m.dias_en_oficina_anterior)} días hábiles en la anterior)</small>` : '';
    return `<li data-exp="${esc(m.expediente)}" class="${cobrado ? 'cobrado' : ''}">
      <span class="fecha">${n(m.fecha_pase)}${m.hora_pase ? '<small> ' + esc(m.hora_pase) + ' h</small>' : ''}</span>
      <span class="que"><span class="exp">${esc(m.expediente)}</span><span class="obra" title="${esc(m.nombre_obra)}">${esc(m.nombre_obra) || 'Expediente ya cobrado o fuera de seguimiento'}</span>
        <span class="paso">${pasoHtml(m, m.oficina_anterior, !cobrado && !m.recibido_en && !m.hora_pase && m.id_curso !== '' && m.id_curso != null)}${dias}${errado ? ' <b class="pase-error">(pase por error: no se cuenta)</b>' : ''}</span>${m.comentarios ? '<small class="coment">' + esc(m.comentarios) + '</small>' : ''}</span>
    </li>`;
  }).join('') + '</ul>';
}

// Lista de oficinas con el monto y, al tocar, los expedientes que están en cada una.
function porOficinaDesplegable(act, porOficina, total) {
  const items = Object.entries(porOficina).sort((a, b) => b[1].monto - a[1].monto);
  if (!items.length) return '<p class="vacio">Sin datos</p>';
  return items.map(([k, v]) => {
    const exps = act.filter(e => e.ofKey === k).sort((a, b) => Number(b.dias_quieto) - Number(a.dias_quieto));
    return `<div class="of">
      <div class="of-cab"><span class="flecha">▸</span><span class="nom">${esc(v.nombre)} <small>(${v.cant})</small></span><div class="barra"><i style="width:${total ? v.monto / total * 100 : 0}%"></i></div><b>${pesos(v.monto)}</b></div>
      <ul class="of-det" hidden>${exps.map(e => `<li data-exp="${esc(e.expediente)}" class="${semaforo(e)}"><span class="nom"><span class="exp">${esc(e.expediente)}</span><span class="obra" title="${esc(e.nombre_obra)}">${esc(e.nombre_obra)}</span><small>desde ${n(e.desde)}${sinRecibir(e) ? ' · enviado, sin recibir' : ''}</small></span><span class="dias"><span class="chip ${semaforo(e)}">${n(e.dias_quieto)} días</span></span><b>${pesos(montoVer(e))}</b></li>`).join('')}</ul>
    </div>`;
  }).join('');
}


function pasaFiltros(e) {
  const q = F.q.toLowerCase();
  return (!q || (e.nombre_obra + ' ' + e.expediente + ' ' + e.oficina_actual + ' ' + e.tipo_contrato + ' ' + (CAT[e.categoria] || '')).toLowerCase().includes(q)) &&
    (!F.cat || F.cat === 'cubiertos' || (F.cat === 'ejecutado' ? Number(e.ejecutado) > 0 : F.cat === 'a_ejecutar' ? esAEjecutar(e) : e.categoria === F.cat)) &&
    (!F.etapa || (e.etapa || '') === F.etapa) &&
    (!F.oficina || e.ofKey === F.oficina) &&
    (!F.quietos || Number(e.dias_quieto) > DATA.umbral);
}
// Barra de filtros compartida por Lista e Índice; redibujar() vuelve a pintar la vista actual.
function filtrosHtml(lista) {
  const etapas = [...new Set(DATA.estados.map(e => e.etapa).filter(Boolean))].sort();
  // Todas las oficinas conocidas (hoja OFICINAS y rutas), tengan o no expedientes hoy; las estadísticas se piden una vez si faltan.
  const oficinas = {};
  if (STATS) { (STATS.oficinas || []).forEach(o => { const k = normOf(o.nombre_canonico); if (k && k !== 'COBRADO') oficinas[k] = bonitoOf(o.nombre_canonico); }); (STATS.rutas || []).forEach(r => { const k = normOf(r.oficina); if (k && !oficinas[k]) oficinas[k] = bonitoOf(r.oficina); }); }
  else pedirStats();
  DATA.estados.forEach(e => { if (e.ofKey) oficinas[e.ofKey] = e.ofNombre; });
  return `<div class="filtros">
      <input id="f-q" placeholder="Buscar obra, expediente, oficina o tipo" value="${esc(F.q)}">
      <select id="f-cat"><option value="">Todo (ejecutado y a ejecutar)</option>${[['ejecutado', 'Ejecutado · se puede cobrar'], ['a_ejecutar', 'A ejecutar'], ['certificado', '★ Certificados'], ['reconocimiento', '★ Reconocimientos'], ['redeterminacion', 'Redeterminaciones'], ['contrato', 'Contratos'], ['cubiertos', 'Contratos ya certificados (no suman)'], ['fondo_reparo', 'Fondos de reparo'], ['anticipo', 'Anticipos']].map(([k, t]) => `<option value="${k}" ${F.cat === k ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <select id="f-etapa"><option value="">Todas las etapas</option>${etapas.map(x => `<option ${F.etapa === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
      <select id="f-of"><option value="">Todas las oficinas</option>${Object.entries(oficinas).sort((a, b) => a[1].localeCompare(b[1])).map(([k, v]) => `<option value="${esc(k)}" ${F.oficina === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>
      <label><input type="checkbox" id="f-quietos" ${F.quietos ? 'checked' : ''}> Solo quietos</label>
      <span class="chip">${lista.length} de ${listables().length} · ${pesos(lista.reduce((s, e) => s + (F.cat === 'ejecutado' ? Number(e.ejecutado || 0) : F.cat === 'a_ejecutar' ? Number(e.a_ejecutar || 0) : pend(e)), 0))}</span>
    </div>`;
}
function enlazarFiltros(redibujar) {
  const inp = $('#f-q');
  // Espera a que se deje de tipear un instante antes de redibujar, así no se traba al escribir.
  inp.oninput = ev => { F.q = ev.target.value; clearTimeout(enlazarFiltros.t); enlazarFiltros.t = setTimeout(() => { const pos = inp.selectionStart; redibujar(); const i2 = $('#f-q'); i2.focus(); i2.setSelectionRange(pos, pos); }, 180); };
  $('#f-cat').onchange = ev => { F.cat = ev.target.value; redibujar(); };
  $('#f-etapa').onchange = ev => { F.etapa = ev.target.value; redibujar(); };
  $('#f-of').onchange = ev => { F.oficina = ev.target.value; redibujar(); };
  $('#f-quietos').onchange = ev => { F.quietos = ev.target.checked; redibujar(); };
}

// Cartel cuando no hay nada: si la culpa es solo la oficina elegida, se dice así.
const vacioTxt = () => F.oficina && !F.q && !F.etapa && !F.quietos && !F.cat ? 'No hay expedientes en esta oficina' : 'Nada que mostrar';
function filtrar() {
  const lista = listables().filter(pasaFiltros);
  const col = F.orden;
  const val = e => col === 'monto' ? montoVer(e) : col === 'fecha_cobro_est' ? fechaKey(e[col]) : (['dias_quieto', 'dias_restantes_est'].includes(col) ? (num(e[col]) ?? -1) : String(e[col] || '').toLowerCase());
  lista.sort((a, b) => { const x = val(a), y = val(b); return (x < y ? -1 : x > y ? 1 : 0) * (F.asc ? 1 : -1); });
  return lista;
}

function renderLista() {
  const lista = filtrar();
  const cols = [['expediente', 'Expediente'], ['nombre_obra', 'Obra'], ['monto', 'Monto'], ['oficina_actual', 'Oficina actual'], ['dias_quieto', 'Días ahí'], ['etapa', 'Etapa'], ['dias_restantes_est', 'Faltan (d. háb.)'], ['fecha_cobro_est', 'Cobro est.']];
  const th = cols.map(([k, t]) => `<th data-col="${k}" class="${F.orden === k ? 'orden' + (F.asc ? ' asc' : '') : ''}">${t}</th>`).join('');
  const proy = e => num(e.dias_restantes_est) != null ? `~${n(e.dias_restantes_est)}${e.calidad_estimacion === 'debil' ? ' <span class="chip debil">débil</span>' : ''}` : '';
  const filas = lista.map(e => `<tr class="item ${semaforo(e)}${cobrable(e) ? ' cobrable' : ''}" data-exp="${esc(e.expediente)}">
      <td class="num"><span class="exp">${esc(e.expediente)}</span></td>
      <td class="obra">${esc(e.nombre_obra)}<small>${catChip(e)}${esc(e.tipo_contrato)}${e.prioridad && e.prioridad !== 'Normal' ? ' · prioridad ' + esc(e.prioridad) : ''}</small></td>
      <td class="num">${pesos(montoVer(e))}${saldoTxt(e)}${revisarTxt(e)}</td>
      <td>${e.oficina_actual ? esc(e.ofNombre) + '<br><small>desde ' + n(e.desde) + (sinRecibir(e) ? ' · enviado, sin recibir' : '') + '</small>' + paseErrorTxt(e) : '<span class="chip">sin dato</span><br><small>' + esc(e.error) + '</small>'}</td>
      <td class="num">${e.oficina_actual ? `<span class="chip ${semaforo(e)}">${n(e.dias_quieto)}</span>` : ''}</td>
      <td>${esc(e.etapa || '')}</td>
      <td class="num">${proy(e)}</td>
      <td class="num">${n(e.fecha_cobro_est)}</td></tr>`).join('');
  const cards = lista.map(e => `<li class="${semaforo(e)}${cobrable(e) ? ' cobrable' : ''}" data-exp="${esc(e.expediente)}">
      <span class="exp">${esc(e.expediente)}</span><b>${esc(e.nombre_obra)}</b>${e.categoria ? '<span>' + catChip(e) + '</span>' : ''}<span>${pesos(montoVer(e))}${saldoTxt(e)}${revisarTxt(e)}</span>
      <span>${e.oficina_actual ? esc(e.ofNombre) + (sinRecibir(e) ? ' (enviado, sin recibir)' : '') + ' · ' + n(e.dias_quieto) + ' días hábiles ahí' : 'Sin dato: ' + esc(e.error)}</span>${paseErrorTxt(e)}
      <span>${num(e.dias_restantes_est) != null ? 'Faltan ~' + n(e.dias_restantes_est) + ' días hábiles (' + n(e.fecha_cobro_est) + ')' + (e.calidad_estimacion === 'debil' ? ' · estimación débil' : '') : esc(e.etapa || '')}</span></li>`).join('');
  $('#vista').innerHTML = `
    ${filtrosHtml(lista)}
    <table class="tabla"><thead><tr>${th}</tr></thead><tbody>${filas || `<tr><td colspan="8" class="vacio">${vacioTxt()}</td></tr>`}</tbody></table>
    <ul class="lista">${cards || `<li class="vacio">${vacioTxt()}</li>`}</ul>`;
  enlazarFiltros(renderLista);
  document.querySelectorAll('th[data-col]').forEach(t => t.onclick = () => { if (F.orden === t.dataset.col) F.asc = !F.asc; else { F.orden = t.dataset.col; F.asc = t.dataset.col === 'nombre_obra' || t.dataset.col === 'fecha_cobro_est' || t.dataset.col === 'expediente'; } renderLista(); });
  document.querySelectorAll('[data-exp]').forEach(el => el.onclick = () => ficha(el.dataset.exp));
}

// Índice: una línea por expediente (obra, número y monto) para recorrer todos sin scroll largo.
const IDX = { orden: 'nombre_obra', asc: true };
function renderIndice() {
  const val = e => IDX.orden === 'monto' ? montoVer(e) : String(e[IDX.orden] || '').toLowerCase();
  const lista = listables().filter(pasaFiltros)
    .sort((a, b) => { const x = val(a), y = val(b); return (x < y ? -1 : x > y ? 1 : 0) * (IDX.asc ? 1 : -1); });
  const col = (k, t) => `<span data-col="${k}" class="${IDX.orden === k ? 'orden' + (IDX.asc ? ' asc' : '') : ''}">${t}</span>`;
  const cab = col('nombre_obra', 'Obra') + '<span class="der">' + col('expediente', 'Expediente') + col('monto', 'Monto') + '</span>';
  $('#vista').innerHTML = `
    ${filtrosHtml(lista)}
    <div class="indice">
      <div class="idx-cab">${cab}</div>
      ${lista.map(e => `<div class="idx-fila ${semaforo(e)}${cobrable(e) ? ' cobrable' : ''}" data-exp="${esc(e.expediente)}"><span class="obra" title="${esc(e.nombre_obra)}">${cobrable(e) ? '<span class="estrella" title="' + esc(CAT[e.categoria]) + '">★</span> ' : ''}${esc(e.nombre_obra) || '—'}</span><span class="der"><span class="exp">${esc(e.expediente)}</span><b>${pesos(montoVer(e))}</b></span></div>`).join('') || `<p class="vacio">${vacioTxt()}</p>`}
    </div>`;
  enlazarFiltros(renderIndice);
  document.querySelectorAll('.idx-cab [data-col]').forEach(t => t.onclick = () => { if (IDX.orden === t.dataset.col) IDX.asc = !IDX.asc; else { IDX.orden = t.dataset.col; IDX.asc = t.dataset.col !== 'monto'; } renderIndice(); });
  document.querySelectorAll('.idx-fila').forEach(el => el.onclick = () => ficha(el.dataset.exp));
}

// Si faltan las estadísticas (traen la ruta y las oficinas) se piden una vez y se redibuja la vista actual.
function pedirStats() {
  if (pedirStats.pidiendo) return; pedirStats.pidiendo = true;
  api('estadisticas').then(s => { guardarStats(s); if (!EN_FICHA) render(); }).catch(() => {});
}

// Dónde están: una línea de arriba (inicio) a abajo (Tesorería) con las oficinas en el orden de la ruta de cobro.
// Cada expediente es una ficha en su oficina; los enviados que la oficina todavía no recibió van sobre la línea, "en camino".
function renderMapa() {
  if (!STATS) pedirStats();
  const act = DATA.estados.filter(e => e.oficina_actual);
  const paradas = pasosCircuito();
  // Expedientes que no están en un paso del circuito: al final, aparte, agrupados por oficina.
  const fuera = [], vistas = {};
  act.forEach(e => { if (!pasoDe(e, paradas) && !vistas[e.ofKey]) { vistas[e.ofKey] = 1; fuera.push({ k: e.ofKey, nombre: e.ofNombre, fuera: true }); } });
  const ficha1 = e => `<button class="mp-exp ${semaforo(e)}" data-exp="${esc(e.expediente)}" title="${esc(e.nombre_obra)}"><span class="exp">${cobrable(e) ? '★ ' : ''}${esc(e.expediente)}</span><small>${n(e.dias_quieto)} d · ${pesos(pend(e))}</small></button>`;
  const orden = (a, b) => Number(b.dias_quieto) - Number(a.dias_quieto);
  const iniCert = Number((STATS && STATS.inicio_certificados) ?? -1);
  const parada = p => {
    const aca = act.filter(e => p.fuera ? (!pasoDe(e, paradas) && e.ofKey === p.k) : pasoDe(e, paradas) === p);
    const llegando = aca.filter(sinRecibir).sort(orden), adentro = aca.filter(e => !sinRecibir(e)).sort(orden);
    const monto = aca.reduce((s, e) => s + pend(e), 0);
    const nom = p.nombre + (p.veces > 1 ? ' <small class="mp-vez">' + vezTxt(p) + '</small>' : '');
    const etapa = !p.fuera && (p.i === 0 || paradas[p.i - 1].etapa !== p.etapa) ? `<div class="mp-etapa">Etapa ${esc(p.etapa)}</div>` : '';
    const cert = !p.fuera && p.i === iniCert ? '<div class="mp-cert">Acá entran directo los certificados y fondos de reparo</div>' : '';
    return etapa + cert + (llegando.length ? `<div class="mp-camino"><span class="mp-txt">en camino a ${esc(p.nombre)}</span><div class="mp-exps">${llegando.map(ficha1).join('')}</div></div>` : '') +
      `<div class="mp-parada${aca.length ? '' : ' vacia'}${p.fuera ? ' fuera' : ''}"><span class="mp-punto"></span>
        <div class="mp-cab"><b>${p.fuera ? '' : '<span class="mp-n">' + (p.i + 1) + '.</span> '}${nom}</b>${aca.length ? ` <small>${aca.length} exp. · ${pesos(monto)}</small>` : ''}</div>
        ${adentro.length ? `<div class="mp-exps">${adentro.map(ficha1).join('')}</div>` : ''}</div>`;
  };
  $('#vista').innerHTML = `<div class="card mapa">
      <h2>Dónde está cada expediente</h2>
      <p><small>De arriba hacia abajo, el camino que hace un expediente hasta cobrarse. No es una línea recta: pasa varias veces por Obras Públicas, Obras Viales y Contaduría, y cada pasada es un paso distinto. Cada ficha es un expediente (número, días hábiles en esa oficina y monto). Tocala para ver el detalle.</small></p>
      <p class="mp-ley"><span class="chip teal">al día</span> <span class="chip ambar">quieto más de ${n(DATA.umbral)} días</span> <span class="mp-ley-camino">entre oficinas = enviado, todavía no lo recibieron</span></p>
      ${STATS ? '' : '<p class="vacio">Cargando la ruta…</p>'}
      <div class="mp-linea">${paradas.map(parada).join('')}<div class="mp-parada fin"><span class="mp-punto"></span><div class="mp-cab"><b>✔ Cobrado</b></div></div></div>
      ${fuera.length ? `<h2 style="margin-top:20px">Fuera del camino habitual</h2><div class="mp-linea">${fuera.map(parada).join('')}</div>` : ''}
    </div>`;
  document.querySelectorAll('.mp-exp').forEach(b => b.onclick = () => ficha(b.dataset.exp));
}

// Pases seguidos dentro de la misma oficina (de un escritorio a otro) se muestran como un solo paso del recorrido.
function pasosRecorrido(movs) {
  const out = [];
  movs.forEach(m => { const ult = out[out.length - 1]; if (ult && normOf(ult.m.oficina) === normOf(m.oficina) && normOf(m.oficina) !== 'COBRADO') ult.internos.push(m); else out.push({ m, internos: [] }); });
  return out;
}
function oficinaAnterior(movs, oficina) {
  for (let i = movs.length - 1; i >= 0; i--) if (normOf(movs[i].oficina) !== normOf(oficina)) return movs[i].oficina;
  return '';
}
// La llegada a la oficina actual es el primer movimiento de la última racha en esa oficina, no el último pase interno.
function llegadaActual(e, movs) {
  const g = pasosRecorrido(movs).pop();
  if (g && normOf(g.m.oficina) === normOf(e.oficina_actual) && g.internos.length) return g.m;
  return { oficina: e.oficina_actual, fecha_pase: e.desde, hora_pase: e.hora_pase, recibido_en: e.recibido_en, hora_detectado: e.hora_detectado };
}

async function ficha(exp, sinHistorial) {
  if (!sinHistorial) history.pushState({ v: 'ficha', exp }, '', '#ficha');
  EN_FICHA = exp;
  window.scrollTo(0, 0);
  // Se muestra enseguida con lo que ya se tiene (la ficha guardada o los datos del listado) y el recorrido llega después.
  const base = buscarExp(exp);
  const previa = FICHAS[exp] || (base ? { estado: base, movimientos: null } : null);
  if (previa) pintarFicha(previa); else $('#vista').innerHTML = '<p class="vacio">Cargando…</p>';
  try {
    const f = await api('ficha', { expediente: exp });
    const cambio = JSON.stringify(f) !== JSON.stringify(FICHAS[exp]);
    FICHAS[exp] = f;
    if (EN_FICHA === exp && cambio) pintarFicha(f);
  } catch (e) { if (EN_FICHA === exp && !FICHAS[exp]) $('#vista').innerHTML = `<button class="volver" onclick="history.back()">← Volver</button><p class="vacio">${esc(e.message)}</p>`; }
}

// Etapa, paso del circuito (con qué vez pasa por esa oficina) y los pasos que le faltan hasta Tesorería.
function etapaFicha(e) {
  if (!STATS) pedirStats();
  const pasos = pasosCircuito(), p = pasoDe(Object.assign({ ofKey: normOf(e.oficina_actual) }, e), pasos);
  if (!p) return esc(e.etapa || '—');
  const faltan = pasos.slice(p.i + 1).map(x => esc(cortoOf(x.nombre)));
  const circ = e.circuito === 'Certificado' ? 'certificado / fondo de reparo: hace solo el tramo final' : (e.circuito ? 'trámite con decreto: pasa por Fiscalía y Gobierno' : '');
  return `<b>${esc(e.etapa)}</b> · paso ${p.i + 1} de ${pasos.length}${p.veces > 1 ? ` · <b>${vezTxt(p)}</b> en ${esc(p.nombre)}` : ''}` +
    (circ ? `<br><small>Circuito: ${circ}</small>` : '') +
    (faltan.length ? `<br><small>Le falta: ${faltan.join(' → ')}</small>` : '<br><small>Último paso: cuando Tesorería paga, se cobra.</small>');
}

function pintarFicha(f) {
  const e = Object.assign({}, f.estado);
  e.ofNombre = e.oficina_actual ? bonitoOf(e.oficina_actual) : '';
  const movs = (f.movimientos || []).slice().sort((a, b) => fechaKey(a.fecha_pase).localeCompare(fechaKey(b.fecha_pase)));
  // Sin el pase por error, para calcular dónde y desde cuándo está (en el recorrido se muestra igual, marcado).
  const errado = m => e.pase_error_curso && String(m.id_curso) === String(e.pase_error_curso);
  const movsVale = movs.filter(m => !errado(m));
  const sem = semaforo(e);
  $('#vista').innerHTML = `<button class="volver" id="volver">← Volver</button>
    <p class="exp-grande">Expediente ${esc(e.expediente)}</p>
    <h2 style="margin-top:4px">${esc(e.nombre_obra)}</h2>
    <div class="ficha-grid ficha-sola">
      <div>
        <div class="card">
          <dl class="datos">
            <dt>Expediente</dt><dd>${esc(e.expediente)}</dd>
            <dt>Monto</dt><dd>${pesos(e.monto)}${!Number(e.monto) ? ' <small>(sin monto en la planilla)</small>' : ''}${revisarFicha(e)}</dd>
            <dt>Tipo</dt><dd>${e.categoria ? catChip(e) + '<br>' : ''}${esc(e.tipo_contrato || '—')}${categoriaCorrHtml(f, e)}</dd>
            <dt>Oficina actual</dt><dd class="estado ${sem}">${e.oficina_actual ? '<b>' + esc(e.ofNombre) + '</b> · ' + n(e.dias_quieto) + ' días hábiles<br>' + pasoHtml(llegadaActual(e, movsVale), oficinaAnterior(movsVale, e.oficina_actual), sinRecibir(e)) + paseErrorTxt(e) + paseErrorBoton(f, e, movs) : 'Sin dato: ' + esc(e.error)}</dd>
            <dt>Etapa</dt><dd>${etapaFicha(e)}</dd>
            <dt>Cobro estimado</dt><dd>${num(e.dias_restantes_est) != null ? '<b>' + n(e.fecha_cobro_est) + '</b> · faltan ~' + n(e.dias_restantes_est) + ' días hábiles' + (e.calidad_estimacion === 'debil' ? ' <span class="chip debil">estimación débil</span>' : '') : 'Sin proyección' + (e.etapa === 'Fuera de ruta' ? ': la oficina no está en la ruta de cobro' : '')}</dd>
            <dt>Última consulta</dt><dd>${DATA && DATA.ultima_corrida ? corridaTxt(DATA.ultima_corrida) : n(e.ultima_consulta)}</dd>
          </dl>
        </div>
        ${ejecucionHtml(f)}
        <div class="card" style="margin-top:16px"><h2>Recorrido</h2>
          ${f.movimientos ? '' : '<p class="vacio">Cargando recorrido…</p>'}<ol class="tiempo">${pasosRecorrido(movs).map((g, i, todos) => { const m = g.m, ult = i === todos.length - 1; return `<li class="${esc(m.origen)}${ult ? ' actual' : ''}${errado(m) ? ' errado' : ''}">${pasoHtml(m, i ? todos[i - 1].m.oficina : '', ult && !g.internos.length && sinRecibir(e))}${errado(m) ? ' <b class="pase-error">(pase por error: no se cuenta)</b>' : ''}${m.dias_en_oficina_anterior !== '' && m.dias_en_oficina_anterior != null ? ' <small>(' + n(m.dias_en_oficina_anterior) + ' días en la anterior)</small>' : ''}${m.descripcion_api ? '<span class="coment">' + esc(m.descripcion_api) + '</span>' : ''}${g.internos.length ? '<small class="internos">Movimientos internos dentro de la oficina: ' + g.internos.map(x => { const [rf, rh] = x.recibido_en ? String(x.recibido_en).split(' ') : [x.fecha_pase, x.hora_pase]; return esc(String(rf || '').slice(0, 5)) + (rh ? ' ' + esc(rh) + ' h' : ''); }).join(' · ') + '</small>' : ''}</li>`; }).join('') || (f.movimientos ? '<li>Sin movimientos registrados</li>' : '')}</ol>
          <p><small>En gris: historia importada de la planilla. En negro: detectado por el bot.</small></p>
        </div>
      </div>
    </div>`;
  $('#volver').onclick = () => history.back();
  conectarCorrecciones(e);
  const bp = $('#btn-pase-error');
  if (bp) bp.onclick = async () => {
    const si = bp.dataset.si === '1';
    if (!confirm(si ? `¿El pase a ${bonitoOf(e.oficina_actual)} fue por error?\n\nEl expediente se va a mostrar en ${bp.dataset.antes} hasta que el municipio lo vuelva a mover.` : `¿Sacar la marca de pase por error?\n\nEl expediente vuelve a contar en ${bonitoOf(e.pase_error)}.`)) return;
    bp.disabled = true; bp.textContent = 'Guardando…';
    try { await api('marcar_pase_error', { expediente: e.expediente, error: si }); delete FICHAS[e.expediente]; await cargar(); ficha(e.expediente, true); }
    catch (x) { bp.disabled = false; bp.textContent = 'No se pudo: ' + x.message; }
  };
  const bm = $('#btn-marcar');
  if (bm) bm.onclick = async () => {
    const si = bm.dataset.si === '1';
    if (!confirm(si ? '¿Marcar este contrato como ejecutado?\n\nEl saldo pasa a "se puede cobrar".' : '¿Sacar la marca de ejecutado?\n\nEl saldo vuelve a "a ejecutar".')) return;
    bm.disabled = true; bm.textContent = 'Guardando…';
    try { await api('marcar_ejecutado', { expediente: e.expediente, ejecutado: si }); delete FICHAS[e.expediente]; await cargar(); ficha(e.expediente, true); }
    catch (x) { bm.disabled = false; bm.textContent = 'No se pudo: ' + x.message; }
  };
}

// ── Correcciones a mano (Marcos y Agustín): qué es el expediente y qué certificados son del contrato ──
function categoriaCorrHtml(f, e) {
  if (!e.categoria) return '';
  const marca = (f.gestiones || []).filter(g => g.tipo === 'categoria').pop();
  const nota = e.categoria_manual && marca && marca.valor ? `<small class="corr-nota">Puesto a mano por ${esc(marca.nombre)} el ${esc(marca.fecha)} (por el nombre sería ${esc(CAT[e.categoria_auto] || e.categoria_auto)}).</small>` : '';
  if (!(DATA && DATA.puede_marcar) || !e.categoria_auto) return nota;
  const ops = [`<option value=""${e.categoria_manual ? '' : ' selected'}>Lo que dice el nombre (${esc(CAT[e.categoria_auto] || e.categoria_auto)})</option>`]
    .concat(Object.keys(CAT).map(k => `<option value="${k}"${e.categoria_manual === k ? ' selected' : ''}>${esc(CAT[k])}</option>`));
  return nota + `<label class="corr">Corregir qué es<select id="sel-cat">${ops.join('')}</select></label>`;
}

async function correccion(boton, accion, payload, exp) {
  if (boton) { boton.disabled = true; boton.dataset.txt = boton.textContent; boton.textContent = 'Guardando…'; }
  try { await api(accion, payload); delete FICHAS[exp]; await cargar(); ficha(exp, true); }
  catch (x) { if (boton) { boton.disabled = false; boton.textContent = 'No se pudo: ' + x.message; } else alert('No se pudo: ' + x.message); }
}

function conectarCorrecciones(e) {
  const sel = $('#sel-cat');
  if (sel) sel.onchange = () => {
    const v = sel.value, txt = v ? CAT[v] : 'lo que dice el nombre (' + (CAT[e.categoria_auto] || e.categoria_auto) + ')';
    if (!confirm(`¿Poner este expediente como ${txt}?\n\nCambia si se cuenta como ejecutado o a ejecutar.`)) { sel.value = e.categoria_manual || ''; return; }
    sel.disabled = true;
    correccion(null, 'cambiar_categoria', { expediente: e.expediente, categoria: v }, e.expediente);
  };
  document.querySelectorAll('.btn-quitar').forEach(b => b.onclick = () => {
    if (!confirm(`¿Desvincular "${b.dataset.nombre}" de este contrato?\n\nDeja de descontarse del monto del contrato.`)) return;
    correccion(b, 'vincular_certificado', { contrato: e.expediente, certificado: b.dataset.clave, vincular: false }, e.expediente);
  });
  const bv = $('#btn-vincular'), panel = $('#vincular-panel');
  if (bv) bv.onclick = async () => {
    bv.hidden = true; panel.hidden = false;
    panel.innerHTML = '<p class="vacio">Cargando certificados de la planilla…</p>';
    let lista;
    try { lista = (await api('certificados', {})).certificados || []; }
    catch (x) { panel.innerHTML = '<p class="vacio">No se pudo traer la lista: ' + esc(x.message) + '</p>'; return; }
    lista = lista.filter(c => c.contrato !== e.expediente);
    panel.innerHTML = `<label class="corr">Buscar certificado (número, obra o nombre)<input id="busca-cert" type="search" autocomplete="off" placeholder="Ej.: 82053 o fresa"></label><ul class="certs elegir" id="lista-cert"></ul><button class="btn-marcar sacar" id="cancelar-vinc">Cancelar</button>`;
    const pintar = () => {
      const q = normTxt($('#busca-cert').value);
      const vis = lista.filter(c => !q || normTxt(c.expediente + ' ' + c.nombre).includes(q)).slice(0, 30);
      $('#lista-cert').innerHTML = vis.map((c, i) => `<li><span class="exp">${esc(c.expediente || 's/e')}</span><span class="obra">${esc(c.nombre)}</span><b>${pesos(c.monto)}</b><small>${esc(c.estado || '')}${c.contrato ? ' · hoy descuenta del contrato ' + esc(c.contrato) : ' · sin contrato'}</small><button class="btn-quitar elegir" data-i="${lista.indexOf(c)}">Vincular a este contrato</button></li>`).join('') || '<li><small>No hay certificados que coincidan.</small></li>';
      document.querySelectorAll('#lista-cert .elegir').forEach(b => b.onclick = () => {
        const c = lista[Number(b.dataset.i)];
        if (!confirm(`¿Vincular "${c.nombre}" (${pesos(c.monto)}) a este contrato?${c.contrato ? '\n\nHoy descuenta del contrato ' + c.contrato + ': pasa a este.' : ''}`)) return;
        correccion(b, 'vincular_certificado', { contrato: e.expediente, certificado: c.clave, vincular: true }, e.expediente);
      });
    };
    $('#busca-cert').oninput = pintar; pintar(); $('#busca-cert').focus();
    $('#cancelar-vinc').onclick = () => { panel.hidden = true; panel.innerHTML = ''; bv.hidden = false; };
  };
}
const normTxt = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Botón de la ficha para marcar el pase actual como enviado por error (o sacar la marca). Solo Marcos y Agustín
// (mismo permiso que ejecutado), y solo si hay una oficina anterior a la que volver.
function paseErrorBoton(f, e, movs) {
  const marca = (f.gestiones || []).filter(g => g.tipo === 'pase por error' || g.tipo === 'pase sin error').pop();
  const quien = e.pase_error && marca && marca.tipo === 'pase por error' ? `<small class="pase-error">Lo marcó ${esc(marca.nombre)} el ${esc(marca.fecha)}.</small>` : '';
  if (!(DATA && DATA.puede_marcar) || !f.movimientos || e.id_curso === '' || e.id_curso == null) return quien;
  if (e.pase_error) return quien + `<button class="btn-marcar sacar btn-pase" id="btn-pase-error" data-si="0">No fue por error: que vuelva a ${esc(bonitoOf(e.pase_error))}</button>`;
  const antes = movs.filter(m => String(m.id_curso) !== String(e.id_curso) && normOf(m.oficina) !== 'COBRADO');
  if (!antes.length) return quien;
  const of = bonitoOf(antes[antes.length - 1].oficina);
  return quien + `<button class="btn-marcar sacar btn-pase" id="btn-pase-error" data-si="1" data-antes="${esc(of)}">Este pase fue por error</button>`;
}

// ¿Se puede cobrar? En un contrato: monto, certificados emitidos de la obra, saldo y el botón para marcarlo ejecutado.
function ejecucionHtml(f) {
  const e = f.estado;
  if (!e.categoria) return '';
  if (e.categoria !== 'contrato') return `<div class="card ejec-card${cobrable(e) ? ' cobrable' : ''}" style="margin-top:16px"><h2>¿Se puede cobrar?</h2>
      <p class="ejec-si">✔ Sí, ${pesos(e.ejecutado)}: ${e.categoria === 'redeterminacion' ? 'una redeterminación es posterior al contrato, ya está ejecutada' : 'ya está ejecutado'}.</p>
      ${cobrable(e) ? '<p><small>★ ' + esc(CAT[e.categoria]) + ': de lo más fácil de cobrar.</small></p>' : ''}</div>`;
  let certs = [];
  try { certs = JSON.parse(e.certificados || '[]'); } catch (x) { certs = []; }
  const marca = (f.gestiones || []).filter(g => g.tipo === 'ejecutado' || g.tipo === 'no ejecutado').pop();
  const saldo = Number(e.ejecutado || 0) + Number(e.a_ejecutar || 0);
  let estado;
  if (e.ejecutado_completo) estado = '<p class="ejec-si">✔ Ejecutado completo: los certificados cubren todo el contrato. Se cobra por ellos, así que el contrato no aparece en la lista ni suma en los totales.</p>';
  else if (e.marcado_ejecutado) estado = `<p class="ejec-si">✔ Marcado como ejecutado${marca && marca.tipo === 'ejecutado' ? ' por ' + esc(marca.nombre) + ' el ' + esc(marca.fecha) : ''}: los <b>${pesos(saldo)}</b> que faltan certificar se pueden cobrar.</p>`;
  else if (esAEjecutar(e)) estado = `<p class="ejec-no">Quedan <b>${pesos(e.a_ejecutar)}</b> a ejecutar: no se pueden cobrar hasta que se emitan los certificados.</p>`;
  else estado = '<p><small>El contrato no tiene monto cargado en la planilla.</small></p>';
  const boton = DATA && DATA.puede_marcar && !e.ejecutado_completo && saldo > 0
    ? `<button class="btn-marcar${e.marcado_ejecutado ? ' sacar' : ''}" id="btn-marcar" data-si="${e.marcado_ejecutado ? '0' : '1'}">${e.marcado_ejecutado ? 'Sacar la marca de ejecutado' : 'Marcar como ejecutado'}</button>
       <p><small>${e.marcado_ejecutado ? 'Si la obra en realidad no se terminó, sacale la marca.' : 'Usalo cuando la obra ya se hizo pero los certificados todavía no salieron.'}</small></p>` : '';
  return `<div class="card ejec-card" style="margin-top:16px"><h2>¿Se puede cobrar?</h2>
      <dl class="datos">
        <dt>Monto del contrato</dt><dd>${pesos(e.monto)}</dd>
        <dt>Certificados emitidos</dt><dd>${pesos(e.monto_certificado)}${e.nro_obra ? ' <small>(obra ' + esc(e.nro_obra) + ')</small>' : ''}</dd>
      </dl>
      ${barraEjec(e)}
      ${certs.length ? '<ul class="certs">' + certs.map(c => `<li><span class="exp">${esc(c.expediente || 's/e')}${c.manual ? ' <span class="chip">vinculado a mano</span>' : ''}</span><span class="obra">${esc(c.nombre)}</span><b>${pesos(c.monto)}</b><small>${esc(c.estado || '')}</small>${DATA && DATA.puede_marcar ? `<button class="btn-quitar" data-clave="${esc(c.clave || c.expediente)}" data-nombre="${esc(c.nombre)}">Desvincular</button>` : ''}</li>`).join('') + '</ul>'
        : `<p><small>Todavía no se emitió ningún certificado${e.nro_obra ? ' de la obra ' + esc(e.nro_obra) : ''}.</small></p>`}
      ${DATA && DATA.puede_marcar ? '<button class="btn-marcar sacar btn-vincular" id="btn-vincular">Vincular un certificado</button><div id="vincular-panel" hidden></div>' : ''}
      ${estado}${boton}
    </div>`;
}

// Estadísticas: se muestran al instante las últimas traídas y se refrescan por detrás.
async function renderStats() {
  if (STATS) pintarStats(STATS); else $('#vista').innerHTML = '<p class="vacio">Cargando…</p>';
  try {
    const s = await api('estadisticas');
    const cambio = JSON.stringify(s) !== JSON.stringify(STATS);
    guardarStats(s);
    if (VISTA === 'stats' && !EN_FICHA && cambio) pintarStats(s);
  } catch (e) { if (!STATS && VISTA === 'stats') $('#vista').innerHTML = `<p class="vacio">${esc(e.message)}</p>`; }
}
function pintarStats(s) {
  const porCanon = {}; s.oficinas.forEach(o => { const k = normOf(o.nombre_canonico); if (!porCanon[k] || Number(o.casos) > Number(porCanon[k].casos)) porCanon[k] = o; });
  const ofs = Object.values(porCanon).filter(o => Number(o.casos)).sort((a, b) => Number(b.mediana_dias) - Number(a.mediana_dias));
  const firmes = ofs.filter(o => Number(o.casos) >= (s.min_casos || 5));
  const prov = o => Number(o.casos) < (s.min_casos || 5);
  const max = Math.max(1, ...ofs.map(o => Number(o.mediana_dias)));
  const act = DATA.estados.filter(e => e.oficina_actual);
  const porOf = {}; act.forEach(e => acum(porOf, e.ofKey, e.ofNombre, e));
  // Expediente tipo: la ruta general paso a paso, con la mediana real de cada oficina (o el valor por defecto si hay pocos casos).
  const statsOf = {}; s.oficinas.forEach(o => { statsOf[normOf(o.nombre_canonico)] = o; });
  const lleg = s.llegadas || {};
  const casosTxt = (key, casos) => { const l = lleg[key] || 0; return l > casos ? `${n(l)} pasaron · ${n(casos)} con salida medida` : (casos ? `${n(casos)} caso${casos === 1 ? '' : 's'}` : 'sin casos'); };
  // Cada paso trae del servidor los días que usa (mediana de ESE paso, o de la oficina, o el valor por defecto).
  const pasos = pasosCircuito().map(p => { const r = p.r; return { oficina: bonitoOf(r.oficina) + (p.veces > 1 ? ' (' + vezTxt(p) + ')' : ''), key: p.k, etapa: r.etapa, dias: r.dias != null ? Number(r.dias) : Number(r.dias_default) || 0, casos: Number(r.casos) || 0, fuente: r.fuente, debil: r.debil != null ? !!r.debil : true }; });
  const casosPaso = p => p.fuente === 'paso' ? `${n(p.casos)} casos` : p.fuente === 'oficina' ? `pocos casos de este paso (${n(p.casos)}): se usa la mediana de la oficina` : casosTxt(p.key, p.casos);
  const totalTipo = pasos.reduce((a, p) => a + p.dias, 0);
  const sinTeso = pasos.filter(p => p.etapa !== 'Cobro').reduce((a, p) => a + p.dias, 0);
  const tesoProv = pasos.some(p => p.etapa === 'Cobro' && p.debil);
  let acumD = 0;
  const lineaHtml = pasos.length ? `
    <div class="linea">${pasos.map(p => `<div class="seg ${esc(p.etapa)}${p.debil ? ' debil' : ''}" style="flex:${Math.max(p.dias, 0.6)}" title="${esc(p.oficina)}: ${n(p.dias)} días hábiles${p.debil ? ' (provisorio)' : ''}">${p.dias >= 2 ? (p.debil ? '"' + n(p.dias) + ' d"' : n(p.dias) + ' d') : ''}</div>`).join('')}</div>
    <div class="leyenda"><span><i style="background:var(--seg-pre)"></i>Preliminar</span><span><i style="background:var(--seg-media)"></i>Media</span><span><i style="background:var(--seg-final)"></i>Final</span><span><i style="background:var(--seg-cobro)"></i>Cobro</span><span><i style="background:var(--texto-3);background-image:repeating-linear-gradient(45deg,transparent 0 3px,var(--superficie) 3px 5px)"></i>rayado y "entre comillas": dato provisorio, menos de ${n(s.min_casos || 5)} casos</span></div>
    <ul class="pasos">${pasos.map((p, i) => { acumD += p.dias; return `<li><span class="n">${i + 1}.</span><span>${esc(p.oficina)} <small class="n">${esc(p.etapa)} · ${casosPaso(p)}</small></span><span class="d">${p.debil ? '<b>"' + n(p.dias) + '"</b> d' : '<b>' + n(p.dias) + '</b> d'}</span><span class="acum">día ${n(acumD)}</span></li>`; }).join('')}</ul>
    <p><small>Hasta llegar a Tesorería, un expediente tipo tarda <b>${n(sinTeso)} días hábiles</b> (unas ${n(Math.round(sinTeso / 5))} semanas); hasta cobrarse, ${tesoProv ? '"' + n(totalTipo) + '"' : n(totalTipo)}. Trámite con decreto, el más largo; los certificados y fondos de reparo hacen solo los pasos ${n(Number(STATS.inicio_certificados ?? 10) + 1)} a ${n(pasos.length)}. Se puede editar el circuito en la hoja RUTAS de la planilla de datos.</small></p>
    ${pasos.some(p => p.etapa === 'Cobro' && p.debil) ? '<p><small><b>Tesorería va "entre comillas"</b>: por Tesorería pasaron ' + n(lleg['TESORERIA GENERAL'] || 0) + ' expedientes, pero la planilla casi nunca registró la fecha en que salieron (se cobraron), así que la duración solo se pudo medir en ' + n((statsOf['TESORERIA GENERAL'] || {}).casos || 0) + '. El bot la mide desde ahora cada vez que un expediente se marca como cobrado en OBRAS INGECO; cuando junte ' + n(s.min_casos || 5) + ' casos el dato pasa a ser firme.</small></p>' : ''}` : '<p class="vacio">No hay ruta cargada.</p>';
  $('#vista').innerHTML = `
    <section class="tiles">
      <div class="tile"><small>Expediente tipo hasta llegar a Tesorería</small><b>${n(sinTeso)} días hábiles</b><span>sumando la mediana de cada paso del circuito</span></div>
      <div class="tile"><small>Expediente tipo hasta cobrar</small><b>${tesoProv ? '"' + n(totalTipo) + '"' : n(totalTipo)} días hábiles</b><span>${tesoProv ? 'Tesorería provisoria: ' + n(totalTipo - sinTeso) + ' d entre comillas' : 'incluye Tesorería'}</span></div>
      <div class="tile"><small>Inicio → Tesorería (real, mediana)</small><b>${n(s.total.mediana)} días hábiles</b><span>${n(s.total.casos)} expedientes completos · p25 ${n(s.total.p25)} · p75 ${n(s.total.p75)}</span></div>
      <div class="tile"><small>Oficina más lenta (con datos firmes)</small><b>${firmes[0] ? esc(bonitoOf(firmes[0].nombre_canonico)) : '—'}</b><span>${firmes[0] ? n(firmes[0].mediana_dias) + ' días de mediana · ' + n(firmes[0].casos) + ' casos' : ''}</span></div>
      <div class="tile"><small>Expedientes activos</small><b>${act.length}</b><span>en ${Object.keys(porOf).length} oficinas</span></div>
    </section>
    <div class="card" style="margin-top:16px"><h2>Recorrido del expediente tipo, de principio a fin</h2>${lineaHtml}</div>
    <div class="dos" style="margin-top:16px">
      <div class="card"><h2>Días hábiles por oficina (mediana)</h2>
        <div class="barras">${ofs.map(o => `<div class="fila"><span title="${esc(bonitoOf(o.nombre_canonico))}">${esc(bonitoOf(o.nombre_canonico))}</span><div class="barra"><i style="width:${Number(o.mediana_dias) / max * 100}%${prov(o) ? ';opacity:.4' : ''}"></i></div><b>${prov(o) ? '"' + n(o.mediana_dias) + ' d"' : n(o.mediana_dias) + ' d'} · ${casosTxt(normOf(o.nombre_canonico), Number(o.casos))}</b></div>`).join('') || '<p class="vacio">Todavía no hay historia suficiente.</p>'}</div>
        <p><small>Entre comillas: menos de ${n(s.min_casos || 5)} casos, dato provisorio; no se usa para proyectar y la estimación queda marcada como débil. Los días de una oficina se miden cuando el expediente sale de ella.</small></p>
      </div>
      <div class="card"><h2>Dónde está la plata hoy</h2>${barras(porOf, act.reduce((s, e) => s + pend(e), 0), 'oficina')}</div>
    </div>`;
  enlazarBarras();
}

document.querySelectorAll('nav.tabs button').forEach(b => b.onclick = () => activar(b.dataset.v));
const btnR = $('#btn-refresh');
if (btnR) btnR.onclick = async () => { const b = btnR; b.disabled = true; b.textContent = 'Actualizando…'; await cargar(); b.disabled = false; b.textContent = '↻ Actualizar'; };
if (window.INGECO_USUARIO && window.INGECO_USUARIO.es_admin && $('#btn-bot')) {
  const bb = $('#btn-bot'); bb.hidden = false;
  bb.onclick = async () => {
    bb.disabled = true; bb.textContent = 'Consultando al municipio… (unos minutos)';
    try { await api('forzar_corrida'); await cargar(); bb.textContent = 'Listo, datos frescos'; }
    catch (e) { bb.textContent = 'No se pudo: ' + e.message; }
    setTimeout(() => { bb.disabled = false; bb.textContent = 'Consultar municipio ahora'; }, 4000);
  };
}
if (!window.INGECO_USUARIO && !DEV) sinAcceso();
else {
  mostrarCacheSiHay();
  if (EXP_INICIAL) ficha(EXP_INICIAL);
  // Las estadísticas se traen por detrás apenas carga, así la pestaña abre al instante.
  cargar().then(() => api('estadisticas').then(x => { const habia = STATS; guardarStats(x); if (!habia) render(); }).catch(() => { }));
  setInterval(() => { if (document.visibilityState === 'visible') cargar(); }, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') cargar(); });
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
