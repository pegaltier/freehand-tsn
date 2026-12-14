import type { Key } from "./keys.ts"
import { Styles, sgr, type Line, type Theme } from "./style.ts"
import { charWidth } from "./width.ts"

export interface Rect {
  x: number
  y: number
  columns: number
  rows: number
}

export interface Cell {
  ch: string
  style: number
}

/** The grid of cells one frame is drawn into. A wide character owns its cell and an empty one after it. */
export class Screen {
  columns: number
  rows: number
  cells: Cell[]

  constructor(columns: number, rows: number) {
    this.columns = Math.max(1, columns)
    this.rows = Math.max(1, rows)
    this.cells = []
    this.clear()
  }

  clear(): void {
    this.cells = []
    for (let i = 0; i < this.columns * this.rows; i++) this.cells.push({ ch: " ", style: 0 })
  }

  put(x: number, y: number, ch: string, style: number): void {
    if (x < 0 || y < 0 || x >= this.columns || y >= this.rows) return
    this.cells[y * this.columns + x] = { ch, style }
  }

  at(x: number, y: number): Cell {
    return this.cells[y * this.columns + x] ?? { ch: " ", style: 0 }
  }

  /** Writes the text from (x, y), clipped to maxX; returns the columns used. */
  write(x: number, y: number, s: string, style: number, maxX: number = this.columns): number {
    let col = x
    for (const ch of s) {
      const w = charWidth(ch.codePointAt(0)!)
      if (w === 0) continue
      if (col + w > maxX) break
      this.put(col, y, ch, style)
      if (w === 2) this.put(col + 1, y, "", style)
      col += w
    }
    return col - x
  }

  rowText(y: number): string {
    let out = ""
    for (let x = 0; x < this.columns; x++) out += this.at(x, y).ch
    return out
  }
}

export interface Frame {
  readonly rect: Rect
  readonly theme: Theme
  readonly styles: Styles
  /** Milliseconds since the app started. */
  time: number
  /** Where the terminal cursor goes after this frame; null hides it. */
  cursor: { x: number; y: number } | null
  redraw(): void
  /** Puts text on the system clipboard (OSC 52). */
  copy(text: string): void
  /** @internal */
  screen: Screen
  /** @internal The key handler of the widget that has focus in this frame. */
  focusKeys: ((key: Key) => boolean) | null
  /** @internal Widget state, kept only while the widget keeps being drawn. */
  widgets: Map<string, unknown>
  /** @internal Widget ids drawn in this frame. */
  used: Set<string>
}

/** Draws text at (x, y) in a style from frame.styles; returns the columns used. */
export function text(frame: Frame, x: number, y: number, s: string, style: number = 0): number {
  return frame.screen.write(x, y, s, style)
}

/** Draws lines[offset…] into the rect, clipping each to its width. */
export function drawLines(frame: Frame, rect: Rect, lines: Line[], offset: number): void {
  for (let i = 0; i < rect.rows; i++) {
    const line = lines[offset + i]
    if (!line) break
    let x = rect.x
    for (const span of line) x += frame.screen.write(x, rect.y + i, span.text, span.style, rect.x + rect.columns)
  }
}

/** Divides a rect along "rows" or "columns". A size of -1 takes what the fixed sizes leave. */
export function split(rect: Rect, axis: "rows" | "columns", sizes: number[]): Rect[] {
  const total = axis === "rows" ? rect.rows : rect.columns
  const fixed = sizes.reduce((n, s) => n + (s >= 0 ? s : 0), 0)
  const flexCount = sizes.filter((s) => s < 0).length
  const flex = Math.max(0, total - fixed)
  const out: Rect[] = []
  let at = 0
  let flexLeft = flex
  let seenFlex = 0
  for (const s of sizes) {
    let size = s
    if (s < 0) {
      seenFlex++
      size = seenFlex === flexCount ? flexLeft : Math.floor(flex / flexCount)
      flexLeft -= size
    }
    size = Math.max(0, Math.min(size, total - at))
    out.push(axis === "rows" ? { x: rect.x, y: rect.y + at, columns: rect.columns, rows: size } : { x: rect.x + at, y: rect.y, columns: size, rows: rect.rows })
    at += size
  }
  return out
}

/** Everything needed to turn the difference between two screens into terminal output. */
export function paint(prev: Screen | null, next: Screen, styles: Styles, truecolor: boolean): string {
  let out = ""
  const full = !prev || prev.columns !== next.columns || prev.rows !== next.rows
  if (full) out += "\x1b[0m\x1b[2J"
  for (let y = 0; y < next.rows; y++) {
    let from = -1
    let to = -1
    for (let x = 0; x < next.columns; x++) {
      const a = next.at(x, y)
      const b = full ? null : prev!.at(x, y)
      if (!b || a.ch !== b.ch || a.style !== b.style) {
        if (from < 0) from = x
        to = x
      }
    }
    if (from < 0) continue
    // A wide character is repainted from its first half.
    if (from > 0 && next.at(from, y).ch === "") from--
    out += `\x1b[${y + 1};${from + 1}H`
    let current = -1
    for (let x = from; x <= to; x++) {
      const c = next.at(x, y)
      if (c.ch === "") continue
      if (c.style !== current) {
        out += sgr(styles.get(c.style), truecolor)
        current = c.style
      }
      out += c.ch
    }
    out += "\x1b[0m"
  }
  return out
}
