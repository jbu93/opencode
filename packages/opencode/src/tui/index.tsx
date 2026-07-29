/** @jsxImportSource @opentui/solid */
import { createCliRenderer, RGBA } from "@opentui/core"
import { render } from "@opentui/solid"
import App from "./app"
import "../tool/media/autoload"

export async function startSMDIRTui(): Promise<void> {
  const renderer = await createCliRenderer({
    targetFps: 60,
    exitOnCtrlC: true,
    useMouse: true,
    externalOutputMode: "passthrough",
  })

  const theme = {
    background: RGBA.fromValues(0.08, 0.08, 0.1, 1),
    backgroundPanel: RGBA.fromValues(0.12, 0.12, 0.15, 1),
    backgroundElement: RGBA.fromValues(0.15, 0.15, 0.18, 1),
    backgroundMenu: RGBA.fromValues(0.12, 0.12, 0.16, 1),
    text: RGBA.fromValues(0.85, 0.85, 0.9, 1),
    textMuted: RGBA.fromValues(0.5, 0.5, 0.55, 1),
    primary: RGBA.fromValues(0.2, 0.6, 1, 1),
    border: RGBA.fromValues(0.25, 0.25, 0.3, 1),
    success: RGBA.fromValues(0.2, 0.8, 0.4, 1),
    error: RGBA.fromValues(0.9, 0.2, 0.2, 1),
    warning: RGBA.fromValues(0.9, 0.7, 0.1, 1),
  }

  await render(() => <App theme={theme} />, renderer)
}
