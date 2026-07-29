import * as MediaProviderRegistry from "../../tool/media/registry"
import { readInput, type AutocompleteItem } from "./interactive-input"
import type { MediaCapability, ModelInfo } from "../../tool/media/types"
import { c, saveMediaData, formatDuration } from "../utils"
import { searchModels, detectGPU, listDownloadedModels } from "../../tool/media/huggingface"
import { validateEnvironment, type SessionEnvironment } from "../../tool/media/validator"
import { detectIntentWithLLM, chatWithLLM, isAgentAvailable, type AgentIntent } from "../../tool/media/agent"
import * as TextModels from "../../tool/media/text-models"
import path from "path"
import fs from "fs"
import os from "os"

// ---------------------------------------------------------------------------
// Media model selection (user chooses, not auto)
// ---------------------------------------------------------------------------

interface MediaModelSelection {
  provider: string
  model: string
  capabilities: MediaCapability[]
  label: string
}

let activeMediaModel: MediaModelSelection | null = null
let pendingMediaModel: MediaModelSelection | null = null

function findMediaModel(input: string): MediaModelSelection | null {
  const all = MediaProviderRegistry.listModels()
  const q = input.toLowerCase()

  const exact = all.find((m) => m.id.toLowerCase() === q || `${m.provider}/${m.id}`.toLowerCase() === q)
  if (exact) {
    return {
      provider: exact.provider,
      model: exact.id,
      capabilities: exact.capabilities,
      label: `${exact.provider}/${exact.id}`,
    }
  }

  const fuzzy = all.filter((m) => m.id.toLowerCase().includes(q) || m.provider.toLowerCase().includes(q))
  if (fuzzy.length === 1) {
    const f = fuzzy[0]!
    return {
      provider: f.provider,
      model: f.id,
      capabilities: f.capabilities,
      label: `${f.provider}/${f.id}`,
    }
  }

  if (fuzzy.length > 1) {
    pendingMediaModel = null
    return null
  }

  return null
}

// ---------------------------------------------------------------------------
// Chat message store
// ---------------------------------------------------------------------------

interface ChatMessage {
  role: "user" | "assistant" | "system" | "result"
  content: string
  timestamp: Date
  metadata?: Record<string, unknown>
}

const chatHistory: ChatMessage[] = []

function addMessage(role: ChatMessage["role"], content: string, metadata?: Record<string, unknown>) {
  chatHistory.push({ role, content, timestamp: new Date(), metadata })
}

// ---------------------------------------------------------------------------
// Command registry with aliases & fuzzy matching
// ---------------------------------------------------------------------------

interface CommandDef {
  name: string
  aliases: string[]
  description: string
  usage?: string
  handler: (args: string[], env: SessionEnvironment) => Promise<void>
}

const commands: CommandDef[] = [
  {
    name: "help",
    aliases: ["h", "ayuda", "?"],
    description: "Show available commands and examples",
    handler: cmdHelp,
  },
  {
    name: "status",
    aliases: ["s", "estado", "info"],
    description: "Show provider status",
    handler: cmdStatus,
  },
  {
    name: "providers",
    aliases: ["prov", "proveedores", "provider"],
    description: "List registered providers",
    handler: cmdProviders,
  },
  {
    name: "models",
    aliases: ["modelos", "model"],
    description: "List or search models. Usage: /models, /models search <q>",
    handler: cmdModels,
  },
  {
    name: "model",
    aliases: ["text-model", "agent-model", "llm"],
    description: "Manage text/agent models. Usage: /model list, /model use <id>, /model status",
    handler: cmdTextModel,
  },
  {
    name: "media",
    aliases: ["media-model", "gen-model"],
    description: "Manage media generation models. Usage: /media list, /media catalog",
    handler: cmdMediaModel,
  },
  {
    name: "catalog",
    aliases: ["cat", "catalogo"],
    description: "Show discovered media model catalog",
    handler: cmdCatalog,
  },
  {
    name: "gpu",
    aliases: ["graphics"],
    description: "Show GPU info",
    handler: cmdGpu,
  },
  {
    name: "clear",
    aliases: ["cls", "limpia", "clean"],
    description: "Clear chat history",
    handler: cmdClear,
  },
  {
    name: "history",
    aliases: ["historial", "log"],
    description: "Show chat history",
    handler: cmdHistory,
  },
  {
    name: "exit",
    aliases: ["quit", "salir", "q", "adios"],
    description: "Exit SMDIR",
    handler: async () => { process.exit(0) },
  },
]

function fuzzyMatch(input: string, target: string): number {
  const i = input.toLowerCase()
  const t = target.toLowerCase()
  if (t.startsWith(i)) return 100
  if (t.includes(i)) return 50
  let score = 0
  for (const ch of i) {
    const idx = t.indexOf(ch, score)
    if (idx >= 0) score = idx + 1
    else return 0
  }
  return score > 0 ? 30 : 0
}

