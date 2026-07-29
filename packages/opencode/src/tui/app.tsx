/** @jsxImportSource @opentui/solid */
import { RGBA, ScrollBoxRenderable, TextareaRenderable, type KeyEvent } from "@opentui/core"
import { useTerminalDimensions } from "@opentui/solid"
import {
  createMemo,
  createSignal,
  onMount,
  Index,
  Show,
  For,
} from "solid-js"
import { createStore } from "solid-js/store"
import * as MediaProviderRegistry from "../tool/media/registry"
import * as TextModels from "../tool/media/text-models"
import { detectIntentWithLLM } from "../tool/media/agent"
import { validateEnvironment } from "../tool/media/validator"
import { formatDuration, saveMediaData } from "../cli/utils"
import os from "os"
import path from "path"
import fs from "fs"

interface ThemeColors {
  background: RGBA
  backgroundPanel: RGBA
  backgroundElement: RGBA
  backgroundMenu: RGBA
  text: RGBA
  textMuted: RGBA
  primary: RGBA
  border: RGBA
  success: RGBA
  error: RGBA
  warning: RGBA
}

interface ChatMessage {
  role: "user" | "assistant" | "result" | "error" | "system"
  content: string
  timestamp: Date
  metadata?: Record<string, unknown>
}

interface AutocompleteItem {
  kind: "command" | "model"
  display: string
  description?: string
  insert: string
}

const COMMANDS = [
  { name: "help", aliases: ["h", "ayuda"], description: "Show available commands" },
  { name: "model", aliases: ["text-model", "llm"], description: "Manage text/agent model" },
  { name: "media", aliases: ["media-model", "gen-model"], description: "Manage media generation model" },
  { name: "catalog", aliases: ["cat", "catalogo"], description: "Show media model catalog" },
  { name: "providers", aliases: ["prov", "proveedores"], description: "List registered providers" },
  { name: "status", aliases: ["s", "info"], description: "Show system status" },
  { name: "clear", aliases: ["cls", "clean"], description: "Clear chat history" },
  { name: "history", aliases: ["historial", "log"], description: "Show chat history" },
  { name: "exit", aliases: ["quit", "salir", "q"], description: "Exit SMDIR" },
]

const MEDIA_INTENT_KEYWORDS: Record<string, Array<{ words: string[]; weight: number }>> = {
  image: [
    { words: ["imagen", "image", "foto", "photo", "dibuja", "draw", "generate an image", "ilustra", "crea una imagen"], weight: 3 },
    { words: ["dragón", "paisaje", "retrato", "arte", "cyberpunk", "digital art"], weight: 2 },
    { words: ["estilo", "style", "realista", "anime", "pixel art"], weight: 1 },
  ],
  video: [
    { words: ["video", "vídeo", "clip", "animación", "animation", "anima"], weight: 3 },
    { words: ["película", "film", "movie", "corto", "cinematic"], weight: 2.5 },
  ],
  audio: [
    { words: ["música", "music", "canción", "song", "melodía", "sonido"], weight: 3 },
    { words: ["lo-fi", "lofi", "hip hop", "jazz", "beat", "ritmo"], weight: 2.5 },
  ],
  tts: [
    { words: ["voz", "voice", "speech", "narración", "locución", "text to speech"], weight: 3 },
  ],
  stt: [
    { words: ["transcribe", "transcripción", "transcription", "speech to text"], weight: 3 },
  ],
}

function detectKeywordIntent(input: string): { capability: string; score: number } {
  const lower = input.toLowerCase()
  let best = { capability: "image", score: 0 }
  for (const [cap, patterns] of Object.entries(MEDIA_INTENT_KEYWORDS)) {
    let score = 0
    for (const pattern of patterns) {
      for (const word of pattern.words) {
        if (lower.includes(word)) { score += pattern.weight; break }
      }
    }
    if (score > best.score) best = { capability: cap as string, score }
  }
  return best
}

