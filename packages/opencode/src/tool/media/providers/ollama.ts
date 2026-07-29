/**
 * SMDIR - Ollama Provider
 * https://github.com/ollama/ollama/blob/main/docs/api.md
 *
 * Supports: image (multimodal vision models), stt (via whisper.cpp models)
 * Runs 100% locally — no API key required.
 *
 * Optional env var: OLLAMA_BASE_URL (default: http://localhost:11434)
 */

import type {
  MediaProvider,
  MediaCapability,
  ModelInfo,
  ImageGenerationParams,
  ImageOutput,
  STTParams,
  TranscriptionOutput,
  MediaData,
} from "../types"
import { MediaProviderError } from "../types"

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const PROVIDER_ID = "ollama"
const PROVIDER_NAME = "Ollama (Local)"

function getBaseUrl(): string {
  return process.env.OLLAMA_BASE_URL ?? "http://localhost:11434"
}

const DEFAULTS = {
  image: "llava",
  stt: "whisper",
} as const

// ---------------------------------------------------------------------------
// Model catalog
// Note: Ollama models are installed locally. These are well-known options.
// ---------------------------------------------------------------------------

export const models: ModelInfo[] = [
  {
    id: "llava",
    name: "LLaVA",
    description: "Large Language and Vision Assistant — multimodal image understanding",
    capabilities: ["image"],
    provider: PROVIDER_ID,
    local: true,
  },
  {
    id: "llava:13b",
    name: "LLaVA 13B",
    description: "13B parameter LLaVA model for better image understanding",
    capabilities: ["image"],
    provider: PROVIDER_ID,
    local: true,
  },
  {
    id: "bakllava",
    name: "BakLLaVA",
    description: "Mistral-based vision model",
    capabilities: ["image"],
    provider: PROVIDER_ID,
    local: true,
  },
  {
    id: "whisper",
    name: "Whisper (Ollama)",
    description: "OpenAI Whisper running locally via Ollama",
    capabilities: ["stt"],
    provider: PROVIDER_ID,
    local: true,
  },
]

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

async function post<T>(
  path: string,
  body: unknown,
): Promise<{ data: T; durationMs: number }> {
  const baseUrl = getBaseUrl()
  const start = Date.now()

  let res: Response
  try {
    res = await fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  } catch (err) {
    throw new MediaProviderError(
      PROVIDER_ID,
      "CONNECTION_FAILED",
      `Cannot connect to Ollama at ${baseUrl}. Is Ollama running? (ollama serve)`,
      err,
    )
  }

  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new MediaProviderError(PROVIDER_ID, `HTTP_${res.status}`, text)
  }

  return { data: (await res.json()) as T, durationMs: Date.now() - start }
}

/** Check if a model is available locally */
async function isModelAvailable(modelName: string): Promise<boolean> {
  try {
    const res = await fetch(`${getBaseUrl()}/api/tags`)
    if (!res.ok) return false
    const data = (await res.json()) as { models: Array<{ name: string }> }
    return data.models.some((m) => m.name.startsWith(modelName.split(":")[0]!))
  } catch {
    return false
  }
}

// ---------------------------------------------------------------------------
// Provider implementation
// ---------------------------------------------------------------------------

export const provider: MediaProvider = {
  id: PROVIDER_ID,
  name: PROVIDER_NAME,
  capabilities: ["image", "stt"] as MediaCapability[],

  // -------------------------------------------------------------------------
  // Image understanding — Ollama vision models can describe/analyze images.
  // Note: Ollama does NOT generate images natively (text-to-image).
  // This method uses a vision model to process an image + prompt (img2txt).
  // For actual image generation locally, pair with a Stable Diffusion backend.
  // -------------------------------------------------------------------------
  async generateImage(params: ImageGenerationParams): Promise<ImageOutput> {
    const model = (params.providerOptions?.model as string) ?? DEFAULTS.image

    // Check model is available
    const available = await isModelAvailable(model)
    if (!available) {
      throw new MediaProviderError(
        PROVIDER_ID,
        "MODEL_NOT_FOUND",
        `Model "${model}" is not installed. Run: ollama pull ${model}`,
      )
    }

    // Ollama generate API — for vision models, we pass the prompt and any
    // provided image. The response is text describing what the model sees.
    // For actual local image generation, users should configure a SD backend.
    const body: Record<string, unknown> = {
      model,
      prompt: params.prompt,
      stream: false,
      ...(params.seed !== undefined && { options: { seed: params.seed } }),
    }

    // If an image was passed via providerOptions (as base64), include it
    if (params.providerOptions?.imageBase64) {
      body.images = [params.providerOptions.imageBase64]
    }

    const { data, durationMs } = await post<{ response: string }>(
      "/api/generate",
      body,
    )

    // Return the text response as a text/plain "image" (vision model output)
    const output: MediaData = {
      type: "base64",
      data: Buffer.from(data.response, "utf8").toString("base64"),
      mimeType: "text/plain",
    }

    return {
      images: [output],
      provider: PROVIDER_ID,
      model,
      durationMs,
      metadata: { note: "Ollama vision output — not pixel image generation" },
    }
  },

  // -------------------------------------------------------------------------
  // Speech-to-Text via Whisper on Ollama
  // -------------------------------------------------------------------------
  async transcribeSpeech(params: STTParams): Promise<TranscriptionOutput> {
    const model = (params.providerOptions?.model as string) ?? DEFAULTS.stt

    const available = await isModelAvailable(model)
    if (!available) {
      throw new MediaProviderError(
        PROVIDER_ID,
        "MODEL_NOT_FOUND",
        `Model "${model}" is not installed. Run: ollama pull ${model}`,
      )
    }

    // Convert audio to base64 for the Ollama API
    let audioBase64: string
    let mimeType = "audio/mp3"

    if (typeof params.audio === "string" && params.audio.startsWith("http")) {
      const res = await fetch(params.audio)
      const buf = await res.arrayBuffer()
      mimeType = res.headers.get("content-type") ?? "audio/mp3"
      audioBase64 = Buffer.from(buf).toString("base64")
    } else if (typeof params.audio === "object" && params.audio.type === "url") {
      const res = await fetch(params.audio.url)
      const buf = await res.arrayBuffer()
      audioBase64 = Buffer.from(buf).toString("base64")
    } else if (typeof params.audio === "object" && params.audio.type === "base64") {
      audioBase64 = params.audio.data
      mimeType = params.audio.mimeType
    } else if (typeof params.audio === "object" && params.audio.type === "buffer") {
      audioBase64 = params.audio.buffer.toString("base64")
      mimeType = params.audio.mimeType
    } else {
      throw new MediaProviderError(PROVIDER_ID, "INVALID_INPUT", "Unsupported audio input type")
    }

    const body: Record<string, unknown> = {
      model,
      prompt: params.translate
        ? "Transcribe this audio and translate to English."
        : "Transcribe this audio.",
      images: [audioBase64],   // Ollama sends audio as base64 in images array for multimodal
      stream: false,
      ...(params.language && { options: { language: params.language } }),
    }

    const { data, durationMs } = await post<{ response: string }>("/api/generate", body)

    return {
      text: data.response,
      provider: PROVIDER_ID,
      model,
      durationMs,
    }
  },
}
