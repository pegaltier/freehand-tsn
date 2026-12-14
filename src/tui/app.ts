import { key, KeyParser, type Key } from "./keys.ts"
import { paint, Screen, type Frame } from "./screen.ts"
import { defaultTheme, Styles, type StyleSpec, type Theme } from "./style.ts"

export interface AppOptions {
  /** Draws the whole UI into the frame. Called again for every redraw. */
  view: (frame: Frame) => void
  /** Sees every key first; return true when it was handled. Otherwise the focused widget gets it. */
  keys: (key: Key, frame: Frame) => boolean
  theme?: Theme
  /** Report mouse wheel and clicks as "mouse" keys. */
  mouse?: boolean
  input?: NodeJS.ReadStream
  output?: NodeJS.WriteStream
}

export interface App {
  redraw(): void
  /** Leaves the terminal as it was found and resolves done() with the code. */
  stop(code?: number): void
  done(): Promise<number>
}

/** The part of an app that does not touch a terminal: frames, widget state and key routing. */
class Engine {
  readonly styles = new Styles()
  readonly widgets = new Map<string, unknown>()
  frame: Frame
  prev: Screen | null = null
  columns: number
  rows: number
  private readonly opts: AppOptions
  private readonly theme: Theme
  private readonly clock: () => number
  private readonly onRedraw: () => void
  private readonly onCopy: (text: string) => void

  constructor(opts: AppOptions, columns: number, rows: number, clock: () => number, onRedraw: () => void, onCopy: (text: string) => void) {
    this.opts = opts
    this.theme = opts.theme ?? defaultTheme
    this.columns = columns
    this.rows = rows
    this.clock = clock
    this.onRedraw = onRedraw
    this.onCopy = onCopy
    this.frame = this.makeFrame(new Screen(columns, rows))
  }

  private makeFrame(screen: Screen): Frame {
    return {
      rect: { x: 0, y: 0, columns: screen.columns, rows: screen.rows },
      theme: this.theme,
      styles: this.styles,
      time: this.clock(),
      cursor: null,
      redraw: () => this.onRedraw(),
      copy: (text) => this.onCopy(text),
      screen,
      focusKeys: null,
      widgets: this.widgets,
      used: new Set<string>(),
    }
  }

  render(): Screen {
    const screen = new Screen(this.columns, this.rows)
    const frame = this.makeFrame(screen)
    this.frame = frame
    this.opts.view(frame)
    // Widgets that were not drawn this time start fresh when they come back.
    for (const id of [...this.widgets.keys()]) if (!frame.used.has(id)) this.widgets.delete(id)
    return screen
  }

  press(k: Key): void {
    if (!this.opts.keys(k, this.frame) && this.frame.focusKeys) this.frame.focusKeys(k)
    this.onRedraw()
  }
}

function truecolorSupported(): boolean {
  const v = process.env.COLORTERM ?? ""
  return v.includes("truecolor") || v.includes("24bit")
}

const ENTER = "\x1b[?1049h\x1b[?25l\x1b[?2004h"
const LEAVE = "\x1b[?2004l\x1b[?25h\x1b[0m\x1b[?1049l"
const MOUSE_ON = "\x1b[?1000h\x1b[?1006h"
const MOUSE_OFF = "\x1b[?1006l\x1b[?1000l"

