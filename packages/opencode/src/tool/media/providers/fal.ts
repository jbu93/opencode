/**
 * SMDIR - Fal AI Provider
 * https://fal.ai/docs
 *
 * Supports: image, video, audio, tts
 *
 * Required env var: FAL_KEY
 * Get your key at: https://fal.ai/dashboard
 */

import type {
  MediaProvider,
  MediaCapability,
  ModelInfo,
  ImageGenerationParams,
  ImageEditParams,
  ImageOutput,
  VideoGenerationParams,
  VideoOutput,
  AudioGenerationParams,
  AudioOutput,
  TTSParams,
  MediaData,
} from "../types"
import { AuthError, MediaProviderError, RateLimitError } from "../types"

const PROVIDER_ID = "fal"
const PROVIDER_NAME = "Fal AI"
const BASE_URL = "https://rest.fal.ai/v1"

const DEFAULTS = {
  image: "fal-ai/flux/dev",
  imageEdit: "fal-ai/flux/dev/image-to-image",
  video: "fal-ai/minimax/video-01",
  imageToVideo: "google/gemini-omni-flash/image-to-video",
  audio: "fal-ai/musicgen",
  tts: "fal-ai/playai-tts",
} as const

export const models: ModelInfo[] = [
  // --- Image ---
  {
    id: "fal-ai/flux/dev",
    name: "FLUX Dev (Fal)",
    description: "FLUX.1-dev text-to-image by Black Forest Labs",
    capabilities: ["image"],
    provider: PROVIDER_ID,
    maxWidth: 1440,
    maxHeight: 1440,
  },
  {
    id: "fal-ai/flux/schnell",
    name: "FLUX Schnell (Fal)",
    description: "Fast FLUX.1-schnell text-to-image",
    capabilities: ["image"],
    provider: PROVIDER_ID,
    maxWidth: 1024,
    maxHeight: 1024,
  },
  {
    id: "fal-ai/flux-pro/v1.1",
    name: "FLUX Pro 1.1 (Fal)",
    description: "FLUX.1-pro text-to-image, highest quality",
    capabilities: ["image"],
    provider: PROVIDER_ID,
    maxWidth: 1440,
    maxHeight: 1440,
  },
  {
    id: "fal-ai/fast-sdxl",
    name: "Fast SDXL (Fal)",
    description: "Optimized Stable Diffusion XL for fast generation",
    capabilities: ["image"],
    provider: PROVIDER_ID,
  },
  {
    id: "fal-ai/stable-diffusion-v3-medium",
    name: "SD3 Medium (Fal)",
    description: "Stable Diffusion 3 Medium text-to-image",
    capabilities: ["image"],
    provider: PROVIDER_ID,
  },
  {
    id: "fal-ai/flux/dev/image-to-image",
    name: "FLUX Dev Img2Img (Fal)",
    description: "FLUX.1-dev image-to-image editing",
    capabilities: ["image"],
    provider: PROVIDER_ID,
  },
  {
    id: "fal-ai/flux-pro/v1.1/image-to-image",
    name: "FLUX Pro Img2Img (Fal)",
    description: "FLUX.1-pro image-to-image editing",
    capabilities: ["image"],
    provider: PROVIDER_ID,
  },
  // --- Video ---
  {
    id: "google/gemini-omni-flash/image-to-video",
    name: "Gemini Omni Flash Img2Vid (Fal)",
    description: "Gemini 2.0 Flash image-to-video animation via Fal AI",
    capabilities: ["video"],
    provider: PROVIDER_ID,
    maxVideoDuration: 10,
  },
  {
    id: "fal-ai/minimax/video-01",
    name: "MiniMax Video-01 (Fal)",
    description: "High-quality text-to-video and image-to-video",
    capabilities: ["video"],
    provider: PROVIDER_ID,
    maxVideoDuration: 6,
  },
  {
    id: "fal-ai/ltx-video",
    name: "LTX Video (Fal)",
    description: "Fast video generation by Lightricks",
    capabilities: ["video"],
    provider: PROVIDER_ID,
    maxVideoDuration: 5,
  },
  {
    id: "fal-ai/cogvideox-5b",
    name: "CogVideoX 5B (Fal)",
    description: "Video generation by THUDM",
    capabilities: ["video"],
    provider: PROVIDER_ID,
    maxVideoDuration: 6,
  },
  // --- Audio ---
  {
    id: "fal-ai/musicgen",
    name: "MusicGen (Fal)",
    description: "Meta's text-to-music generation model",
    capabilities: ["audio"],
    provider: PROVIDER_ID,
  },
  {
    id: "fal-ai/audiosep",
    name: "AudioSep (Fal)",
    description: "Audio source separation model",
    capabilities: ["audio"],
    provider: PROVIDER_ID,
  },
  // --- TTS ---
  {
    id: "fal-ai/playai-tts",
    name: "PlayAI TTS (Fal)",
    description: "High-quality text-to-speech by PlayAI",
    capabilities: ["tts"],
    provider: PROVIDER_ID,
  },
  {
    id: "fal-ai/eleven-labs-tts",
    name: "ElevenLabs TTS (Fal)",
    description: "ElevenLabs text-to-speech via Fal AI",
    capabilities: ["tts"],
    provider: PROVIDER_ID,
  },
]

