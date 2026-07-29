# SMDIR - Project Context for AI Agents

> **Siempre lee este documento completo antes de hacer cualquier cambio.** Contiene el contexto arquitectónico, decisiones de diseño, bugs conocidos y estado actual del proyecto.

---

## ¿Qué es SMDIR?

**SMDIR** es un fork de **OpenCode v1.18.9** que lo convierte en un **Multimedia AI Inference Engine** — un motor de terminal para generación y procesamiento de imágenes, video, audio y speech-to-text usando múltiples proveedores de IA (NVIDIA NIM, Fal AI, Ollama, Whisper local, etc.).

El objetivo arquitectónico es operar como **TUI** (Terminal User Interface) completo, no como una CLI ni una REPL simple.

---

## Clasificación de Interfaces de Terminal

| Tipo | Nombre | Definición | Ejemplos |
|------|--------|-----------|----------|
| **CLI** | Command Line Interface | Flujo lineal y comandos atómicos. Entrada + flags → salida texto plano. Sin estado interactivo. | `git`, `docker`, `curl` |
| **REPL** | Read-Eval-Print Loop | Ciclo continuo: lee entrada, evalúa, imprime resultado, espera siguiente. Mantiene estado/sesión en memoria. | `python`, `node`, Claude Code |
| **TUI** | Terminal User Interface | Interfaz textual enriquecida con pseudográficos, marcos ANSI, navegación por teclado, layouts, paneles flotantes. | OpenCode, `lazygit`, `htop` |
| **Wizard** | Interactive Prompt / Wizards | Capa sobre CLI con selección por flechas, checkboxes, preguntas paso a paso antes de ejecutar. | `npm init`, `inquirer.js` |

**SMDIR debe ser TUI completo** — no una REPL ni CLI. Actualmente tiene una implementación híbrida (REPL con elementos TUI via raw-mode + ANSI). La meta es migrar a SolidJS/OpenTUI como el OpenCode original.

---

## Estado Actual del Proyecto (v1.0.0)

### Arquitectura General

```
opensmdir (entrypoint)
  └─ cli/index.ts → arranca interactive.ts
       ├─ interactive.ts        → Sesión principal (loop de mensajes)
       ├─ interactive-input.ts  → Input raw-mode + panel autocomplete (TUI layer)
       ├─ image.ts              → Comando /image (generación CLI directa)
       └─ utils.ts              → Colores ANSI, banners, helpers

tool/media/
  ├─ registry.ts                → Provider Registry + Model Catalog
  ├─ discovery.ts               → Descubrimiento de modelos via APIs
  ├─ autoload.ts                → Registro de providers al startup
  ├─ validator.ts               → Validación de entorno (API keys)
  ├─ agent.ts                   → LLM agent para detección de intención
  ├─ types.ts                   → Tipos compartidos
  └─ providers/
       ├─ nvidia.ts             → Provider NVIDIA NIM Build
       ├─ fal.ts                → Provider Fal AI
       ├─ ollama.ts             → Provider Ollama (local)
       └─ whisper-local.ts      → Provider Whisper (local STT)
```

### TUI Layer Actual (interactive-input.ts)

- **Raw-mode stdin** con manejo de teclas individuales (flechas, Enter, Esc, Backspace, Ctrl+C)
- **Panel de autocompletado** que aparece al escribir `/`
- Navegación con **↑/↓**, selección con **Enter**, cierre con **Esc**
- Renderizado via códigos ANSI: save/restore cursor (`\x1b7`/`\x1b8`), clearLine, cursorUp/Down
- El panel se dibuja **encima** de la línea de input (nunca debajo)
- Ancho máximo 64 columnas, limitado a `Math.floor((termRows - 2) / 3) - 1` items visibles

### Provider System (registry.ts)

- `Map<string, MediaProvider>` — providers registrados por `provider.id`
- `Map<string, ModelInfo[]>` — catálogo de modelos por provider
- `register(provider)` → agrega al provider map
- `registerModels(models)` → agrega al model catalog
- `get(providerId)` → lookup, lanza `PROVIDER_NOT_FOUND` si no existe
- `listModels()` → todos los modelos del catálogo

### Provider Registration Flow (autoload.ts)

```
autoload.ts se ejecuta una vez al startup (import en cli/index.ts)
  ├── whisper-local: registrado SIEMPRE (local, sin API key)
  ├── ollama: registrado SIEMPRE (local, sin API key)
  ├── nvidia: registrado SOLO si NVIDIA_API_KEY está seteada
  ├── fal: registrado SOLO si FAL_KEY está seteada
  ├── gemini: registrado SOLO si GEMINI_API_KEY está seteada
  ├── cloudflare: registrado SOLO si CLOUDFLARE_ACCOUNT_ID + API_TOKEN
  ├── replicate: registrado SOLO si REPLICATE_API_TOKEN
  └── updateModelCatalog() → descubre modelos dinámicamente via APIs
```

**Bug conocido (fixeado en v1.0.0):** `NVIDIA_BUILD_MODELS` se registraban en el catálogo incondicionalmente, pero el provider solo se registraba con API key. Esto causaba `PROVIDER_NOT_FOUND`. Ahora ambos están gated por `NVIDIA_API_KEY`.

