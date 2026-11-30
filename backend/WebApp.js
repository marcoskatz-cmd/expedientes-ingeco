/**
 * Reenvío: lo que queda en el Apps Script de un sistema DESPUÉS de pasarlo a la plataforma.
 *
 * La dirección vieja (…/exec) sigue existiendo y reenvía cada pedido a la plataforma, que es la única que
 * guarda datos. Sirve para todo lo que todavía apunta a la dirección vieja: celulares con la app guardada,
 * rutinas en la nube, otros sistemas que no se migraron.
 *
 * Volver atrás: volver a desplegar la versión anterior del script en el mismo despliegue
 * (clasp deploy -i <id del despliegue> -V <versión anterior>) y restaurar la URL en el frontend.
 *
 * Al desplegar se reemplaza https://ingeco-plataforma.vercel.app/api/expedientes por la URL del sistema en la plataforma.
 */
var DESTINO = 'https://ingeco-plataforma.vercel.app/api/expedientes';

function doGet(e) { return reenviar_('get', e); }
function doPost(e) {
  // Los pedidos de la plataforma al ayudante de Google (archivos, mails) se atienden acá; el resto se reenvía.
  var a = typeof ayudante_ === 'function' ? ayudante_(e) : null;
  return a || reenviar_('post', e);
}

function reenviar_(metodo, e) {
  var url = DESTINO + (e && e.queryString ? '?' + e.queryString : '');
  var opciones = { method: metodo, muteHttpExceptions: true, followRedirects: true };
  if (metodo === 'post') {
    opciones.contentType = (e.postData && e.postData.type) || 'text/plain;charset=utf-8';
    opciones.payload = (e.postData && e.postData.contents) || '';
  }
  var r;
  try { r = UrlFetchApp.fetch(url, opciones); }
  catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'No se pudo llegar al servidor. Probá de nuevo en un momento.' })).setMimeType(ContentService.MimeType.JSON);
  }
  var tipo = String((r.getHeaders() || {})['Content-Type'] || '');
  if (tipo.indexOf('text/html') === 0) return HtmlService.createHtmlOutput(r.getContentText());
  return ContentService.createTextOutput(r.getContentText()).setMimeType(ContentService.MimeType.JSON);
}

// Un trigger viejo de este proyecto todavía llama a esta función. La tarea ahora corre en la plataforma.
function correr() {}

// Un trigger viejo de este proyecto todavía llama a esta función. La tarea ahora corre en la plataforma.
function enviarResumenDiario() {}

// ───────────── Ayudante de Google ─────────────
// Va junto al reenvío, en el Apps Script de cada sistema que guarda archivos o manda mails. La plataforma no
// tiene permisos sobre el Drive ni el correo de INGECO: se los pide a este script, que ya los tenía. Así las
// fotos siguen cayendo en las mismas carpetas, con los mismos links, y los mails salen de la misma cuenta.
// Solo atiende a quien manda la clave (acá queda su huella, no la clave) y, en Drive, solo trabaja dentro de
// las carpetas listadas. Este archivo no usa DriveApp ni MailApp: eso está en ayudante-drive.js y
// ayudante-mail.js, que se agregan solo si el sistema ya tenía ese permiso (para no pedir autorizaciones nuevas).
var AYUDANTE_HUELLA = '580e0740c7f65d29f881c2eedc6735db4c83674e925d8eca498b56255edbdada';
var AYUDANTE_CARPETAS = [];   // ids de carpetas de Drive permitidas ('*' = cualquiera)

/** Si el pedido es para el ayudante lo atiende y devuelve la respuesta; si no, devuelve null (y se reenvía). */
function ayudante_(e) {
  var txt = (e && e.postData && e.postData.contents) || '';
  if (txt.indexOf('"__ayudante"') < 0) return null;
  var p;
  try { p = JSON.parse(txt).__ayudante; } catch (err) { return null; }
  if (!p || typeof p !== 'object') return null;
  var out;
  try {
    if (ayudanteHuella_(String(p.clave || '')) !== AYUDANTE_HUELLA) out = { ok: false, error: 'No autorizado.' };
    else out = { ok: true, r: (p.ops || []).map(ayudanteOp_) };
  } catch (err) { out = { ok: false, error: String((err && err.message) || err) }; }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function ayudanteHuella_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + ((b + 256) % 256).toString(16)).slice(-2); }).join('');
}

function ayudanteOp_(o) {
  var op = String((o && o.op) || '');
  if (op === 'mail') { if (typeof ayudanteMail_ !== 'function') throw new Error('Este sistema no manda mails.'); return ayudanteMail_(o); }
  if (op === 'celdas') { if (typeof ayudantePlanillas_ !== 'function') throw new Error('Este sistema no escribe en planillas ajenas.'); return ayudantePlanillas_(o); }
  // Convertir una página HTML en PDF (lo hace Google; la plataforma no tiene con qué). Devuelve el PDF en base64.
  if (op === 'pdf') return Utilities.base64Encode(Utilities.newBlob(String(o.html || ''), 'text/html', 'documento.html').getAs('application/pdf').getBytes());
  if (typeof ayudanteDrive_ !== 'function') throw new Error('Este sistema no guarda archivos.');
  return ayudanteDrive_(o);
}

