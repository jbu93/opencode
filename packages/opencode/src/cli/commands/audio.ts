/**
 * SMDIR CLI - `audio` command
 * smdir audio generate  — text-to-music / audio generation
 */

import type { Argv } from "yargs"
import * as MediaProviderRegistry from "../../tool/media/registry"
import type { AudioGenerationParams } from "../../tool/media/types"
import {
  c,
  createSpinner,
  saveMediaData,
  printTable,
  printError,
  formatDuration,
} from "../utils"

interface AudioGenerateArgs {
  prompt: string
  provider?: string
  model?: string
  duration?: number
  bpm?: number
  outputs?: number
  seed?: number
  format?: string
}

async function cmdAudioGenerate(args: AudioGenerateArgs): Promise<void> {
  console.log()
  console.log(`${c.bold("Prompt:")} ${args.prompt}`)
  if (args.duration) console.log(`${c.dim("Duration:")} ${args.duration}s`)
  if (args.bpm) console.log(`${c.dim("BPM:")} ${args.bpm}`)
  console.log()

  const params: AudioGenerationParams = {
    prompt: args.prompt,
    durationSeconds: args.duration,
    bpm: args.bpm,
    numOutputs: args.outputs ?? 1,
    seed: args.seed,
    outputFormat: (args.format as "mp3" | "wav" | "flac") ?? "mp3",
    ...(args.model && { providerOptions: { model: args.model } }),
  }

  const spinner = createSpinner("Generating audio…")
  spinner.start()

  let result
  try {
    result = await MediaProviderRegistry.generateAudio(params, args.provider)
  } catch (err) {
    spinner.stop("Audio generation failed", false)
    printError(err)
    process.exit(1)
  }

  spinner.stop(`Done in ${formatDuration(result.durationMs)}`)

  const savedPaths: string[] = []
  for (let i = 0; i < result.audio.length; i++) {
    const audio = result.audio[i]!
    savedPaths.push(saveMediaData(audio, args.format ?? "mp3", `audio-${i + 1}`))
  }

  console.log()
  printTable([
    ["Provider", result.provider],
    ["Model", result.model],
    ["Duration", formatDuration(result.durationMs)],
    ["Outputs", String(result.audio.length)],
  ])
  console.log()

  const fs = await import("fs")
  for (const p of savedPaths) {
    if (p.endsWith(".url.txt")) {
      const url = fs.readFileSync(p, "utf8").trim()
      console.log(`  ${c.cyan("🎵")} ${c.green(url)}`)
    } else {
      console.log(`  ${c.cyan("💾")} ${c.green(p)}`)
    }
  }
  console.log()
}

export function registerAudioCommand(yargs: Argv): Argv {
  return yargs.command(
    "audio <action>",
    c.dim("Generate music and audio"),
    (y) =>
      y
        .command(
          "generate",
          "Generate audio / music from a text prompt",
          (y2) =>
            y2
              .option("prompt", {
                alias: "p",
                type: "string",
                describe: "Music or audio description",
                demandOption: true,
              })
              .option("provider", {
                alias: "P",
                type: "string",
                describe: "Provider: replicate | cloudflare | fal",
              })
              .option("model", { alias: "m", type: "string" })
              .option("duration", {
                alias: "d",
                type: "number",
                describe: "Duration in seconds (default: 30)",
                default: 30,
              })
              .option("bpm", { type: "number", describe: "Beats per minute (music)" })
              .option("outputs", { alias: "n", type: "number", default: 1 })
              .option("seed", { type: "number" })
              .option("format", {
                alias: "f",
                type: "string",
                describe: "Output format: mp3 | wav | flac",
                default: "mp3",
              }),
          (args) => cmdAudioGenerate(args as unknown as AudioGenerateArgs),
        )
        .demandCommand(1, "Specify a subcommand: generate"),
    () => {},
  )
}