### Interactive Mode (interactive.ts)

- Loop `while (true)` con `await readInput(promptStr, {...})`
- Muestra el directorio de trabajo actual (`process.cwd()`) en el header
- El prompt incluye el directorio actual abreviado: `smdir ~/ruta ›`
- Comandos detectados por `findCommand()` con fuzzy matching y tolerancia a typos
- `/model` → gestión de modelos de texto (agente)
- `/media` → gestión de modelos de media (generación)
- `/help` → ayuda de comandos
- Catálogo numerado (`/media list`) con selección via `/<numero>`
- Chat history en `chatHistory[]` (array de mensajes)
- Procesamiento con agente LLM o por keywords según disponibilidad

### Comandos Actuales

| Comando | Descripción | Subcomandos |
|---------|-------------|-------------|
| `/help` | Muestra ayuda | — |
| `/model` | Gestiona modelo de texto (agente) | list, use, status, free, zen-key |
| `/media` | Gestiona modelo de media | list, use, clear, status |
| `/exit` | Sale de la sesión | — |
| `/<N>` | Selecciona modelo N del catálogo | — |

### Modelos de Media Disponibles (según API keys)

**Siempre disponibles (locales):**
- whisper-local: whisper-tiny, base, small, medium, large-v3 (STT)
- ollama: llava, llava:13b, bakllava (image), whisper (STT)

**Con NVIDIA_API_KEY:**
- nvidia: qwen-image, flux.2-klein-4b, flux-dev, flux-schnell, cosmos (image/video)

**Con FAL_KEY:**
- fal-ai: flux.1-schnell, flux.1-dev, minimax video, haiper video

---

## Bugs Conocidos y Decisiones Técnicas

