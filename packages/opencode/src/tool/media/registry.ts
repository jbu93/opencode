/**
 * SMDIR - Media Provider Registry
 * Central registry for discovering and routing to multimedia AI providers.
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
} from "./types"
import { CapabilityNotSupportedError, MediaProviderError } from "./types"

// ---------------------------------------------------------------------------
// Registry internals
// ---------------------------------------------------------------------------

const providers = new Map<string, MediaProvider>()
const modelCatalog = new Map<string, ModelInfo>()

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

/**
 * Register a provider with the registry.
 * Overwrites any existing registration with the same `id`.
 */
export function register(provider: MediaProvider): void {
  providers.set(provider.id, provider)
}

/**
 * Register one or more model entries in the global catalog.
 */
export function registerModels(models: ModelInfo[]): void {
  for (const model of models) {
    modelCatalog.set(`${model.provider}/${model.id}`, model)
  }
}

// ---------------------------------------------------------------------------
// Lookup
// ---------------------------------------------------------------------------

/**
 * Get a registered provider by ID.
 * Throws if the provider is not found.
 */
export function get(providerId: string): MediaProvider {
  const provider = providers.get(providerId)
  if (!provider) {
    throw new MediaProviderError(
      providerId,
      "PROVIDER_NOT_FOUND",
      `Provider "${providerId}" is not registered. Available: ${list().join(", ")}`,
    )
  }
  return provider
}

/**
 * Return all registered provider IDs.
 */
export function list(): string[] {
  return Array.from(providers.keys())
}

/**
 * Return all providers that support a given capability.
 */
export function listByCapability(capability: MediaCapability): MediaProvider[] {
  return Array.from(providers.values()).filter((p) => p.capabilities.includes(capability))
}

/**
 * Lookup a model from the catalog by "provider/modelId".
 */
export function getModel(key: string): ModelInfo | undefined {
  return modelCatalog.get(key)
}

/**
 * List all models in the catalog, optionally filtered by capability.
 */
export function listModels(capability?: MediaCapability): ModelInfo[] {
  const all = Array.from(modelCatalog.values())
  return capability ? all.filter((m) => m.capabilities.includes(capability)) : all
}

// ---------------------------------------------------------------------------
// Routed inference helpers
// These functions resolve the provider and delegate to the appropriate method.
// ---------------------------------------------------------------------------

/**
 * Resolve a provider ID from a string like "replicate" or default to first
 * available provider that supports the capability.
 */
function resolve(providerId: string | undefined, capability: MediaCapability): MediaProvider {
  if (providerId) {
    const p = get(providerId)
    if (!p.capabilities.includes(capability)) {
      throw new CapabilityNotSupportedError(providerId, capability)
    }
    return p
  }
  const capable = listByCapability(capability)
  if (capable.length === 0) {
    throw new MediaProviderError(
      "registry",
      "NO_CAPABLE_PROVIDER",
      `No registered provider supports capability "${capability}". Register at least one.`,
    )
  }
  return capable[0]!
}

export async function generateImage(
  params: ImageGenerationParams,
  providerId?: string,
): Promise<ImageOutput> {
  const provider = resolve(providerId, "image")
  if (!provider.generateImage) throw new CapabilityNotSupportedError(provider.id, "image")
  return provider.generateImage(params)
}

export async function editImage(
  params: ImageEditParams,
  providerId?: string,
): Promise<ImageOutput> {
  const provider = resolve(providerId, "image")
  if (!provider.editImage) throw new CapabilityNotSupportedError(provider.id, "image")
  return provider.editImage(params)
}

export async function generateVideo(
  params: VideoGenerationParams,
  providerId?: string,
): Promise<VideoOutput> {
  const provider = resolve(providerId, "video")
  if (!provider.generateVideo) throw new CapabilityNotSupportedError(provider.id, "video")
  return provider.generateVideo(params)
}

export async function generateAudio(
  params: AudioGenerationParams,
  providerId?: string,
): Promise<AudioOutput> {
  const provider = resolve(providerId, "audio")
  if (!provider.generateAudio) throw new CapabilityNotSupportedError(provider.id, "audio")
  return provider.generateAudio(params)
}

export async function synthesizeSpeech(
  params: TTSParams,
  providerId?: string,
): Promise<AudioOutput> {
  const provider = resolve(providerId, "tts")
  if (!provider.synthesizeSpeech) throw new CapabilityNotSupportedError(provider.id, "tts")
  return provider.synthesizeSpeech(params)
}

export async function transcribeSpeech(
  params: STTParams,
  providerId?: string,
): Promise<TranscriptionOutput> {
  const provider = resolve(providerId, "stt")
  if (!provider.transcribeSpeech) throw new CapabilityNotSupportedError(provider.id, "stt")
  return provider.transcribeSpeech(params)
}
