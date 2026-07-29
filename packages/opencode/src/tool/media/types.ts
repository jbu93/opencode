/**
 * SMDIR - Media Types & Schemas
 * Core type definitions for multimedia AI inference across all modalities.
 */

// ---------------------------------------------------------------------------
// Modality capabilities
// ---------------------------------------------------------------------------

export type MediaCapability = "image" | "video" | "audio" | "tts" | "stt"

// ---------------------------------------------------------------------------
// Shared primitive types
// ---------------------------------------------------------------------------

export type AspectRatio =
  | "1:1"
  | "16:9"
  | "9:16"
  | "4:3"
  | "3:4"
  | "21:9"
  | "9:21"
  | string

export type OutputFormat = "png" | "jpg" | "webp" | "gif" | "mp4" | "webm" | "mp3" | "wav" | "flac" | "ogg"

export type SafetyLevel = "strict" | "moderate" | "permissive"

/**
 * A resolved output that can be a URL, base64 data URI, or raw Buffer.
 */
export type MediaData =
  | { type: "url"; url: string }
  | { type: "base64"; data: string; mimeType: string }
  | { type: "buffer"; buffer: Buffer; mimeType: string }

// ---------------------------------------------------------------------------
// Image generation
// ---------------------------------------------------------------------------

export interface ImageGenerationParams {
  prompt: string
  negativePrompt?: string
  /** Width in pixels. Overridden by aspectRatio when both provided. */
  width?: number
  /** Height in pixels. Overridden by aspectRatio when both provided. */
  height?: number
  aspectRatio?: AspectRatio
  /** Number of images to generate */
  numOutputs?: number
  /** Inference steps — higher = better quality, slower */
  numInferenceSteps?: number
  /** Guidance scale (CFG) — how closely to follow the prompt */
  guidanceScale?: number
  /** Optional seed for reproducibility */
  seed?: number
  outputFormat?: "png" | "jpg" | "webp"
  safety?: SafetyLevel
  /** Arbitrary provider-specific overrides */
  providerOptions?: Record<string, unknown>
}

export interface ImageEditParams {
  prompt: string
  /** Source image as URL, base64, or file path */
  image: string | MediaData
  /** Optional mask for inpainting (white = edit area) */
  mask?: string | MediaData
  negativePrompt?: string
  strength?: number
  numOutputs?: number
  numInferenceSteps?: number
  guidanceScale?: number
  seed?: number
  outputFormat?: "png" | "jpg" | "webp"
  providerOptions?: Record<string, unknown>
}

export interface ImageOutput {
  images: MediaData[]
  /** Provider that generated this output */
  provider: string
  model: string
  /** Elapsed milliseconds */
  durationMs: number
  metadata?: Record<string, unknown>
}

// ---------------------------------------------------------------------------
// Video generation
// ---------------------------------------------------------------------------

export type VideoQuality = "draft" | "standard" | "high"

export interface VideoKeyframe {
  /** Image URL, base64, or file path */
  image: string | MediaData
  /** Position in seconds (0 = start) */
  positionSeconds: number
  /** Optional description of what should happen at this frame */
  description?: string
}

export interface VideoGenerationParams {
  prompt: string
  negativePrompt?: string
  /** Source image for image-to-video */
  image?: string | MediaData
  /** End frame for video interpolation */
  endImage?: string | MediaData
  /** Keyframe anchoring — up to N images at specific timestamps */
  keyframes?: VideoKeyframe[]
  aspectRatio?: AspectRatio
  width?: number
  height?: number
  /** Duration in seconds */
  durationSeconds?: number
  /** Frames per second */
  fps?: number
  quality?: VideoQuality
  seed?: number
  outputFormat?: "mp4" | "webm" | "gif"
  providerOptions?: Record<string, unknown>
}

export interface VideoOutput {
  video: MediaData
  provider: string
  model: string
  durationMs: number
  /** Duration of the generated video in seconds */
  videoDurationSeconds?: number
  metadata?: Record<string, unknown>
}

// ---------------------------------------------------------------------------
// Audio / Music generation
// ---------------------------------------------------------------------------

export type AudioFormat = "mp3" | "wav" | "flac" | "ogg"