function findCommand(input: string): { command: CommandDef; score: number }[] {
  const raw = (input.startsWith("/") ? input.slice(1) : input).split(/\s+/)[0] ?? ""
  const candidates: { command: CommandDef; score: number }[] = []

  for (const def of commands) {
    let best = fuzzyMatch(raw, def.name)
    for (const alias of def.aliases) {
      const s = fuzzyMatch(raw, alias)
      if (s > best) best = s
    }
    if (best > 0) candidates.push({ command: def, score: best })
  }

  candidates.sort((a, b) => b.score - a.score)
  return candidates
}

// ---------------------------------------------------------------------------
// Message rendering
// ---------------------------------------------------------------------------

const SEP = c.gray("─".repeat(Math.min(48, process.stdout.columns ?? 48)))

function renderUserMessage(content: string) {
  console.log(`\n  ${c.bold(c.cyan("◆ You"))}`)
  console.log(`  ${c.dim(content)}`)
}

function renderAssistantMessage(content: string) {
  console.log(`\n  ${c.bold(c.green("◈ SMDIR"))}`)
  console.log(`  ${content}`)
}

function renderResultMessage(content: string, metadata?: Record<string, unknown>) {
  console.log()
  if (metadata?.provider) {
    const prov = metadata.provider as string
    const model = metadata.model as string
    const dur = metadata.durationMs ? formatDuration(metadata.durationMs as number) : ""
    console.log(`  ${c.gray("Provider:")} ${prov}  ${c.gray("Model:")} ${model}  ${dur ? c.gray(`${dur}`) : ""}`)
  }
  console.log(`  ${content}`)
}

function renderErrorMessage(content: string) {
  console.log(`\n  ${c.red("✗ Error:")} ${c.yellow(content)}`)
}

function renderSuggestion(input: string, candidates: { command: CommandDef; score: number }[]) {
  console.log(`\n  ${c.yellow(`"${input.split(/\s+/)[0]}"`)} no encontrado. ¿Quizás quisiste decir:`)
  for (const { command } of candidates.slice(0, 3)) {
    console.log(`    ${c.cyan(`/${command.name}`)} ${c.dim(command.description)}`)
  }
  console.log()
}

let catalogNumberedList: Array<{ provider: string; id: string; caps: string; capabilities: MediaCapability[]; description?: string }> = []

function renderCatalog() {
  const models = MediaProviderRegistry.listModels()
  if (models.length === 0) {
    console.log("\n  " + c.dim("No models in catalog. Set API keys to discover available models.") + "\n")
    return
  }

  catalogNumberedList = []
  let num = 1
  const byProvider = new Map<string, ModelInfo[]>()
  for (const m of models) {
    if (!byProvider.has(m.provider)) byProvider.set(m.provider, [])
    byProvider.get(m.provider)!.push(m)
  }

  for (const [prov, mods] of byProvider) {
    console.log("\n  " + c.bold(c.cyan(prov)))
    for (const m of mods) {
      const caps = m.capabilities.join(", ")
      const label = c.bold(m.id) + " " + c.gray("[" + caps + "]")
      console.log("    " + c.cyan("[" + num + "]") + " " + label)
      catalogNumberedList.push({ provider: prov, id: m.id, caps, capabilities: m.capabilities, description: m.description })
      num++
    }
  }
  console.log("\n  " + c.dim("Selecciona escribiendo: ") + c.cyan("/<numero>") + c.dim("  o con flechas en el panel /"))
  console.log()
}

function selectMediaByNumber(n: number): boolean {
  const idx = n - 1
  if (idx >= 0 && idx < catalogNumberedList.length) {
    const entry = catalogNumberedList[idx]!
    activeMediaModel = {
      provider: entry.provider,
      model: entry.id,
      capabilities: entry.capabilities,
      label: entry.provider + "/" + entry.id,
    }
    console.log("\n  " + c.green("✓") + " Modelo activo: " + c.bold(entry.provider + "/" + entry.id) + " " + c.dim("[" + entry.caps + "]") + "\n")
    return true
  }
  return false
}

// ---------------------------------------------------------------------------
// Command handlers
// ---------------------------------------------------------------------------