function getApiKey(): string {
  const key = process.env.FAL_KEY
  if (!key) throw new AuthError(PROVIDER_ID)
  return key
}

async function requestSync<T>(
  endpoint: string,
  body: unknown,
): Promise<{ data: T; durationMs: number }> {
  const key = getApiKey()
  const start = Date.now()

  const res = await fetch(`${BASE_URL}${endpoint}`, {
    method: "POST",
    headers: {
      Authorization: `Key ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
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

async function requestQueue<T>(
  endpoint: string,
  body: unknown,
  pollIntervalMs = 2_000,
  timeoutMs = 300_000,
): Promise<{ data: T; durationMs: number }> {
  const key = getApiKey()
  const start = Date.now()

  const submitRes = await fetch(`${BASE_URL}${endpoint}`, {
    method: "POST",
    headers: {
      Authorization: `Key ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  })

  if (submitRes.status === 401 || submitRes.status === 403) throw new AuthError(PROVIDER_ID)
  if (submitRes.status === 429) {
    const retryAfter = submitRes.headers.get("Retry-After")
    throw new RateLimitError(PROVIDER_ID, retryAfter ? parseInt(retryAfter) * 1000 : undefined)
  }
  if (!submitRes.ok) {
    const text = await submitRes.text().catch(() => "")
    throw new MediaProviderError(PROVIDER_ID, `HTTP_${submitRes.status}`, text)
  }

  const { request_id } = (await submitRes.json()) as { request_id: string }

  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const statusRes = await fetch(`${BASE_URL}/requests/${request_id}/status`, {
      headers: { Authorization: `Key ${key}` },
    })
    if (!statusRes.ok) {
      throw new MediaProviderError(PROVIDER_ID, "STATUS_FAILED", await statusRes.text().catch(() => ""))
    }
    const status = (await statusRes.json()) as { status: string }

    if (status.status === "COMPLETED") {
      const resultRes = await fetch(`${BASE_URL}/requests/${request_id}`, {
        headers: { Authorization: `Key ${key}` },
      })
      if (!resultRes.ok) {
        throw new MediaProviderError(PROVIDER_ID, "RESULT_FAILED", await resultRes.text().catch(() => ""))
      }
      return { data: (await resultRes.json()) as T, durationMs: Date.now() - start }
    }

    if (status.status === "FAILED") {
      throw new MediaProviderError(PROVIDER_ID, "REQUEST_FAILED", `Request ${request_id} failed`)
    }

    await new Promise((r) => setTimeout(r, pollIntervalMs))
  }

  throw new MediaProviderError(PROVIDER_ID, "TIMEOUT", `Request ${endpoint} timed out after ${timeoutMs}ms`)
}

// Detect if an endpoint uses queue-based or sync API
function isQueueEndpoint(endpoint: string): boolean {
  return endpoint.includes("/video/") || endpoint.includes("image-to-video") || endpoint.includes("cogvideox")
}

async function callModel<T>(
  endpoint: string,
  body: unknown,
): Promise<{ data: T; durationMs: number }> {
  if (isQueueEndpoint(endpoint)) {
    return requestQueue<T>(endpoint, body)
  }
  return requestSync<T>(endpoint, body)
}

function extractImageUrl(result: { images?: Array<{ url: string }>; image?: { url: string } }): string {
  if (result.images && result.images.length > 0) return result.images[0]!.url
  if (result.image) return result.image.url
  return ""
}

function extractAllImageUrls(result: { images?: Array<{ url: string }>; image?: { url: string } }): string[] {
  if (result.images) return result.images.map((i) => i.url)
  if (result.image) return [result.image.url]
  return []
}

