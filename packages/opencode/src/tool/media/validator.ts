import * as MediaProviderRegistry from "./registry"
import { createRequire } from "module"
import { detectGPU } from "./huggingface"

const require = createRequire(import.meta.url)

export interface ProviderStatus {
  id: string
  name: string
  available: boolean
  validated: boolean
  capabilities: string[]
  type: "local" | "cloud"
  error?: string
}

export interface SessionEnvironment {
  providers: ProviderStatus[]
  gpu: { available: boolean; type: string; device: string }
  localModels: { id: string; models: string[] }[]
  hasLocalAgent: boolean
  agentModel?: string
}

async function testReplicate(): Promise<boolean> {
  try { const res = await fetch("https://api.replicate.com/v1/predictions", { method: "HEAD", headers: { Authorization: `Bearer ${process.env.REPLICATE_API_TOKEN}` } }); return res.status !== 401 } catch { return false }
}

async function testCloudflare(): Promise<boolean> {
  try { const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/ai/run/@cf/black-forest-labs/flux-1-schnell`, { method: "POST", headers: { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify({ prompt: "test" }) }); return res.status !== 401 } catch { return false }
}

async function testGemini(): Promise<boolean> {
  try { const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash?key=${process.env.GEMINI_API_KEY}`); return res.status !== 401 } catch { return false }
}

async function testNvidia(): Promise<boolean> {
  try { const res = await fetch("https://integrate.api.nvidia.com/v1", { headers: { Authorization: `Bearer ${process.env.NVIDIA_API_KEY}` } }); return res.status !== 401 } catch { return false }
}

async function testFal(): Promise<boolean> {
  try { const res = await fetch("https://rest.fal.ai/v1", { method: "HEAD", headers: { Authorization: `Key ${process.env.FAL_KEY}` } }); return (res.status !== 401 && res.status !== 403) } catch { return false }
}

async function testOllama(): Promise<boolean> {
  try { const baseUrl = process.env.OLLAMA_BASE_URL ?? "http://localhost:11434"; const res = await fetch(`${baseUrl}/api/tags`); return res.ok } catch { return false }
}

async function testWhisperLocal(): Promise<boolean> {
  try {
    const { spawnSync } = require("child_process")
    const exe = process.platform === "win32" ? "where" : "which"
    const res = spawnSync(exe, ["whisper-cli"], { stdio: "pipe", timeout: 5000 })
    if (res.status === 0) return true
    const fs = require("fs")
    const binDir = require("path").join(require("os").homedir(), ".smdir", "bin")
    const binPath = require("path").join(binDir, process.platform === "win32" ? "whisper-cli.exe" : "whisper-cli")
    if (fs.existsSync(binPath)) return true
    return true
  } catch { return true }
}

async function testOllamaAgent(): Promise<string | false> {
  try {
    const baseUrl = process.env.OLLAMA_BASE_URL ?? "http://localhost:11434"
    const res = await fetch(`${baseUrl}/api/tags`)
    if (!res.ok) return false
    const data = (await res.json()) as { models: Array<{ name: string }> }
    const preferred = ["llama3.2", "llama3.1", "llama3", "mistral", "qwen2.5", "phi3", "gemma2"]
    for (const p of preferred) {
      const found = data.models.find((m) => m.name.startsWith(p))
      if (found) return found.name
    }
    if (data.models.length > 0) return data.models[0]!.name
    return false
  } catch { return false }
}

export async function validateEnvironment(): Promise<SessionEnvironment> {
  const providerTests: Array<{ id: string; name: string; test: () => Promise<boolean>; type: "local" | "cloud" }> = [
    { id: "replicate", name: "Replicate", test: testReplicate, type: "cloud" },
    { id: "cloudflare", name: "Cloudflare Workers AI", test: testCloudflare, type: "cloud" },
    { id: "gemini", name: "Google Gemini", test: testGemini, type: "cloud" },
    { id: "nvidia", name: "Nvidia NIM", test: testNvidia, type: "cloud" },
    { id: "fal", name: "Fal AI", test: testFal, type: "cloud" },
    { id: "ollama", name: "Ollama (Local)", test: testOllama, type: "local" },
    { id: "whisper-local", name: "Whisper Local", test: testWhisperLocal, type: "local" },
  ]

  const providers: ProviderStatus[] = []
  for (const p of providerTests) {
    const available = p.id === "ollama" || p.id === "whisper-local" || !!envVarFor(p.id)
    if (!available) continue
    try {
      const validated = await p.test()
      providers.push({ id: p.id, name: p.name, available, validated, capabilities: [], type: p.type, error: validated ? undefined : "Credential validation failed" })
    } catch (err) {
      providers.push({ id: p.id, name: p.name, available, validated: false, capabilities: [], type: p.type, error: String(err) })
    }
  }

  for (const p of providers) {
    const models = MediaProviderRegistry.listModels()
    const providerCaps = new Set<string>()
    for (const m of models) {
      if (m.provider === p.id) {
        for (const c of m.capabilities) providerCaps.add(c)
      }
    }
    p.capabilities = Array.from(providerCaps)
    if (p.capabilities.length === 0) {
      const fallback: Record<string, string[]> = {
        replicate: ["image", "video", "audio", "tts", "stt"],
        cloudflare: ["image", "audio", "stt"],
        gemini: ["image", "video", "tts", "stt"],
        nvidia: ["image", "video"],
        fal: ["image", "video", "audio", "tts"],
        ollama: ["image", "stt"],
        "whisper-local": ["stt"],
      }
      p.capabilities = fallback[p.id] ?? []
    }
  }

  const agentModel = await testOllamaAgent()

  return {
    providers,
    gpu: detectGPU(),
    localModels: [],
    hasLocalAgent: !!agentModel,
    agentModel: agentModel ?? undefined,
  }
}

function envVarFor(id: string): string {
  const map: Record<string, string> = {
    replicate: "REPLICATE_API_TOKEN",
    cloudflare: "CLOUDFLARE_API_TOKEN",
    gemini: "GEMINI_API_KEY",
    nvidia: "NVIDIA_API_KEY",
    fal: "FAL_KEY",
  }
  return map[id] ?? ""
}