/** Takes over the terminal (alternate screen, raw input) and draws the view until stop() is called. */
export function runApp(opts: AppOptions): App {
  const input = opts.input ?? process.stdin
  const output = opts.output ?? process.stdout
  const truecolor = truecolorSupported()
  const started = Date.now()
  const parser = new KeyParser()
  let finished = false
  let scheduled = false
  let finish: (code: number) => void = () => {}
  let fail: (e: unknown) => void = () => {}
  const result = new Promise<number>((resolve, reject) => {
    finish = resolve
    fail = reject
  })

  const engine = new Engine(
    opts,
    output.columns || 80,
    output.rows || 24,
    () => Date.now() - started,
    () => redraw(),
    (text) => output.write(`\x1b]52;c;${Buffer.from(text, "utf8").toString("base64")}\x07`),
  )

  function draw(): void {
    scheduled = false
    if (finished) return
    try {
      const next = engine.render()
      const cursor = engine.frame.cursor
      const tail = cursor ? `\x1b[${cursor.y + 1};${cursor.x + 1}H\x1b[?25h` : "\x1b[?25l"
      output.write("\x1b[?25l" + paint(engine.prev, next, engine.styles, truecolor) + tail)
      engine.prev = next
    } catch (e) {
      stop(1, e)
    }
  }

  function redraw(): void {
    if (finished || scheduled) return
    scheduled = true
    setImmediate(draw)
  }

  const onData = (chunk: string | Buffer) => {
    if (finished) return
    try {
      for (const k of parser.feed(typeof chunk === "string" ? chunk : chunk.toString("utf8"))) engine.press(k)
    } catch (e) {
      stop(1, e)
    }
  }

  const onResize = () => {
    engine.columns = output.columns || 80
    engine.rows = output.rows || 24
    engine.prev = null
    redraw()
  }

  function stop(code: number = 0, error?: unknown): void {
    if (finished) return
    finished = true
    input.off("data", onData)
    output.off("resize", onResize)
    if (input.isTTY) input.setRawMode(false)
    input.pause()
    output.write((opts.mouse ? MOUSE_OFF : "") + LEAVE)
    if (error !== undefined) fail(error)
    else finish(code)
  }

  if (input.isTTY) input.setRawMode(true)
  input.setEncoding("utf8")
  input.on("data", onData)
  input.resume()
  output.on("resize", onResize)
  output.write(ENTER + (opts.mouse ? MOUSE_ON : ""))
  draw()

  return { redraw, stop: (code?: number) => stop(code ?? 0), done: () => result }
}

// ---------------------------------------------------------------------------------------------
// Test app: the same engine on a virtual screen, with a clock the test moves by hand.

export interface TestCell {
  ch: string
  fg: StyleSpec["fg"]
  bg: StyleSpec["bg"]
  bold: boolean
  dim: boolean
  italic: boolean
  underline: boolean
  inverse: boolean
}

export interface TestApp {
  readonly frame: Frame
  /** Types the text one character at a time. */
  type(text: string): void
  /** Presses a key: "enter", "up", "ctrl+r", "alt+enter", or a single character. */
  press(name: string): void
  /** Draws until nothing asks for another frame. */
  settle(): void
  /** Moves the clock the frame reports. */
  advance(ms: number): void
  /** Position of the first match of the text on screen, or null. */
  find(text: string): { x: number; y: number } | null
  screen(): string[]
  cell(x: number, y: number): TestCell
}

export function createTestApp(opts: AppOptions & { columns: number; rows: number }): TestApp {
  let now = 0
  let dirty = true
  let screen: Screen
  const engine = new Engine(opts, opts.columns, opts.rows, () => now, () => { dirty = true }, () => {})

  const settle = () => {
    for (let i = 0; i < 5 && dirty; i++) {
      dirty = false
      screen = engine.render()
    }
  }
  settle()

  const rowText = (y: number) => screen.rowText(y).replace(/ +$/, "")

  return {
    get frame() {
      return engine.frame
    },
    type(text) {
      for (const ch of text) {
        engine.press(key("char", ch))
        settle()
      }
    },
    press(name) {
      const parts = name.split("+")
      const last = parts.pop() ?? ""
      const mods = { ctrl: parts.includes("ctrl"), alt: parts.includes("alt"), shift: parts.includes("shift") }
      engine.press(last.length === 1 ? key("char", last, mods) : key(last, "", mods))
      settle()
    },
    settle,
    advance(ms) {
      now += ms
    },
    find(text) {
      for (let y = 0; y < engine.rows; y++) {
        const line = rowText(y)
        const at = line.indexOf(text)
        if (at < 0) continue
        let x = 0
        let i = 0
        for (const ch of line) {
          if (i >= at) break
          x += screen.at(x, y).ch === "" ? 2 : 1
          i += ch.length
        }
        return { x, y }
      }
      return null
    },
    screen() {
      const out: string[] = []
      for (let y = 0; y < engine.rows; y++) out.push(rowText(y))
      return out
    },
    cell(x, y) {
      const c = screen.at(x, y)
      const s = engine.styles.get(c.style)
      return { ch: c.ch, fg: s.fg, bg: s.bg, bold: !!s.bold, dim: !!s.dim, italic: !!s.italic, underline: !!s.underline, inverse: !!s.inverse }
    },
  }
}
