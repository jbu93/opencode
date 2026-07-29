/**
 * SMDIR - Google Gemini Provider
 * https://ai.google.dev/api
 *
 * Supports: image (Imagen 3), video (Veo 2), tts (Gemini Live), stt
 *
 * Required env var: GEMINI_API_KEY
 */

import type {
  MediaProvider,
  MediaCapability,
  ModelInfo,
  ImageGenerationParams,
  ImageOutput,
  VideoGenerationParams,
  VideoOutput,
  TTSParams,
  STTParams,
  TranscriptionOutput,
  MediaData,
} from "../types"
import { AuthError, MediaProviderError, RateLimitError } from "../types"

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const PROVIDER_ID = "gemini"
const PROVIDER_NAME = "Google Gemini"
const BASE_URL = "https://generativelanguage.googleapis.com"

const DEFAULTS = {
  image: "imagen-3.0-generate-002",
  video: "veo-2.0-generate-001",
  tts: "gemini-2.5-flash-preview-tts",
  stt: "gemini-2.0-flash",
} as const

// ---------------------------------------------------------------------------
// Model catalog
// ---------------------------------------------------------------------------

export const models: ModelInfo[] = [
  {
    id: "imagen-3.0-generate-002",
    name: "Imagen 3",
    description: "Google's highest quality text-to-image model",
    capabilities: ["image"],
    provider: PROVIDER_ID,
    maxWidth: 1536,
    maxHeight: 1536,
  },
  {
    id: "imagen-3.0-fast-generate-001",
    name: "Imagen 3 Fast",
    description: "Faster variant of Imagen 3 for rapid iteration",
    capabilities: ["image"],
    provider: PROVIDER_ID,
  },
  {
    id: "veo-2.0-generate-001",
    name: "Veo 2",
    description: "Google's state-of-the-art video generation model",
    capabilities: ["video"],
    provider: PROVIDER_ID,
    maxVideoDuration: 8,
  },
  {
    id: "gemini-2.5-flash-preview-tts",
    name: "Gemini 2.5 Flash TTS",
    description: "Multi-speaker text-to-speech via Gemini 2.5 Flash",
    capabilities: ["tts"],
    provider: PROVIDER_ID,
  },
  {
    id: "gemini-2.0-flash",
    name: "Gemini 2.0 Flash",
    description: "Fast multimodal model — used for audio transcription",
    capabilities: ["stt"],
    provider: PROVIDER_ID,
  },
]

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function getApiKey(): string {
  const key = process.env.GEMINI_API_KEY
  if (!key) throw new AuthError(PROVIDER_ID)
  return key
}

async function request<T>(
  method: "GET" | "POST",
  path: string,
  body?: unknown,
): Promise<{ data: T; durationMs: number }> {
  const key = getApiKey()
  const url = `${BASE_URL}${path}?key=${key}`
  const start = Date.now()

  const res = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })

  if (res.status === 401 || res.status === 403) throw new AuthError(PROVIDER_ID)
  if (res.status === 429) {
    const retryAfter = res.headers.get("Retry-After")
    throw new RateLimitError(PROVIDER_ID, retryAfter ? parseInt(retryAfter) * 1000 : undefined)
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new MediaProviderError(PROVIDER_ID, `HTTP_${res.status}`, text)
  }

  return { data: (await res.json()) as T, durationMs: Date.now() - start }
}

