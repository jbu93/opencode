import type { Argv } from "yargs"
import * as MediaProviderRegistry from "../../tool/media/registry"
import type { VideoGenerationParams, VideoKeyframe } from "../../tool/media/types"
import fs from "fs"
import path from "path"
import {
  c,
  createSpinner,
  saveMediaData,
  printTable,
  printError,
  formatDuration,
} from "../utils"

interface VideoGenerateArgs {
  prompt: string
  provider?: string
  model?: string
  image?: string
  aspect?: string
  duration?: number
  fps?: number
  seed?: number
  format?: string
  "keyframe-1"?: string
  "keyframe-1-time"?: number
  "keyframe-1-desc"?: string
  "keyframe-2"?: string
  "keyframe-2-time"?: number
  "keyframe-2-desc"?: string
  "keyframe-3"?: string
  "keyframe-3-time"?: number
  "keyframe-3-desc"?: string
}

function resolveKeyframeImage(pathOrUrl: string): string {
  if (pathOrUrl.startsWith("http://") || pathOrUrl.startsWith("https://")) return pathOrUrl
  if (fs.existsSync(pathOrUrl)) {
    const buf = fs.readFileSync(pathOrUrl)
    const ext = path.extname(pathOrUrl).slice(1)
    const mimeMap: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" }
    const base64 = buf.toString("base64")
    return `data:${mimeMap[ext] ?? "image/png"};base64,${base64}`
  }
  return pathOrUrl
}

function buildKeyframes(args: VideoGenerateArgs, duration: number): VideoKeyframe[] | undefined {
  const kfs: VideoKeyframe[] = []
  for (let i = 1; i <= 3; i++) {
    const img = args[`keyframe-${i}` as keyof VideoGenerateArgs] as string | undefined
    if (!img) continue
    const time = (args[`keyframe-${i}-time` as keyof VideoGenerateArgs] as number | undefined) ?? ((i - 1) * duration) / 3
    const desc = args[`keyframe-${i}-desc` as keyof VideoGenerateArgs] as string | undefined
    kfs.push({ image: resolveKeyframeImage(img), positionSeconds: Math.min(time, duration), description: desc })
  }
  return kfs.length > 0 ? kfs : undefined
}

async function cmdVideoGenerate(args: VideoGenerateArgs): Promise<void> {
  const duration = args.duration ?? 6

  console.log()
  console.log(`${c.bold("Prompt:")} ${args.prompt}`)
  if (args.image) console.log(`${c.dim("Source image:")} ${args.image}`)
  const keyframes = buildKeyframes(args, duration)
  if (keyframes) {
    for (const kf of keyframes) {
      const timeStr = `${kf.positionSeconds.toFixed(1)}s`
      console.log(`${c.dim(`Keyframe @ ${timeStr}:`)} ${typeof kf.image === "string" ? kf.image.slice(0, 60) : "inline image"}${kf.description ? ` (${kf.description})` : ""}`)
    }
  }
  console.log(`${c.dim("Duration:")} ${duration}s  ${c.dim("Aspect:")} ${args.aspect ?? "16:9"}`)
  console.log()

  const params: VideoGenerationParams = {
    prompt: args.prompt,
    image: args.image,
    keyframes,
    aspectRatio: args.aspect ?? "16:9",
    durationSeconds: duration,
    fps: args.fps,
    seed: args.seed,
    outputFormat: (args.format as "mp4" | "webm") ?? "mp4",
    ...(args.model && { providerOptions: { model: args.model } }),
  }

  const spinner = createSpinner("Generating video… (this can take a few minutes)")
  spinner.start()

  let result
  try {
    result = await MediaProviderRegistry.generateVideo(params, args.provider)
  } catch (err) {
    spinner.stop("Video generation failed", false)
    printError(err)
    process.exit(1)
  }

  spinner.stop(`Done in ${formatDuration(result.durationMs)}`)

  const savedPath = saveMediaData(result.video, args.format ?? "mp4", "video")

  console.log()
  printTable([
    ["Provider", result.provider],
    ["Model", result.model],
    ["Duration", formatDuration(result.durationMs)],
    ...(result.videoDurationSeconds ? [["Video length", `${result.videoDurationSeconds}s`] as [string, string]] : []),
    ...(keyframes ? [["Keyframes", `${keyframes.length} anchored`] as [string, string]] : []),
  ])
  console.log()

  if (savedPath.endsWith(".url.txt")) {
    const fs = await import("fs")
    const url = fs.readFileSync(savedPath, "utf8").trim()
    console.log(`  ${c.cyan("🎬")} ${c.green(url)}`)
  } else {
    console.log(`  ${c.cyan("💾")} ${c.green(savedPath)}`)
  }
  console.log()
}

export function registerVideoCommand(yargs: Argv): Argv {
  return yargs.command(
    "video <action>",
    c.dim("Generate videos from text or image"),
    (y) =>
      y
        .command(
          "generate",
          "Generate a video from a text prompt (or image)",
          (y2) =>
            y2
              .option("prompt", { alias: "p", type: "string", describe: "Description of the video", demandOption: true })
              .option("provider", { alias: "P", type: "string", describe: "Provider: replicate | gemini | nvidia | fal" })
              .option("model", { alias: "m", type: "string", describe: "Model ID" })
              .option("image", { alias: "i", type: "string", describe: "Source image for image-to-video" })
              .option("aspect", { alias: "a", type: "string", describe: "Aspect ratio: 16:9 | 9:16 | 1:1", default: "16:9" })
              .option("duration", { alias: "d", type: "number", describe: "Video duration in seconds (default: 6)", default: 6 })
              .option("fps", { type: "number", describe: "Frames per second" })
              .option("seed", { type: "number", describe: "Seed for reproducibility" })
              .option("format", { alias: "f", type: "string", describe: "Output format: mp4 | webm", default: "mp4" })
              .option("keyframe-1", { type: "string", describe: "1st keyframe image (path or URL)" })
              .option("keyframe-1-time", { type: "number", describe: "1st keyframe position in seconds" })
              .option("keyframe-1-desc", { type: "string", describe: "1st keyframe description" })
              .option("keyframe-2", { type: "string", describe: "2nd keyframe image (path or URL)" })
              .option("keyframe-2-time", { type: "number", describe: "2nd keyframe position in seconds" })
              .option("keyframe-2-desc", { type: "string", describe: "2nd keyframe description" })
              .option("keyframe-3", { type: "string", describe: "3rd keyframe image (path or URL)" })
              .option("keyframe-3-time", { type: "number", describe: "3rd keyframe position in seconds" })
              .option("keyframe-3-desc", { type: "string", describe: "3rd keyframe description" }),
          (args) => cmdVideoGenerate(args as unknown as VideoGenerateArgs),
        )
        .demandCommand(1, "Specify a subcommand: generate"),
    () => {},
  )
}
