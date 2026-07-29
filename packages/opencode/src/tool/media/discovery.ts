import type { ModelInfo, MediaCapability } from "./types"
import * as MediaProviderRegistry from "./registry"

// ---------------------------------------------------------------------------
// Helper: classify model by its ID
// ---------------------------------------------------------------------------

const IMAGE_PATTERNS = [
  "diffusion", "flux", "sdxl", "stable-diffusion", "imagen",
  "dall-e", "wuerstchen", "kandinsky", "deepfloyd", "pixart",
  "playground", "latent-consistency", "lcm", "turbopuffer",
  "qwen-image", "qwen-edit", "edit",
]

const VIDEO_PATTERNS = [
  "cosmos", "video", "animate", "cogvideo", "videocrafter",
  "minimax.*video", "ltx-video", "mochi", "kling", "sora",
]

const AUDIO_PATTERNS = [
  "musicgen", "audioldm", "bark", "harmonai", "riffusion",
]

const TTS_PATTERNS = [
  "tts", "speech", "voice", "vits", "xtts", "coqui",
  "eleven", "playai", "riva-translate",
]

function patternMatch(id: string, patterns: string[]): boolean {
  const lower = id.toLowerCase()
  return patterns.some((p) => lower.includes(p))
}

function classifyCapability(modelId: string): MediaCapability[] {
  const caps: MediaCapability[] = []

  if (patternMatch(modelId, IMAGE_PATTERNS)) caps.push("image")
  if (patternMatch(modelId, VIDEO_PATTERNS)) caps.push("video")
  if (patternMatch(modelId, AUDIO_PATTERNS)) caps.push("audio")
  if (patternMatch(modelId, TTS_PATTERNS)) caps.push("tts")

  if (
    modelId.includes("whisper") ||
    modelId.includes("wav2vec") ||
    modelId.includes("stt") ||
    modelId.includes("transcribe") ||
    modelId.includes("speech-recognition") ||
    modelId.includes("automatic-speech-recognition")
  ) caps.push("stt")

  if (caps.length === 0) {
    if (
      modelId.includes("vision") || modelId.includes("vila") ||
      modelId.includes("kosmos") || modelId.includes("neva") ||
      modelId.includes("phi-3-vision") || modelId.includes("llava") ||
      modelId.includes("deplot")
    ) caps.push("image")
  }

  return caps
}

// ---------------------------------------------------------------------------
// NVIDIA NIM API
// ---------------------------------------------------------------------------

interface NvidiaModelEntry {
  id: string
  object?: string
  created?: number
  owned_by?: string
}

export async function discoverNvidiaModels(apiKey: string): Promise<ModelInfo[]> {
  try {
    const res = await fetch("https://integrate.api.nvidia.com/v1/models", {
      headers: { Authorization: `Bearer ${apiKey}` },
    })
    if (!res.ok) return []

    const data = (await res.json()) as { data: NvidiaModelEntry[] }
    if (!data.data) return []

    const models: ModelInfo[] = []

    for (const entry of data.data) {
      const capabilities = classifyCapability(entry.id)
      if (capabilities.length === 0) continue

      models.push({
        id: entry.id,
        name: entry.id.split("/").pop() ?? entry.id,
        description: `NVIDIA NIM: ${entry.id}`,
        capabilities,
        provider: "nvidia",
        local: false,
      })
    }

    return models
  } catch {
    return []
  }
}

// ---------------------------------------------------------------------------
// NVIDIA Build specific models (available via NVIDIA Build subscription)
// These supplement the NIM catalog with build.nvidia.com hosted models.
// ---------------------------------------------------------------------------

const NVIDIA_BUILD_MODELS: ModelInfo[] = [
  {
    id: "qwen-image-edit-nvpcb-ovsl2sl",
    name: "Qwen Image Edit (NVIDIA Build)",
    description: "Image editing model for PCB inspection via NVIDIA Build",
    capabilities: ["image"],
    provider: "nvidia",
    local: false,
  },
  {
    id: "qwen-image",
    name: "Qwen Image (NVIDIA Build)",
    description: "Qwen text-to-image foundation model via NVIDIA Build",
    capabilities: ["image"],
    provider: "nvidia",
    local: false,
  },
  {
    id: "flux.2-klein-4b",
    name: "FLUX.2 Klein 4B (NVIDIA Build)",
    description: "Fast image generation & editing model via NVIDIA Build",
    capabilities: ["image"],
    provider: "nvidia",
    local: false,
  },
  {
    id: "google/diffusiongemma-26b-a4b-it",
    name: "DiffusionGemma 26B",
    description: "Google text-to-image diffusion model",
    capabilities: ["image"],
    provider: "nvidia",
    local: false,
  },
  {
    id: "black-forest-labs/flux-dev",
    name: "FLUX Dev",
    description: "FLUX.1-dev image generation",
    capabilities: ["image"],
    provider: "nvidia",
    local: false,
  },
  {
    id: "black-forest-labs/flux-schnell",
    name: "FLUX Schnell",
    description: "Fast FLUX.1-schnell image generation",
    capabilities: ["image"],
    provider: "nvidia",
    local: false,
  },
  {
    id: "nvidia/cosmos-1.0-diffusion-7b-text2world",
    name: "Cosmos Text2World 7B",
    description: "NVIDIA Cosmos text-to-video diffusion",
    capabilities: ["video"],
    provider: "nvidia",
    local: false,
  },
  {
    id: "nvidia/cosmos-1.0-diffusion-14b-text2world",
    name: "Cosmos Text2World 14B",
    description: "NVIDIA Cosmos 14B text-to-video",
    capabilities: ["video"],
    provider: "nvidia",
    local: false,
  },
  {
    id: "nvidia/cosmos-reason2-8b",
    name: "Cosmos Reason2 8B",
    description: "NVIDIA Cosmos video understanding",
    capabilities: ["video"],
    provider: "nvidia",
    local: false,
  },
]