export interface AudioGenerationParams {
  prompt: string
  /** Conditioning audio for continuation */
  audio?: string | MediaData
  /** Duration in seconds */
  durationSeconds?: number
  /** Model-specific: bpm, key, etc. */
  bpm?: number
  key?: string
  /** Number of audio samples */
  numOutputs?: number
  outputFormat?: AudioFormat
  seed?: number
  providerOptions?: Record<string, unknown>
}

export interface AudioOutput {
  audio: MediaData[]
  provider: string
  model: string
  durationMs: number
  audioDurationSeconds?: number
  metadata?: Record<string, unknown>
}

// ---------------------------------------------------------------------------
// Text-to-Speech (TTS)
// ---------------------------------------------------------------------------

export interface TTSParams {
  text: string
  /** Voice ID or name — provider-specific */
  voice?: string
  /** Clone from audio sample */
  speakerAudio?: string | MediaData
  language?: string
  speed?: number
  pitch?: number
  outputFormat?: AudioFormat
  providerOptions?: Record<string, unknown>
}

// ---------------------------------------------------------------------------
// Speech-to-Text (STT / Transcription)
// ---------------------------------------------------------------------------

export interface STTParams {
  /** Audio source as URL, base64, or file path */
  audio: string | MediaData
  language?: string
  /** Return word-level timestamps */
  wordTimestamps?: boolean
  /** Translate output to English */
  translate?: boolean
  providerOptions?: Record<string, unknown>
}

export interface TranscriptionOutput {
  text: string
  language?: string
  segments?: TranscriptionSegment[]
  provider: string
  model: string
  durationMs: number
}

export interface TranscriptionSegment {
  start: number
  end: number
  text: string
  words?: Array<{ word: string; start: number; end: number }>
}

// ---------------------------------------------------------------------------
// Provider interface
// ---------------------------------------------------------------------------

export interface MediaProvider {
  /** Unique identifier, e.g. "replicate", "cloudflare" */
  readonly id: string
  /** Human-readable name */
  readonly name: string
  /** Which modalities this provider supports */
  readonly capabilities: MediaCapability[]

  /** Image generation (text-to-image) */
  generateImage?(params: ImageGenerationParams): Promise<ImageOutput>
  /** Image editing (image-to-image, inpainting) */
  editImage?(params: ImageEditParams): Promise<ImageOutput>
  /** Video generation (text-to-video, image-to-video) */
  generateVideo?(params: VideoGenerationParams): Promise<VideoOutput>
  /** Audio / music generation */
  generateAudio?(params: AudioGenerationParams): Promise<AudioOutput>
  /** Text-to-speech */
  synthesizeSpeech?(params: TTSParams): Promise<AudioOutput>
  /** Speech-to-text / transcription */
  transcribeSpeech?(params: STTParams): Promise<TranscriptionOutput>
}

// ---------------------------------------------------------------------------
// Model catalog entry
// ---------------------------------------------------------------------------

export interface ModelInfo {
  id: string
  name: string
  description?: string
  capabilities: MediaCapability[]
  /** Provider that hosts this model */
  provider: string
  /** Whether the model can run locally */
  local?: boolean
  /** Max resolution supported */
  maxWidth?: number
  maxHeight?: number
  /** Max video duration in seconds */
  maxVideoDuration?: number
}

// ---------------------------------------------------------------------------
// Error types
// ---------------------------------------------------------------------------

export class MediaProviderError extends Error {
  constructor(
    public readonly provider: string,
    public readonly code: string,
    message: string,
    public readonly cause?: unknown,
  ) {
    super(`[${provider}] ${code}: ${message}`)
    this.name = "MediaProviderError"
  }
}

export class CapabilityNotSupportedError extends MediaProviderError {
  constructor(provider: string, capability: MediaCapability) {
    super(provider, "CAPABILITY_NOT_SUPPORTED", `Provider does not support "${capability}"`)
    this.name = "CapabilityNotSupportedError"
  }
}

export class RateLimitError extends MediaProviderError {
  constructor(provider: string, public readonly retryAfterMs?: number) {
    super(provider, "RATE_LIMIT", "Rate limit exceeded")
    this.name = "RateLimitError"
  }
}

export class AuthError extends MediaProviderError {
  constructor(provider: string) {
    super(provider, "AUTH_ERROR", "Invalid or missing API credentials")
    this.name = "AuthError"
  }
}
