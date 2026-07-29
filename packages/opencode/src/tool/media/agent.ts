import type { MediaCapability, ModelInfo } from "./types"
import * as MediaProviderRegistry from "./registry"
import * as TextModels from "./text-models"

export interface AgentIntent {
  capability: MediaCapability
  provider?: string
  model?: string
  prompt: string
  params: Record<string, unknown>
  explanation?: string
}

function buildSystemPrompt(): string {
  const capabilities = MediaProviderRegistry.listModels()
  const providerMap = new Map<string, string[]>()

  for (const m of capabilities) {
    if (!providerMap.has(m.provider)) providerMap.set(m.provider, [])
    for (const c of m.capabilities) {
      if (!providerMap.get(m.provider)!.includes(c)) {
        providerMap.get(m.provider)!.push(c)
      }
    }
  }

  let catalogText = "Available providers and their capabilities:\n"
  for (const [id, caps] of providerMap) {
    catalogText += `- ${id}: ${caps.join(", ")}\n`
  }

  let modelText = "\nAvailable models:\n"
  for (const m of capabilities) {
    modelText += `- ${m.provider}/${m.id} [${m.capabilities.join(", ")}]${m.description ? `: ${m.description}` : ""}\n`
  }

  return `You are SMDIR Agent. Your job: understand the user's request and route to the right media model.

${catalogText}${modelText}

Respond with JSON only:
{"capability":"image|video|audio|tts|stt","provider":"...","model":"...","prompt":"...","params":{},"explanation":"..."}`
}

async function queryTextModel(
  prompt: string,
  system?: string,
): Promise<string> {
  const endpoint = TextModels.getActiveEndpoint()
  if (!endpoint) throw new Error("No text model configured. Use /model to select one.")

  if (endpoint.url.includes("api/generate")) {
    const res = await fetch(endpoint.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: endpoint.model,
        prompt,
        system: system ?? "",
        stream: false,
        options: { temperature: 0.1 },
      }),
    })
    if (!res.ok) throw new Error(`LLM error: HTTP ${res.status}`)
    const data = (await res.json()) as { response: string }
    return data.response
  }

  const isAnthropic = endpoint.url.includes("/messages")
  const headers: Record<string, string> = { "Content-Type": "application/json" }
  if (endpoint.apiKey) {
    headers["Authorization"] = isAnthropic
      ? `Bearer ${endpoint.apiKey}`
      : `Bearer ${endpoint.apiKey}`
  }

  const body: Record<string, unknown> = isAnthropic
    ? {
        model: endpoint.model,
        max_tokens: 4096,
        messages: [
          ...(system ? [{ role: "user", content: system + "\n\n" + prompt }] : [{ role: "user", content: prompt }]),
        ],
      }
    : {
        model: endpoint.model,
        messages: [
          ...(system ? [{ role: "system", content: system }] : []),
          { role: "user", content: prompt },
        ],
        temperature: 0.1,
      }

  const res = await fetch(endpoint.url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new Error(`LLM error: HTTP ${res.status} ${text}`)
  }

  const data = await res.json() as Record<string, unknown>
  if (isAnthropic) {
    const content = (data.content as Array<{ text: string }>)?.[0]?.text ?? ""
    return content
  }
  const choice = (data.choices as Array<{ message: { content: string } }>)?.[0]
  return choice?.message?.content ?? ""
}

export async function detectIntentWithLLM(
  userInput: string,
  _agentModel?: string,
): Promise<AgentIntent> {
  const system = buildSystemPrompt()
  const prompt = `User request: "${userInput}"

Analyze what media to generate. Return JSON with: capability, provider, model, prompt, params, explanation`

  const raw = await queryTextModel(prompt, system)
  try {
    const cleaned = raw.replace(/^```(?:json)?\s*/, "").replace(/\s*```$/, "").trim()
    const parsed = JSON.parse(cleaned) as AgentIntent
    return parsed
  } catch {
    return { capability: "image", prompt: userInput, params: {}, explanation: "Could not parse intent, defaulting to image" }
  }
}

export async function chatWithLLM(
  userInput: string,
  _agentModel: string,
  history: Array<{ role: "user" | "assistant"; content: string }>,
): Promise<string> {
  const messages = history.map((m) => `${m.role}: ${m.content}`).join("\n")
  const prompt = `${messages}\nuser: ${userInput}\nassistant:`
  return queryTextModel(prompt)
}

export async function isAgentAvailable(): Promise<string | false> {
  const model = TextModels.getActiveModel() ?? TextModels.autoSelectModel()
  if (!model) return false

  if (model.provider === "ollama") {
    try {
      const baseUrl = process.env.OLLAMA_BASE_URL ?? "http://localhost:11434"
      const res = await fetch(`${baseUrl}/api/tags`)
      if (!res.ok) return false
      return model.id
    } catch { return false }
  }

  if (model.provider === "zen") {
    const apiKey = TextModels.getZenApiKey()
    if (!apiKey) return false
    try {
      const res = await fetch("https://opencode.ai/zen/v1/models", {
        headers: { Authorization: `Bearer ${apiKey}` },
      })
      if (!res.ok) return false
      return model.id
    } catch { return false }
  }

  return model.id
}
