/**
 * SMDIR CLI - `stt` command (Speech-to-Text)
 * smdir stt --file audio.mp3
 * smdir stt --url https://... --translate
 */

import type { Argv } from "yargs"
import fs from "fs"
import path from "path"
import * as MediaProviderRegistry from "../../tool/media/registry"
import type { STTParams, MediaData } from "../../tool/media/types"
import {
  c,
  createSpinner,
  getOutputDir,
  printTable,
  printError,
  formatDuration,
} from "../utils"

interface STTArgs {
  file?: string
  url?: string
  provider?: string
  model?: string
  language?: string
  translate?: boolean
  timestamps?: boolean
  out?: string
  local?: boolean
}

async function cmdSTT(args: STTArgs): Promise<void> {
  if (!args.file && !args.url) {
    console.error(`\n${c.red("✗")} Provide --file or --url\n`)
    process.exit(1)
  }

  // If --local flag is set, use whisper-local provider
  const providerId = args.local ? "whisper-local" : args.provider

  console.log()
  const source = args.file ?? args.url!
  console.log(`${c.bold("Source:")} ${source}`)
  if (args.translate) console.log(`${c.dim("Mode:")} transcribe + translate to English`)
  if (args.language) console.log(`${c.dim("Language:")} ${args.language}`)
  if (args.local) console.log(`${c.dim("Provider:")} whisper-local (local)`)
  console.log()

  // Build audio MediaData
  let audio: string | MediaData
  if (args.file) {
    if (!fs.existsSync(args.file)) {
      printError(`File not found: ${args.file}`)
      process.exit(1)
    }
    const buf = fs.readFileSync(args.file)
    const ext = path.extname(args.file).slice(1)
    const mimeMap: Record<string, string> = {
      mp3: "audio/mpeg",
      wav: "audio/wav",
      flac: "audio/flac",
      ogg: "audio/ogg",
      m4a: "audio/mp4",
      webm: "audio/webm",
    }
    audio = {
      type: "base64",
      data: buf.toString("base64"),
      mimeType: mimeMap[ext] ?? "audio/mpeg",
    }
  } else {
    audio = args.url!
  }

  const params: STTParams = {
    audio,
    language: args.language,
    translate: args.translate,
    wordTimestamps: args.timestamps,
    ...(args.model && { providerOptions: { model: args.model } }),
  }

  const spinner = createSpinner("Transcribing audio…")
  spinner.start()

  let result
  try {
    result = await MediaProviderRegistry.transcribeSpeech(params, providerId)
  } catch (err) {
    spinner.stop("Transcription failed", false)
    printError(err)
    process.exit(1)
  }

  spinner.stop(`Done in ${formatDuration(result.durationMs)}`)

  console.log()
  printTable([
    ["Provider", result.provider],
    ["Model", result.model],
    ...(result.language ? [["Language", result.language] as [string, string]] : []),
    ["Duration", formatDuration(result.durationMs)],
  ])
  console.log()

  // Print transcription
  console.log(c.bold("Transcription:"))
  console.log()
  console.log(result.text)
  console.log()

  // Save to file if requested
  const outPath = args.out ?? path.join(getOutputDir(), `transcript-${Date.now()}.txt`)
  fs.writeFileSync(outPath, result.text, "utf8")
  console.log(`${c.dim("Saved to:")} ${c.green(outPath)}`)

  // Print word-level segments if available
  if (result.segments && result.segments.length > 0 && args.timestamps) {
    console.log()
    console.log(c.bold("Segments:"))
    for (const seg of result.segments) {
      const start = seg.start.toFixed(2).padStart(7)
      const end = seg.end.toFixed(2).padStart(7)
      console.log(`  ${c.gray(`[${start}s → ${end}s]`)} ${seg.text}`)
    }
  }

  console.log()
}

export function registerSTTCommand(yargs: Argv): Argv {
  return yargs.command(
    "stt",
    c.dim("Transcribe speech to text"),
    (y) =>
      y
        .option("file", {
          alias: "f",
          type: "string",
          describe: "Local audio file path",
        })
        .option("url", {
          alias: "u",
          type: "string",
          describe: "Audio URL",
        })
        .option("provider", {
          alias: "P",
          type: "string",
          describe: "Provider: replicate | cloudflare | gemini | ollama | fal",
        })
        .option("local", {
          type: "boolean",
          describe: "Use local Whisper (100% free, no API key needed)",
          default: false,
          conflicts: ["provider"],
        })
        .option("model", { alias: "m", type: "string" })
        .option("language", {
          alias: "l",
          type: "string",
          describe: "Language hint (e.g. en, es, fr, auto)",
        })
        .option("translate", {
          type: "boolean",
          describe: "Translate output to English",
          default: false,
        })
        .option("timestamps", {
          type: "boolean",
          describe: "Show word-level timestamps",
          default: false,
        })
        .option("out", {
          alias: "o",
          type: "string",
          describe: "Output file path for transcript",
        }),
    (args) => cmdSTT(args as unknown as STTArgs),
  )
}
