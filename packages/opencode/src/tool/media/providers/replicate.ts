/**
 * SMDIR - Replicate Provider
 * https://replicate.com/docs/reference/http
 *
 * Supports: image, video, audio, tts, stt
 *
 * Set REPLICATE_API_TOKEN in environment.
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
  STTParams,
  TranscriptionOutput,
  MediaData,
} from "../types"
import { AuthError, MediaProviderError, RateLimitError } from "../types"

// ---------------------------------------------------------------------------
// Provider-level defaults
// ---------------------------------------------------------------------------

const PROVIDER_ID = "replicate"
const PROVIDER_NAME = "Replicate"
const BASE_URL = "https://api.replicate.com/v1"

// Default model IDs — users can override via providerOptions.model
const DEFAULTS = {
  image: "black-forest-labs/flux-1.1-pro",
  imageEdit: "stability-ai/sdxl",
  video: "minimax/video-01",
  audio: "meta/musicgen",
  tts: "coqui/xtts-v2",
  stt: "openai/whisper",
} as const

// ---------------------------------------------------------------------------
// Model catalog
// ---------------------------------------------------------------------------

export const models: ModelInfo[] = [
  {
    id: "black-forest-labs/flux-1.1-pro",
    name: "FLUX 1.1 Pro",
    description: "State-of-the-art text-to-image model from Black Forest Labs",
    capabilities: ["image"],
    provider: PROVIDER_ID,
    maxWidth: 2048,
    maxHeight: 2048,
  },
  {
    id: "black-forest-labs/flux-schnell",
    name: "FLUX Schnell",
    description: "Fast, distilled FLUX variant for rapid prototyping",
    capabilities: ["image"],
    provider: PROVIDER_ID,
    maxWidth: 1408,
    maxHeight: 1408,
  },
  {
    id: "stability-ai/sdxl",
    name: "Stable Diffusion XL",
    description: "Versatile image generation and editing model from Stability AI",
    capabilities: ["image"],
    provider: PROVIDER_ID,
  },
  {
    id: "minimax/video-01",
    name: "MiniMax Video-01",
    description: "High-quality text-to-video and image-to-video generation",
    capabilities: ["video"],
    provider: PROVIDER_ID,
    maxVideoDuration: 6,
  },
  {
    id: "luma/ray",
    name: "Luma Ray",
    description: "Photorealistic video generation by Luma AI",
    capabilities: ["video"],
    provider: PROVIDER_ID,
    maxVideoDuration: 10,
  },
  {
    id: "meta/musicgen",
    name: "MusicGen",
    description: "Meta's text-to-music generation model",
    capabilities: ["audio"],
    provider: PROVIDER_ID,
  },
  {
    id: "suno-ai/bark",
    name: "Bark",
    description: "Transformer-based text-to-audio model with voice and sound effects",
    capabilities: ["audio", "tts"],
    provider: PROVIDER_ID,
  },
  {
    id: "coqui/xtts-v2",
    name: "XTTS v2",
    description: "Multi-lingual text-to-speech with voice cloning",
    capabilities: ["tts"],
    provider: PROVIDER_ID,
  },
  {
    id: "openai/whisper",
    name: "Whisper",
    description: "OpenAI's speech recognition model",
    capabilities: ["stt"],
    provider: PROVIDER_ID,
  },
]

// ---------------------------------------------------------------------------
// Internal HTTP helpers
// ---------------------------------------------------------------------------

function getToken(): string {
  const token = process.env.REPLICATE_API_TOKEN
  if (!token) throw new AuthError(PROVIDER_ID)
  return token
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${getToken()}`,
      "Content-Type": "application/json",
      Prefer: "wait",
    },
    body: JSON.stringify(body),
  })

  if (res.status === 401) throw new AuthError(PROVIDER_ID)
  if (res.status === 429) {
    const retryAfter = res.headers.get("Retry-After")
    throw new RateLimitError(PROVIDER_ID, retryAfter ? parseInt(retryAfter) * 1000 : undefined)
  }

  if (!res.ok) {
    const text = await res.text().catch(() => "unknown error")
    throw new MediaProviderError(PROVIDER_ID, `HTTP_${res.status}`, text)
  }

  return res.json() as Promise<T>
}

/** Poll a prediction until it resolves */
async function pollPrediction(
  predictionId: string,
  timeoutMs = 300_000,
  pollIntervalMs = 2_000,
): Promise<ReplicatePrediction> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const res = await fetch(`${BASE_URL}/predictions/${predictionId}`, {
      headers: { Authorization: `Bearer ${getToken()}` },
    })
    const prediction = (await res.json()) as ReplicatePrediction
    if (prediction.status === "succeeded" || prediction.status === "failed") {
      return prediction
    }
    await new Promise((r) => setTimeout(r, pollIntervalMs))
  }
  throw new MediaProviderError(PROVIDER_ID, "TIMEOUT", `Prediction ${predictionId} timed out`)
}

