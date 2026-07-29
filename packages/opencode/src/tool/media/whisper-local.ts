/**
 * SMDIR - Local Whisper Provider
 * Runs Whisper transcription locally using whisper.cpp or a Node.js binding.
 *
 * Supports: stt (speech-to-text)
 * 100% free & offline — no API key required.
 *
 * Models are automatically downloaded from HuggingFace to ~/.smdir/models/whisper/
 * Uses whisper.cpp binaries downloaded per-platform.
 */

import type { MediaProvider, MediaCapability, ModelInfo, STTParams, TranscriptionOutput, MediaData } from "./types"
import { MediaProviderError } from "./types"
import { spawn, spawnSync } from "child_process"
import fs from "fs"
import path from "path"
import os from "os"
import { createRequire } from "module"

const require = createRequire(import.meta.url)

const PROVIDER_ID = "whisper-local"
const PROVIDER_NAME = "Whisper Local"

const MODELS_DIR = path.join(os.homedir(), ".smdir", "models", "whisper")
const BIN_DIR = path.join(os.homedir(), ".smdir", "bin")

const WHISPER_CPP_VERSION = "1.7.4"

const MODEL_FILES: Record<string, { name: string; url: string }> = {
  "tiny": {
    name: "ggml-tiny.bin",
    url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin",
  },
  "base": {
    name: "ggml-base.bin",
    url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin",
  },
  "small": {
    name: "ggml-small.bin",
    url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin",
  },
  "medium": {
    name: "ggml-medium.bin",
    url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-medium.bin",
  },
  "large-v3": {
    name: "ggml-large-v3.bin",
    url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3.bin",
  },
}

const WHISPER_CPP_RELEASES: Record<string, string> = {
  "win32-x64": `https://github.com/ggerganov/whisper.cpp/releases/download/v${WHISPER_CPP_VERSION}/whisper-bin-x64.zip`,
  "linux-x64": `https://github.com/ggerganov/whisper.cpp/releases/download/v${WHISPER_CPP_VERSION}/whisper-bin-x64.tar.gz`,
  "darwin-x64": `https://github.com/ggerganov/whisper.cpp/releases/download/v${WHISPER_CPP_VERSION}/whisper-bin-x64.tar.gz`,
  "darwin-arm64": `https://github.com/ggerganov/whisper.cpp/releases/download/v${WHISPER_CPP_VERSION}/whisper-bin-arm64.tar.gz`,
}

export const models: ModelInfo[] = Object.entries(MODEL_FILES).map(([id, info]) => ({
  id: `whisper-${id}`,
  name: `Whisper ${id} (Local)`,
  description: `OpenAI Whisper ${id} model running 100% locally via whisper.cpp`,
  capabilities: ["stt"] as MediaCapability[],
  provider: PROVIDER_ID,
  local: true,
}))

function getBinDir(): string {
  if (!fs.existsSync(BIN_DIR)) fs.mkdirSync(BIN_DIR, { recursive: true })
  return BIN_DIR
}

function getModelsDir(): string {
  if (!fs.existsSync(MODELS_DIR)) fs.mkdirSync(MODELS_DIR, { recursive: true })
  return MODELS_DIR
}

function getPlatformKey(): string {
  const platform = os.platform()
  const arch = os.arch()
  if (platform === "win32" && arch === "x64") return "win32-x64"
  if (platform === "linux" && arch === "x64") return "linux-x64"
  if (platform === "darwin" && arch === "x64") return "darwin-x64"
  if (platform === "darwin" && arch === "arm64") return "darwin-arm64"
  throw new MediaProviderError(PROVIDER_ID, "UNSUPPORTED_PLATFORM", `Unsupported platform: ${platform}-${arch}`)
}

function whisperBinaryName(): string {
  return os.platform() === "win32" ? "whisper-cli.exe" : "whisper-cli"
}