async function cmdHelp() {
  console.log(`\n  ${c.bold(c.cyan("SMDIR Comandos:"))}  ${c.dim("(toleran typos y español)")}\n`)

  const groups: Record<string, CommandDef[]> = {
    "Modelos de Texto (Agente)": [],
    "Modelos de Media": [],
    "Sistema": [],
  }

  for (const def of commands) {
    if (def.name === "model") groups["Modelos de Texto (Agente)"].push(def)
    else if (def.name === "media" || def.name === "catalog" || def.name === "providers" || def.name === "models") groups["Modelos de Media"].push(def)
    else groups["Sistema"].push(def)
  }

  for (const [group, cmds] of Object.entries(groups)) {
    if (cmds.length === 0) continue
    console.log(`  ${c.bold(group)}:\n`)
    for (const def of cmds) {
      const aliases = def.aliases.length > 0 ? c.dim(` (${def.aliases.filter(a => a !== "?").map(a => `/${a}`).join(", ")})`) : ""
      console.log(`    ${c.cyan(`/${def.name}`)}${aliases}`)
      console.log(`      ${def.description}${def.usage ? c.dim(` — ${def.usage}`) : ""}`)
    }
    console.log()
  }

  console.log(`  ${c.bold("Ejemplos:")}`)
  console.log(`    ${c.dim('"genera una imagen de un dragón cibernético"')}`)
  console.log(`    ${c.dim('"crea un video de olas al atardecer"')}`)
  console.log(`    ${c.dim('"genera una canción lo-fi hip hop de 30 segundos"')}`)
  console.log(`    ${c.dim('"transcribe este audio: https://ejemplo.com/audio.mp3"')}`)
  console.log(`    ${c.dim('"anima esta imagen con un mensaje: https://img.jpg"')}`)
  console.log()
}

async function cmdStatus(_, env: SessionEnvironment) {
  console.log(`\n  ${c.bold("Providers detectados:")}\n`)
  for (const p of env.providers) {
    const status = p.validated ? c.green("✓") : c.yellow("⚠")
    const type = p.type === "local" ? c.gray("[local]") : c.cyan("[cloud]")
    console.log(`  ${status} ${c.bold(p.name)} ${type}`)
    console.log(`    ${c.dim(p.capabilities.join(", "))}`)
    if (p.error) console.log(`    ${c.yellow(p.error)}`)
  }
  console.log()
  const gpu = env.gpu
  console.log(`  ${c.bold("GPU:")} ${gpu.available ? c.green(gpu.device) : c.yellow(gpu.device ?? "No detectada")}`)
  if (env.hasLocalAgent) {
    console.log(`  ${c.bold("Agente LLM local:")} ${c.green(env.agentModel!)}`)
  }
  console.log()
}

async function cmdProviders() {
  const registered = MediaProviderRegistry.list()
  const models = MediaProviderRegistry.listModels()
  const byProvider = new Map<string, string[]>()

  for (const m of models) {
    if (!byProvider.has(m.provider)) byProvider.set(m.provider, [])
    byProvider.get(m.provider)!.push(m.id)
  }

  console.log()
  for (const id of registered) {
    const mods = byProvider.get(id) ?? []
    console.log(`  ${c.cyan("●")} ${c.bold(id)} ${c.dim(`(${mods.length} modelos)`)}`)
    if (mods.length > 0) {
      for (const m of mods.slice(0, 5)) console.log(`    ${c.gray("·")} ${c.dim(m)}`)
      if (mods.length > 5) console.log(`    ${c.dim(`... y ${mods.length - 5} más`)}`)
    }
  }
  console.log()
}

async function cmdModels(args: string[]) {
  const action = args[1] ?? "list"
  if (action === "search") {
    const query = args.slice(2).join(" ")
    if (!query) { console.log(`\n  ${c.yellow("Uso: /models search <query>")}\n`); return }
    console.log(`\n  ${c.dim(`Buscando "${query}" en HuggingFace...`)}\n`)
    try {
      const results = await searchModels(query, undefined, 10)
      for (const m of results.slice(0, 10)) {
        console.log(`  ${c.cyan("◆")} ${c.bold(m.id)} ${c.gray(m.pipelineTag ?? "")}`)
      }
      if (results.length === 0) console.log(`  ${c.dim("Sin resultados.")}`)
      console.log()
    } catch (err) {
      renderErrorMessage(err instanceof Error ? err.message : String(err))
    }
  } else {
    const models = listDownloadedModels()
    if (models.length === 0) console.log(`\n  ${c.yellow("No hay modelos descargados.")}`)
    else {
      console.log(`\n  ${c.bold("Descargados:")}\n`)
      for (const m of models) {
        console.log(`  ${c.cyan("◆")} ${c.bold(m.id)} ${c.gray(`(${(m.sizeBytes / 1024 / 1024).toFixed(1)} MB)`)}`)
      }
    }
    console.log()
  }
}

