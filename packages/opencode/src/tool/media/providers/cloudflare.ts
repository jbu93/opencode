/**
 * SMDIR - Cloudflare Workers AI Provider
 * https://developers.cloudflare.com/workers-ai/models/
 *
 * Supports: image, audio, tts, stt
 *
 * Required env vars:
 *   CLOUDFLARE_ACCOUNT_ID
 *   CLOUDFLARE_API_TOKEN
 */

import type {
  MediaProvider,
  MediaCapability,
  ModelInfo,
  ImageGenerationParams,
  ImageOutput,
  AudioGenerationParams,
  AudioOutput,
  TTSParams,
  STTParams,
  TranscriptionOutput,
  MediaData,
} from "../types"
import { AuthError, MediaProviderError, RateLimitError } from "../types"

// ---------------------------------------------------------------------------
// Provider-level config
// ---------------------------------------------------------------------------

const PROVIDER_ID = "cloudflare"
const PROVIDER_NAME = "Cloudflare Workers AI"

const DEFAULTS = {
  image: "@cf/black-forest-labs/flux-1-schnell",
  audio: "@cf/facebook/musicgen-small",
  tts: "@cf/microsoft/phi-2",   // placeholder — CF TTS via AI Gateway
  stt: "@cf/openai/whisper-large-v3-turbo",
} as const

// ---------------------------------------------------------------------------
// Model catalog
// ---------------------------------------------------------------------------

export const models: ModelInfo[] = [
  {
    id: "@cf/black-forest-labs/flux-1-schnell",
    name: "FLUX Schnell (Cloudflare)",
    description: "Fast FLUX text-to-image via Cloudflare Workers AI",
    capabilities: ["image"],
    provider: PROVIDER_ID,
    maxWidth: 1024,
    maxHeight: 1024,
  },
  {
    id: "@cf/stabilityai/stable-diffusion-xl-base-1.0",
    name: "SDXL Base (Cloudflare)",
    description: "Stable Diffusion XL via Cloudflare Workers AI",
    capabilities: ["image"],
    provider: PROVIDER_ID,
    maxWidth: 1024,
    maxHeight: 1024,
  },
  {
    id: "@cf/openai/whisper-large-v3-turbo",
    name: "Whisper Large v3 Turbo (Cloudflare)",
    description: "Fast multilingual speech transcription via Cloudflare Workers AI",
    capabilities: ["stt"],
    provider: PROVIDER_ID,
  },
  {
    id: "@cf/openai/whisper",
    name: "Whisper (Cloudflare)",
    description: "OpenAI Whisper via Cloudflare Workers AI",
    capabilities: ["stt"],
    provider: PROVIDER_ID,
  },
]

// ---------------------------------------------------------------------------
// Internal HTTP helpers
// ---------------------------------------------------------------------------

function getCredentials(): { accountId: string; token: string } {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID
  const token = process.env.CLOUDFLARE_API_TOKEN
  if (!accountId || !token) throw new AuthError(PROVIDER_ID)
  return { accountId, token }
}

function buildUrl(accountId: string, model: string): string {
  return `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${model}`
}

async function runModel<T = unknown>(
  model: string,
  body: unknown,
  asBlob = false,
): Promise<{ result: T; durationMs: number }> {
  const { accountId, token } = getCredentials()
  const start = Date.now()

  const res = await fetch(buildUrl(accountId, model), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  })

  if (res.status === 401 || res.status === 403) throw new AuthError(PROVIDER_ID)
  if (res.status === 429) throw new RateLimitError(PROVIDER_ID)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new MediaProviderError(PROVIDER_ID, `HTTP_${res.status}`, text)
  }

  const durationMs = Date.now() - start

  if (asBlob) {
    const buffer = await res.arrayBuffer()
    return { result: Buffer.from(buffer) as unknown as T, durationMs }
  }

  const json = (await res.json()) as { success: boolean; result: T; errors?: unknown[] }
  if (!json.success) {
    throw new MediaProviderError(PROVIDER_ID, "API_ERROR", JSON.stringify(json.errors))
  }

  return { result: json.result, durationMs }
}

