/**
 * SMDIR CLI - `providers` command
 * smdir providers         — list all registered providers
 * smdir providers models  — list available models
 */

import type { Argv } from "yargs"
import * as MediaProviderRegistry from "../../tool/media/registry"
import type { MediaCapability } from "../../tool/media/types"
import { c, getAvailableProviders } from "../utils"

const CAPABILITY_ICONS: Record<MediaCapability, string> = {
  image: "🖼",
  video: "🎬",
  audio: "🎵",
  tts: "🎙",
  stt: "👂",
}

function cmdListProviders(): void {
  console.log()
  console.log(c.bold("  Registered Providers\n"))

  const providers = MediaProviderRegistry.list()

  if (providers.length === 0) {
    console.log(
      `  ${c.yellow("⚠")} No providers registered. Set API keys in your environment.\n`,
    )
    console.log(`  ${c.dim("Example:")}`)
    console.log(`  ${c.dim("  export REPLICATE_API_TOKEN=r8_...")}`)
    console.log(`  ${c.dim("  export GEMINI_API_KEY=...")}`)
    console.log()
    return
  }

  for (const id of providers) {
    let provider
    try {
      provider = MediaProviderRegistry.get(id)
    } catch {
      continue
    }

    const icons = provider.capabilities.map((cap) => CAPABILITY_ICONS[cap]).join(" ")
    const envCheck = checkProviderEnv(id)

    console.log(`  ${c.cyan("◆")} ${c.bold(provider.name)} ${c.gray(`(${id})`)}`)
    console.log(`    ${c.dim("Capabilities:")} ${icons} ${provider.capabilities.join(", ")}`)
    console.log(`    ${c.dim("API Key:")}      ${envCheck}`)
    console.log()
  }
}

function cmdListModels(args: { capability?: string }): void {
  console.log()

  const cap = args.capability as MediaCapability | undefined
  const models = MediaProviderRegistry.listModels(cap)

  if (models.length === 0) {
    console.log(
      `  ${c.yellow("No models found")}${cap ? ` for capability "${cap}"` : ""}.\n`,
    )
    return
  }

  const header = cap
    ? `  ${c.bold("Models")} ${c.dim(`— ${cap}`)}\n`
    : `  ${c.bold("All Models")}\n`
  console.log(header)

  const byProvider: Record<string, typeof models> = {}
  for (const m of models) {
    if (!byProvider[m.provider]) byProvider[m.provider] = []
    byProvider[m.provider]!.push(m)
  }

  for (const [providerId, provModels] of Object.entries(byProvider)) {
    console.log(`  ${c.cyan(providerId)}`)
    for (const m of provModels) {
      const icons = m.capabilities.map((cap) => CAPABILITY_ICONS[cap]).join(" ")
      const local = m.local ? c.green(" [local]") : ""
      console.log(`    ${c.dim("·")} ${c.bold(m.id)}${local}`)
      if (m.name !== m.id) console.log(`      ${c.dim(m.name)}`)
      if (m.description) console.log(`      ${c.gray(m.description)}`)
      console.log(`      ${icons} ${m.capabilities.join(", ")}`)
    }
    console.log()
  }
}

function checkProviderEnv(id: string): string {
  const available = getAvailableProviders()
  return available.includes(id)
    ? c.green("✓ configured")
    : c.yellow("⚠ missing credentials")
}

export function registerProvidersCommand(yargs: Argv): Argv {
  return yargs.command(
    "providers [action]",
    c.dim("List providers and available models"),
    (y) =>
      y
        .command("list", "List registered providers", {}, () => cmdListProviders())
        .command(
          "models",
          "List available models",
          (y2) =>
            y2.option("capability", {
              alias: "c",
              type: "string",
              describe: "Filter by: image | video | audio | tts | stt",
            }),
          (args) => cmdListModels(args as { capability?: string }),
        )
        .demandCommand(0),
    (args) => {
      // Default action when no subcommand given
      if (!args._[1]) cmdListProviders()
    },
  )
}
