<div align="center">

# SMDIR

**Open-source multimedia AI inference toolkit — free forever.**

A community fork of [OpenCode](https://github.com/opencode-ai/opencode), reimagined for the era of generative media. SMDIR gives you a unified CLI, desktop app, and web interface to run inference against the world's best image, video, audio, and voice AI models — all from a single, provider-agnostic toolkit.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Built with Turborepo](https://img.shields.io/badge/Built%20with-Turborepo-blueviolet)](https://turbo.build)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178c6)](https://www.typescriptlang.org/)
[![Status: Early Development](https://img.shields.io/badge/Status-Early%20Development-orange)]()

</div>

---

## What is SMDIR?

SMDIR (Social Media Director — or just **S·M·DIR**) is an open-source, free alternative to commercial multimedia AI suites. Built on the solid foundations of OpenCode, it extends the platform with a dedicated multimedia inference engine that lets you:

- **Generate images** — text-to-image, image-to-image, inpainting, upscaling
- **Generate video** — text-to-video, image-to-video, video-to-video
- **Generate audio & music** — text-to-music, sound effects, audio continuation
- **Generate speech** — text-to-speech (TTS) and speech-to-text (STT/transcription)

All through a **unified provider abstraction** so you can swap between Replicate, Cloudflare Workers AI, Gemini, Nvidia, or a local Ollama instance — without changing your workflow.

---

## Why SMDIR?

| | SMDIR | Commercial Alternatives |
|---|---|---|
| **Cost** | Free & open-source | Subscription / pay-per-use only |
| **Modalities** | Images, Video, Audio, Voice | Often siloed by modality |
| **Providers** | Multi-provider (Replicate, Cloudflare, Gemini, Nvidia, Ollama…) | Locked to one cloud |
| **Interfaces** | CLI + Desktop + Web | Usually web-only |
| **Self-hostable** | ✅ Yes (Ollama, local models) | ❌ Rarely |
| **Extensible** | Plugin system (inherited from OpenCode) | Closed ecosystem |

---

## Architecture

SMDIR is a **Turborepo monorepo** with a clean separation between the core engine, providers, and interfaces.

```
packages/
├── opencode/          # Core inference engine (TypeScript)
│   └── src/
│       └── tool/
│           └── media/
│               ├── types.ts          # Media types & schemas (Image, Video, Audio, Voice)
│               ├── registry.ts       # Provider registry & routing
│               └── providers/
│                   ├── cloudflare.ts # Cloudflare Workers AI
│                   ├── replicate.ts  # Replicate.com
│                   ├── gemini.ts     # Google Gemini (Imagen, Veo)
│                   ├── nvidia.ts     # Nvidia NIM APIs
│                   └── ollama.ts     # Local models via Ollama
│
├── sdk/               # TypeScript SDK for third-party integrations
├── ui/                # Shared React component library
├── app/               # Web interface (browser)
├── desktop/           # Desktop app (native)
├── desktop-electron/  # Desktop app (Electron)
├── console/           # CLI interface
├── plugin/            # Plugin system
├── shared/            # Shared utilities & configs
└── web/               # Marketing / docs website
```

### Media Provider Abstraction

Every provider implements the same interface:

```typescript
interface MediaProvider {
  // Identity
  id: string;
  name: string;
  capabilities: MediaCapability[];   // "image" | "video" | "audio" | "tts" | "stt"

  // Image generation
  generateImage?(params: ImageGenerationParams): Promise<ImageOutput>;
  editImage?(params: ImageEditParams): Promise<ImageOutput>;

  // Video generation
  generateVideo?(params: VideoGenerationParams): Promise<VideoOutput>;

  // Audio & Music generation
  generateAudio?(params: AudioGenerationParams): Promise<AudioOutput>;

  // Voice (TTS / STT)
  synthesizeSpeech?(params: TTSParams): Promise<AudioOutput>;
  transcribeSpeech?(params: STTParams): Promise<TranscriptionOutput>;
}
```

---

## Supported Providers

| Provider | Images | Video | Audio | TTS | STT | Local |
|---|:---:|:---:|:---:|:---:|:---:|:---:|
| **Replicate** | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ |
| **Cloudflare Workers AI** | ✅ | 🔜 | ✅ | ✅ | ✅ | ❌ |
| **Google Gemini / Veo** | ✅ | ✅ | 🔜 | ✅ | ✅ | ❌ |
| **Nvidia NIM** | ✅ | ✅ | 🔜 | 🔜 | 🔜 | ❌ |
| **Ollama** | ✅ | 🔜 | 🔜 | 🔜 | ✅ | ✅ |

> ✅ Supported &nbsp;|&nbsp; 🔜 Planned &nbsp;|&nbsp; ❌ Not applicable

### Notable Models

**Images**
- Replicate: `black-forest-labs/flux-1.1-pro`, `stability-ai/sdxl`
- Cloudflare: `@cf/black-forest-labs/flux-1-schnell`
- Gemini: `imagen-3.0-generate-002`
- Nvidia: `nvidia/flux-dev`

**Video**
- Replicate: `minimax/video-01`, `luma/ray`
- Gemini: `veo-2.0-generate-001`
- Nvidia: `nvidia/cosmos-1.0-diffusion`

**Audio & Music**
- Replicate: `meta/musicgen`, `suno-ai/bark`
- Cloudflare: `@cf/openai/whisper`

**Voice (TTS/STT)**
- Replicate: `coqui/xtts-v2`, `openai/whisper`
- Gemini: Gemini Live API
- Cloudflare: `@cf/openai/whisper-large-v3-turbo`

---

## Interfaces

### 🖥️ CLI (`packages/console`)
Interactive terminal interface. Run inference from your shell, pipe outputs to files, compose workflows in shell scripts.

```bash
smdir image generate --prompt "a cyberpunk city at dusk" --provider replicate --model flux-1.1-pro
smdir video generate --prompt "ocean waves at sunset" --provider gemini
smdir audio generate --prompt "lo-fi hip hop beat" --provider replicate
smdir tts --text "Hello, world!" --voice nova --provider cloudflare
smdir stt --file audio.mp3 --provider cloudflare
```

### 🗔 Desktop App (`packages/desktop` / `packages/desktop-electron`)
Native desktop experience with a visual canvas for managing generation jobs, viewing outputs, and building prompt templates.

### 🌐 Web App (`packages/app`)
Browser-based interface for teams — no install required. Share prompt templates, view generation history, and collaborate on projects.

---

## Roadmap

### Phase 1 — Foundation (Current)
- [x] Repository structure & monorepo setup
- [x] Provider abstraction interface design
- [ ] Core types & schemas (`types.ts`)
- [ ] Provider registry & routing (`registry.ts`)
- [ ] Replicate provider implementation (images)
- [ ] Basic CLI commands

### Phase 2 — Multi-modal Core
- [ ] Replicate: full image, video, audio, TTS/STT support
- [ ] Cloudflare Workers AI provider
- [ ] Gemini / Veo provider
- [ ] Job queue & async output handling
- [ ] Output file management

### Phase 3 — Interfaces
- [ ] CLI: full command suite with progress display
- [ ] Desktop app (Electron): visual generation canvas
- [ ] Web app: team collaboration features

### Phase 4 — Advanced Features
- [ ] Nvidia NIM provider
- [ ] Ollama local model support (images & STT)
- [ ] Plugin system for custom providers
- [ ] Workflow composer (chain image → video → audio)
- [ ] Prompt template library

---

## Getting Started

> ⚠️ **Early Development** — SMDIR is not yet ready for production use. APIs are unstable and subject to change.

### Prerequisites
- Node.js 20+
- pnpm 9+
- API keys for your chosen provider(s)

### Install

```bash
git clone https://github.com/your-org/smdir.git
cd smdir
pnpm install
```

### Configure

```bash
cp .env.example .env
# Add your provider API keys to .env
```

```env
REPLICATE_API_TOKEN=r8_...
CLOUDFLARE_ACCOUNT_ID=...
CLOUDFLARE_API_TOKEN=...
GEMINI_API_KEY=...
NVIDIA_API_KEY=nvapi-...
```

### Run

```bash
# Development
pnpm dev

# Build all packages
pnpm build
```

---

## Contributing

SMDIR is community-driven and welcomes contributions. Areas where help is most needed:

- **Provider implementations** — implementing the `MediaProvider` interface for new or existing providers
- **Model testing** — testing model outputs and documenting quirks
- **CLI UX** — improving the command-line experience
- **Documentation** — guides, examples, and tutorials

Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a PR.

---

## License

[MIT](LICENSE) — free to use, modify, and distribute.

---

<div align="center">

Built with ❤️ on top of [OpenCode](https://github.com/opencode-ai/opencode) by the SMDIR community.

</div>