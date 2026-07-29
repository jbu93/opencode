import { c } from "../utils"

export interface AutocompleteItem {
  kind: "command" | "model"
  display: string
  description?: string
  insert: string
}

type InputMode = "normal" | "autocomplete"

interface State {
  buffer: string
  cursor: number
  mode: InputMode
  selected: number
  items: AutocompleteItem[]
  query: string
}

function cursorUp(n: number) {
  if (n > 0) process.stdout.write(`\x1b[${n}A`)
}

function cursorDown(n: number) {
  if (n > 0) process.stdout.write(`\x1b[${n}B`)
}

function clearLine() {
  process.stdout.write("\r\x1b[2K")
}

function renderInput(state: State, promptStr: string) {
  clearLine()
  process.stdout.write(promptStr + state.buffer)
  const promptLen = stripAnsi(promptStr).length
  const cursorPos = promptLen + state.cursor
  process.stdout.write(`\x1b[${cursorPos + 1}G`)
}

function stripAnsi(s: string): string {
  return s.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, "")
}

let prevPanelRows = 0

function clearPanelArea(rows: number) {
  if (rows <= 0) return
  cursorUp(rows)
  for (let i = 0; i < rows; i++) {
    clearLine()
    if (i < rows - 1) process.stdout.write("\n")
  }
  cursorDown(1)
}

function hideAutocomplete() {
  if (prevPanelRows === 0) return
  clearPanelArea(prevPanelRows)
  prevPanelRows = 0
}

function showAutocomplete(state: State) {
  const { items, selected } = state
  if (items.length === 0) { hideAutocomplete(); return }

  const termCols = process.stdout.columns || 80
  const termRows = process.stdout.rows || 24
  const maxVisible = Math.min(items.length, Math.max(2, Math.floor(termRows / 4)))
  const startIdx = Math.max(0, Math.min(selected - Math.floor(maxVisible / 2), items.length - maxVisible))
  const visibleItems = items.slice(startIdx, startIdx + maxVisible)
  const panelWidth = Math.min(termCols - 4, 64)

  const lines: string[] = []
  lines.push("  " + c.cyan("▓") + c.bold(" SMDIR") + c.dim(" (" + items.length + "  ↑↓ Enter Esc)"))

  for (let i = 0; i < visibleItems.length; i++) {
    const item = visibleItems[i]!
    const idx = startIdx + i
    const isSelected = idx === selected
    const icon = item.kind === "model" ? c.yellow("◇") : c.green("◆")
    const display = icon + " " + item.display
    const desc = item.description ? " " + c.dim(item.description) : ""
    const truncated = stripAnsi(display).length > panelWidth - 6 ? display.slice(0, panelWidth - 9) + "..." : display
    if (isSelected) {
      lines.push("  " + c.cyan("▸ ") + c.bold(truncated) + desc)
    } else {
      lines.push("   " + truncated + desc)
    }
  }

  lines.push("  " + c.dim("─".repeat(Math.min(panelWidth, termCols - 4))))

  const rowCount = lines.length

  // Clear old panel area if any, then draw new panel
  if (prevPanelRows > 0) clearPanelArea(prevPanelRows)

  cursorUp(rowCount)
  for (let i = 0; i < rowCount; i++) {
    clearLine()
    process.stdout.write(lines[i]!)
    if (i < rowCount - 1) process.stdout.write("\n")
  }
  // After loop: cursor is at L-1 (one line above input). Move down to input line.
  cursorDown(1)

  prevPanelRows = rowCount
}