async function cmdTextModel(args: string[]) {
  const action = args[1] ?? "list"

  if (action === "list" || action === "ls") {
    const all = TextModels.listAllModels()
    const active = TextModels.getActiveModel()

    console.log(`\n  ${c.bold(c.cyan("Modelos de Texto/Agente:"))}\n`)

    for (const m of all) {
      const isActive = active?.id === m.id
      const icon = isActive ? c.green("●") : c.dim("○")
      const free = m.free ? c.green("gratis") : c.yellow("pago")
      const prov = m.provider === "zen" ? c.magenta("Zen") : c.blue("Ollama")
      console.log(`  ${icon} ${c.bold(m.id)} ${c.dim(`[${prov} · ${free}]`)}${isActive ? c.green(" ← activo") : ""}`)
      if (m.description) console.log(`    ${c.dim(m.description)}`)
    }

    if (!active) {
      console.log(`\n  ${c.yellow("ℹ Selecciona uno con: /model use <id>")}`)
    }

    const zenKey = TextModels.getZenApiKey()
    if (zenKey) {
      console.log(`\n  ${c.dim("Zen API key:")} ${c.green("✓ configurada")}`)
    } else {
      console.log(`\n  ${c.dim("Zen API key:")} ${c.yellow("no configurada")} ${c.dim("(/model zen-key <key>)")}`)
    }
    console.log()
    return
  }

  if (action === "use" || action === "set" || action === "select") {
    const modelId = args.slice(2).join(" ")
    if (!modelId) {
      console.log(`\n  ${c.yellow("Uso: /model use <model-id>")}\n`)
      return
    }
    const result = TextModels.setActiveModel(modelId)
    if (result) {
      console.log(`\n  ${c.green("✓")} Modelo activo: ${c.bold(result.id)} ${c.dim(`(${result.provider})`)}\n`)
    } else {
      const suggestions = TextModels.listAllModels()
        .filter((m) => m.id.includes(modelId))
        .map((m) => m.id)
      console.log(`\n  ${c.yellow(`Modelo "${modelId}" no encontrado.`)}`)
      if (suggestions.length > 0) {
        console.log(`  ${c.dim("Quizás quisiste decir:")} ${suggestions.map((s) => c.cyan(s)).join(", ")}`)
      }
      console.log(`  ${c.dim("Usa /model list para ver disponibles.")}\n`)
    }
    return
  }

  if (action === "status" || action === "info") {
    const active = TextModels.getActiveModel()
    if (active) {
      console.log(`\n  ${c.bold("Modelo de texto activo:")}`)
      console.log(`  ${c.green("●")} ${c.bold(active.id)}`)
      console.log(`    ${c.dim("Provider:")} ${active.provider}`)
      console.log(`    ${c.dim("Tipo:")} ${active.free ? c.green("Gratis") : c.yellow("Pago")}`)
      const endpoint = TextModels.getActiveEndpoint()
      if (endpoint) console.log(`    ${c.dim("Endpoint:")} ${endpoint.url}`)
    } else {
      console.log(`\n  ${c.yellow("No hay modelo de texto seleccionado.")}`)
      const auto = TextModels.autoSelectModel()
      if (auto) console.log(`  ${c.dim(`Auto-seleccionado: ${auto.id}`)}`)
    }
    console.log()
    return
  }

  if (action === "zen-key" || action === "zenkey" || action === "key") {
    const key = args.slice(2).join(" ")
    if (!key) {
      console.log(`\n  ${c.yellow("Uso: /model zen-key <tu-api-key>")}\n`)
      return
    }
    TextModels.setZenApiKey(key)
    const auto = TextModels.autoSelectModel()
    console.log(`\n  ${c.green("✓ Zen API key configurada.")}`)
    if (auto) console.log(`  ${c.dim(`Modelo activo: ${auto.id}`)}`)
    console.log()
    return
  }

  if (action === "free" || action === "gratis") {
    const free = TextModels.listFreeModels()
    console.log(`\n  ${c.bold(c.green("Modelos gratuitos:"))}\n`)
    for (const m of free) {
      console.log(`  ${c.dim("○")} ${c.bold(m.id)} ${c.dim(`(${m.provider})`)}`)
    }
    console.log()
    return
  }

  console.log(`\n  ${c.yellow(`Subcomando: ${action}`)}`)
  console.log(`  ${c.dim("Usa: /model list, /model use <id>, /model status, /model free, /model zen-key <key>")}\n`)
}

