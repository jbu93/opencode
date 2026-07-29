/**
 * SMDIR - Text/Agent Model Manager
 * Manages LLM models used by the agent (thinking, planning, code).
 * Supports opencode Zen (free tier), Ollama, and any OpenAI-compatible API.
 */

export interface TextModel {
  id: string
  name: string
  provider: "zen" | "ollama" | "openai-compatible"
  description?: string
  free: boolean
  endpoint?: string
  apiKey?: string
}

// ---------------------------------------------------------------------------
// Opencode Zen catalog (subset useful for agent tasks)
// Updated from: https://opencode.ai/zen/v1/models
// ---------------------------------------------------------------------------

const ZEN_MODELS: TextModel[] = [
  { id: "deepseek-v4-flash-free", name: "DeepSeek V4 Flash Free", provider: "zen", free: true, description: "Free tier via opencode Zen" },
  { id: "deepseek-v4-flash", name: "DeepSeek V4 Flash", provider: "zen", free: false, description: "Paid via opencode Zen" },
  { id: "deepseek-v4-pro", name: "DeepSeek V4 Pro", provider: "zen", free: false, description: "Paid via opencode Zen" },
  { id: "gpt-5.4-nano", name: "GPT 5.4 Nano", provider: "zen", free: false, description: "Paid via opencode Zen" },
  { id: "gpt-5.4-mini", name: "GPT 5.4 Mini", provider: "zen", free: false, description: "Paid via opencode Zen" },
  { id: "gpt-5.4", name: "GPT 5.4", provider: "zen", free: false, description: "Paid via opencode Zen" },
  { id: "claude-haiku-4-5", name: "Claude Haiku 4.5", provider: "zen", free: false, description: "Paid via opencode Zen" },
  { id: "claude-sonnet-4-6", name: "Claude Sonnet 4.6", provider: "zen", free: false, description: "Paid via opencode Zen" },
  { id: "gemini-3.5-flash-lite", name: "Gemini 3.5 Flash Lite", provider: "zen", free: false, description: "Paid via opencode Zen" },
  { id: "gemini-3.5-flash", name: "Gemini 3.5 Flash", provider: "zen", free: false, description: "Paid via opencode Zen" },
  { id: "kimi-k2.6", name: "Kimi K2.6", provider: "zen", free: false, description: "Paid via opencode Zen" },
  { id: "glm-5.2", name: "GLM 5.2", provider: "zen", free: false, description: "Paid via opencode Zen" },
  { id: "qwen3.7-plus", name: "Qwen3.7 Plus", provider: "zen", free: false, description: "Paid via opencode Zen" },
  { id: "mimo-v2.5-free", name: "MiMo V2.5 Free", provider: "zen", free: true, description: "Free tier via opencode Zen" },
  { id: "nemotron-3-ultra-free", name: "Nemotron 3 Ultra Free", provider: "zen", free: true, description: "Free tier via opencode Zen" },
  { id: "laguna-s-2.1-free", name: "Laguna S 2.1 Free", provider: "zen", free: true, description: "Free tier via opencode Zen" },
]

// ---------------------------------------------------------------------------
// Ollama models (selected from Ollama library)
// ---------------------------------------------------------------------------

const OLLAMA_MODELS: TextModel[] = [
  { id: "llama3.2:3b", name: "Llama 3.2 3B", provider: "ollama", free: true, description: "Local via Ollama" },
  { id: "llama3.2:1b", name: "Llama 3.2 1B", provider: "ollama", free: true, description: "Local via Ollama" },
  { id: "llama3.1:8b", name: "Llama 3.1 8B", provider: "ollama", free: true, description: "Local via Ollama" },
  { id: "mistral:7b", name: "Mistral 7B", provider: "ollama", free: true, description: "Local via Ollama" },
  { id: "qwen2.5:7b", name: "Qwen 2.5 7B", provider: "ollama", free: true, description: "Local via Ollama" },
  { id: "phi3:mini", name: "Phi-3 Mini", provider: "ollama", free: true, description: "Local via Ollama" },
  { id: "gemma2:2b", name: "Gemma 2 2B", provider: "ollama", free: true, description: "Local via Ollama" },
  { id: "deepseek-coder:6.7b", name: "DeepSeek Coder 6.7B", provider: "ollama", free: true, description: "Local via Ollama" },
]

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

let activeTextModel: TextModel | null = null
let zenApiKey: string | undefined = undefined
let customEndpoint: { url: string; apiKey?: string } | undefined = undefined

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function setZenApiKey(key: string) {
  zenApiKey = key
}

export function getZenApiKey(): string | undefined {
  return zenApiKey
}

export function setCustomEndpoint(url: string, apiKey?: string) {
  customEndpoint = { url, apiKey }
}

export function setActiveModel(modelId: string): TextModel | null {
  const all = listAllModels()
  const found = all.find((m) => m.id === modelId)
  if (found) {
    activeTextModel = found
    return found
  }
  return null
}

export function getActiveModel(): TextModel | null {
  return activeTextModel
}

export function listAllModels(): TextModel[] {
  return [...ZEN_MODELS, ...OLLAMA_MODELS]
}

export function listByProvider(provider: TextModel["provider"]): TextModel[] {
  return listAllModels().filter((m) => m.provider === provider)
}

export function listFreeModels(): TextModel[] {
  return listAllModels().filter((m) => m.free)
}

/** Try to auto-select best available model */
export function autoSelectModel(): TextModel {
  if (activeTextModel) return activeTextModel

  if (zenApiKey) {
    const freeZen = ZEN_MODELS.filter((m) => m.free)
    if (freeZen.length > 0) {
      activeTextModel = freeZen[0]!
      return activeTextModel
    }
  }

  const ollamaDefault = OLLAMA_MODELS[0]!
  activeTextModel = ollamaDefault
  return activeTextModel
}

/** Get the endpoint URL for the active model */
export function getActiveEndpoint(): { url: string; apiKey?: string; model: string } | null {
  const model = getActiveModel() ?? autoSelectModel()
  if (!model) return null

  if (model.provider === "zen") {
    let endpoint = "https://opencode.ai/zen/v1/chat/completions"
    const modelIdMap: Record<string, string> = {
      "claude-haiku-4-5": "https://opencode.ai/zen/v1/messages",
      "claude-sonnet-4-6": "https://opencode.ai/zen/v1/messages",
    }
    if (modelIdMap[model.id]) endpoint = modelIdMap[model.id]!

    return {
      url: endpoint,
      apiKey: zenApiKey,
      model: model.id,
    }
  }

  if (model.provider === "ollama") {
    const baseUrl = process.env.OLLAMA_BASE_URL ?? "http://localhost:11434"
    return {
      url: `${baseUrl}/api/generate`,
      model: model.id,
    }
  }

  if (model.provider === "openai-compatible" && customEndpoint) {
    return {
      url: customEndpoint.url,
      apiKey: customEndpoint.apiKey,
      model: model.id,
    }
  }

  return null
}