function findWhisperBinary(): string | null {
  const customPath = process.env.WHISPER_BIN_PATH
  if (customPath && fs.existsSync(customPath)) return customPath

  const bundled = path.join(getBinDir(), whisperBinaryName())
  if (fs.existsSync(bundled)) return bundled

  const inPath = spawnSync(os.platform() === "win32" ? "where" : "which", [whisperBinaryName().replace(".exe", "")], {
    stdio: "pipe",
    encoding: "utf8",
    timeout: 5000,
  })
  if (inPath.status === 0) {
    const loc = inPath.stdout?.trim().split("\n")[0]?.trim()
    if (loc) return loc
  }

  return null
}

async function downloadFile(url: string, dest: string): Promise<void> {
  const res = await fetch(url)
  if (!res.ok) {
    throw new MediaProviderError(PROVIDER_ID, "DOWNLOAD_FAILED", `Failed to download ${url}: HTTP ${res.status}`)
  }
  const buffer = await res.arrayBuffer()
  fs.writeFileSync(dest, Buffer.from(buffer))
}

async function ensureWhisperBinary(): Promise<string> {
  const existing = findWhisperBinary()
  if (existing) return existing

  console.error(`  ${"[whisper-local]"} Downloading whisper.cpp v${WHISPER_CPP_VERSION}...`)

  const platformKey = getPlatformKey()
  const url = WHISPER_CPP_RELEASES[platformKey]
  if (!url) {
    throw new MediaProviderError(PROVIDER_ID, "NO_BINARY", `No pre-built binary for ${platformKey}. Install whisper.cpp manually.`)
  }

  const binDir = getBinDir()
  const archivePath = path.join(binDir, `whisper-${platformKey}${platformKey.startsWith("win32") ? ".zip" : ".tar.gz"}`)

  await downloadFile(url, archivePath)

  if (platformKey.startsWith("win32")) {
    const AdmZip = require("adm-zip")
    const zip = new AdmZip(archivePath)
    zip.extractAllTo(binDir, true)
  } else {
    const tar = require("tar")
    const zlib = require("zlib")
    const readStream = fs.createReadStream(archivePath)
    const gunzip = zlib.createGunzip()
    const extract = tar.extract({ cwd: binDir })
    await new Promise<void>((resolve, reject) => {
      readStream.pipe(gunzip).pipe(extract).on("finish", resolve).on("error", reject)
    })
  }

  fs.unlinkSync(archivePath)

  const binary = path.join(binDir, whisperBinaryName())
  if (fs.existsSync(binary)) {
    if (os.platform() !== "win32") {
      fs.chmodSync(binary, 0o755)
    }
    return binary
  }

  throw new MediaProviderError(PROVIDER_ID, "EXTRACT_FAILED", "Failed to extract whisper.cpp binary")
}

async function ensureModel(modelName: string): Promise<string> {
  const modelKey = modelName.replace("whisper-", "")
  const modelInfo = MODEL_FILES[modelKey]
  if (!modelInfo) {
    throw new MediaProviderError(PROVIDER_ID, "UNKNOWN_MODEL", `Unknown model: ${modelName}. Available: ${Object.keys(MODEL_FILES).join(", ")}`)
  }

  const modelsDir = getModelsDir()
  const modelPath = path.join(modelsDir, modelInfo.name)

  if (fs.existsSync(modelPath)) {
    return modelPath
  }

  console.error(`  ${"[whisper-local]"} Downloading whisper model "${modelKey}" from HuggingFace...`)
  console.error(`  ${"[whisper-local]"} Model: ${modelInfo.url}`)

  const dest = modelPath + ".downloading"
  await downloadFile(modelInfo.url, dest)
  fs.renameSync(dest, modelPath)

  return modelPath
}