### Bugs Fixeados
1. **Panel autocomplete dibujaba debajo del input** → ahora va cursorUp(rowCount) desde L, dibuja encima
2. **readInput se colgaba tras seleccionar comando** → ahora resuelve Promise con ""
3. **stripAnsi incompleto** → regex completo /\x1b\[[0-9;]*[a-zA-Z]/g
4. **NVIDIA_BUILD_MODELS incondicional** → ahora gated por NVIDIA_API_KEY
5. **No funcionaba copiar/pegar** → soporte bracketed paste mode (\x1b[200~...\x1b[201~)

### Decisiones Técnicas

1. **Raw-mode vs OpenTUI**: La capa TUI actual usa raw-mode stdin con ANSI. La migración a SolidJS/OpenTUI está pendiente. Ver `packages/tui/src/component/prompt/autocomplete.tsx` para referencia.
2. **Provider discovery**: Los modelos se descubren dinámicamente via APIs (NVIDIA Build, Fal) además de los catálogos estáticos.
3. **Gating de modelos**: Los modelos solo aparecen en el catálogo si su API key está presente, para evitar errores PROVIDER_NOT_FOUND.
4. **Comandos con typos**: El sistema tolera typos en comandos usando fuzzy matching (levenshtein-like).

---

## Archivos Clave

| Archivo | Rol |
|---------|-----|
| `src/cli/index.ts` | Entrypoint, arranca `startAgentSession()` |
| `src/cli/commands/interactive.ts` | Sesión interactiva principal, loop de mensajes |
| `src/cli/commands/interactive-input.ts` | TUI layer: raw-mode input + panel autocomplete |
| `src/cli/commands/image.ts` | Comando /image (generación directa) |
| `src/cli/utils.ts` | Colores ANSI, banner SMDIR, helpers |
| `src/tool/media/registry.ts` | Provider Registry + Model Catalog |
| `src/tool/media/discovery.ts` | Descubrimiento de modelos via APIs |
| `src/tool/media/autoload.ts` | Registro de providers al startup |
| `src/tool/media/validator.ts` | Validación de API keys y entorno |
| `src/tool/media/types.ts` | Tipos compartidos (MediaCapability, ModelInfo, MediaProvider) |
| `src/tool/media/providers/nvidia.ts` | Provider NVIDIA NIM Build |
| `src/tool/media/providers/fal.ts` | Provider Fal AI |
| `src/tool/media/providers/ollama.ts` | Provider Ollama local |
| `src/tool/media/providers/whisper-local.ts` | Provider Whisper local |

---

## Código de OpenCode Disponible (fork inheritance)

SMDIR es un fork de **OpenCode v1.18.9**. Todo el código de OpenCode está presente y accesible, incluyendo funcionalidades que SMDIR aún no utiliza pero puede reutilizar:

### TUI Framework (`packages/tui/`)
- **SolidJS + OpenTUI** (`@opentui/solid`, `@opentui/core`, `@opentui/keymap`)
- `<Autocomplete>` component — panel de selección con fuzzy search, arrow keys, scroll
- `<Prompt>` composer — textarea multilinea con mención @ y slash commands
- `<Scrollbox>` — scroll virtual con soporte de teclado/ratón
- Layout system — paneles, modales, layouts en grid
- Keymap system — bindings de teclas configurables (`useBindings`)

### Run Mode (`packages/opencode/src/cli/cmd/run/`)
- `footer.prompt.tsx` — state machine del prompt (composer + autocomplete)
- `footer.menu.tsx` — menú visual de selección (RunFooterMenu)
- `footer.view.tsx` — layout del footer con prompt + menú + status
- `scrollback.writer.tsx` — renderizado de historial con scroll
- `runtime.stdin.ts` — manejo de stdin interactivo
- `session-data.ts` — datos de sesión persistente

### Cómo Migrar la TUI Actual a SolidJS/OpenTUI

1. Reemplazar `interactive-input.ts` (raw-mode handler) con `<Prompt>` + `<Autocomplete>` de `packages/tui/src/component/prompt/`
2. Reemplazar el loop `while(true)` de `interactive.ts` con el sistema de rutas de `packages/tui/src/app.tsx`
3. Los comandos (`/media`, `/model`, etc.) se registran via keymap con `slashName`
4. El historial de chat se renderiza con `<Scrollbox>` + `scrollback.writer.tsx`

### Sistema de Archivos y Proyectos
- `packages/core/src/project/` — detección de proyectos, watch de archivos
- `packages/core/src/file/` — lectura/escritura de archivos con permisos
- `packages/opencode/src/cli/cmd/run/entry.body.ts` — manejo de plan mode (approval de cambios)

---

## Próximos Pasos / Roadmap

1. **Migrar a TUI completo con SolidJS + OpenTUI**
   - Reemplazar `interactive-input.ts` con componentes basados en `@opentui/solid`
   - Implementar `<Autocomplete>` como el de OpenCode
   - Paneles, modales, scroll, layouts

2. **Más proveedores de media**
   - Google Gemini (imagen/video/audio)
   - Stability AI
   - ElevenLabs (TTS)

3. **Mejoras UX**
   - Preview de imágenes en terminal (Sixel, Kitty, iTerm2)
   - Historial persistente de sesiones
   - Múltiples sesiones concurrentes

---

## Versioning

- SMDIR usa **SemVer** (Major.Minor.Patch), tracked in `version.json` y `packages/opencode/package.json`.
- `version.json` es la fuente de verdad para la versión del fork.
- `packages/opencode/package.json` debe mantenerse sincronizado.
- Antes de mergear cualquier PR que cambie funcionalidad:
  1. Incrementar la versión en `version.json`
  2. Agregar entry al inicio de `CHANGELOG.md`
  3. Actualizar `packages/opencode/package.json` si aplica

## Version History

- **v1.0.0** — Initial SMDIR release (fork from opencode v1.18.9). Ver `CHANGELOG.md`.

---

## Convenciones de OpenCode (heredadas)

- Para regenerar el JavaScript SDK: `./packages/sdk/js/script/build.ts`
- Después de cambiar el Protocol público o Server `HttpApi`: `bun run generate` desde `packages/client`. No editar `src/generated` ni `src/generated-effect` directamente.
- Mantener dependencias runtime dirigidas: Schema → Core → Protocol, Core/Protocol → Server.
- La rama default es `dev`. `main` puede no existir localmente; usar `dev` o `origin/dev` para diffs.

## Branch Names

Máximo 3 palabras separadas por guiones. Sin prefijos `feat/` o `fix/`.

Ejemplos: `session-recovery`, `fix-scroll-state`, `regenerate-sdk`.

## Commits y PR Titles

Formato conventional commit: `type(scope): summary`.

Types válidos: `feat`, `fix`, `docs`, `chore`, `refactor`, `test`.
Scopes: `core`, `opencode`, `tui`, `app`, `desktop`, `sdk`, `plugin`.

Ejemplos: `fix(tui): simplify thinking toggle styling`, `docs: update contributing guide`, `chore(sdk): regenerate types`.

## Estilo de Código

### Principios Generales

- Mantener lógica en una función a menos que sea componible o reutilizable
- No extraer helpers de un solo uso preventivamente
- Evitar `try`/`catch`
- Evitar tipo `any`
- Usar Bun APIs cuando sea posible (`Bun.file()`)
- Confiar en inferencia de tipos; evitar anotaciones explícitas
- Preferir métodos funcionales de array (flatMap, filter, map) sobre for loops; usar type guards en filter
- Reducir variables: inline cuando un valor se usa una sola vez

### Destructuring

Evitar destructuring innecesario. Usar dot notation para preservar contexto.

### Imports

- Nunca alias imports (`import { foo as bar }`)
- Nunca star imports (`import * as Foo`)
- Namespace via `import { Project } from "@/..."`
- Preferir imports dinámicos para módulos pesados en code paths de startup

### Variables

Preferir `const` sobre `let`. Usar ternarios o early returns.

### Control Flow

Evitar `else`. Preferir early returns.

### Schema Definitions (Drizzle)

Usar snake_case para field names.

## Testing (OpenCode heredado)

- Evitar mocks
- No duplicar lógica en tests
- Tests no se ejecutan desde la raíz; correr desde el package dir

## Type Checking

- Siempre usar `bun typecheck` desde el package dir, nunca `tsc` directamente.
