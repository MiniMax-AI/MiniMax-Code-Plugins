---
name: gemini-bridge-visualizer
description: Dibujar el panel de coste y latencia del CLI de Gemini a partir de los datos agregados de uso, para comparar modelo y nivel de esfuerzo antes de elegir con que nivel trabajar. Usar cuando el usuario pregunte cuanto cuesta o cuanto tarda cada nivel de esfuerzo de Gemini, o pida comparar el uso de los modelos del CLI.
---

# Panel de coste y latencia de Gemini

Renderiza el panel de uso del CLI de Gemini como un Widget `mavis.widget.v1` de tipo
`dashboard`, a partir del resultado estructurado que produce el flujo de negocio.

## Regla de oro

Este Skill **no pide datos**: transforma el resultado de la herramienta `gemini_usage` del
servidor MCP `gemini-bridge`. Si no hay datos, responde en texto. Jamas inventes filas,
metricas ni conclusiones, y nunca repitas una llamada autenticada al CLI desde el Widget.

## Cuando renderizar

- **Renderiza** cuando el usuario pregunte por coste, tokens, latencia o duracion de Gemini,
  o pida comparar niveles de esfuerzo o modelos.
- **No renderizes** cuando el usuario solo quiere una respuesta de Gemini. Ahi contesta con
  texto: el panel anade ruido si la peticion no es sobre el uso.
- **No renderices** sin datos. Si `gemini_usage` devuelve `rows: []`, responde en texto
  diciendo que aun no hay consultas registradas y como generarlas.

## Procedimiento

1. Llama a la herramienta `gemini_usage` del servidor MCP `gemini-bridge`. Si el MCP no esta
   disponible, continua con texto: nunca inventes los datos.
2. Lee `references/genui-widget/SKILL.md` y sus referencias (`color-system.md`,
   `visual-rules.md`, `widget-patterns.md`, `widget-recipes.md`) antes de emitir el Widget.
3. Elige el componente segun `references/components.md` y el renderizador segun el numero de
   filas comparables. Con 5 filas o menos usa CSS/SVG; con 6 o mas, Chart.js.
4. Emite **exactamente un** `<mavis-widget>` final, con `mavis-meta`, `mavis-style`,
   `mavis-html`, `mavis-data`, `mavis-script` y `mavis-fallback` en ese orden.
5. No llames a ninguna herramienta despues de emitir el Widget.

## Contrato de datos

La fuente es `gemini_usage`, cuyo resultado sigue `references/data-schema.json`:

- `totals`: llamadas, tokens totales, latencia media y numero de combinaciones.
- `rows[]`: una fila por combinacion modelo/esfuerzo con `id`, `model`, `effort`,
  `model_label`, `calls`, `avg_duration_s`, `avg_input_tokens`, `avg_output_tokens`,
  `avg_thinking_tokens`, `total_tokens` y `last_conversation_id`.

El `id` de la fila es estable (`model::effort`): usalo como identificador en
`selectedData` para que la accion posterior apunte a la fila exacta.

## Estados

- **Normal**: el dashboard con KPIs, comparativa por combinacion y tabla.
- **Vacio**: `rows` vacio. Mantiene el marco y explica en una linea que no hay consultas
  registradas todavia.
- **Error**: si `gemini_usage` falla, conserva el texto de respuesta del flujo de negocio y
  no emits Widget.
- **Cargando**: el Widget muestra la estructura con KPI en `--` y las pistas de carga.

## Interacciones

- Filtrar por modelo, ordenar por metrica y alternar entre tokens y latencia son cambios
  **locales** en JavaScript: nunca van al modelo.
- Las acciones de razonamiento usan `window.mavis.sendPrompt()` con un payload minimo:
  la fila exacta (`id`, `model`, `effort`), la metrica y la intencion del usuario.
- `text` y `userIntent` van en el idioma de la conversacion.
- Si el Host no soporta `sendPrompt`, quita esa capacidad del Widget y deja solo
  interacciones locales.

## Limites

- El Widget nunca contiene claves, tokens de API ni rutas sensibles.
- Si `sendPrompt` no esta verificado en el Host, no lo anuncies ni lo simules.
- El texto de `mavis-fallback` es la version sin Widget: debe bastar por si solo.