// ---------------------------------------------------------------------------
// Fal AI known models
// ---------------------------------------------------------------------------

const FAL_KNOWN_MODELS: ModelInfo[] = [
  { id: "google/gemini-omni-flash/image-to-video", name: "Gemini Omni Flash Img2Vid", description: "Gemini 2.0 Flash image-to-video animation via Fal AI", capabilities: ["video"], provider: "fal", maxVideoDuration: 10 },
  { id: "fal-ai/flux/dev", name: "FLUX Dev", description: "FLUX.1-dev text-to-image", capabilities: ["image"], provider: "fal" },
  { id: "fal-ai/flux/schnell", name: "FLUX Schnell", description: "Fast FLUX text-to-image", capabilities: ["image"], provider: "fal" },
  { id: "fal-ai/flux-pro/v1.1", name: "FLUX Pro 1.1", description: "FLUX.1-pro text-to-image", capabilities: ["image"], provider: "fal" },
  { id: "fal-ai/fast-sdxl", name: "Fast SDXL", description: "Optimized Stable Diffusion XL", capabilities: ["image"], provider: "fal" },
  { id: "fal-ai/stable-diffusion-v3-medium", name: "SD3 Medium", description: "Stable Diffusion 3 Medium", capabilities: ["image"], provider: "fal" },
  { id: "fal-ai/stable-diffusion-v3.5-large", name: "SD3.5 Large", description: "Stable Diffusion 3.5 Large", capabilities: ["image"], provider: "fal" },
  { id: "fal-ai/recraft-v3", name: "Recraft v3", description: "Design-oriented image generation", capabilities: ["image"], provider: "fal" },
  { id: "fal-ai/ideogram-v2", name: "Ideogram v2", description: "Text-to-image with text rendering", capabilities: ["image"], provider: "fal" },
  { id: "fal-ai/minimax/video-01", name: "MiniMax Video-01", description: "High-quality text/video generation", capabilities: ["video"], provider: "fal" },
  { id: "fal-ai/ltx-video", name: "LTX Video", description: "Fast video generation by Lightricks", capabilities: ["video"], provider: "fal" },
  { id: "fal-ai/cogvideox-5b", name: "CogVideoX 5B", description: "Video generation by THUDM", capabilities: ["video"], provider: "fal" },
  { id: "fal-ai/musicgen", name: "MusicGen", description: "Meta text-to-music", capabilities: ["audio"], provider: "fal" },
  { id: "fal-ai/playai-tts", name: "PlayAI TTS", description: "High-quality text-to-speech", capabilities: ["tts"], provider: "fal" },
  { id: "fal-ai/eleven-labs-tts", name: "ElevenLabs TTS", description: "ElevenLabs text-to-speech", capabilities: ["tts"], provider: "fal" },
  { id: "fal-ai/whisper", name: "Whisper (Fal)", description: "OpenAI Whisper transcription", capabilities: ["stt"], provider: "fal" },
]

export function discoverFalModels(): ModelInfo[] {
  return FAL_KNOWN_MODELS
}

// ---------------------------------------------------------------------------
// Registry update – merges discovered models into catalog
// ---------------------------------------------------------------------------

export async function updateModelCatalog(): Promise<void> {
  const nvidiaKey = process.env.NVIDIA_API_KEY
  if (nvidiaKey) {
    const nvidiaModels = await discoverNvidiaModels(nvidiaKey)
    if (nvidiaModels.length > 0) {
      MediaProviderRegistry.registerModels(nvidiaModels)
    }
  }

  if (nvidiaKey) {
    MediaProviderRegistry.registerModels(NVIDIA_BUILD_MODELS)
  }

  const falKey = process.env.FAL_KEY
  if (falKey) {
    MediaProviderRegistry.registerModels(discoverFalModels())
  }
}

export function getAllKnownModels(): ModelInfo[] {
  const nvidiaKey = process.env.NVIDIA_API_KEY
  const models: ModelInfo[] = []
  if (nvidiaKey) models.push(...NVIDIA_BUILD_MODELS)
  if (process.env.FAL_KEY) models.push(...FAL_KNOWN_MODELS)
  return models
}
