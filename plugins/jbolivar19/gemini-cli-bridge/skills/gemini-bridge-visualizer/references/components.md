# Componentes del panel de uso de Gemini

Recetas de dominio para el panel de coste y latencia del CLI de Gemini. La base
generica esta en `genui-widget/references/`.

## Receta: comparativa de coste y latencia por combinacion

**Pregunta de negocio.** "Cuanto me cuesta y cuanto tarda cada nivel de esfuerzo de
Gemini, y cual me conviene?"

**Regla de seleccion.** Se usa cuando el usuario pregunta por coste, tokens, latencia o
duracion, o pide comparar niveles de esfuerzo o modelos. No se usa para pedir una
respuesta de Gemini: ahi contesta el flujo de negocio con texto.

**Campos de entrada.** `totals.calls`, `totals.total_tokens`, `totals.avg_duration_s`,
`totals.combinations` y `rows[]` con `id`, `model`, `effort`, `model_label`, `calls`,
`avg_duration_s`, `avg_input_tokens`, `avg_output_tokens`, `avg_thinking_tokens`,
`total_tokens`.

**Unidades.** Latencia en segundos con un decimal. Tokens en enteros. Sin separadores de
miles: los numeros se redondean con `Intl.NumberFormat` y el locale de la conversacion.

**Politica de nulos.** `avg_*` y `calls` nunca son null en la practica: el agregado
devuelve 0 cuando una combinacion no tiene consultas, y la fila no se emite en ese caso.
`last_conversation_id` puede ser null y se omite del Widget. Si una fila llega sin
`avg_duration_s`, se trata como 0.

**Procedencia.** Toda cifra viene de `gemini_usage`, que agrega el registro `usage.jsonl`
del plugin. El Widget muestra la procedencia en `mavis-meta.dataSource` y nunca infiere
valores que no esten en el resultado.

**Tipo de Widget.** `dashboard`.

**Jerarquia visual.**

1. Fila de KPIs: consultas, tokens totales, latencia media, combinaciones medidas.
2. Comparativa principal: una barra por combinacion modelo/esfuerzo.
3. Tabla de detalle con el desglose de tokens por combinacion.

**Layout.** KPIs en `grid-template-columns: repeat(4, 1fr)`. Comparativa en una columna
completa. Tabla debajo a ancho completo.

**Regla del renderizador.** Con **5 filas comparables o menos** usa CSS/SVG (barras de
banco) y **no** llames a `new Chart(...)`. Con **6 filas o mas** usa Chart.js con un
contenedor de altura explicita y `maintainAspectRatio: false`.

**Interacciones locales.**

- Alternar la metrica de las barras entre tokens y latencia: cambia las barras en el
  navegador, sin llamar al modelo.
- Ordenar las filas por consultas, tokens o latencia: reordena la tabla en local.
- Filtrar por modelo: filtra filas en local.
- Marcar la combinacion seleccionada: resalta la fila y la barra.

**Acciones de razonamiento.** Dos, como maximo, sobre elementos visibles:

1. Pulsar una barra: repetir la ultima consulta con esa combinacion y comparar el
   resultado. Payload: `selectedData` con la fila exacta (`id`, `model`, `effort`,
   `avg_duration_s`, `total_tokens`, `calls`) y `userIntent` describiendo la intencion.
2. Pulsar un KPI de latencia: explicar que nivel de esfuerzo conviene segun la latencia
   medida. Payload: `selectedData` con `totals` y las filas de las combinaciones con mayor
   latencia.

**Estados.**

- *Normal*: dashboard completo.
- *Cargando*: KPIs en `--`, pistas de carga en las barras, tabla con filas de esqueleto.
- *Vacio*: se mantiene el marco y se explica en una linea centrada que aun no hay
  consultas registradas y como generarlas.
- *Error*: si `gemini_usage` falla, no se emite Widget; el flujo de negocio responde en
  texto.
- *Auth*: si el CLI no esta autenticado, se dice en texto; el panel no puede medirse.

**Fallback de texto.** La version sin Widget lista las combinaciones con consultas,
tokens y latencia media en texto plano, mas la procedencia. Debe bastar por si solo.
