/**
 * SMDIR - HuggingFace Model Manager
 * Search, download, and manage AI models from HuggingFace for local inference.
 *
 * Usage:
 *   opensmdir model search --query "flux" --task text-to-image
 *   opensmdir model download black-forest-labs/FLUX.1-dev
 *   opensmdir model list
 */

import fs from "fs"
import path from "path"
import os from "os"

const HF_API_BASE = "https://huggingface.co/api"
const HF_RESOLVE_BASE = "https://huggingface.co"

const MODELS_DIR = path.join(os.homedir(), ".smdir", "models", "hf")

export interface HFModelInfo {
  id: string
  name: string
  description?: string
  pipelineTag?: string
  downloads?: number
  likes?: number
  private?: boolean
  /** Files available for download */
  files?: Array<{ path: string; size: number }>
}

export interface DownloadedModel {
  id: string
  localPath: string
  files: string[]
  downloadedAt: string
  pipelineTag?: string
  sizeBytes: number
}

function getModelsDir(): string {
  if (!fs.existsSync(MODELS_DIR)) fs.mkdirSync(MODELS_DIR, { recursive: true })
  return MODELS_DIR
}

function getManifestPath(): string {
  return path.join(getModelsDir(), "manifest.json")
}

function readManifest(): Record<string, DownloadedModel> {
  try {
    return JSON.parse(fs.readFileSync(getManifestPath(), "utf8"))
  } catch {
    return {}
  }
}

function writeManifest(manifest: Record<string, DownloadedModel>): void {
  fs.writeFileSync(getManifestPath(), JSON.stringify(manifest, null, 2), "utf8")
}

export async function searchModels(
  query: string,
  task?: string,
  limit = 20,
): Promise<HFModelInfo[]> {
  const params = new URLSearchParams({ search: query, limit: String(limit) })
  if (task) params.set("pipeline_tag", task)

  const res = await fetch(`${HF_API_BASE}/models?${params}`, {
    headers: { Accept: "application/json" },
  })

  if (!res.ok) {
    throw new Error(`HuggingFace API error: HTTP ${res.status}`)
  }

  const data = (await res.json()) as Array<{
    id: string
    pipeline_tag?: string
    downloads?: number
    likes?: number
    private?: boolean
    siblings?: Array<{ rfilename: string; size: number }>
  }>

  return data.map((m) => ({
    id: m.id,
    name: m.id.split("/").pop() ?? m.id,
    description: m.pipeline_tag ? `Pipeline: ${m.pipeline_tag}` : undefined,
    pipelineTag: m.pipeline_tag,
    downloads: m.downloads,
    likes: m.likes,
    private: m.private,
    files: m.siblings
      ?.filter((s) => !s.rfilename.endsWith("/"))
      .map((s) => ({ path: s.rfilename, size: s.size })),
  }))
}

function getFileListForModel(modelId: string, pipelineTag?: string): string[] {
  const baseFiles: string[] = []
  const safetensors: string[] = []
  const configFiles: string[] = []

  if (pipelineTag?.includes("text-to-image") || pipelineTag?.includes("image-to-image")) {
    configFiles.push("model_index.json", "config.json")
    safetensors.push("diffusion_pytorch_model.safetensors", "unet/diffusion_pytorch_model.safetensors")
  } else if (pipelineTag?.includes("text-to-video") || pipelineTag?.includes("image-to-video")) {
    configFiles.push("model_index.json", "config.json")
    safetensors.push("diffusion_pytorch_model.safetensors")
  } else if (pipelineTag?.includes("text-to-speech") || pipelineTag?.includes("text-to-audio")) {
    configFiles.push("config.json")
    safetensors.push("pytorch_model.bin")
  } else {
    configFiles.push("config.json")
    safetensors.push("model.safetensors")
  }

  const tokenizerFiles = ["tokenizer.json", "tokenizer_config.json", "vocab.json", "merges.txt"]
  const vaeFiles = ["vae/diffusion_pytorch_model.safetensors"]
  const textEncoderFiles = ["text_encoder/model.safetensors", "text_encoder_2/model.safetensors"]

  baseFiles.push(...configFiles, ...tokenizerFiles, ...safetensors, ...vaeFiles, ...textEncoderFiles)
  return baseFiles
}

export async function downloadModel(
  modelId: string,
  pipelineTag?: string,
  onProgress?: (file: string, current: number, total: number) => void,
): Promise<DownloadedModel> {
  const manifest = readManifest()
  if (manifest[modelId]) {
    return manifest[modelId]
  }

  const modelDir = path.join(getModelsDir(), modelId.replace("/", "--"))
  if (!fs.existsSync(modelDir)) fs.mkdirSync(modelDir, { recursive: true })

  const filesToDownload = getFileListForModel(modelId, pipelineTag)
  const downloadedFiles: string[] = []
  let totalBytes = 0

  for (let i = 0; i < filesToDownload.length; i++) {
    const filePath = filesToDownload[i]!
    const fileUrl = `${HF_RESOLVE_BASE}/${modelId}/resolve/main/${filePath}`
    const destPath = path.join(modelDir, filePath)
    const destDir = path.dirname(destPath)

    if (!fs.existsSync(destDir)) fs.mkdirSync(destDir, { recursive: true })

    try {
      if (onProgress) onProgress(filePath, i + 1, filesToDownload.length)

      const res = await fetch(fileUrl)
      if (!res.ok) continue

      const buffer = await res.arrayBuffer()
      fs.writeFileSync(destPath, Buffer.from(buffer))
      downloadedFiles.push(filePath)
      totalBytes += buffer.byteLength
    } catch {
      continue
    }
  }

  const downloaded: DownloadedModel = {
    id: modelId,
    localPath: modelDir,
    files: downloadedFiles,
    downloadedAt: new Date().toISOString(),
    pipelineTag,
    sizeBytes: totalBytes,
  }

  manifest[modelId] = downloaded
  writeManifest(manifest)

  return downloaded
}

export function listDownloadedModels(): DownloadedModel[] {
  return Object.values(readManifest())
}

export function removeModel(modelId: string): boolean {
  const manifest = readManifest()
  const entry = manifest[modelId]
  if (!entry) return false

  try {
    fs.rmSync(entry.localPath, { recursive: true, force: true })
  } catch {}
  delete manifest[modelId]
  writeManifest(manifest)
  return true
}

export function detectGPU(): { available: boolean; type: string; device: string } {
  try {
    if (os.platform() === "win32") {
      const { execSync } = require("child_process")
      const result = execSync('nvidia-smi --query-gpu=name --format=csv,noheader', {
        encoding: "utf8", timeout: 5000, stdio: "pipe",
      }).trim()
      if (result) return { available: true, type: "nvidia-cuda", device: result.split("\n")[0]?.trim() ?? "NVIDIA GPU" }
    }
    if (os.platform() === "linux") {
      try {
        const fs = require("fs")
        if (fs.existsSync("/proc/driver/nvidia/version")) {
          return { available: true, type: "nvidia-cuda", device: "NVIDIA GPU (Linux)" }
        }
      } catch {}
    }
  } catch {}
  return { available: false, type: "cpu", device: "CPU (no GPU detected)" }
}

export function getHuggingFaceToken(): string | undefined {
  const token = process.env.HF_TOKEN
  if (token) return token
  try {
    const tokenPath = path.join(os.homedir(), ".huggingface", "token")
    if (fs.existsSync(tokenPath)) return fs.readFileSync(tokenPath, "utf8").trim()
  } catch {}
  return undefined
}
