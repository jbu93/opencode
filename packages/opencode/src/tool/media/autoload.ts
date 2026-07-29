import { register, registerModels } from "./registry"
import { updateModelCatalog } from "./discovery"

import { provider as replicateProvider, models as replicateModels } from "./providers/replicate"
import { provider as cloudflareProvider, models as cloudflareModels } from "./providers/cloudflare"
import { provider as geminiProvider, models as geminiModels } from "./providers/gemini"
import { provider as nvidiaProvider, models as nvidiaModels } from "./providers/nvidia"
import { provider as falProvider, models as falModels } from "./providers/fal"
import { provider as ollamaProvider, models as ollamaModels } from "./providers/ollama"
import { provider as whisperLocalProvider, models as whisperLocalModels } from "./whisper-local"

if (process.env.FAL_KEY) {
  register(falProvider)
  registerModels(falModels)
}

if (process.env.REPLICATE_API_TOKEN) {
  register(replicateProvider)
  registerModels(replicateModels)
}

if (process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN) {
  register(cloudflareProvider)
  registerModels(cloudflareModels)
}

if (process.env.GEMINI_API_KEY) {
  register(geminiProvider)
  registerModels(geminiModels)
}

if (process.env.NVIDIA_API_KEY) {
  register(nvidiaProvider)
  registerModels(nvidiaModels)
}

register(whisperLocalProvider)
registerModels(whisperLocalModels)

register(ollamaProvider)
registerModels(ollamaModels)

updateModelCatalog()
