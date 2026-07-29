/**
 * SMDIR CLI - `tts` command (Text-to-Speech)
 * smdir tts --text "Hello world" --voice nova --provider cloudflare
 */

import type { Argv } from "yargs"
import * as MediaProviderRegistry from "../../tool/media/registry"
import type { TTSParams } from "../../tool/media/types"
import {
  c,
  createSpinner,
  saveMediaData,
  printTable,
  printError,
  formatDuration,
} from "../utils"

interface TTSArgs {
  text: string
  provider?: string
  model?: string
  voice?: string
  language?: string
  speed?: number
  speaker?: string
  format?: string
}

async function cmdTTS(args: TTSArgs): Promise<void> {
  console.log()
  const preview = args.text.length > 60 ? args.text.slice(0, 57) + "…" : args.text
  console.log(`${c.bold("Text:")} "${preview}"`)
  if (args.voice) console.log(`${c.dim("Voice:")} ${args.voice}`)
  if (args.language) console.log(`${c.dim("Language:")} ${args.language}`)
  console.log()

  const params: TTSParams = {
    text: args.text,
    voice: args.voice,
    language: args.language,
    speed: args.speed,
    speakerAudio: args.speaker,
    outputFormat: (args.format as "mp3" | "wav" | "flac") ?? "mp3",
    ...(args.model && { providerOptions: { model: args.model } }),
  }

  const spinner = createSpinner("Synthesizing speech…")
  spinner.start()

  let result
  try {
    result = await MediaProviderRegistry.synthesizeSpeech(params, args.provider)
  } catch (err) {
    spinner.stop("TTS failed", false)
    printError(err)
    process.exit(1)
  }

  spinner.stop(`Done in ${formatDuration(result.durationMs)}`)

  const audio = result.audio[0]!
  const savedPath = saveMediaData(audio, args.format ?? "mp3", "speech")

  console.log()
  printTable([
    ["Provider", result.provider],
    ["Model", result.model],
    ["Voice", args.voice ?? "default"],
    ["Duration", formatDuration(result.durationMs)],
  ])
  console.log()

  if (savedPath.endsWith(".url.txt")) {
    const fs = await import("fs")
    const url = fs.readFileSync(savedPath, "utf8").trim()
    console.log(`  ${c.cyan("🎙")} ${c.green(url)}`)
  } else {
    console.log(`  ${c.cyan("💾")} ${c.green(savedPath)}`)
  }
  console.log()
}

export function registerTTSCommand(yargs: Argv): Argv {
  return yargs.command(
    "tts",
    c.dim("Convert text to speech"),
    (y) =>
      y
        .option("text", {
          alias: "t",
          type: "string",
          describe: "Text to synthesize",
          demandOption: true,
        })
        .option("provider", {
          alias: "P",
          type: "string",
          describe: "Provider: replicate | cloudflare | gemini | fal",
        })
        .option("model", { alias: "m", type: "string" })
        .option("voice", {
          alias: "v",
          type: "string",
          describe: "Voice name (provider-specific: Puck, nova, etc.)",
        })
        .option("language", {
          alias: "l",
          type: "string",
          describe: "Language code (e.g. en, es, fr)",
        })
        .option("speed", { alias: "s", type: "number", describe: "Speech rate (0.5–2.0)" })
        .option("speaker", {
          type: "string",
          describe: "Path or URL to speaker audio (for voice cloning)",
        })
        .option("format", {
          alias: "f",
          type: "string",
          describe: "Output format: mp3 | wav | flac",
          default: "mp3",
        }),
    (args) => cmdTTS(args as unknown as TTSArgs),
  )
}
