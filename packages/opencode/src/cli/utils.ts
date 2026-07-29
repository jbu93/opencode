/**
 * SMDIR CLI - Shared utilities
 * Formatting, progress display, output saving.
 */

import fs from "fs"
import path from "path"
import os from "os"

// ---------------------------------------------------------------------------
// ANSI color helpers (no extra dependency)
// ---------------------------------------------------------------------------

const RESET = "\x1b[0m"
const BOLD = "\x1b[1m"
const DIM = "\x1b[2m"

const c = {
  bold: (s: string) => `${BOLD}${s}${RESET}`,
  dim: (s: string) => `${DIM}${s}${RESET}`,
  cyan: (s: string) => `\x1b[36m${s}${RESET}`,
  green: (s: string) => `\x1b[32m${s}${RESET}`,
  yellow: (s: string) => `\x1b[33m${s}${RESET}`,
  red: (s: string) => `\x1b[31m${s}${RESET}`,
  magenta: (s: string) => `\x1b[35m${s}${RESET}`,
  blue: (s: string) => `\x1b[34m${s}${RESET}`,
  gray: (s: string) => `\x1b[90m${s}${RESET}`,
}

export { c }

// ---------------------------------------------------------------------------
// Banner
// ---------------------------------------------------------------------------

export function printBanner(): void {
  const logo = [
    `${c.cyan("  ███████╗███╗   ███╗██████╗ ██╗██████╗")}`,
    `${c.cyan("  ██╔════╝████╗ ████║██╔══██╗██║██╔══██╗")}`,
    `${c.cyan("  ███████╗██╔████╔██║██║  ██║██║██████╔╝")}`,
    `${c.cyan("  ╚════██║██║╚██╔╝██║██║  ██║██║██╔══██╗")}`,
    `${c.cyan("  ███████║██║ ╚═╝ ██║██████╔╝██║██║  ██║")}`,
    `${c.cyan("  ╚══════╝╚═╝     ╚═╝╚═════╝ ╚═╝╚═╝  ╚═╝")}`,
  ].join("\n")
  const banner = `
${logo}

${c.dim("  ─────────────────────────────────────────────────────")}
  ${c.bold("Multimedia AI Inference Engine")} ${c.gray("· Free & Open Source")}
  ${c.dim("Images · Video · Audio · Speech-to-Text · Text-to-Speech")}
${c.dim("  ─────────────────────────────────────────────────────")}
`
  console.log(banner)
}

// ---------------------------------------------------------------------------
// Spinner (simple, no deps)
// ---------------------------------------------------------------------------

const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"]

export function createSpinner(message: string) {
  let i = 0
  let interval: NodeJS.Timeout | null = null

  const start = () => {
    process.stdout.write("\x1b[?25l") // hide cursor
    interval = setInterval(() => {
      const frame = SPINNER_FRAMES[i % SPINNER_FRAMES.length]!
      process.stdout.write(`\r${c.cyan(frame)} ${message}`)
      i++
    }, 80)
  }

  const stop = (result?: string, success = true) => {
    if (interval) clearInterval(interval)
    process.stdout.write("\x1b[?25h") // show cursor
    const icon = success ? c.green("✓") : c.red("✗")
    const msg = result ?? message
    process.stdout.write(`\r${icon} ${msg}\n`)
  }

  return { start, stop }
}

// ---------------------------------------------------------------------------
// Output directory / file management
// ---------------------------------------------------------------------------

export function getOutputDir(): string {
  const dir = path.join(os.homedir(), ".smdir", "output")
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  return dir
}

export function saveOutput(
  data: string,
  ext: string,
  basename?: string,
): string {
  const dir = getOutputDir()
  const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)
  const name = basename ? `${basename}-${ts}.${ext}` : `smdir-${ts}.${ext}`
  const outPath = path.join(dir, name)

  if (data.startsWith("http")) {
    // It's a URL — we just write the URL to a .txt companion
    fs.writeFileSync(outPath + ".url.txt", data, "utf8")
    return outPath + ".url.txt"
  }

  // base64 → binary
  const buf = Buffer.from(data, "base64")
  fs.writeFileSync(outPath, buf)
  return outPath
}

/** Save a MediaData object to disk, returning the file path */
export function saveMediaData(
  mediaData: { type: string; url?: string; data?: string; mimeType?: string },
  ext: string,
  basename?: string,
): string {
  if (mediaData.type === "url" && mediaData.url) {
    return saveOutput(mediaData.url, ext, basename)
  }
  if (mediaData.type === "base64" && mediaData.data) {
    return saveOutput(mediaData.data, ext, basename)
  }
  throw new Error("Cannot save MediaData: unsupported type")
}

// ---------------------------------------------------------------------------
// Table formatting
// ---------------------------------------------------------------------------

export function printTable(rows: Array<[string, string]>): void {
  const maxKey = Math.max(...rows.map(([k]) => k.length))
  for (const [key, value] of rows) {
    console.log(`  ${c.gray(key.padEnd(maxKey))}  ${value}`)
  }
}

// ---------------------------------------------------------------------------
// Error formatting
// ---------------------------------------------------------------------------

export function printError(err: unknown): void {
  const msg = err instanceof Error ? err.message : String(err)
  console.error(`\n${c.red("✗")} ${c.bold("Error:")} ${msg}\n`)
}

// ---------------------------------------------------------------------------
// Duration formatting
// ---------------------------------------------------------------------------

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`
  return `${(ms / 1000).toFixed(1)}s`
}

// ---------------------------------------------------------------------------
// Provider availability check
// ---------------------------------------------------------------------------

export function getAvailableProviders(): string[] {
  const providers: string[] = []
  if (process.env.REPLICATE_API_TOKEN) providers.push("replicate")
  if (process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN)
    providers.push("cloudflare")
  if (process.env.GEMINI_API_KEY) providers.push("gemini")
  if (process.env.NVIDIA_API_KEY) providers.push("nvidia")
  if (process.env.FAL_KEY) providers.push("fal")
  providers.push("whisper-local") // always available — auto-downloads if needed
  providers.push("ollama") // always available if daemon is running
  return providers
}