async function cmdMediaModel(args: string[]) {
  const action = args[1] ?? "status"

  if (action === "list" || action === "ls" || action === "catalog" || action === "cat") {
    renderCatalog()
    return
  }

  if (action === "use" || action === "set" || action === "select") {
    const query = args.slice(2).join(" ")
    if (!query) {
      console.log(`\n  ${c.yellow("Uso: /media use <model-id>")}`)
      console.log(`  ${c.dim("Ej: /media use flux-dev, /media use nvidia/cosmos, /media use fal-ai/minimax/video-01")}\n`)
      return
    }

    const found = findMediaModel(query)
    if (found) {
      activeMediaModel = found
      const caps = found.capabilities.join(", ")
      console.log(`\n  ${c.green("✓")} Modelo de media activo: ${c.bold(found.label)} ${c.dim(`[${caps}]`)}\n`)
    } else {
      const all = MediaProviderRegistry.listModels()
      const suggestions = all.filter((m) => m.id.includes(query) || m.provider.includes(query))
      console.log(`\n  ${c.yellow(`No se encontró "${query}"`)}`)
      if (suggestions.length > 0) {
        console.log(`  ${c.dim("Quizás:")}`)
        for (const s of suggestions.slice(0, 5)) {
          console.log(`    ${c.cyan(s.provider + "/" + s.id)} ${c.dim(`[${s.capabilities.join(", ")}]`)}`)
        }
      }
      console.log(`  ${c.dim("/media list para ver todos los modelos")}\n`)
    }
    return
  }

  if (action === "clear" || action === "reset" || action === "auto") {
    activeMediaModel = null
    console.log(`\n  ${c.green("✓")} Modo auto: el agente elegirá el modelo según tu solicitud.\n`)
    return
  }

  if (action === "status" || action === "info" || action === "active") {
    if (activeMediaModel) {
      console.log(`\n  ${c.bold("Modelo de media activo:")}`)
      console.log(`  ${c.green("●")} ${c.bold(activeMediaModel.label)} ${c.dim(`[${activeMediaModel.capabilities.join(", ")}]`)}`)
      console.log(`    ${c.dim("Provider:")} ${activeMediaModel.provider}`)
      console.log(`    ${c.dim("Model:")} ${activeMediaModel.model}`)
    } else {
      console.log(`\n  ${c.yellow("Modo auto:")} el agente elige el modelo según tu solicitud.`)
      console.log(`  ${c.dim("Usa /media use <id> para fijar un modelo específico.")}`)
    }
    console.log()
    return
  }

  if (action === "providers" || action === "prov") {
    await cmdProviders()
    return
  }

  console.log(`\n  ${c.yellow(`Subcomando: ${action}`)}`)
  console.log(`  ${c.dim("Usa: /media list, /media use <id>, /media status, /media clear, /media providers")}\n`)
}

async function cmdCatalog() {
  renderCatalog()
}

async function cmdGpu() {
  const gpu = detectGPU()
  console.log(`\n  ${c.bold("GPU:")} ${gpu.available ? c.green(gpu.device) : c.yellow(gpu.device)}\n`)
}

async function cmdClear() {
  chatHistory.length = 0
  console.log(`\n  ${c.green("✓ Historial limpiado.")}\n`)
}

async function cmdHistory() {
  if (chatHistory.length === 0) {
    console.log(`\n  ${c.dim("No hay mensajes en el historial.")}\n`)
    return
  }
  console.log()
  for (const msg of chatHistory) {
    const icon = msg.role === "user" ? c.cyan("◆") : msg.role === "assistant" ? c.green("◈") : msg.role === "result" ? c.magenta("◇") : c.gray("·")
    const time = msg.timestamp.toLocaleTimeString()
    const preview = msg.content.length > 80 ? msg.content.slice(0, 80) + "…" : msg.content
    console.log(`  ${icon} ${c.gray(time)} ${c.dim(preview)}`)
  }
  console.log()
}

// ---------------------------------------------------------------------------
// Intent detection with keyword fallback
// ---------------------------------------------------------------------------

const INTENT_KEYWORDS: Record<MediaCapability, Array<{ words: string[]; weight: number }>> = {
  image: [
    { words: ["imagen", "image", "foto", "photo", "dibuja", "draw", "generate an image", "ilustra", "crea una imagen"], weight: 3 },
    { words: ["dragón", "paisaje", "retrato", "arte", "cyberpunk", "digital art"], weight: 2 },
    { words: ["estilo", "style", "realista", "anime", "pixel art", "3d", "render"], weight: 1 },
  ],
  video: [
    { words: ["video", "vídeo", "clip", "animación", "animation", "motion", "movimiento", "anima"], weight: 3 },
    { words: ["película", "film", "movie", "corto", "cinematic", "time lapse", "timelapse"], weight: 2.5 },
    { words: ["mp4", "webm"], weight: 1 },
  ],
  audio: [
    { words: ["música", "music", "canción", "song", "melodía", "melody", "ritmo", "beat", "sonido"], weight: 3 },
    { words: ["lo-fi", "lofi", "hip hop", "jazz", "clásica", "electronic", "ambient", "relajante"], weight: 2.5 },
    { words: ["instrumental", "vocal", "acústico"], weight: 2 },
    { words: ["mp3", "wav", "flac"], weight: 1 },
  ],
  tts: [
    { words: ["voz", "voice", "habla", "speech", "narración", "narration", "locución", "di algo", "say something", "lee esto"], weight: 3 },
    { words: ["text to speech", "audio de texto", "voz clonada"], weight: 2 },
  ],
  stt: [
    { words: ["transcribe", "transcripción", "transcription", "subtítulo", "subtitle", "speech to text"], weight: 3 },
    { words: ["escucha esto", "listen", "que dijo", "what did they say"], weight: 2 },
  ],
}

function detectKeywordIntent(input: string): { capability: MediaCapability; score: number } {
  const lower = input.toLowerCase()
  let best = { capability: "image" as MediaCapability, score: 0 }
  for (const [cap, patterns] of Object.entries(INTENT_KEYWORDS)) {
    let score = 0
    for (const pattern of patterns) {
      for (const word of pattern.words) {
        if (lower.includes(word)) { score += pattern.weight; break }
      }
    }
    if (score > best.score) best = { capability: cap as MediaCapability, score }
  }
  return best
}

