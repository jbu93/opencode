/**
 * SMDIR CLI - `image` command group
 * smdir image generate  — text-to-image
 * smdir image edit      — image-to-image / inpainting
 */

import type { Argv } from "yargs"
import * as MediaProviderRegistry from "../../tool/media/registry"
import type { ImageGenerationParams, ImageEditParams } from "../../tool/media/types"
import {
  c,
  createSpinner,
  saveMediaData,
  printTable,
  printError,
  formatDuration,
} from "../utils"

// ---------------------------------------------------------------------------
// image generate
// ---------------------------------------------------------------------------

interface GenerateArgs {
  prompt: string
  provider?: string
  model?: string
  aspect?: string
  width?: number
  height?: number
  steps?: number
  guidance?: number
  outputs?: number
  seed?: number
  format?: string
  save?: boolean
  out?: string
}

async function cmdGenerate(args: GenerateArgs): Promise<void> {
  console.log()
  console.log(`${c.bold("Prompt:")} ${args.prompt}`)
  console.log(
    `${c.dim("Provider:")} ${args.provider ?? "auto"}  ${c.dim("Model:")} ${args.model ?? "default"}`,
  )
  console.log()

  const params: ImageGenerationParams = {
    prompt: args.prompt,
    aspectRatio: args.aspect,
    width: args.width,
    height: args.height,
    numOutputs: args.outputs ?? 1,
    numInferenceSteps: args.steps,
    guidanceScale: args.guidance,
    seed: args.seed,
    outputFormat: (args.format as "png" | "jpg" | "webp") ?? "png",
    ...(args.model && { providerOptions: { model: args.model } }),
  }

  const spinner = createSpinner("Generating image…")
  spinner.start()

  let result
  try {
    result = await MediaProviderRegistry.generateImage(params, args.provider)
  } catch (err) {
    spinner.stop("Generation failed", false)
    printError(err)
    process.exit(1)
  }

  spinner.stop(`Done in ${formatDuration(result.durationMs)}`)

  const savedPaths: string[] = []
  for (let i = 0; i < result.images.length; i++) {
    const img = result.images[i]!
    const savedPath = saveMediaData(img, args.format ?? "png", `image-${i + 1}`)
    savedPaths.push(savedPath)
  }

  console.log()
  printTable([
    ["Provider", result.provider],
    ["Model", result.model],
    ["Duration", formatDuration(result.durationMs)],
    ["Outputs", String(result.images.length)],
  ])
  console.log()

  for (const p of savedPaths) {
    if (p.endsWith(".url.txt")) {
      const url = require("fs").readFileSync(p, "utf8").trim()
      console.log(`  ${c.cyan("🖼")} ${c.green(url)}`)
    } else {
      console.log(`  ${c.cyan("💾")} ${c.green(p)}`)
    }
  }
  console.log()
}

// ---------------------------------------------------------------------------
// image edit
// ---------------------------------------------------------------------------

interface EditArgs {
  prompt: string
  image: string
  mask?: string
  provider?: string
  model?: string
  strength?: number
  steps?: number
  outputs?: number
  seed?: number
  format?: string
}

async function cmdEdit(args: EditArgs): Promise<void> {
  console.log()
  console.log(`${c.bold("Prompt:")} ${args.prompt}`)
  console.log(`${c.dim("Source image:")} ${args.image}`)
  console.log()

  const params: ImageEditParams = {
    prompt: args.prompt,
    image: args.image,
    mask: args.mask,
    strength: args.strength,
    numInferenceSteps: args.steps,
    numOutputs: args.outputs ?? 1,
    seed: args.seed,
    outputFormat: (args.format as "png" | "jpg" | "webp") ?? "png",
    ...(args.model && { providerOptions: { model: args.model } }),
  }

  const spinner = createSpinner("Editing image…")
  spinner.start()

  let result
  try {
    result = await MediaProviderRegistry.editImage(params, args.provider)
  } catch (err) {
    spinner.stop("Edit failed", false)
    printError(err)
    process.exit(1)
  }

  spinner.stop(`Done in ${formatDuration(result.durationMs)}`)

  const savedPaths: string[] = []
  for (let i = 0; i < result.images.length; i++) {
    const img = result.images[i]!
    savedPaths.push(saveMediaData(img, args.format ?? "png", `edit-${i + 1}`))
  }

  console.log()
  printTable([
    ["Provider", result.provider],
    ["Model", result.model],
    ["Duration", formatDuration(result.durationMs)],
  ])
  console.log()

  for (const p of savedPaths) {
    if (p.endsWith(".url.txt")) {
      const url = require("fs").readFileSync(p, "utf8").trim()
      console.log(`  ${c.cyan("🖼")} ${c.green(url)}`)
    } else {
      console.log(`  ${c.cyan("💾")} ${c.green(p)}`)
    }
  }
  console.log()
}

// ---------------------------------------------------------------------------
// Yargs builder
// ---------------------------------------------------------------------------

export function registerImageCommand(yargs: Argv): Argv {
  return yargs.command(
    "image <action>",
    c.dim("Generate or edit images"),
    (y) =>
      y
        .command(
          "generate",
          "Generate images from a text prompt",
          (y2) =>
            y2
              .option("prompt", {
                alias: "p",
                type: "string",
                describe: "Text description of the image",
                demandOption: true,
              })
              .option("provider", {
                alias: "P",
                type: "string",
                describe: "Provider: replicate | cloudflare | gemini | nvidia | fal | ollama",
              })
              .option("model", {
                alias: "m",
                type: "string",
                describe: "Model ID (provider-specific)",
              })
              .option("aspect", {
                alias: "a",
                type: "string",
                describe: "Aspect ratio: 1:1 | 16:9 | 9:16 | 4:3 | 3:4",
                default: "1:1",
              })
              .option("width", { type: "number", describe: "Output width in pixels" })
              .option("height", { type: "number", describe: "Output height in pixels" })
              .option("steps", { alias: "s", type: "number", describe: "Inference steps" })
              .option("guidance", { alias: "g", type: "number", describe: "Guidance scale (CFG)" })
              .option("outputs", { alias: "n", type: "number", describe: "Number of images", default: 1 })
              .option("seed", { type: "number", describe: "Seed for reproducibility" })
              .option("format", {
                alias: "f",
                type: "string",
                describe: "Output format: png | jpg | webp",
                default: "png",
              }),
          (args) => cmdGenerate(args as unknown as GenerateArgs),
        )
        .command(
          "edit",
          "Edit an image using a prompt",
          (y2) =>
            y2
              .option("prompt", {
                alias: "p",
                type: "string",
                describe: "Edit instruction",
                demandOption: true,
              })
              .option("image", {
                alias: "i",
                type: "string",
                describe: "Source image URL or file path",
                demandOption: true,
              })
              .option("mask", { type: "string", describe: "Mask image for inpainting" })
              .option("provider", { alias: "P", type: "string" })
              .option("model", { alias: "m", type: "string" })
              .option("strength", { type: "number", describe: "Edit strength 0-1", default: 0.8 })
              .option("steps", { alias: "s", type: "number" })
              .option("outputs", { alias: "n", type: "number", default: 1 })
              .option("seed", { type: "number" })
              .option("format", { alias: "f", type: "string", default: "png" }),
          (args) => cmdEdit(args as unknown as EditArgs),
        )
        .demandCommand(1, "Specify a subcommand: generate | edit"),
    () => {},
  )
}