// ---------------------------------------------------------------------------
// Replicate API types (minimal)
// ---------------------------------------------------------------------------

interface ReplicatePrediction {
  id: string
  status: "starting" | "processing" | "succeeded" | "failed" | "canceled"
  output?: unknown
  error?: string
  metrics?: { predict_time?: number }
}

function outputToMediaData(url: string): MediaData {
  return { type: "url", url }
}

/** Run a Replicate model, polling if needed */
async function runModel(
  modelVersion: string,
  input: Record<string, unknown>,
): Promise<{ output: unknown; durationMs: number }> {
  const start = Date.now()

  const prediction = await post<ReplicatePrediction>("/predictions", {
    version: modelVersion,
    input,
  })

  let resolved = prediction
  if (resolved.status !== "succeeded" && resolved.status !== "failed") {
    resolved = await pollPrediction(prediction.id)
  }

  if (resolved.status === "failed") {
    throw new MediaProviderError(PROVIDER_ID, "PREDICTION_FAILED", resolved.error ?? "Unknown error")
  }

  return {
    output: resolved.output,
    durationMs: Math.round(
      resolved.metrics?.predict_time ? resolved.metrics.predict_time * 1000 : Date.now() - start,
    ),
  }
}

// ---------------------------------------------------------------------------
// Provider implementation
// ---------------------------------------------------------------------------