// ---------------------------------------------------------------------------
// Media execution
// ---------------------------------------------------------------------------

async function executeIntent(intent: AgentIntent) {
  let provider = intent.provider
  const params = { ...intent.params } as Record<string, unknown>

  // User's selected media model overrides agent's choice
  if (activeMediaModel) {
    provider = activeMediaModel.provider
    params.model = activeMediaModel.model
    params.endpoint = activeMediaModel.provider + "/" + activeMediaModel.model
  }

  switch (intent.capability) {
    case "image": {
      const res = await MediaProviderRegistry.generateImage({
        prompt: intent.prompt,
        ...intent.params as Record<string, unknown>,
      }, provider)
      const url = res.images[0]!
      const savedPath = saveMediaData(url, "png", "agent-img")
      renderResultMessage(
        `${c.cyan("🖼")} ${c.green(savedPath.endsWith(".url.txt") ? fs.readFileSync(savedPath, "utf8").trim() : savedPath)}`,
        { provider: res.provider, model: res.model, durationMs: res.durationMs },
      )
      break
    }
    case "video": {
      const duration = (intent.params.duration as number) ?? 6
      const res = await MediaProviderRegistry.generateVideo({
        prompt: intent.prompt,
        durationSeconds: duration,
        ...intent.params as Record<string, unknown>,
      }, provider)
      const savedPath = saveMediaData(res.video, "mp4", "agent-video")
      renderResultMessage(
        `${c.magenta("🎬")} ${c.green(savedPath.endsWith(".url.txt") ? fs.readFileSync(savedPath, "utf8").trim() : savedPath)}`,
        { provider: res.provider, model: res.model, durationMs: res.durationMs },
      )
      break
    }
    case "audio": {
      const duration = (intent.params.duration as number) ?? 30
      const res = await MediaProviderRegistry.generateAudio({
        prompt: intent.prompt,
        durationSeconds: duration,
        ...intent.params as Record<string, unknown>,
      }, provider)
      const savedPath = saveMediaData(res.audio[0]!, "mp3", "agent-audio")
      renderResultMessage(
        `${c.blue("🎵")} ${c.green(savedPath.endsWith(".url.txt") ? fs.readFileSync(savedPath, "utf8").trim() : savedPath)}`,
        { provider: res.provider, model: res.model, durationMs: res.durationMs },
      )
      break
    }
    case "tts": {
      const res = await MediaProviderRegistry.synthesizeSpeech({
        text: intent.prompt,
        ...intent.params as Record<string, unknown>,
      }, provider)
      const savedPath = saveMediaData(res.audio[0]!, "mp3", "agent-tts")
      renderResultMessage(
        `${c.yellow("🎙")} ${c.green(savedPath.endsWith(".url.txt") ? fs.readFileSync(savedPath, "utf8").trim() : savedPath)}`,
        { provider: res.provider, model: res.model, durationMs: res.durationMs },
      )
      break
    }
    case "stt": {
      const audioSource = (intent.params.audio as string) ?? intent.prompt.match(/https?:\/\/[^\s]+/)?.[0]
      if (!audioSource) {
        renderErrorMessage("Incluye URL de audio. Ej: transcribe https://ejemplo.com/audio.mp3")
        return
      }
      const res = await MediaProviderRegistry.transcribeSpeech({
        audio: audioSource,
        ...intent.params as Record<string, unknown>,
      }, provider)
      const outPath = path.join(os.homedir(), ".smdir", "output", `transcript-${Date.now()}.txt`)
      fs.writeFileSync(outPath, res.text, "utf8")
      renderResultMessage(
        `${c.bold("Texto:")} ${res.text.slice(0, 300)}${res.text.length > 300 ? "…" : ""}\n  ${c.cyan("💾")} ${c.green(outPath)}`,
        { provider: res.provider, model: res.model, durationMs: res.durationMs },
      )
      break
    }
  }
}

async function processWithAgent(input: string, agentModel: string) {
  addMessage("user", input)
  renderUserMessage(input)

  if (!activeMediaModel) {
    const cloudModels = MediaProviderRegistry.listModels()
    if (cloudModels.length > 0) {
      const byProvider = new Map<string, string[]>()
      for (const m of cloudModels) {
        if (m.provider === "ollama" || m.provider === "whisper-local") continue
        const key = m.provider + "/" + m.id.split("/").pop()!
        if (!byProvider.has(m.provider)) byProvider.set(m.provider, [])
        byProvider.get(m.provider)!.push(key)
      }
      console.log("  " + c.yellow("⚠ Selecciona un modelo de media primero:"))
      console.log("  " + c.dim("Elige uno con /media use <id>. Ejemplos por proveedor:"))
      for (const [prov, models] of byProvider) {
        const short = models.slice(0, 2).join(", ")
        const extra = models.length > 2 ? "..." : ""
        console.log("    " + c.cyan(prov) + ": " + c.dim(short + extra))
      }
      console.log("  " + c.dim("Usa /media list para ver el catálogo completo"))
      console.log()
      addMessage("system", "No media model selected")
      console.log(`\n${SEP}`)
      return
    }
  }

  const spinner = createSimpleSpinner("Analizando solicitud...")
  spinner.start()

  try {
    const intent = await detectIntentWithLLM(input, agentModel)
    spinner.stop()

    if (intent.explanation) {
      addMessage("assistant", intent.explanation)
      console.log(`  ${c.gray(intent.explanation)}`)
    }

    const execSpinner = createSimpleSpinner("Generando " + intent.capability + "...")
    execSpinner.start()

    await executeIntent(intent)
    execSpinner.stop()
    addMessage("result", "Generated " + intent.capability, { capability: intent.capability, provider: intent.provider, model: intent.model })
  } catch (err) {
    spinner.stop()
    const msg = err instanceof Error ? err.message : String(err)
    renderErrorMessage(msg)
    addMessage("system", "Error: " + msg)
  }

  console.log(`\n${SEP}`)
}

