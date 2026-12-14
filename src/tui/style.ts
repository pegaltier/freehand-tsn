/** A color is a palette index (0-255) or "#rrggbb". */
export type Color = number | string

export interface StyleSpec {
  fg?: Color
  bg?: Color
  bold?: boolean
  dim?: boolean
  italic?: boolean
  underline?: boolean
  inverse?: boolean
}

export interface Theme {
  primary: StyleSpec
  success: StyleSpec
  destructive: StyleSpec
  muted: StyleSpec
  code: StyleSpec
  link: StyleSpec
  heading: StyleSpec
  selected: StyleSpec
  highlight: StyleSpec
}

/** Uses the terminal's own 16 colors, so it follows whatever palette the user has. */
export const defaultTheme: Theme = {
  primary: { fg: 6, bold: true },
  success: { fg: 2, bold: true },
  destructive: { fg: 1, bold: true },
  muted: { dim: true },
  code: { fg: 3 },
  link: { fg: 4, underline: true },
  heading: { bold: true },
  selected: { fg: 6, bold: true },
  highlight: { inverse: true },
}

/** Interns style specs as small integers; id 0 is always the plain style. */
export class Styles {
  private specs: StyleSpec[] = [{}]
  private ids = new Map<string, number>([["{}", 0]])

  style(spec: StyleSpec): number {
    const key = JSON.stringify([spec.fg ?? null, spec.bg ?? null, !!spec.bold, !!spec.dim, !!spec.italic, !!spec.underline, !!spec.inverse])
    const known = this.ids.get(key)
    if (known !== undefined) return known
    const id = this.specs.length
    this.specs.push(spec)
    this.ids.set(key, id)
    return id
  }

  get(id: number): StyleSpec {
    return this.specs[id] ?? {}
  }
}

export interface Span {
  text: string
  style: number
}

export type Line = Span[]

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "")
  const full = h.length === 3 ? h[0]! + h[0]! + h[1]! + h[1]! + h[2]! + h[2]! : h
  return [parseInt(full.slice(0, 2), 16) || 0, parseInt(full.slice(2, 4), 16) || 0, parseInt(full.slice(4, 6), 16) || 0]
}

function rgbTo256(r: number, g: number, b: number): number {
  if (r === g && g === b) {
    if (r < 8) return 16
    if (r > 248) return 231
    return 232 + Math.round(((r - 8) / 247) * 24)
  }
  const q = (v: number) => Math.round((v / 255) * 5)
  return 16 + 36 * q(r) + 6 * q(g) + q(b)
}

function colorCodes(color: Color, background: boolean, truecolor: boolean): string {
  const base = background ? 40 : 30
  if (typeof color === "number") {
    if (color < 8) return String(base + color)
    if (color < 16) return String(base + 60 + (color - 8))
    return `${background ? 48 : 38};5;${color}`
  }
  const [r, g, b] = hexToRgb(color)
  if (truecolor) return `${background ? 48 : 38};2;${r};${g};${b}`
  return `${background ? 48 : 38};5;${rgbTo256(r, g, b)}`
}

/** The SGR escape that switches from a reset state to this style. */
export function sgr(spec: StyleSpec, truecolor: boolean): string {
  const codes: string[] = ["0"]
  if (spec.bold) codes.push("1")
  if (spec.dim) codes.push("2")
  if (spec.italic) codes.push("3")
  if (spec.underline) codes.push("4")
  if (spec.inverse) codes.push("7")
  if (spec.fg !== undefined) codes.push(colorCodes(spec.fg, false, truecolor))
  if (spec.bg !== undefined) codes.push(colorCodes(spec.bg, true, truecolor))
  return `\x1b[${codes.join(";")}m`
}