export async function readInput(
  prompt: string,
  options?: {
    getAutocompleteItems?: (query: string) => AutocompleteItem[]
    onAutocompleteSelect?: (item: AutocompleteItem) => boolean | Promise<boolean>
  },
): Promise<string | null> {
  const stdin = process.stdin
  const stdout = process.stdout
  if (!stdin.isTTY) return null

  const wasRaw = stdin.isRaw
  stdin.setRawMode?.(true)
  stdin.resume()

  const state: State = {
    buffer: "",
    cursor: 0,
    mode: "normal",
    selected: 0,
    items: [],
    query: "",
  }

  // Enable bracketed paste mode so pasted text is bracketed with \x1b[200~...\x1b[201~
  stdout.write("\x1b[?2004h")
  stdout.write(prompt)

  return new Promise((resolve) => {
    let pasteBuffer = ""

    function cleanup() {
      stdout.write("\x1b[?2004l")
      stdin.removeListener("data", onData)
      stdin.setRawMode?.(wasRaw)
      stdin.pause()
    }

    let isPasting = false

    function insertText(text: string) {
      state.buffer = state.buffer.slice(0, state.cursor) + text + state.buffer.slice(state.cursor)
      state.cursor += text.length
    }

    async function onData(data: Buffer) {
      const byte = data[0]

      // Detect bracketed paste start: \x1b[200~
      if (byte === 0x1b && data[1] === 0x5b && data.length >= 6 &&
          data[2] === 0x32 && data[3] === 0x30 && data[4] === 0x30 && data[5] === 0x7e) {
        isPasting = true
        pasteBuffer = ""
        return
      }

      // Detect bracketed paste end: \x1b[201~
      if (byte === 0x1b && data[1] === 0x5b && data.length >= 6 &&
          data[2] === 0x32 && data[3] === 0x30 && data[4] === 0x31 && data[5] === 0x7e) {
        isPasting = false
        if (pasteBuffer) {
          if (state.mode === "autocomplete") hideAutocomplete()
          insertText(pasteBuffer)
          state.mode = "normal"
          state.selected = 0
          state.items = []
          renderInput(state, prompt)
        }
        return
      }

      // If we're inside a paste, accumulate text as UTF-8
      if (isPasting) {
        pasteBuffer += data.toString("utf8")
        return
      }

      // Ctrl+C
      if (byte === 0x03) {
        if (state.mode === "autocomplete") hideAutocomplete()
        stdout.write("^C\n")
        prevPanelRows = 0
        cleanup()
        resolve(null)
        return
      }

      // Escape — close autocomplete
      if (byte === 0x1b && data.length === 1) {
        if (state.mode === "autocomplete") {
          hideAutocomplete()
          state.mode = "normal"
          state.selected = 0
          state.items = []
          renderInput(state, prompt)
        }
        return
      }

      // Arrow keys
      if (byte === 0x1b && data[1] === 0x5b) {
        const arrow = data[2]
        if (state.mode === "autocomplete" && state.items.length > 0 && (arrow === 0x41 || arrow === 0x42)) {
          state.selected = arrow === 0x41
            ? (state.selected <= 0 ? state.items.length - 1 : state.selected - 1)
            : (state.selected >= state.items.length - 1 ? 0 : state.selected + 1)
          showAutocomplete(state)
          renderInput(state, prompt)
        } else {
          if (arrow === 0x43) state.cursor = Math.min(state.buffer.length, state.cursor + 1)
          else if (arrow === 0x44) state.cursor = Math.max(0, state.cursor - 1)
          renderInput(state, prompt)
        }
        return
      }

      // Enter
      if (byte === 0x0d || byte === 0x0a) {
        if (state.mode === "autocomplete" && state.items.length > 0) {
          const sel = state.items[state.selected]
          if (sel && options?.onAutocompleteSelect) {
            hideAutocomplete()
            prevPanelRows = 0
            state.mode = "normal"
            state.selected = 0
            state.items = []
            const handled = await Promise.resolve(options.onAutocompleteSelect(sel))
            if (handled) {
              cleanup()
              resolve("")
              return
            }
            renderInput(state, prompt)
            return
          }
          if (sel) {
            hideAutocomplete()
            prevPanelRows = 0
            state.buffer = sel.insert
            state.cursor = state.buffer.length
            state.mode = "normal"
            state.items = []
          }
          renderInput(state, prompt)
          return
        }

        if (state.mode === "autocomplete") {
          hideAutocomplete()
          prevPanelRows = 0
        }

        stdout.write("\n")
        prevPanelRows = 0
        cleanup()
        resolve(state.buffer)
        return
      }

      // Backspace
      if (byte === 0x7f || byte === 0x08) {
        if (state.cursor > 0) {
          state.buffer = state.buffer.slice(0, state.cursor - 1) + state.buffer.slice(state.cursor)
          state.cursor--
        }
        checkAutocomplete(state, options)
        renderInput(state, prompt)
        return
      }

      // Tab
      if (byte === 0x09) {
        if (state.mode === "autocomplete" && state.items.length > 0) {
          const sel = state.items[state.selected]
          if (sel) {
            hideAutocomplete()
            prevPanelRows = 0
            state.buffer = sel.insert
            state.cursor = state.buffer.length
            state.mode = "normal"
            state.items = []
          }
          renderInput(state, prompt)
          return
        }
        return
      }

      // Printable character
      if (byte >= 0x20 && byte <= 0x7e) {
        const char = String.fromCharCode(byte)
        state.buffer = state.buffer.slice(0, state.cursor) + char + state.buffer.slice(state.cursor)
        state.cursor++
        checkAutocomplete(state, options)
        renderInput(state, prompt)
        return
      }
    }

    stdin.on("data", onData)
  })
}

function checkAutocomplete(
  state: State,
  options?: {
    getAutocompleteItems?: (query: string) => AutocompleteItem[]
    onAutocompleteSelect?: (item: AutocompleteItem) => boolean | Promise<boolean>
  },
) {
  const wasAuto = state.mode === "autocomplete"

  if (!state.buffer.startsWith("/") || state.buffer.includes(" ")) {
    if (wasAuto) {
      hideAutocomplete()
      state.mode = "normal"
      state.selected = 0
      state.items = []
    }
    return
  }

  const query = state.buffer.toLowerCase()
  const items = options?.getAutocompleteItems?.(query) ?? []
  if (items.length > 0) {
    state.mode = "autocomplete"
    state.items = items
    state.selected = 0
    state.query = query
    showAutocomplete(state)
  } else if (wasAuto) {
    hideAutocomplete()
    state.mode = "normal"
    state.items = []
  }
}