async function processWithKeywords(input: string) {
  addMessage("user", input)
  renderUserMessage(input)

  const { capability, score } = detectKeywordIntent(input)
  if (score === 0) {
    renderErrorMessage("No se detectó el tipo de contenido. Usa /help para ejemplos.")
    addMessage("system", "No intent detected")
    console.log(`\n${SEP}`)
    return
  }

  if (!activeMediaModel && MediaProviderRegistry.listModels().length > 0) {
    console.log("  " + c.yellow("⚠ Selecciona un modelo con /media use <id> primero."))
    console.log("  " + c.dim("Ej: /media use flux-dev, /media use nvidia/cosmos"))
    console.log()
    addMessage("system", "No media model selected")
    console.log(`\n${SEP}`)
    return
  }

  const spinner = createSimpleSpinner("Procesando (" + capability + ")...")
  spinner.start()

  try {
    await executeIntent({ capability, prompt: input, params: {} })
    spinner.stop()
    addMessage("result", "Generated " + capability, { capability })
  } catch (err) {
    spinner.stop()
    const msg = err instanceof Error ? err.message : String(err)
    renderErrorMessage(msg)
    addMessage("system", "Error: " + msg)
  }

  console.log(`\n${SEP}`)
}

// ---------------------------------------------------------------------------
// Animated spinner
// ---------------------------------------------------------------------------

const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"]

function createSimpleSpinner(message: string) {
  let interval: NodeJS.Timeout | null = null
  let i = 0
  const start = () => {
    process.stdout.write("\x1b[?25l")
    process.stdout.write(`  ${SPINNER_FRAMES[0]} ${message}`)
    interval = setInterval(() => {
      i++
      const frame = SPINNER_FRAMES[i % SPINNER_FRAMES.length]
      process.stdout.write(`\r  ${c.cyan(frame)} ${message}`)
    }, 120)
  }
  const stop = () => {
    if (interval) clearInterval(interval)
    process.stdout.write("\r\x1b[K")
    process.stdout.write("\x1b[?25h")
  }
  return { start, stop }
}

// ---------------------------------------------------------------------------
// Main session
// ---------------------------------------------------------------------------

function buildAutocompleteItems(query: string, env: SessionEnvironment): AutocompleteItem[] {
  const q = query.toLowerCase()
  const items: AutocompleteItem[] = []

  // Command suggestions
  for (const cmd of commands) {
    const names = [cmd.name, ...cmd.aliases]
    for (const name of names) {
      if (("/" + name).startsWith(q)) {
        items.push({
          kind: "command",
          display: "/" + name,
          description: cmd.description,
          insert: "/" + name,
        })
        break
      }
    }
  }

  // Media model suggestions — only when typing /media
  if (q.startsWith("/media")) {
    const models = MediaProviderRegistry.listModels()
    const qq = q.slice(7).trim()
    for (const m of models) {
      const haystack = (m.provider + "/" + m.id + " " + m.capabilities.join(" ")).toLowerCase()
      if (!qq || haystack.includes(qq)) {
        const caps = m.capabilities.join(", ")
        items.push({
          kind: "model",
          display: m.provider + "/" + m.id,
          description: caps + (m.description ? " · " + m.description : ""),
          insert: m.provider + "/" + m.id,
        })
      }
    }
  }

  return items.slice(0, 30)
}

