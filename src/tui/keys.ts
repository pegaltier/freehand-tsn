export interface MouseEvent {
  action: "press" | "release" | "move" | "scroll-up" | "scroll-down"
  x: number
  y: number
}

export interface Key {
  /** "char", "enter", "escape", "backspace", "delete", "tab", "up", "down", "left", "right", "home", "end", "pageup", "pagedown", "paste" or "mouse". */
  name: string
  /** The typed character, or the pasted text. Empty for other keys. */
  text: string
  ctrl: boolean
  alt: boolean
  shift: boolean
  mouse?: MouseEvent
}

export function key(name: string, text: string = "", mods: { ctrl?: boolean; alt?: boolean; shift?: boolean } = {}): Key {
  return { name, text, ctrl: !!mods.ctrl, alt: !!mods.alt, shift: !!mods.shift }
}

const PASTE_START = "\x1b[200~"
const PASTE_END = "\x1b[201~"

const CSI_LETTERS: Record<string, string> = { A: "up", B: "down", C: "right", D: "left", H: "home", F: "end", Z: "tab" }
const CSI_TILDE: Record<string, string> = { "1": "home", "2": "insert", "3": "delete", "4": "end", "5": "pageup", "6": "pagedown", "7": "home", "8": "end" }

function modsOf(param: number): { ctrl: boolean; alt: boolean; shift: boolean } {
  const m = Math.max(0, param - 1)
  return { shift: (m & 1) !== 0, alt: (m & 2) !== 0, ctrl: (m & 4) !== 0 }
}

/** Turns terminal input into keys. Sequences and pastes split across reads are completed by the next read. */
export class KeyParser {
  private pending = ""
  private pasting: string | null = null

  feed(data: string): Key[] {
    const out: Key[] = []
    let s = this.pending + data
    this.pending = ""
    let i = 0
    while (i < s.length) {
      if (this.pasting !== null) {
        const end = s.indexOf(PASTE_END, i)
        if (end < 0) {
          this.pasting += s.slice(i)
          return out
        }
        out.push(key("paste", this.pasting + s.slice(i, end)))
        this.pasting = null
        i = end + PASTE_END.length
        continue
      }
      const c = s[i]!
      if (c === "\x1b") {
        const rest = s.slice(i)
        if (rest.startsWith(PASTE_START)) {
          this.pasting = ""
          i += PASTE_START.length
          continue
        }
        if (rest.length === 1) {
          out.push(key("escape"))
          i++
          continue
        }
        if (rest[1] === "[") {
          const m = /^\x1b\[([<0-9;?]*)([ -/]*)([@-~])/.exec(rest)
          if (!m) {
            // Incomplete: wait for the rest, unless it can never complete.
            if (rest.length < 24) {
              this.pending = rest
              return out
            }
            i += 2
            continue
          }
          this.csi(m[1]!, m[3]!, out)
          i += m[0].length
          continue
        }
        if (rest[1] === "O" && rest.length >= 3) {
          const name = CSI_LETTERS[rest[2]!]
          if (name) out.push(key(name))
          i += 3
          continue
        }
        if (rest[1] === "O") {
          this.pending = rest
          return out
        }
        // ESC followed by a key is Alt + that key.
        const inner = this.one(rest.slice(1))
        if (inner) {
          out.push({ ...inner.key, alt: true })
          i += 1 + inner.length
        } else i++
        continue
      }
      const one = this.one(s.slice(i))
      if (one) {
        out.push(one.key)
        i += one.length
      } else i++
    }
    return out
  }

  private one(s: string): { key: Key; length: number } | null {
    const cp = s.codePointAt(0)
    if (cp === undefined) return null
    const ch = String.fromCodePoint(cp)
    const length = ch.length
    if (ch === "\r") return { key: key("enter"), length }
    if (ch === "\n") return { key: key("char", "j", { ctrl: true }), length }
    if (ch === "\t") return { key: key("tab"), length }
    if (ch === "\x7f" || ch === "\x08") return { key: key("backspace"), length }
    if (ch === "\x1b") return { key: key("escape"), length }
    if (cp < 32) return { key: key("char", String.fromCharCode(cp + 96), { ctrl: true }), length }
    return { key: key("char", ch), length }
  }

  private csi(params: string, final: string, out: Key[]): void {
    if (params.startsWith("<") && (final === "M" || final === "m")) {
      const [b, x, y] = params.slice(1).split(";").map((n) => Number(n))
      if (b === undefined || x === undefined || y === undefined) return
      let action: "press" | "release" | "move" | "scroll-up" | "scroll-down" = final === "m" ? "release" : "press"
      if ((b & 64) !== 0) action = (b & 1) === 0 ? "scroll-up" : "scroll-down"
      else if ((b & 32) !== 0) action = "move"
      out.push({ name: "mouse", text: "", ctrl: false, alt: false, shift: false, mouse: { action, x: x - 1, y: y - 1 } })
      return
    }
    const parts = params.split(";")
    const mods = modsOf(Number(parts[1] ?? 1))
    if (final === "~") {
      const name = CSI_TILDE[parts[0] ?? ""]
      if (name && name !== "insert") out.push(key(name, "", mods))
      return
    }
    if (final === "u") {
      // Kitty-style key reports: codepoint;modifiers
      const cp = Number(parts[0])
      if (cp === 13) out.push(key("enter", "", mods))
      else if (cp === 27) out.push(key("escape", "", mods))
      else if (cp === 127) out.push(key("backspace", "", mods))
      else if (cp === 9) out.push(key("tab", "", mods))
      else if (cp >= 32) out.push(key("char", String.fromCodePoint(cp), mods))
      return
    }
    const name = CSI_LETTERS[final]
    if (name) out.push(key(name, "", name === "tab" ? { ...mods, shift: true } : mods))
  }
}
