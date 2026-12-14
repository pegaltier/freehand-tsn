/** Display width of one code point: 0 for combining and control marks, 2 for wide (CJK, emoji), else 1. */
export function charWidth(cp: number): number {
  if (cp < 32 || (cp >= 0x7f && cp < 0xa0)) return 0
  if (cp < 0x300) return 1
  if ((cp >= 0x300 && cp <= 0x36f) || (cp >= 0x1ab0 && cp <= 0x1aff) || (cp >= 0x20d0 && cp <= 0x20ff)) return 0
  if ((cp >= 0x200b && cp <= 0x200f) || (cp >= 0xfe00 && cp <= 0xfe0f) || cp === 0xfeff) return 0
  if (
    (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0xa4cf && cp !== 0x303f) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe30 && cp <= 0xfe6f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1f64f) ||
    (cp >= 0x1f900 && cp <= 0x1f9ff) ||
    (cp >= 0x20000 && cp <= 0x3fffd)
  ) {
    return 2
  }
  return 1
}

export function widthOf(s: string): number {
  let n = 0
  for (const ch of s) n += charWidth(ch.codePointAt(0)!)
  return n
}

/** Cuts the string to the given display width, ending in "…" when something was dropped. */
export function truncate(s: string, width: number): string {
  if (width <= 0) return ""
  if (widthOf(s) <= width) return s
  let out = ""
  let used = 0
  for (const ch of s) {
    const w = charWidth(ch.codePointAt(0)!)
    if (used + w > width - 1) break
    out += ch
    used += w
  }
  return out + "…"
}

/** Splits a string into chunks of at most `width` columns each. */
export function chunk(s: string, width: number): string[] {
  const limit = Math.max(1, width)
  const out: string[] = []
  let cur = ""
  let used = 0
  for (const ch of s) {
    const w = charWidth(ch.codePointAt(0)!)
    if (used + w > limit && cur) {
      out.push(cur)
      cur = ""
      used = 0
    }
    cur += ch
    used += w
  }
  out.push(cur)
  return out
}

/** Wraps one line of text at word boundaries to the width; leading indentation stays on the first row. */
export function wrap(line: string, width: number): string[] {
  const limit = Math.max(1, width)
  if (widthOf(line) <= limit) return [line]
  const out: string[] = []
  let cur = ""
  let used = 0
  for (const token of line.split(/( +)/)) {
    if (token === "") continue
    const w = widthOf(token)
    const isSpace = token[0] === " "
    if (used + w <= limit) {
      cur += token
      used += w
      continue
    }
    if (isSpace) {
      out.push(cur)
      cur = ""
      used = 0
      continue
    }
    if (cur.trim() !== "") out.push(cur.replace(/ +$/, ""))
    cur = ""
    used = 0
    if (w <= limit) {
      cur = token
      used = w
      continue
    }
    const parts = chunk(token, limit)
    for (let i = 0; i < parts.length - 1; i++) out.push(cur + parts[i]!)
    cur = parts[parts.length - 1]!
    used = widthOf(cur)
  }
  if (cur !== "" || out.length === 0) out.push(cur)
  return out
}
