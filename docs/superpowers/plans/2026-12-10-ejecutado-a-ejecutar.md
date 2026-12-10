# Ejecutado / a ejecutar — plan

> Ejecución: inline en la sesión del 10-dic-2026 (Marcos pidió "armalo").

**Goal:** separar lo "A Cobrar" en ejecutado (se puede cobrar) y a ejecutar, con categorías inferidas del nombre.
**Architecture:** funciones puras en `Categorias.js` (plataforma), el robot guarda categoría y certificados por
contrato en ESTADO_ACTUAL; la API suma la marca manual (GESTIONES); la web muestra tiles, etiquetas y botón.
**Tech Stack:** código Apps Script copiado que corre en la plataforma (Node, `node --test`), PWA estática.
**Spec:** `docs/superpowers/specs/2026-12-10-ejecutado-a-ejecutar-design.md`

## Global Constraints
- Categoría solo del nombre ("Nombre Obra"); legajos que marcan por defecto "1,5" (CONFIG `marcan_ejecutado`).
- Colores sin rojo-verde (teal / ámbar / azul). Celular primero. Letra ≥ 15 px, toques ≥ 48 px.
- Publicar directo a main; plataforma con commit local firmado (`docs/publicar.md`).

## Review Focus
- Nombre con "Redeterminación … anticipo" → redeterminación (prioridad redet > anticipo > certificado).
- "Fondo de reparo del certificado nº 2" → fondo de reparo, no certificado.
- Contrato con monto 0 o vacío: no queda "ejecutado completo" ni da saldo negativo.
- Certificados que suman más que el contrato: saldo 0, nunca negativo.
- Usuario sin permiso que llama `marcar_ejecutado` a mano: rechazado; marcar un no-contrato: rechazado.

### Task 1: Categorias.js (puro)
**Files:** Create `ingeco-plataforma/sistemas/expedientes/Categorias.js`; add to `sistema.json` fuentes; test en
`tests/sistemas/expedientes.test.mjs`.
**Produces:** `categoriaDe(nombre) -> 'contrato'|'certificado'|'reconocimiento'|'redeterminacion'|'fondo_reparo'|'anticipo'`,
`obraDe(nombre) -> '82064'|''`, `certificadosDe(objs, cols) -> [{expediente, nombre, monto, estado, obra, refs:[claves]}]`,
`certificadosDelContrato(contrato{clave,obra}, certs) -> lista`, `ejecucion(estado, marcado) -> {ejecutado, a_ejecutar, completo}`.
- [ ] Test con los nombres reales de la planilla (82064 contrato, "CERTIFICADO DE OBRA Nº 1 - 81976-A", "OBRA N° 81841 - Fondo de Reparo de Cert N3", "Obra Nº 81813 Redeterminación Anticipo - C1 y C2", "RECONOCIMIENTO, …", "Alcantarilla San Fernando", "Provision 5000 tn piedra", "cert. 1 prov hormigon - expte 90101/2026(madre)").
- [ ] Implementar, correr `SISTEMAS=expedientes npm test`.

### Task 2: robot + API
**Files:** `Config.js` (columnas ESTADO_ACTUAL + default), `Corrida.js`, `Diagnostico.js` (categoría/obra en activos), `WebApp.js` (estado/ficha con ejecución, `marcar_ejecutado`, `puede_marcar`).
- [ ] Tests: corrida guarda categoria/nro_obra/monto_certificado/certificados; `estado` devuelve ejecutado/a_ejecutar; marcar/desmarcar por legajo 1 y 5; rechazo a otro legajo y a no-contrato; invalidación de caché.
- [ ] Implementar, `npm test` completo verde, commit.

### Task 3: web
**Files:** `expedientes-ingeco/web/app.js`, `estilos.css`, `index.html` (?v=), `sw.js` (CACHE), `ayuda.html`, `tests/mock/*.json`.
- [ ] Tiles, etiquetas, filtro por categoría, ficha de contrato con certificados y botón; probar con `?dev=1` en celular y escritorio.

### Task 4: publicar
- [ ] Plataforma: commit firmado + `vercel deploy --prod` + push; forzar una corrida y mirar el LOG.
- [ ] Web: commit + `git subtree push --prefix web origin gh-pages`; verificar en producción.