/** Poll a long-running operation until done */
async function pollOperation<T>(
  operationName: string,
  timeoutMs = 300_000,
  pollIntervalMs = 3_000,
): Promise<T> {
  const key = getApiKey()
  const deadline = Date.now() + timeoutMs

  while (Date.now() < deadline) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/${operationName}?key=${key}`,
    )
    const op = (await res.json()) as { done?: boolean; response?: T; error?: { message: string } }

    if (op.error) {
      throw new MediaProviderError(PROVIDER_ID, "OPERATION_FAILED", op.error.message)
    }
    if (op.done && op.response) return op.response

    await new Promise((r) => setTimeout(r, pollIntervalMs))
  }

  throw new MediaProviderError(PROVIDER_ID, "TIMEOUT", `Operation ${operationName} timed out`)
}

// ---------------------------------------------------------------------------
// Provider implementation
// ---------------------------------------------------------------------------

export const provider: MediaProvider = {
  id: PROVIDER_ID,
  name: PROVIDER_NAME,
  capabilities: ["image", "video", "tts", "stt"] as MediaCapability[],

  // -------------------------------------------------------------------------
  // Image generation (Imagen 3)
  // -------------------------------------------------------------------------
  async generateImage(params: ImageGenerationParams): Promise<ImageOutput> {
    const model = (params.providerOptions?.model as string) ?? DEFAULTS.image

    const body = {
      instances: [{ prompt: params.prompt }],
      parameters: {
        sampleCount: params.numOutputs ?? 1,
        ...(params.aspectRatio && { aspectRatio: params.aspectRatio }),
        ...(params.negativePrompt && { negativePrompt: params.negativePrompt }),
        ...(params.seed !== undefined && { seed: params.seed }),
        includeRaiReason: true,
      },
    }

    const { data, durationMs } = await request<{
      predictions: Array<{ bytesBase64Encoded: string; mimeType: string }>
    }>("POST", `/v1/models/${model}:predict`, body)

    const images: MediaData[] = (data.predictions ?? []).map((p) => ({
      type: "base64",
      data: p.bytesBase64Encoded,
      mimeType: p.mimeType ?? "image/png",
    }))

    return { images, provider: PROVIDER_ID, model, durationMs }
  },

  // -------------------------------------------------------------------------
  // Video generation (Veo 2) — async long-running operation
  // -------------------------------------------------------------------------
  async generateVideo(params: VideoGenerationParams): Promise<VideoOutput> {
    const model = (params.providerOptions?.model as string) ?? DEFAULTS.video

    const imageUrl =
      params.image
        ? typeof params.image === "string"
          ? params.image
          : (params.image as { url: string }).url
        : undefined

    const body: Record<string, unknown> = {
      model: `models/${model}`,
      instances: [
        {
          prompt: params.prompt,
          ...(imageUrl && {
            image: { gcsUri: imageUrl },
          }),
        },
      ],
      parameters: {
        aspectRatio: params.aspectRatio ?? "16:9",
        durationSeconds: params.durationSeconds ?? 6,
        ...(params.negativePrompt && { negativePrompt: params.negativePrompt }),
        ...(params.seed !== undefined && { seed: params.seed }),
      },
    }

    const start = Date.now()
    const { data: opInit } = await request<{ name: string }>(
      "POST",
      `/v1beta/models/${model}:predictLongRunning`,
      body,
    )

    const result = await pollOperation<{
      videos: Array<{ gcsUri: string; mimeType: string }>
    }>(opInit.name)

    const videoUrl = result.videos?.[0]?.gcsUri ?? ""

    return {
      video: { type: "url", url: videoUrl },
      provider: PROVIDER_ID,
      model,
      durationMs: Date.now() - start,
      videoDurationSeconds: params.durationSeconds,
    }
  },

  // -------------------------------------------------------------------------
  // Text-to-Speech (Gemini 2.5 Flash TTS)
  // -------------------------------------------------------------------------
  async synthesizeSpeech(params: TTSParams): Promise<AudioOutput> {
    const model = (params.providerOptions?.model as string) ?? DEFAULTS.tts

    const body = {
      contents: [{ parts: [{ text: params.text }] }],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: params.voice ?? "Puck",
            },
          },
        },
      },
    }

    const { data, durationMs } = await request<{
      candidates: Array<{
        content: {
          parts: Array<{ inlineData?: { mimeType: string; data: string } }>
        }
      }>
    }>("POST", `/v1beta/models/${model}:generateContent`, body)

    const audioPart = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)
    if (!audioPart?.inlineData) {
      throw new MediaProviderError(PROVIDER_ID, "NO_AUDIO_OUTPUT", "No audio in TTS response")
    }

    return {
      audio: [
        {
          type: "base64",
          data: audioPart.inlineData.data,
          mimeType: audioPart.inlineData.mimeType,
        },
      ],
      provider: PROVIDER_ID,
      model,
      durationMs,
    }
  },

  // -------------------------------------------------------------------------
  // Speech-to-Text (Gemini multimodal understanding)
  // -------------------------------------------------------------------------
  async transcribeSpeech(params: STTParams): Promise<TranscriptionOutput> {
    const model = (params.providerOptions?.model as string) ?? DEFAULTS.stt

    let audioPart: Record<string, unknown>

    if (typeof params.audio === "string" && params.audio.startsWith("http")) {
      // Fetch and inline as base64
      const res = await fetch(params.audio)
      const buf = await res.arrayBuffer()
      const mime = res.headers.get("content-type") ?? "audio/mp3"
      audioPart = {
        inlineData: { mimeType: mime, data: Buffer.from(buf).toString("base64") },
      }
    } else if (typeof params.audio === "object" && params.audio.type === "url") {
      const res = await fetch(params.audio.url)
      const buf = await res.arrayBuffer()
      audioPart = {
        inlineData: { mimeType: "audio/mp3", data: Buffer.from(buf).toString("base64") },
      }
    } else if (typeof params.audio === "object" && params.audio.type === "base64") {
      audioPart = {
        inlineData: { mimeType: params.audio.mimeType, data: params.audio.data },
      }
    } else {
      throw new MediaProviderError(PROVIDER_ID, "INVALID_INPUT", "Unsupported audio input type")
    }

    const instruction = params.translate
      ? "Transcribe this audio and translate to English."
      : "Transcribe this audio accurately."

    const body = {
      contents: [
        {
          parts: [
            { text: instruction },
            audioPart,
          ],
        },
      ],
    }

    const { data, durationMs } = await request<{
      candidates: Array<{
        content: { parts: Array<{ text?: string }> }
      }>
    }>("POST", `/v1beta/models/${model}:generateContent`, body)

    const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? ""

    return { text, provider: PROVIDER_ID, model, durationMs }
  },
}