export default function App(props: { theme: ThemeColors }) {
  const dimensions = useTerminalDimensions()
  const t = props.theme

  const [messages, setMessages] = createStore<ChatMessage[]>([])
  const [autocompleteVisible, setAutocompleteVisible] = createSignal(false)
  const [autocompleteItems, setAutocompleteItems] = createSignal<AutocompleteItem[]>([])
  const [autocompleteSelected, setAutocompleteSelected] = createSignal(0)
  const [activeMediaModel, setActiveMediaModel] = createSignal<string | null>(null)
  const [mediaModelLabel, setMediaModelLabel] = createSignal("auto")
  const [env, setEnv] = createSignal<any>(null)
  const [activeTextModel, setActiveTextModel] = createSignal<any>(null)
  const [isProcessing, setIsProcessing] = createSignal(false)

  let scrollRef: ScrollBoxRenderable | undefined
  let inputRef: TextareaRenderable | undefined

  onMount(async () => {
    const envData = await validateEnvironment()
    setEnv(envData)
    const textModel = TextModels.getActiveModel() ?? TextModels.autoSelectModel()
    setActiveTextModel(textModel)
  })

  function addMessage(role: ChatMessage["role"], content: string, metadata?: Record<string, unknown>) {
    setMessages(messages.length, { role, content, timestamp: new Date(), metadata })
    queueMicrotask(() => {
      if (scrollRef && !scrollRef.isDestroyed) {
        scrollRef.scrollBy(scrollRef.scrollHeight)
      }
    })
  }

  function getAutocompleteItems(query: string): AutocompleteItem[] {
    const q = query.toLowerCase()
    const items: AutocompleteItem[] = []

    for (const cmd of COMMANDS) {
      for (const name of [cmd.name, ...cmd.aliases]) {
        if (("/" + name).startsWith(q)) {
          items.push({ kind: "command", display: "/" + name, description: cmd.description, insert: "/" + name })
          break
        }
      }
    }

    if (q.startsWith("/media")) {
      const models = MediaProviderRegistry.listModels()
      const qq = q.slice(7).trim()
      for (const m of models) {
        const haystack = (m.provider + "/" + m.id).toLowerCase()
        if (!qq || haystack.includes(qq)) {
          items.push({
            kind: "model",
            display: m.provider + "/" + m.id,
            description: m.capabilities.join(", "),
            insert: m.provider + "/" + m.id,
          })
        }
      }
    }

    return items.slice(0, 20)
  }

  function findCommand(name: string) {
    const raw = name.replace("/", "").toLowerCase()
    for (const cmd of COMMANDS) {
      if (cmd.name === raw || cmd.aliases.includes(raw)) return cmd
    }
    return null
  }

  async function handleSubmit(value: string) {
    if (isProcessing()) return

    const trimmed = value.trim()
    if (!trimmed) return

    if (trimmed === "/exit" || trimmed === "/quit" || trimmed === "/q" || trimmed === "/salir") {
      addMessage("system", "¡Hasta luego!")
      setTimeout(() => process.exit(0), 300)
      return
    }

    if (trimmed === "/clear" || trimmed === "/cls" || trimmed === "/clean") {
      setMessages([] as ChatMessage[])
      return
    }

    if (trimmed === "/help" || trimmed === "/h" || trimmed === "/ayuda") {
      addMessage("system", "Comandos: /help, /model, /media, /catalog, /providers, /status, /clear, /exit")
      addMessage("system", "Ejemplos: 'genera una imagen de un dragón' | 'crea un video de olas' | 'transcribe este audio: URL'")
      return
    }

    if (trimmed.startsWith("/")) {
      const parts = trimmed.slice(1).split(/\s+/)
      const cmd = findCommand(parts[0]!)
      if (cmd) {
        await handleCommand(cmd.name, parts.slice(1))
      } else {
        addMessage("error", `Comando desconocido: ${trimmed}`)
      }
      return
    }

    addMessage("user", trimmed)

    if (activeTextModel()) {
      await processWithAgent(trimmed)
    } else {
      await processWithKeywords(trimmed)
    }
  }

  async function handleCommand(name: string, args: string[]) {
    switch (name) {
      case "status": {
        const e = env()
        if (!e) { addMessage("error", "Entorno no disponible"); return }
        let text = ""
        for (const p of e.providers) {
          text += `${p.validated ? "✓" : "⚠"} ${p.name} [${p.type}]\n`
        }
        if (e.gpu?.available) text += `GPU: ${e.gpu.device}`
        addMessage("result", text)
        break
      }
      case "providers": {
        const models = MediaProviderRegistry.listModels()
        const byProv = new Map<string, number>()
        for (const m of models) byProv.set(m.provider, (byProv.get(m.provider) ?? 0) + 1)
        let text = ""
        for (const [prov, count] of byProv) text += `${prov} (${count} modelos)\n`
        addMessage("result", text || "No hay proveedores registrados")
        break
      }
      case "catalog": {
        const models = MediaProviderRegistry.listModels()
        if (models.length === 0) { addMessage("result", "No hay modelos en el catálogo"); return }
        const byProv = new Map<string, string[]>()
        for (const m of models) {
          if (!byProv.has(m.provider)) byProv.set(m.provider, [])
          byProv.get(m.provider)!.push(`${m.id} [${m.capabilities.join(", ")}]`)
        }
        let text = ""
        for (const [prov, mods] of byProv) {
          text += `${prov}:\n`
          for (const mod of mods) text += `  ${mod}\n`
        }
        addMessage("result", text)
        break
      }
      case "model": {
        const action = args[0] ?? "list"
        if (action === "list" || action === "ls") {
          const all = TextModels.listAllModels()
          const active = TextModels.getActiveModel()
          let text = ""
          for (const m of all) {
            text += `${active?.id === m.id ? "●" : "○"} ${m.id} [${m.provider}]${active?.id === m.id ? " activo" : ""}\n`
          }
          addMessage("result", text || "No hay modelos")
        } else if (action === "use" || action === "set") {
          const id = args.slice(1).join(" ")
          const result = TextModels.setActiveModel(id)
          if (result) { setActiveTextModel(result); addMessage("result", `Modelo activo: ${result.id}`) }
          else { addMessage("error", `Modelo "${id}" no encontrado`) }
        } else if (action === "status") {
          const active = TextModels.getActiveModel()
          addMessage("result", active ? `Activo: ${active.id} (${active.provider})` : "No hay modelo activo")
        } else {
          addMessage("error", `Subcomando: ${action}. Usa: list, use <id>, status`)
        }
        break
      }
      case "history": {
        const count = messages.length
        if (count === 0) { addMessage("result", "No hay mensajes"); return }
        let text = `Últimos ${count} mensajes:\n\n`
        const recent = messages.slice(-20)
        for (const msg of recent) {
          const time = msg.timestamp.toLocaleTimeString()
          const preview = msg.content.length > 80 ? msg.content.slice(0, 80) + "…" : msg.content
          text += `${time} [${msg.role}] ${preview}\n`
        }
        addMessage("result", text)
        break
      }
      case "media": {
        const action = args[0] ?? "status"
        if (action === "list" || action === "ls") {
          await handleCommand("catalog", [])
        } else if (action === "use" || action === "set") {
          const id = args.slice(1).join(" ")
          setActiveMediaModel(id); setMediaModelLabel(id)
          addMessage("result", `Modelo de media: ${id}`)
        } else if (action === "clear" || action === "auto") {
          setActiveMediaModel(null); setMediaModelLabel("auto")
          addMessage("result", "Modo auto: el agente elige el modelo")
        } else {
          addMessage("result", `Modelo activo: ${mediaModelLabel()}`)
        }
        break
      }
    }
  }

  function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
    return Promise.race([
      promise,
      new Promise<T>((_, reject) =>
        setTimeout(() => reject(new Error(`Timeout: ${label} no respondió en ${ms / 1000}s`)), ms)
      ),
    ])
  }

  function resolveLocalFile(inputText: string): string | null {
    const candidates = inputText.match(/[A-Za-z]:\\[^\s,;]+|~\\[^\s,;]+|\.[\\/][^\s,;]+|[^\s,;]+\.(png|jpg|jpeg|gif|bmp|webp|mp3|wav|flac|ogg|mp4|webm|avi|mov)/i)
    if (!candidates) return null
    const raw = candidates[0]!
    if (raw.startsWith("~")) return raw.replace("~", os.homedir())
    if (raw.startsWith(".") || raw.startsWith("\\") || raw.startsWith("/")) return path.resolve(raw)
    try {
      if (fs.existsSync(raw)) return path.resolve(raw)
      const cwdPath = path.join(process.cwd(), raw)
      if (fs.existsSync(cwdPath)) return cwdPath
    } catch {}
    return null
  }

  async function processWithAgent(inputText: string) {
    setIsProcessing(true)
    try {
      const model = activeTextModel()
      if (!model) { addMessage("error", "No hay modelo de texto"); return }

      const localFile = resolveLocalFile(inputText)
      if (localFile) addMessage("system", `Archivo local detectado: ${localFile}`)

      const intent = await detectIntentWithLLM(inputText, model.id)
      if (intent.explanation) addMessage("assistant", intent.explanation)

      let provider = intent.provider
      const params = { ...intent.params } as Record<string, unknown>
      if (activeMediaModel()) { provider = activeMediaModel()!; params.model = provider }

      if (localFile) params.image = localFile

      addMessage("system", `Generando ${intent.capability}...`)

      let result: any
      const TIMEOUT = 120_000
      switch (intent.capability) {
        case "image": {
          result = await withTimeout(
            MediaProviderRegistry.generateImage({ prompt: intent.prompt, ...intent.params }, provider),
            TIMEOUT, "Generación de imagen",
          )
          const md = result.images?.[0]
          const saved = md ? saveMediaData(md, "png", "smdir-img") : ""
          addMessage("result", `Imagen guardada: ${saved}`, { provider: result.provider, model: result.model, durationMs: result.durationMs })
          break
        }
        case "video": {
          result = await withTimeout(
            MediaProviderRegistry.generateVideo({ prompt: intent.prompt, durationSeconds: (intent.params.duration as number) ?? 6, ...intent.params }, provider),
            TIMEOUT, "Generación de video",
          )
          const saved = result.video ? saveMediaData(result.video, "mp4", "smdir-video") : ""
          addMessage("result", `Video guardado: ${saved}`, { provider: result.provider, model: result.model, durationMs: result.durationMs })
          break
        }
        case "audio": {
          result = await withTimeout(
            MediaProviderRegistry.generateAudio({ prompt: intent.prompt, durationSeconds: (intent.params.duration as number) ?? 30, ...intent.params }, provider),
            TIMEOUT, "Generación de audio",
          )
          const md = result.audio?.[0]
          const saved = md ? saveMediaData(md, "mp3", "smdir-audio") : ""
          addMessage("result", `Audio guardado: ${saved}`, { provider: result.provider, model: result.model, durationMs: result.durationMs })
          break
        }
        case "tts": {
          result = await withTimeout(
            MediaProviderRegistry.synthesizeSpeech({ text: intent.prompt, ...intent.params }, provider),
            TIMEOUT, "Síntesis de voz",
          )
          const md = result.audio?.[0]
          const saved = md ? saveMediaData(md, "mp3", "smdir-tts") : ""
          addMessage("result", `Audio TTS guardado: ${saved}`, { provider: result.provider, model: result.model, durationMs: result.durationMs })
          break
        }
        case "stt": {
          const audioSource = (intent.params.audio as string) || intent.prompt.match(/https?:\/\/[^\s]+/)?.[0]
          if (!audioSource) { addMessage("error", "Incluye URL de audio"); return }
          result = await withTimeout(
            MediaProviderRegistry.transcribeSpeech({ audio: audioSource, ...intent.params }, provider),
            TIMEOUT, "Transcripción de audio",
          )
          addMessage("result", `Transcripción: ${result.text.slice(0, 500)}`, { provider: result.provider, model: result.model, durationMs: result.durationMs })
          break
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      addMessage("error", msg)
      if (msg.toLowerCase().includes("model does not support image")) {
        addMessage("system", "Usá /catalog para ver modelos que acepten imágenes. Ej: /media use ollama/llava")
      } else if (msg.toLowerCase().includes("provider") || msg.toLowerCase().includes("not found")) {
        addMessage("system", "Usá /providers para ver proveedores activos y /catalog para modelos disponibles")
      } else if (msg.toLowerCase().includes("timeout")) {
        addMessage("system", "El proveedor no respondió a tiempo. Verificá tu conexión o probá otro modelo con /catalog")
      }
    } finally {
      setIsProcessing(false)
    }
  }

  async function processWithKeywords(inputText: string) {
    setIsProcessing(true)
    try {
      const { capability, score } = detectKeywordIntent(inputText)
      if (score === 0) { addMessage("error", "No se detectó el tipo de contenido. Usa /help"); return }

      const provider = activeMediaModel() ?? undefined
      addMessage("system", `Generando ${capability}...`)

      let result: any
      const TIMEOUT = 120_000
      switch (capability) {
        case "image": {
          result = await withTimeout(
            MediaProviderRegistry.generateImage({ prompt: inputText }, provider),
            TIMEOUT, "Generación de imagen",
          )
          const md = result.images?.[0]
          const saved = md ? saveMediaData(md, "png", "smdir-img") : ""
          addMessage("result", `Imagen guardada: ${saved}`, { provider: result.provider, model: result.model, durationMs: result.durationMs })
          break
        }
        case "video": {
          result = await withTimeout(
            MediaProviderRegistry.generateVideo({ prompt: inputText, durationSeconds: 6 }, provider),
            TIMEOUT, "Generación de video",
          )
          const saved = result.video ? saveMediaData(result.video, "mp4", "smdir-video") : ""
          addMessage("result", `Video guardado: ${saved}`, { provider: result.provider, model: result.model, durationMs: result.durationMs })
          break
        }
        case "audio": {
          result = await withTimeout(
            MediaProviderRegistry.generateAudio({ prompt: inputText, durationSeconds: 30 }, provider),
            TIMEOUT, "Generación de audio",
          )
          const md = result.audio?.[0]
          const saved = md ? saveMediaData(md, "mp3", "smdir-audio") : ""
          addMessage("result", `Audio guardado: ${saved}`, { provider: result.provider, model: result.model, durationMs: result.durationMs })
          break
        }
        case "tts": {
          result = await withTimeout(
            MediaProviderRegistry.synthesizeSpeech({ text: inputText }, provider),
            TIMEOUT, "Síntesis de voz",
          )
          const md = result.audio?.[0]
          const saved = md ? saveMediaData(md, "mp3", "smdir-tts") : ""
          addMessage("result", `Audio TTS guardado: ${saved}`, { provider: result.provider, model: result.model, durationMs: result.durationMs })
          break
        }
        case "stt": {
          const audioSource = inputText.match(/https?:\/\/[^\s]+/)?.[0]
          if (!audioSource) { addMessage("error", "Incluye URL de audio"); return }
          result = await withTimeout(
            MediaProviderRegistry.transcribeSpeech({ audio: audioSource }, provider),
            TIMEOUT, "Transcripción de audio",
          )
          addMessage("result", `Transcripción: ${result.text.slice(0, 500)}`, { provider: result.provider, model: result.model, durationMs: result.durationMs })
          break
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      addMessage("error", msg)
      if (msg.toLowerCase().includes("timeout")) {
        addMessage("system", "El proveedor no respondió a tiempo. Verificá tu conexión o probá otro modelo con /catalog")
      }
    } finally {
      setIsProcessing(false)
    }
  }

  function syncAutocomplete() {
    if (!inputRef || inputRef.isDestroyed) return
    const value = inputRef.plainText
    if (value.startsWith("/") && !/\s/.test(value.trim())) {
      const items = getAutocompleteItems(value)
      if (items.length > 0) {
        setAutocompleteItems(items)
        setAutocompleteSelected(0)
        setAutocompleteVisible(true)
        return
      }
    }
    setAutocompleteVisible(false)
    setAutocompleteItems([])
  }

  function selectAutocompleteItem() {
    const items = autocompleteItems()
    const idx = autocompleteSelected()
    const item = items[idx]
    if (!item) return
    if (item.kind === "model") {
      setActiveMediaModel(item.insert)
      setMediaModelLabel(item.display)
      addMessage("system", `Modelo activo: ${item.display}`)
    } else {
      queueMicrotask(() => handleSubmit(item.insert))
    }
    setAutocompleteVisible(false)
    setAutocompleteItems([])
    if (inputRef && !inputRef.isDestroyed) {
      inputRef.setText("")
    }
  }

  function onInputKeyDown(e: KeyEvent) {
    if (autocompleteVisible() && autocompleteItems().length > 0) {
      if (e.name === "ArrowUp") { e.preventDefault(); setAutocompleteSelected((s) => (s <= 0 ? autocompleteItems().length - 1 : s - 1)); return }
      if (e.name === "ArrowDown") { e.preventDefault(); setAutocompleteSelected((s) => (s >= autocompleteItems().length - 1 ? 0 : s + 1)); return }
      if (e.name === "Enter" || e.name === "Tab") { e.preventDefault(); selectAutocompleteItem(); return }
      if (e.name === "Escape") { e.preventDefault(); setAutocompleteVisible(false); setAutocompleteItems([]); return }
    }
    if (e.name === "Enter" || e.name === "Return") {
      e.preventDefault()
      onInputSubmit()
    }
  }

  function onInputSubmit() {
    if (!inputRef || inputRef.isDestroyed) return
    const value = inputRef.plainText
    if (!value.trim()) return
    inputRef.setText("")
    handleSubmit(value)
  }

  const cwd = process.cwd()
  const homeDir = os.homedir()
  const shortCwd = cwd.startsWith(homeDir) ? "~" + cwd.slice(homeDir.length) : cwd

  function textColor(role: ChatMessage["role"]): RGBA {
    switch (role) {
      case "user": return t.primary
      case "assistant": return t.success
      case "result": return t.success
      case "error": return t.error
      default: return t.textMuted
    }
  }

  function roleIcon(role: ChatMessage["role"]): string {
    switch (role) {
      case "user": return "◆ Tú"
      case "assistant": return "◈ SMDIR"
      case "result": return "◇ Resultado"
      case "error": return "✗ Error"
      default: return "· Sistema"
    }
  }

  return (
    <box width={dimensions().width} height={dimensions().height} flexDirection="column" backgroundColor={t.background}>
      <box width="100%" height={1} backgroundColor={t.backgroundPanel} flexDirection="row" paddingLeft={2} paddingRight={2}>
        <text><span style={{ fg: t.primary, bold: true }}>SMDIR</span></text>
        <text fg={t.textMuted}> Multimedia AI</text>
        <box flexGrow={1} />
        <text fg={t.textMuted}>{mediaModelLabel()}</text>
        <Show when={isProcessing()}>
          <text fg={t.warning}> ⟳</text>
        </Show>
      </box>

      <box flexGrow={1} minHeight={0} flexDirection="column">
        <scrollbox
          ref={(r: ScrollBoxRenderable) => { scrollRef = r }}
          width="100%"
          height="100%"
          backgroundColor={t.background}
          paddingLeft={2}
          paddingRight={2}
        >
          <For each={messages}>
            {(msg) => (
              <box width="100%" flexDirection="column" paddingTop={1} paddingBottom={1}>
                <box flexDirection="row">
                  <text fg={textColor(msg.role)}>{roleIcon(msg.role)}</text>
                </box>
                <box paddingLeft={2}>
                  <text fg={msg.role === "error" ? t.error : msg.role === "system" ? t.textMuted : t.text}>
                    {msg.content}
                  </text>
                </box>
                <Show when={msg.metadata?.durationMs}>
                  <box paddingLeft={2}>
                    <text fg={t.textMuted}>
                      {msg.metadata?.provider ? `${msg.metadata.provider} · ` : ""}
                      {msg.metadata?.model ? `${msg.metadata.model} · ` : ""}
                      {msg.metadata?.durationMs ? formatDuration(msg.metadata.durationMs as number) : ""}
                    </text>
                  </box>
                </Show>
              </box>
            )}
          </For>
        </scrollbox>
      </box>

      <Show when={autocompleteVisible() && autocompleteItems().length > 0}>
        <box
          width="100%"
          maxHeight={8}
          backgroundColor={t.backgroundMenu}
          border={["top"]}
          borderColor={t.border}
          paddingLeft={1}
        >
          <Index each={autocompleteItems()}>
            {(item, i) => (
              <box width="100%" height={1} backgroundColor={i === autocompleteSelected() ? t.primary : undefined}>
                <box flexDirection="row">
                  <text fg={i === autocompleteSelected() ? RGBA.fromValues(1, 1, 1, 1) : t.text}>
                    {item().display}
                  </text>
                  <Show when={item().description}>
                    <text fg={t.textMuted} wrapMode="none"> {item().description}</text>
                  </Show>
                </box>
              </box>
            )}
          </Index>
        </box>
      </Show>

      <box backgroundColor={t.backgroundPanel} border={["top"]} borderColor={t.border}>
        <textarea
          ref={(r: TextareaRenderable) => { inputRef = r }}
          width="100%"
          minHeight={1}
          maxHeight={3}
          paddingLeft={2}
          paddingRight={2}
          paddingTop={1}
          backgroundColor={t.backgroundPanel}
          textColor={t.text}
          cursorColor={t.text}
          placeholder="Escribe un mensaje o / para comandos..."
          placeholderColor={t.textMuted}
          onContentChange={() => syncAutocomplete()}
          onKeyDown={onInputKeyDown}
          onSubmit={onInputSubmit}
        />
      </box>

      <box width="100%" height={1} paddingLeft={2} paddingRight={2} flexDirection="row" backgroundColor={t.backgroundPanel}>
        <text><span style={{ fg: t.primary, bold: true }}>smdir</span></text>
        <text fg={t.textMuted}> {shortCwd}</text>
        <box flexGrow={1} />
        <Show when={activeTextModel()}>
          <text fg={t.textMuted}>{activeTextModel()?.id ?? ""}</text>
        </Show>
      </box>
    </box>
  )
}