export const provider: MediaProvider = {
  id: PROVIDER_ID,
  name: PROVIDER_NAME,
  capabilities: ["image", "video", "audio", "tts", "stt"] as MediaCapability[],

  // -------------------------------------------------------------------------
  // Image generation
  // -------------------------------------------------------------------------
  async generateImage(params: ImageGenerationParams): Promise<ImageOutput> {
    const model = (params.providerOptions?.model as string) ?? DEFAULTS.image
    const version = (params.providerOptions?.version as string) ?? ""

    const input: Record<string, unknown> = {
      prompt: params.prompt,
      ...(params.negativePrompt && { negative_prompt: params.negativePrompt }),
      ...(params.width && { width: params.width }),
      ...(params.height && { height: params.height }),
      ...(params.aspectRatio && { aspect_ratio: params.aspectRatio }),
      ...(params.numOutputs && { num_outputs: params.numOutputs }),
      ...(params.numInferenceSteps && { num_inference_steps: params.numInferenceSteps }),
      ...(params.guidanceScale !== undefined && { guidance_scale: params.guidanceScale }),
      ...(params.seed !== undefined && { seed: params.seed }),
      output_format: params.outputFormat ?? "png",
      ...(params.providerOptions && { ...params.providerOptions }),
    }

    const modelRef = version ? version : `${model}:latest`
    const { output, durationMs } = await runModel(modelRef, input)

    const urls: string[] = Array.isArray(output)
      ? (output as string[])
      : output
        ? [output as string]
        : []

    return {
      images: urls.map(outputToMediaData),
      provider: PROVIDER_ID,
      model,
      durationMs,
    }
  },

  // -------------------------------------------------------------------------
  // Image editing (img2img / inpainting)
  // -------------------------------------------------------------------------
  async editImage(params: ImageEditParams): Promise<ImageOutput> {
    const model = (params.providerOptions?.model as string) ?? DEFAULTS.imageEdit
    const version = (params.providerOptions?.version as string) ?? `${model}:latest`

    const imageUrl =
      typeof params.image === "string" ? params.image : (params.image as { url: string }).url

    const input: Record<string, unknown> = {
      prompt: params.prompt,
      image: imageUrl,
      ...(params.mask && {
        mask: typeof params.mask === "string" ? params.mask : (params.mask as { url: string }).url,
      }),
      ...(params.negativePrompt && { negative_prompt: params.negativePrompt }),
      ...(params.strength !== undefined && { prompt_strength: params.strength }),
      ...(params.numOutputs && { num_outputs: params.numOutputs }),
      ...(params.seed !== undefined && { seed: params.seed }),
    }

    const { output, durationMs } = await runModel(version, input)
    const urls: string[] = Array.isArray(output)
      ? (output as string[])
      : output
        ? [output as string]
        : []

    return { images: urls.map(outputToMediaData), provider: PROVIDER_ID, model, durationMs }
  },

  // -------------------------------------------------------------------------
  // Video generation
  // -------------------------------------------------------------------------
  async generateVideo(params: VideoGenerationParams): Promise<VideoOutput> {
    const model = (params.providerOptions?.model as string) ?? DEFAULTS.video
    const version = (params.providerOptions?.version as string) ?? `${model}:latest`

    const input: Record<string, unknown> = {
      prompt: params.prompt,
      ...(params.negativePrompt && { negative_prompt: params.negativePrompt }),
      ...(params.image && {
        first_frame_image:
          typeof params.image === "string" ? params.image : (params.image as { url: string }).url,
      }),
      ...(params.keyframes && {
        keyframe_images: params.keyframes.map((kf) => ({
          image: typeof kf.image === "string" ? kf.image : (kf.image as { url: string }).url,
          position: kf.positionSeconds,
        })),
      }),
      ...(params.aspectRatio && { aspect_ratio: params.aspectRatio }),
      ...(params.durationSeconds && { duration: params.durationSeconds }),
      ...(params.seed !== undefined && { seed: params.seed }),
    }

    const { output, durationMs } = await runModel(version, input)
    const videoUrl = typeof output === "string" ? output : JSON.stringify(output)

    return {
      video: { type: "url", url: videoUrl },
      provider: PROVIDER_ID,
      model,
      durationMs,
    }
  },

  // -------------------------------------------------------------------------
  // Audio / Music generation
  // -------------------------------------------------------------------------
  async generateAudio(params: AudioGenerationParams): Promise<AudioOutput> {
    const model = (params.providerOptions?.model as string) ?? DEFAULTS.audio
    const version = (params.providerOptions?.version as string) ?? `${model}:latest`

    const input: Record<string, unknown> = {
      prompt: params.prompt,
      ...(params.durationSeconds && { duration: params.durationSeconds }),
      ...(params.bpm && { bpm: params.bpm }),
      ...(params.numOutputs && { top_k: params.numOutputs }),
      model_version: "stereo-large",
      output_format: params.outputFormat ?? "mp3",
    }

    const { output, durationMs } = await runModel(version, input)
    const urls: string[] = Array.isArray(output)
      ? (output as string[])
      : output
        ? [output as string]
        : []

    return {
      audio: urls.map((url) => ({ type: "url", url }) as MediaData),
      provider: PROVIDER_ID,
      model,
      durationMs,
    }
  },

  // -------------------------------------------------------------------------
  // Text-to-Speech
  // -------------------------------------------------------------------------
  async synthesizeSpeech(params: TTSParams): Promise<AudioOutput> {
    const model = (params.providerOptions?.model as string) ?? DEFAULTS.tts
    const version = (params.providerOptions?.version as string) ?? `${model}:latest`

    const input: Record<string, unknown> = {
      text: params.text,
      ...(params.language && { language: params.language }),
      ...(params.speakerAudio && {
        speaker_wav:
          typeof params.speakerAudio === "string"
            ? params.speakerAudio
            : (params.speakerAudio as { url: string }).url,
      }),
    }

    const { output, durationMs } = await runModel(version, input)
    const audioUrl = typeof output === "string" ? output : (output as { audio_path: string }).audio_path

    return {
      audio: [{ type: "url", url: audioUrl }],
      provider: PROVIDER_ID,
      model,
      durationMs,
    }
  },

  // -------------------------------------------------------------------------
  // Speech-to-Text
  // -------------------------------------------------------------------------
  async transcribeSpeech(params: STTParams): Promise<TranscriptionOutput> {
    const model = (params.providerOptions?.model as string) ?? DEFAULTS.stt
    const version = (params.providerOptions?.version as string) ?? `${model}:latest`

    const audioUrl =
      typeof params.audio === "string" ? params.audio : (params.audio as { url: string }).url

    const input: Record<string, unknown> = {
      audio: audioUrl,
      ...(params.language && { language: params.language }),
      ...(params.wordTimestamps && { word_timestamps: true }),
      ...(params.translate && { task: "translate" }),
    }

    const start = Date.now()
    const { output, durationMs } = await runModel(version, input)

    const whisperOutput = output as {
      transcription?: string
      detected_language?: string
      segments?: Array<{ start: number; end: number; text: string }>
    }

    return {
      text: whisperOutput.transcription ?? String(output),
      language: whisperOutput.detected_language,
      segments: whisperOutput.segments?.map((s) => ({
        start: s.start,
        end: s.end,
        text: s.text,
      })),
      provider: PROVIDER_ID,
      model,
      durationMs,
    }
  },
}