// ---------------------------------------------------------------------------
// Provider implementation
// ---------------------------------------------------------------------------

export const provider: MediaProvider = {
  id: PROVIDER_ID,
  name: PROVIDER_NAME,
  capabilities: ["image", "audio", "stt"] as MediaCapability[],

  // -------------------------------------------------------------------------
  // Image generation — returns raw PNG bytes from CF
  // -------------------------------------------------------------------------
  async generateImage(params: ImageGenerationParams): Promise<ImageOutput> {
    const model = (params.providerOptions?.model as string) ?? DEFAULTS.image

    const body: Record<string, unknown> = {
      prompt: params.prompt,
      ...(params.negativePrompt && { negative_prompt: params.negativePrompt }),
      ...(params.width && { width: params.width }),
      ...(params.height && { height: params.height }),
      ...(params.numInferenceSteps && { num_steps: params.numInferenceSteps }),
      ...(params.guidanceScale !== undefined && { guidance: params.guidanceScale }),
      ...(params.seed !== undefined && { seed: params.seed }),
    }

    // CF returns raw image bytes for image models
    const { result: buffer, durationMs } = await runModel<Buffer>(model, body, true)

    const base64 = buffer.toString("base64")
    const image: MediaData = {
      type: "base64",
      data: base64,
      mimeType: "image/png",
    }

    return { images: [image], provider: PROVIDER_ID, model, durationMs }
  },

  // -------------------------------------------------------------------------
  // Audio generation (MusicGen)
  // -------------------------------------------------------------------------
  async generateAudio(params: AudioGenerationParams): Promise<AudioOutput> {
    const model = (params.providerOptions?.model as string) ?? DEFAULTS.audio

    const body: Record<string, unknown> = {
      prompt: params.prompt,
      ...(params.durationSeconds && { duration: params.durationSeconds }),
    }

    const { result, durationMs } = await runModel<{ audio: string }>(model, body)

    // CF returns base64-encoded audio
    const audio: MediaData = {
      type: "base64",
      data: result.audio,
      mimeType: "audio/mp4",
    }

    return { audio: [audio], provider: PROVIDER_ID, model, durationMs }
  },

  // -------------------------------------------------------------------------
  // Speech-to-Text (Whisper)
  // -------------------------------------------------------------------------
  async transcribeSpeech(params: STTParams): Promise<TranscriptionOutput> {
    const model = (params.providerOptions?.model as string) ?? DEFAULTS.stt

    // Fetch audio and send as base64 or pass URL
    let audioPayload: Record<string, unknown>

    if (typeof params.audio === "string" && params.audio.startsWith("http")) {
      // Fetch the audio from URL and send as bytes
      const audioRes = await fetch(params.audio)
      const audioBuffer = await audioRes.arrayBuffer()
      audioPayload = { audio: Array.from(new Uint8Array(audioBuffer)) }
    } else if (typeof params.audio === "object" && params.audio.type === "url") {
      const audioRes = await fetch(params.audio.url)
      const audioBuffer = await audioRes.arrayBuffer()
      audioPayload = { audio: Array.from(new Uint8Array(audioBuffer)) }
    } else if (typeof params.audio === "object" && params.audio.type === "base64") {
      const bytes = Buffer.from(params.audio.data, "base64")
      audioPayload = { audio: Array.from(bytes) }
    } else {
      audioPayload = { audio: params.audio }
    }

    const body: Record<string, unknown> = {
      ...audioPayload,
      ...(params.language && { language: params.language }),
    }

    const { result, durationMs } = await runModel<{
      text: string
      word_count?: number
      words?: Array<{ word: string; start: number; end: number }>
    }>(model, body)

    return {
      text: result.text,
      provider: PROVIDER_ID,
      model,
      durationMs,
    }
  },
}
