#!/usr/bin/env node

import yargs from "yargs"
import { hideBin } from "yargs/helpers"

import "../tool/media/autoload"

import { printBanner, c } from "./utils"
import { registerImageCommand } from "./commands/image"
import { registerVideoCommand } from "./commands/video"
import { registerAudioCommand } from "./commands/audio"
import { registerTTSCommand } from "./commands/tts"
import { registerSTTCommand } from "./commands/stt"
import { registerProvidersCommand } from "./commands/providers"
import { registerModelCommand } from "./commands/model"

printBanner()

let cli = yargs(hideBin(process.argv))
  .scriptName("smdir")
  .usage(`${c.bold("Usage:")} $0 <command> [options]`)
  .wrap(Math.min(120, process.stdout.columns ?? 80))
  .help("help", "Show help")
  .alias("h", "help")
  .alias("V", "version")
  .version()
  .epilog(
    [
      c.dim("Environment variables:"),
      c.dim("  REPLICATE_API_TOKEN              — Replicate provider"),
      c.dim("  CLOUDFLARE_ACCOUNT_ID + CF_TOKEN — Cloudflare provider"),
      c.dim("  GEMINI_API_KEY                   — Google Gemini provider"),
      c.dim("  NVIDIA_API_KEY                   — Nvidia NIM provider"),
      c.dim("  FAL_KEY                          — Fal AI provider"),
      c.dim("  OLLAMA_BASE_URL                  — Ollama base URL (default: http://localhost:11434)"),
      c.dim("  HF_TOKEN                         — HuggingFace token (for gated models)"),
      "",
      c.dim("Output files are saved to: ~/.smdir/output/"),
    ].join("\n"),
  )
  .strict()

import { startSMDIRTui } from "../tui/index"

cli = registerImageCommand(cli) as typeof cli
cli = registerVideoCommand(cli) as typeof cli
cli = registerAudioCommand(cli) as typeof cli
cli = registerTTSCommand(cli) as typeof cli
cli = registerSTTCommand(cli) as typeof cli
cli = registerProvidersCommand(cli) as typeof cli
cli = registerModelCommand(cli) as typeof cli

const args = process.argv.slice(2)
if (args.length === 0) {
  await startSMDIRTui()
} else {
  cli.parse()
}

export {}
