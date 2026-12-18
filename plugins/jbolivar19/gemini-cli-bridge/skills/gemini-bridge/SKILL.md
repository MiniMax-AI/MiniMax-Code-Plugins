---
name: gemini-bridge
description: Usar los modelos de Gemini mediante el CLI de Gemini cuando el usuario pida consultar a Gemini, comparar otro modelo, pedir un plan sin tocar archivos, o delegar la edición de archivos del proyecto. Cubre estado del CLI, elección de modelo y esfuerzo, y los modos consult, plan, edit y auto.
---

# Gemini CLI Bridge

Habla con los modelos de Gemini a través del CLI de Gemini (Antigravity CLI) usando las
herramientas MCP del servidor `gemini-bridge`.

## Dos formas de usar Gemini

- **Como modelo del selector**: el plugin registra el proveedor `gemini-cli-bridge` en
  `config.yaml`, con los modelos del CLI (`gemini-4-hydrogen` y sus variantes de
  esfuerzo). Si eliges uno de esos modelos en el selector de MCode, el tráfico pasa por
  el puente local `127.0.0.1:8789`, que lo traduce al CLI real.
- **Como herramienta**: las herramientas MCP de abajo, para delegar una consulta
  concreta sin cambiar de modelo en la conversación.

## Composición con el panel de uso

Este Skill es completo por si solo: siempre puedes responder en texto. La Skill
`gemini-bridge-visualizer` es un complemento opcional para cuando el usuario pregunta
por **coste, tokens o latencia** de los distintos niveles de esfuerzo.

Cuando esa pregunta aparezca:

1. Llama a `gemini_usage` y entrega el resultado.
2. Si el panel visual esta disponible y el Host lo renderiza, delega en la Skill
   `gemini-bridge-visualizer` para que pinte la comparativa.
3. Si no hay visualizacion disponible, responde en texto con las mismas cifras: el
   panel nunca es obligatorio.

## Herramientas

| Herramienta | Para qué |
| --- | --- |
| `gemini_status` | Verificar que el CLI existe, su versión, si la autenticación con Google está activa y qué modelos expone. |
| `gemini_models` | Listar los identificadores exactos de los modelos disponibles. |
| `gemini_prompt` | Enviar la consulta y devolver la respuesta de Gemini. |
| `gemini_usage` | Devolver el uso agregado por modelo y esfuerzo: consultas, latencia media y tokens. Es la fuente del panel de coste. |

## Procedimiento

1. Si el usuario pregunta por modelos o no sabes si el CLI responde, llama primero a
   `gemini_status`. Si la autenticación no está activa, dilo y pide iniciar sesión con
   Google; no sigas intentando consultas.
2. Elige el modelo con `gemini_models` cuando el usuario pida uno concreto o quieras
   verificar el identificador. Usa el identificador devuelto tal cual.
3. Llama a `gemini_prompt` con el `prompt` y el `mode` que corresponda.
4. Devuelve la respuesta de Gemini al usuario. Si la respuesta incluye un
   `conversation_id` y el usuario quiere continuar el hilo, pásalo como
   `conversation_id` en la siguiente llamada.

## Modos

- `consult` (por defecto): Gemini solo responde. Úsalo para preguntas, revisiones de
  código que se le pasan como texto y explicaciones.
- `plan`: Gemini analiza y propone un plan sin modificar archivos. Úsalo cuando el
  usuario quiere un plan antes de tocar nada.
- `edit`: Gemini puede editar archivos del directorio `cwd`. Úsalo cuando el usuario
  pidió aplicar cambios en el proyecto.
- `auto`: Gemini opera de forma autónoma. Úsalo solo para tareas abiertas que el usuario
  delegó por completo y pidió que Gemini las resuelva por su cuenta.

## Modelos y esfuerzo

- El esfuerzo de razonamiento son `low`, `medium`, `high`, `xhigh` y `max`.
- El identificador del modelo ya puede traer el esfuerzo en el sufijo
  (por ejemplo `gemini-4-hydrogen-high`). No repitas el esfuerzo en ese caso: pasar
  `--model` con sufijo y `--effort` a la vez es un error del CLI.
- Para cambiar el esfuerzo de un modelo base, pasa el modelo sin sufijo y el
  `effort` aparte: `model: "gemini-4-hydrogen"`, `effort: "high"`.
- El CLI informa de los esfuerzos válidos ante un valor inválido; corrige y reintenta.

## Contexto de trabajo

- Define `cwd` cuando la tarea apunte a un proyecto concreto. Sin `cwd`, Gemini
  trabaja en el directorio actual de la sesión.
- En los modos `edit` y `auto` el CLI auto-aprueba sus propias herramientas. Revisa
  después los archivos que quedaron modificados y reporta los cambios al usuario.
- Cada consulta arrastra una base fija de contexto del CLI (unos 12 mil tokens de
  entrada), así que envía a Gemini solo lo que necesita, no el proyecto entero.
- No hay límite practical de tamaño del prompt: los prompts largos viajan por stdin y
  los cortos como argumento de línea de comandos.
- `timeout_ms` es opcional: por defecto 180000 ms, máximo 900000. Súbelo solo para
  tareas largas.

## Límites

- El CLI escribe texto plano en el directorio del proyecto cuando le pides que edite
  archivos. No le pidas que ejecute comandos destructivos sin confirmarlo antes.
- Si el CLI no está disponible, `gemini_status` lo indica con la ruta que buscó
  (`ANTIGRAVITY_CLI`, runtime gestionado de OpenBot o `PATH`).