function getTempAudioPath(audioInput: string | MediaData): string | null {
  if (typeof audioInput === "string") {
    if (fs.existsSync(audioInput)) return audioInput
    if (audioInput.startsWith("http")) return null
    return audioInput
  }
  if (audioInput.type === "buffer") {
    const tmp = path.join(os.tmpdir(), `smdir-audio-${Date.now()}.${audioInput.mimeType?.split("/")[1] ?? "wav"}`)
    fs.writeFileSync(tmp, audioInput.buffer)
    return tmp
  }
  if (audioInput.type === "base64") {
    const ext = audioInput.mimeType?.split("/")[1] ?? "wav"
    const tmp = path.join(os.tmpdir(), `smdir-audio-${Date.now()}.${ext}`)
    fs.writeFileSync(tmp, Buffer.from(audioInput.data, "base64"))
    return tmp
  }
  return null
}

async function downloadAndSaveAudio(audioInput: string | MediaData): Promise<string> {
  let url: string
  if (typeof audioInput === "string") {
    url = audioInput
  } else if (audioInput.type === "url") {
    url = audioInput.url
  } else {
    throw new MediaProviderError(PROVIDER_ID, "INVALID_INPUT", "Cannot download audio from base64 or buffer input")
  }

  const ext = path.extname(new URL(url).pathname) || ".mp3"
  const tmp = path.join(os.tmpdir(), `smdir-audio-${Date.now()}${ext}`)
  const res = await fetch(url)
  if (!res.ok) {
    throw new MediaProviderError(PROVIDER_ID, "AUDIO_DOWNLOAD_FAILED", `Failed to download audio from ${url}`)
  }
  const buffer = await res.arrayBuffer()
  fs.writeFileSync(tmp, Buffer.from(buffer))
  return tmp
}

export const provider: MediaProvider = {
  id: PROVIDER_ID,
  name: PROVIDER_NAME,
  capabilities: ["stt"] as MediaCapability[],

  async transcribeSpeech(params: STTParams): Promise<TranscriptionOutput> {
    const modelName = (params.providerOptions?.model as string) ?? "whisper-base"
    const modelShort = modelName.replace("whisper-", "")

    const binary = await ensureWhisperBinary()
    const modelPath = await ensureModel(modelName)

    let audioPath = getTempAudioPath(params.audio)
    if (!audioPath) {
      audioPath = await downloadAndSaveAudio(params.audio)
    }

    const language = params.language ?? "auto"
    const start = Date.now()

    const args = [
      "-m", modelPath,
      "-f", audioPath,
      "-l", language,
      "-oj", // output as JSON
      "--no-prints",
    ]

    if (params.wordTimestamps) args.push("-pc")

    const result = spawnSync(binary, args, {
      stdio: ["pipe", "pipe", "pipe"],
      encoding: "utf8",
      timeout: 600000,
      cwd: os.tmpdir(),
    })

    const durationMs = Date.now() - start

    if (result.error) {
      throw new MediaProviderError(PROVIDER_ID, "WHISPER_ERROR", `whisper.cpp error: ${result.error.message}`)
    }

    if (result.status !== 0) {
      throw new MediaProviderError(PROVIDER_ID, "WHISPER_FAILED", `whisper.cpp exited with code ${result.status}: ${result.stderr}`)
    }

    const parsed = JSON.parse(result.stdout)

    const text = typeof parsed.text === "string" ? parsed.text : ""

    const segments = Array.isArray(parsed.segments)
      ? parsed.segments.map((s: { start: number; end: number; text: string; words?: Array<{ word: string; start: number; end: number }> }) => ({
          start: s.start,
          end: s.end,
          text: s.text,
          words: s.words?.map((w) => ({
            word: w.word,
            start: w.start,
            end: w.end,
          })),
        }))
      : undefined

    if (audioPath !== params.audio && audioPath.startsWith(os.tmpdir())) {
      try { fs.unlinkSync(audioPath) } catch {}
    }

    return {
      text,
      language: parsed.language ?? language,
      segments,
      provider: PROVIDER_ID,
      model: modelName,
      durationMs,
    }
  },
}