// Ayudante de Google: envío de mails desde la cuenta de siempre (ver ayudante.js).
function ayudanteMail_(o) {
  var m = o.m || {};
  if (!m.para) throw new Error('No se pudo enviar el correo: falta el destinatario');
  var op = { to: String(m.para), subject: String(m.asunto || ''), body: String(m.cuerpo || '') };
  if (m.html) op.htmlBody = String(m.html);
  if (m.nombre) op.name = String(m.nombre);
  if (m.cc) op.cc = String(m.cc);
  if (m.cco) op.bcc = String(m.cco);
  if (m.responderA) op.replyTo = String(m.responderA);
  if (m.adjuntos && m.adjuntos.length) op.attachments = m.adjuntos.map(function (a) { return Utilities.newBlob(Utilities.base64Decode(a.b64 || ''), a.mime || 'application/octet-stream', String(a.nombre || 'adjunto')); });
  MailApp.sendEmail(op);
  return true;
}

// Ayudante de Google: escribir celdas puntuales en planillas de OTRAS personas (ver ayudante.js).
// Solo en las planillas, pestañas y columnas listadas, y siempre ubicando la fila por el valor de una columna
// clave (nunca solo por número de fila: la gente inserta y ordena filas a mano).
var AYUDANTE_PLANILLAS = {"1Hl8HZqrH6lMwnAGpitA37ZGLg4szTcFGK7vmv92qkBA":{"OBRAS DE MUNICIPIO":{"clave":"Expediente","columnas":["Oficina","Ultimo Movimiento","Monto"]}}};   // { idPlanilla: { pestaña: { clave: 'Expediente', columnas: ['Oficina', …] } } }

/** {op:'celdas', planilla, hoja, escrituras:[{clave, columna, valor, fila?}]} → [{ok, fila} | {ok:false, error}] */
function ayudantePlanillas_(o) {
  var reglas = (AYUDANTE_PLANILLAS[String(o.planilla)] || {})[String(o.hoja)];
  if (!reglas) throw new Error('Esa planilla o pestaña no está entre las que la plataforma puede escribir.');
  var sh = SpreadsheetApp.openById(String(o.planilla)).getSheetByName(String(o.hoja));
  if (!sh) throw new Error('No existe la pestaña ' + o.hoja);
  var n = sh.getLastRow(), m = sh.getLastColumn();
  if (!n || !m) throw new Error('La pestaña ' + o.hoja + ' está vacía');
  var rg = sh.getRange(1, 1, n, m), vals = rg.getValues(), vis = rg.getDisplayValues();
  var limpio = function (x) { return String(x === null || x === undefined ? '' : x).trim(); };
  var fEnc = -1, i;
  for (i = 0; i < Math.min(10, n) && fEnc < 0; i++) if (vals[i].map(limpio).indexOf(reglas.clave) >= 0) fEnc = i;
  if (fEnc < 0) throw new Error('No se encontró la columna ' + reglas.clave + ' en ' + o.hoja);
  var enc = vals[fEnc].map(limpio), cClave = enc.indexOf(reglas.clave);
  var esLaClave = function (f, clave) { return f > fEnc && f < n && (limpio(vals[f][cClave]) === clave || limpio(vis[f][cClave]) === clave); };
  return (o.escrituras || []).map(function (w) {
    var clave = limpio(w.clave), col = limpio(w.columna);
    if (!clave) return { ok: false, error: 'Falta la clave de la fila' };
    if (reglas.columnas.indexOf(col) < 0) return { ok: false, error: 'La plataforma no tiene permitido escribir la columna ' + col };
    var c = enc.indexOf(col);
    if (c < 0) return { ok: false, error: 'No existe la columna ' + col + ' en ' + o.hoja };
    var fila = -1;
    if (w.fila && esLaClave(Number(w.fila) - 1, clave)) fila = Number(w.fila) - 1;      // sigue donde estaba
    else {
      var encontradas = [];
      for (var f = fEnc + 1; f < n; f++) if (esLaClave(f, clave)) encontradas.push(f);
      if (encontradas.length !== 1) return { ok: false, error: encontradas.length ? clave + ' figura en ' + encontradas.length + ' filas' : 'No se encontró ' + clave + ' en ' + o.hoja };
      fila = encontradas[0];
    }
    sh.getRange(fila + 1, c + 1).setValue(w.valor);
    return { ok: true, fila: fila + 1 };
  });
}