export async function startAgentSession(): Promise<void> {
  process.stdout.write("\x1b[?25h")

  const env = await validateEnvironment()

  const hasProviders = env.providers.length > 0
  const agentModel = env.agentModel

  const textModel = TextModels.getActiveModel() ?? TextModels.autoSelectModel()

  console.log(`\n  ${c.bold(c.cyan("SMDIR Interactive Chat"))}  ${c.gray("·")}  ${c.dim("Multimedia AI Engine")}`)
  console.log(`  ${c.gray("─".repeat(Math.min(52, process.stdout.columns ?? 52)))}`)

  if (textModel) {
    const prov = textModel.provider === "zen" ? c.magenta("Zen") : c.blue("Ollama")
    const free = textModel.free ? c.green("gratis") : ""
    const modelInfo = c.bold(textModel.id) + " " + c.dim("[" + prov + (free ? " · " + free : "") + "]") + " " + c.dim("/model para cambiar")
    console.log("  " + c.green("◈") + " " + c.bold("Texto:") + " " + modelInfo)
  } else {
    console.log("  " + c.yellow("◈ Sin modelo de texto. Usa /model list"))
  }

  if (hasProviders) {
    const validated = env.providers.filter((p) => p.validated).length
    const mediaCount = MediaProviderRegistry.listModels().length
    if (activeMediaModel) {
      const caps = activeMediaModel.capabilities.join(", ")
      console.log("  " + c.green("◇") + " " + c.bold("Media:") + " " + c.bold(activeMediaModel.label) + " " + c.dim("[" + caps + "]") + "  " + c.gray("/media use"))
    } else {
      console.log("  " + c.green("◇") + " " + c.bold("Media:") + " " + c.dim(validated + "/" + env.providers.length + " providers · " + mediaCount + " modelos · auto") + "  " + c.gray("/media use <id>"))
    }
  } else {
    console.log("  " + c.yellow("⚠ Sin proveedores configurados. Usa /help"))
  }

  const cwd = process.cwd()
  const homeDir = os.homedir()
  const shortCwd = cwd.startsWith(homeDir) ? "~" + cwd.slice(homeDir.length) : cwd
  const maxDirLen = Math.min(process.stdout.columns ?? 80, 60) - 14
  const displayDir = shortCwd.length > maxDirLen ? "..." + shortCwd.slice(-(maxDirLen - 3)) : shortCwd
  console.log("  " + c.dim("\u2387 " + displayDir))

  console.log(`  ${c.gray("─".repeat(Math.min(52, process.stdout.columns ?? 52)))}`)
  console.log()

  const promptStr = `${c.cyan("smdir")} ${c.dim(displayDir)} ${c.bold("›")} `

  // Interactive input loop with autocomplete
  while (true) {
    const input = await readInput(promptStr, {
      getAutocompleteItems: (query) => buildAutocompleteItems(query, env),
      onAutocompleteSelect: async (item) => {
        if (item.kind === "model") {
          const found = findMediaModel(item.insert)
          if (found) {
            activeMediaModel = found
            console.log("\n  " + c.green("✓") + " Modelo activo: " + c.bold(found.label) + " " + c.dim("[" + found.capabilities.join(", ") + "]"))
            console.log()
            return true
          }
          return false
        }
        const cmd = item.insert.trim()
        await handleInput(cmd, env, agentModel)
        console.log()
        return true
      },
    })

    if (input === null) {
      // Ctrl+C
      const count = chatHistory.length
      console.log(`\n  ${c.gray("^C")}`)
      console.log(`  ${c.green("¡Hasta luego!")} ${c.dim(`(${count} mensajes)`)}\n`)
      process.exit(0)
    }

    const trimmed = input.trim()
    if (!trimmed) continue

    if (trimmed === "/exit" || trimmed === "/quit" || trimmed === "/salir" || trimmed === "/q" || trimmed === "/adios") {
      const count = chatHistory.length
      console.log(`\n  ${c.gray("Sesión finalizada · " + count + " mensajes")}`)
      console.log(`  ${c.green("¡Hasta luego!")}\n`)
      process.exit(0)
    }

    await handleInput(trimmed, env, agentModel)
  }
}

async function handleInput(input: string, env: SessionEnvironment, agentModel: any) {
  if (input === "/exit" || input === "/quit" || input === "/salir" || input === "/q" || input === "/adios") {
    const count = chatHistory.length
    console.log(`\n  ${c.gray("Sesión finalizada · " + count + " mensajes")}`)
    console.log(`  ${c.green("¡Hasta luego!")}\n`)
    process.exit(0)
  }

  if (input.startsWith("/") || input.startsWith("¡") || input.startsWith("!")) {
    // Numeric shortcuts: /1, /2, /3 → select media model by catalog number
    const numMatch = input.match(/^\/(\d+)$/)
    if (numMatch && catalogNumberedList.length > 0) {
      const n = parseInt(numMatch[1]!, 10)
      if (selectMediaByNumber(n)) {
        console.log()
        return
      }
    }

    const candidates = findCommand(input)
    if (candidates.length > 0 && candidates[0]!.score >= 50) {
      const args = input.split(/\s+/)
      await candidates[0]!.command.handler(args, env)
    } else if (candidates.length > 0 && candidates[0]!.score >= 20) {
      renderSuggestion(input, candidates)
    } else {
      renderErrorMessage("Comando desconocido: " + input + ". Usa /help")
    }
    console.log()
    return
  }

  if (agentModel) {
    await processWithAgent(input, agentModel)
  } else {
    await processWithKeywords(input)
  }
}
