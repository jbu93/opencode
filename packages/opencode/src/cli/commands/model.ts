import type { Argv } from "yargs"
import { c, printError } from "../utils"
import * as HF from "../../tool/media/huggingface"

async function cmdSearch(args: { query: string; task?: string; limit?: number }): Promise<void> {
  console.log()
  console.log(`${c.bold("Searching HuggingFace")} ${c.dim(`for "${args.query}"${args.task ? ` [${args.task}]` : ""}`)}`)
  console.log()

  try {
    const results = await HF.searchModels(args.query, args.task, args.limit ?? 20)

    if (results.length === 0) {
      console.log(`  ${c.yellow("No models found.")}\n`)
      return
    }

    console.log(`  ${c.bold(`${results.length} models found`)}\n`)

    for (const model of results) {
      const tags = [model.pipelineTag, model.downloads ? `${(model.downloads / 1000).toFixed(0)}k downloads` : null]
        .filter(Boolean)
        .map((t) => c.gray(t!))
        .join(" · ")

      console.log(`  ${c.cyan("◆")} ${c.bold(model.id)}`)
      if (tags) console.log(`    ${tags}`)
      if (model.description) console.log(`    ${c.dim(model.description)}`)
      console.log()
    }
  } catch (err) {
    printError(err)
    process.exit(1)
  }
}

async function cmdDownload(args: { model: string; task?: string }): Promise<void> {
  console.log()
  console.log(`${c.bold("Downloading model:")} ${args.model}`)
  const detected = HF.detectGPU()
  console.log(`${c.dim("GPU:")} ${detected.available ? c.green(detected.device) : c.yellow(detected.device)}`)
  console.log()

  try {
    const result = await HF.downloadModel(args.model, args.task, (file, current, total) => {
      process.stdout.write(`\r  ${c.cyan("↓")} [${current}/${total}] ${file.padEnd(50)}`)
    })
    console.log(`\n\n${c.green("✓")} ${c.bold("Download complete")}`)
    console.log(`  ${c.dim("Location:")} ${result.localPath}`)
    console.log(`  ${c.dim("Files:")}    ${result.files.length}`)
    console.log(`  ${c.dim("Size:")}    ${(result.sizeBytes / 1024 / 1024).toFixed(1)} MB`)
    console.log()
  } catch (err) {
    console.log()
    printError(err)
    process.exit(1)
  }
}

async function cmdList(): Promise<void> {
  console.log()
  const models = HF.listDownloadedModels()

  if (models.length === 0) {
    console.log(`  ${c.yellow("No downloaded models.")} Use "${c.cyan("opensmdir model download <model-id>")}" to add one.\n`)
    return
  }

  console.log(`  ${c.bold(`Downloaded Models (${models.length})`)}\n`)

  for (const m of models) {
    const size = (m.sizeBytes / 1024 / 1024).toFixed(1) + " MB"
    console.log(`  ${c.cyan("◆")} ${c.bold(m.id)}`)
    console.log(`    ${c.dim("Files:")} ${m.files.length}  ${c.dim("Size:")} ${size}  ${c.dim("Downloaded:")} ${m.downloadedAt.slice(0, 10)}`)
    if (m.pipelineTag) console.log(`    ${c.dim("Pipeline:")} ${m.pipelineTag}`)
    console.log(`    ${c.dim("Path:")} ${m.localPath}`)
    console.log()
  }
}

async function cmdRemove(args: { model: string }): Promise<void> {
  const removed = HF.removeModel(args.model)
  if (removed) {
    console.log(`\n  ${c.green("✓")} Removed: ${c.bold(args.model)}\n`)
  } else {
    console.log(`\n  ${c.yellow("Not found:")} ${args.model}\n`)
  }
}

async function cmdGPU(): Promise<void> {
  console.log()
  const gpu = HF.detectGPU()
  console.log(`  ${c.bold("GPU Detection")}\n`)
  console.log(`  ${c.dim("Available:")} ${gpu.available ? c.green("Yes") : c.yellow("No")}`)
  console.log(`  ${c.dim("Type:")}     ${gpu.type}`)
  console.log(`  ${c.dim("Device:")}   ${gpu.device}`)
  console.log()
}

export function registerModelCommand(yargs: Argv): Argv {
  return yargs.command(
    "model <action>",
    c.dim("Search and download models from HuggingFace"),
    (y) =>
      y
        .command(
          "search",
          "Search models on HuggingFace",
          (y2) =>
            y2
              .option("query", { alias: "q", type: "string", describe: "Search query", demandOption: true })
              .option("task", { alias: "t", type: "string", describe: "Pipeline task filter (text-to-image, text-to-speech, etc)" })
              .option("limit", { alias: "l", type: "number", describe: "Max results", default: 20 }),
          (args) => cmdSearch(args as { query: string; task?: string; limit?: number }),
        )
        .command(
          "download",
          "Download a model from HuggingFace",
          (y2) =>
            y2
              .option("model", { alias: "m", type: "string", describe: "Model ID (e.g. black-forest-labs/FLUX.1-dev)", demandOption: true })
              .option("task", { alias: "t", type: "string", describe: "Pipeline tag hint" }),
          (args) => cmdDownload(args as { model: string; task?: string }),
        )
        .command("list", "List downloaded models", {}, () => cmdList())
        .command("remove", "Remove a downloaded model", (y2) =>
          y2.option("model", { alias: "m", type: "string", describe: "Model ID to remove", demandOption: true }),
          (args) => cmdRemove(args as { model: string }),
        )
        .command("gpu", "Detect GPU capabilities", {}, () => cmdGPU())
        .demandCommand(1, "Specify a subcommand: search | download | list | remove | gpu"),
    () => {},
  )
}
