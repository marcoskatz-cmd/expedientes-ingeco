# Ejecutado / a ejecutar — diseño corto (aprobado por Marcos el 10-dic-2026)

## Para qué
Saber qué parte de lo que figura "A Cobrar" se puede cobrar de verdad: solo se cobra lo **ejecutado**, no lo que
está **a ejecutar**.

## Reglas (de Marcos)
- Categorías: **contrato**, **certificado**, **reconocimiento de servicio**, **redeterminación de precios**. Se infieren
  **del nombre** del expediente (columna "Nombre Obra" de OBRAS DE MUNICIPIO), no de otras columnas.
- Certificados, reconocimientos y redeterminaciones = **ejecutado**.
- Un contrato sin certificados = **a ejecutar**. Cada certificado de la misma obra (vínculo por **número de obra**) se
  resta del monto del contrato. Si los certificados cubren todo el monto, el contrato está ejecutado completo.
- Excepción: Marcos (legajo 1) y Agustín De Gregorio (legajo 5) pueden marcar desde la app un contrato como ejecutado
  antes de que salgan los certificados; su saldo pasa a ejecutado. Se puede deshacer.
- Certificados y reconocimientos van **resaltados** (son los más fáciles de cobrar).

## Decisiones mías (Marcos puede corregirlas)
- Fondo de reparo y anticipo financiero cuentan como ejecutado y no se restan del contrato.
- Provisiones ("Provisión…", "Compra…") son contratos; sus "certificados de provisión" son certificados. Además del
  número de obra, un certificado se vincula al contrato si nombra su expediente ("EXPTE 240578/26").
- Un nombre que no dice qué es y no tiene número de obra se toma como reconocimiento (hoy: Alcantarilla San Fernando,
  reparación fresa muni).
- El tablero sigue siendo solo lo "A Cobrar". Las filas "Total"/"Cobrada" se leen únicamente para encontrar los
  certificados ya emitidos (sus saldos no son confiables: 81982 daría $882 M sin ejecutar).
- La marca manual se guarda como una gestión (tipo `ejecutado` / `no ejecutado`): queda en el historial con quién y
  cuándo, y la última manda. Permiso por CONFIG `marcan_ejecutado` (por defecto "1,5").
- El total "A cobrar" pasa a ser ejecutado + a ejecutar (en un contrato, lo ya certificado sale de ese total porque
  vive en las filas de sus certificados).

## Dónde
- Plataforma (`ingeco-plataforma/sistemas/expedientes`): `Categorias.js` nuevo (funciones puras: categoría, número de
  obra, certificados por obra, cálculo de ejecución); el robot guarda en ESTADO_ACTUAL `categoria`, `nro_obra`,
  `monto_certificado`, `certificados` (JSON); `estado` y `ficha` agregan `ejecutado`, `a_ejecutar`,
  `marcado_ejecutado`; acción nueva `marcar_ejecutado`; `puede_marcar` en la respuesta de `estado`.
- Web (`expedientes-ingeco/web`): dos tiles "Ejecutado · se puede cobrar" y "A ejecutar", etiqueta de categoría en
  lista/índice/ficha (certificado y reconocimiento resaltados), ficha del contrato con certificados y saldo, botón de
  marcado. Celular primero.