export const provider: MediaProvider = {
  id: PROVIDER_ID,
  name: PROVIDER_NAME,
  capabilities: ["image", "video", "audio", "tts"] as MediaCapability[],

  async generateImage(params: ImageGenerationParams): Promise<ImageOutput> {
    const endpoint = (params.providerOptions?.endpoint as string) ?? DEFAULTS.image

    const body: Record<string, unknown> = {
      prompt: params.prompt,
      ...(params.negativePrompt && { negative_prompt: params.negativePrompt }),
      ...(params.numOutputs && { num_images: params.numOutputs }),
      ...(params.numInferenceSteps && { num_inference_steps: params.numInferenceSteps }),
      ...(params.guidanceScale !== undefined && { guidance_scale: params.guidanceScale }),
      ...(params.seed !== undefined && { seed: params.seed }),
      image_size: params.aspectRatio
        ? params.aspectRatio
        : params.width && params.height
          ? { width: params.width, height: params.height }
          : undefined,
      output_format: params.outputFormat ?? "png",
      ...(params.safety && { safety_check: params.safety }),
    }

    const { data, durationMs } = await callModel<Record<string, unknown>>(endpoint, body)
    const urls = extractAllImageUrls(data as { images?: Array<{ url: string }>; image?: { url: string } })
    const model = (params.providerOptions?.model as string) ?? endpoint

    return {
      images: urls.map((url) => ({ type: "url", url }) as MediaData),
      provider: PROVIDER_ID,
      model,
      durationMs,
    }
  },

  async editImage(params: ImageEditParams): Promise<ImageOutput> {
    const endpoint = (params.providerOptions?.endpoint as string) ?? DEFAULTS.imageEdit

    const imageUrl =
      typeof params.image === "string" ? params.image : (params.image as { url: string }).url

    const body: Record<string, unknown> = {
      prompt: params.prompt,
      image_url: imageUrl,
      ...(params.mask && {
        mask_url: typeof params.mask === "string" ? params.mask : (params.mask as { url: string }).url,
      }),
      ...(params.negativePrompt && { negative_prompt: params.negativePrompt }),
      ...(params.strength !== undefined && { strength: params.strength }),
      ...(params.seed !== undefined && { seed: params.seed }),
    }

    const { data, durationMs } = await callModel<Record<string, unknown>>(endpoint, body)
    const urls = extractAllImageUrls(data as { images?: Array<{ url: string }>; image?: { url: string } })
    const model = (params.providerOptions?.model as string) ?? endpoint

    return {
      images: urls.map((url) => ({ type: "url", url }) as MediaData),
      provider: PROVIDER_ID,
      model,
      durationMs,
    }
  },

  async generateVideo(params: VideoGenerationParams): Promise<VideoOutput> {
    const endpoint = (params.providerOptions?.endpoint as string) ?? DEFAULTS.video

    const body: Record<string, unknown> = {
      prompt: params.prompt,
      ...(params.negativePrompt && { negative_prompt: params.negativePrompt }),
      ...(params.image && {
        image_url: typeof params.image === "string" ? params.image : (params.image as { url: string }).url,
      }),
      ...(params.keyframes && {
        keyframes: params.keyframes.map((kf) => ({
          image_url: typeof kf.image === "string" ? kf.image : (kf.image as { url: string }).url,
          position: kf.positionSeconds,
          ...(kf.description && { description: kf.description }),
        })),
      }),
      aspect_ratio: params.aspectRatio ?? "16:9",
      ...(params.durationSeconds && { duration: params.durationSeconds }),
      ...(params.fps && { fps: params.fps }),
      ...(params.seed !== undefined && { seed: params.seed }),
    }

    const { data, durationMs } = await callModel<{
      video?: { url: string }
      videos?: Array<{ url: string }>
    }>(endpoint, body)

    const videoUrl = data.video?.url ?? data.videos?.[0]?.url ?? ""
    const model = (params.providerOptions?.model as string) ?? endpoint

    return {
      video: { type: "url", url: videoUrl },
      provider: PROVIDER_ID,
      model,
      durationMs,
      videoDurationSeconds: params.durationSeconds,
    }
  },

  async generateAudio(params: AudioGenerationParams): Promise<AudioOutput> {
    const endpoint = (params.providerOptions?.endpoint as string) ?? DEFAULTS.audio

    const body: Record<string, unknown> = {
      prompt: params.prompt,
      ...(params.durationSeconds && { duration: params.durationSeconds }),
      ...(params.bpm && { bpm: params.bpm }),
      ...(params.numOutputs && { num_generations: params.numOutputs }),
    }

    const { data, durationMs } = await callModel<{
      audio?: { url: string }
      audios?: Array<{ url: string }>
    }>(endpoint, body)

    const audioUrls = data.audios?.map((a) => a.url) ?? (data.audio ? [data.audio.url] : [])
    const model = (params.providerOptions?.model as string) ?? endpoint

    return {
      audio: audioUrls.map((url) => ({ type: "url", url }) as MediaData),
      provider: PROVIDER_ID,
      model,
      durationMs,
    }
  },

  async synthesizeSpeech(params: TTSParams): Promise<AudioOutput> {
    const endpoint = (params.providerOptions?.endpoint as string) ?? DEFAULTS.tts

    const body: Record<string, unknown> = {
      text: params.text,
      ...(params.voice && { voice: params.voice }),
      ...(params.language && { language: params.language }),
      ...(params.speed !== undefined && { speed: params.speed }),
      ...(params.speakerAudio && {
        speaker_audio:
          typeof params.speakerAudio === "string"
            ? params.speakerAudio
            : (params.speakerAudio as { url: string }).url,
      }),
    }

    const { data, durationMs } = await callModel<{
      audio?: { url: string }
      output?: { url: string }
    }>(endpoint, body)

    const audioUrl = data.audio?.url ?? data.output?.url ?? ""
    const model = (params.providerOptions?.model as string) ?? endpoint

    return {
      audio: [{ type: "url", url: audioUrl }],
      provider: PROVIDER_ID,
      model,
      durationMs,
    }
  },
}
