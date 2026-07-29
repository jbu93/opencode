/**
 * SMDIR - Media Tool
 * Barrel exports for the multimedia AI inference engine.
 *
 * Usage:
 *   import { Media, MediaProviderRegistry, Replicate } from "@smdir/opencode/tool/media"
 *
 * Quick start with auto-registration:
 *   import "@smdir/opencode/tool/media/autoload"
 */

// Core types & schemas
export * as Media from "./types"

// Provider registry & routing helpers
export * as MediaProviderRegistry from "./registry"

// Model discovery
export * as MediaDiscovery from "./discovery"

// Individual providers (consumers can register selectively)
export * as Cloudflare from "./providers/cloudflare"
export * as Replicate from "./providers/replicate"
export * as Gemini from "./providers/gemini"
export * as Nvidia from "./providers/nvidia"
export * as Fal from "./providers/fal"
export * as Ollama from "./providers/ollama"

// Local providers
export * as WhisperLocal from "./whisper-local"
