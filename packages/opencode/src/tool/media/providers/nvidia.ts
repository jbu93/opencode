/**
 * SMDIR - Nvidia NIM Provider
 * https://docs.api.nvidia.com/nim/
 *
 * Supports: image, video
 *
 * Required env var: NVIDIA_API_KEY
 */

import type {
  MediaProvider,
  MediaCapability,
  ModelInfo,
  ImageGenerationParams,
  ImageOutput,
  VideoGenerationParams,
  VideoOutput,
  MediaData,
} from "../types"
import { AuthError, MediaProviderError, RateLimitError } from "../types"

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const PROVIDER_ID = "nvidia"
const PROVIDER_NAME = "Nvidia NIM"
const BASE_URL = "https://integrate.api.nvidia.com/v1"

const DEFAULTS = {
  image: "black-forest-labs/flux-dev",
  video: "nvidia/cosmos-1.0-diffusion-7b-text2world",
} as const

// ---------------------------------------------------------------------------
// Model catalog
// ---------------------------------------------------------------------------

export const models: ModelInfo[] = [
  {
    id: "black-forest-labs/flux-dev",
    name: "FLUX Dev (Nvidia NIM)",
    description: "FLUX.1-dev image generation via Nvidia NIM",
    capabilities: ["image"],
    provider: PROVIDER_ID,
    maxWidth: 2048,
    maxHeight: 2048,
  },
  {
    id: "black-forest-labs/flux-schnell",
    name: "FLUX Schnell (Nvidia NIM)",
    description: "FLUX.1-schnell fast image generation via Nvidia NIM",
    capabilities: ["image"],
    provider: PROVIDER_ID,
  },
  {
    id: "stabilityai/stable-diffusion-xl",
    name: "SDXL (Nvidia NIM)",
    description: "Stable Diffusion XL via Nvidia NIM",
    capabilities: ["image"],
    provider: PROVIDER_ID,
  },
  {
    id: "nvidia/cosmos-1.0-diffusion-7b-text2world",
    name: "Cosmos 1.0 Text2World (7B)",
    description: "Nvidia Cosmos text-to-video diffusion model",
    capabilities: ["video"],
    provider: PROVIDER_ID,
    maxVideoDuration: 10,
  },
  {
    id: "nvidia/cosmos-1.0-diffusion-14b-text2world",
    name: "Cosmos 1.0 Text2World (14B)",
    description: "Nvidia Cosmos 14B parameter text-to-video model",
    capabilities: ["video"],
    provider: PROVIDER_ID,
    maxVideoDuration: 10,
  },
]

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function getApiKey(): string {
  const key = process.env.NVIDIA_API_KEY
  if (!key) throw new AuthError(PROVIDER_ID)
  return key
}

async function post<T>(path: string, body: unknown): Promise<{ data: T; durationMs: number }> {
  const start = Date.now()

  const res = await fetch(`${BASE_URL}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${getApiKey()}`,
      "Content-Type": "application/json",
      Accept: "application/json",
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

/** NIM async polling for long-running jobs */
async function pollJob<T>(
  jobId: string,
  timeoutMs = 300_000,
  pollIntervalMs = 3_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs

  while (Date.now() < deadline) {
    const res = await fetch(`${BASE_URL}/jobs/${jobId}`, {
      headers: { Authorization: `Bearer ${getApiKey()}` },
    })
    const job = (await res.json()) as { status: string; result?: T; error?: string }

    if (job.status === "succeeded" && job.result) return job.result
    if (job.status === "failed") {
      throw new MediaProviderError(PROVIDER_ID, "JOB_FAILED", job.error ?? "Unknown error")
    }

    await new Promise((r) => setTimeout(r, pollIntervalMs))
  }

  throw new MediaProviderError(PROVIDER_ID, "TIMEOUT", `Job ${jobId} timed out`)
}

// ---------------------------------------------------------------------------
// Provider implementation
// ---------------------------------------------------------------------------

export const provider: MediaProvider = {
  id: PROVIDER_ID,
  name: PROVIDER_NAME,
  capabilities: ["image", "video"] as MediaCapability[],

  // -------------------------------------------------------------------------
  // Image generation — NIM uses OpenAI-compatible API for some models
  // -------------------------------------------------------------------------
  async generateImage(params: ImageGenerationParams): Promise<ImageOutput> {
    const model = (params.providerOptions?.model as string) ?? DEFAULTS.image

    // Nvidia NIM image endpoints use an OpenAI-compatible images/generations format
    const body: Record<string, unknown> = {
      model,
      prompt: params.prompt,
      n: params.numOutputs ?? 1,
      ...(params.width && params.height && { size: `${params.width}x${params.height}` }),
      ...(params.negativePrompt && { negative_prompt: params.negativePrompt }),
      ...(params.numInferenceSteps && { steps: params.numInferenceSteps }),
      ...(params.guidanceScale !== undefined && { cfg_scale: params.guidanceScale }),
      ...(params.seed !== undefined && { seed: params.seed }),
      response_format: "b64_json",
    }

    const { data, durationMs } = await post<{
      data: Array<{ b64_json?: string; url?: string }>
    }>("/images/generations", body)

    const images: MediaData[] = (data.data ?? []).map((item) => {
      if (item.b64_json) {
        return { type: "base64", data: item.b64_json, mimeType: "image/png" } as MediaData
      }
      return { type: "url", url: item.url! } as MediaData
    })

    return { images, provider: PROVIDER_ID, model, durationMs }
  },

  // -------------------------------------------------------------------------
  // Video generation (Cosmos) — uses NIM async job API
  // -------------------------------------------------------------------------
  async generateVideo(params: VideoGenerationParams): Promise<VideoOutput> {
    const model = (params.providerOptions?.model as string) ?? DEFAULTS.video

    const body: Record<string, unknown> = {
      model,
      prompt: params.prompt,
      ...(params.negativePrompt && { negative_prompt: params.negativePrompt }),
      ...(params.aspectRatio && { aspect_ratio: params.aspectRatio }),
      ...(params.durationSeconds && { duration_seconds: params.durationSeconds }),
      ...(params.seed !== undefined && { seed: params.seed }),
    }

    const start = Date.now()

    // Submit job
    const { data: jobInit } = await post<{ job_id?: string; status?: string; output?: string }>(
      "/video/generations",
      body,
    )

    // Might return synchronously or via polling
    if (jobInit.status === "succeeded" && jobInit.output) {
      return {
        video: { type: "url", url: jobInit.output },
        provider: PROVIDER_ID,
        model,
        durationMs: Date.now() - start,
      }
    }

    if (jobInit.job_id) {
      const result = await pollJob<{ output: string }>(jobInit.job_id)
      return {
        video: { type: "url", url: result.output },
        provider: PROVIDER_ID,
        model,
        durationMs: Date.now() - start,
      }
    }

    throw new MediaProviderError(PROVIDER_ID, "UNEXPECTED_RESPONSE", JSON.stringify(jobInit))
  },
}
