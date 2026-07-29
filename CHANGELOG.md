# Changelog

## [1.1.0] — 2026-07-28

### Changed

- **TUI migrada a OpenTUI + SolidJS** — reemplazo completo del raw-mode ANSI por el framework OpenTUI (`@opentui/solid`, `@opentui/core`)
- **Nuevo entrypoint TUI** — `packages/opencode/src/tui/index.tsx` + `app.tsx` con componentes declarativos
- **Comandos ahora en `<autocomplete>` tipado** — `/help`, `/model`, `/media`, `/catalog`, `/providers`, `/status`, `/clear`, `/exit`
- **Scrollback con `<Scrollbox>`** — historial de conversación con scroll virtual
- **Status bar** — feedback visual del estado actual

### Removed

- **Raw-mode ANSI TUI** — reemplazado `interactive-input.ts` y `interactive.ts` (código legacy preservado, ya no se usa en runtime)

## [1.0.0] — 2026-07-28

Initial release of **SMDIR** — Multimedia AI Inference Engine, forked from OpenCode v1.18.9.

### Added

- **Media Provider System** — plugin-based architecture for multimedia AI providers (image, video, audio, STT, TTS)
- **NVIDIA Build Provider** — text-to-image (Qwen, FLUX), image-to-video (Cosmos), video understanding (Cosmos Reason)
- **Fal AI Provider** — image generation (FLUX.1-schnell, FLUX.1-dev), video generation (Minimax, Haiper)
- **Ollama Provider** — local LLaVA (image understanding), Whisper (STT)
- **Whisper Local Provider** — 100% local STT via whisper.cpp (tiny through large-v3)
- **Interactive Chat Mode** (`opensmdir`) — full interactive session with streaming responses
- **Agent Integration** — LLM agent detects user intent and routes to appropriate media provider
- **Smart Model Selection** — intent-based provider/model routing for image, video, audio tasks
- **Text Model System** — multi-provider text models for agent thinking (Ollama, Zen API)
- **Catalog System** — `/media list` with numbered selection and `/N` shortcuts
- **Autocomplete Panel** — type `/` to see available commands, navigate with arrow keys
- **Media Generation Commands** — `/media use`, `/media list`, `/media clear`, `/media status`
- **Model Commands** — `/model list`, `/model use`, `/model status`, `/model free`
- **SMDIR ASCII Banner** — branded launch splash
- **Animated Spinner** — visual feedback during media generation

### Fixed

- Autocomplete panel now renders above the input line (not overlapping it)
- `hideAutocomplete` correctly clears only the panel area
- `readInput` properly completes after selecting an autocomplete command
- `stripAnsi` regex handles all ANSI escape codes, not just SGR
- Provider model registration is gated behind API key presence
