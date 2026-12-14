import { Styles, type Line, type Span, type Theme } from "./style.ts"
import { chunk, widthOf } from "./width.ts"

export interface Markdown {
  /** Renders markdown to styled lines no wider than `width`. */
  lines(source: string, width: number): Line[]
}

interface Atom {
  text: string
  style: number
  space: boolean
}

export function createMarkdown(styles: Styles, theme: Theme): Markdown {
  const plain = styles.style({})
  const bold = styles.style({ bold: true })
  const italic = styles.style({ italic: true })
  const boldItalic = styles.style({ bold: true, italic: true })
  const code = styles.style(theme.code)
  const link = styles.style(theme.link)
  const muted = styles.style(theme.muted)
  const heading = styles.style(theme.heading)

  /** Splits inline markup into atoms: words and single spaces, each with its style. */
  function inline(src: string, base: number): Atom[] {
    const atoms: Atom[] = []
    const push = (s: string, style: number) => {
      for (const token of s.split(/( +)/)) {
        if (token === "") continue
        if (token[0] === " ") atoms.push({ text: " ", style, space: true })
        else atoms.push({ text: token, style, space: false })
      }
    }
    let i = 0
    let buf = ""
    const flush = () => {
      if (buf) push(buf, base)
      buf = ""
    }
    while (i < src.length) {
      const c = src[i]!
      if (c === "\\" && i + 1 < src.length && /[\\`*_{}[\]()#+\-.!|>~]/.test(src[i + 1]!)) {
        buf += src[i + 1]
        i += 2
        continue
      }
      if (c === "`") {
        const end = src.indexOf("`", i + 1)
        if (end > i) {
          flush()
          atoms.push({ text: src.slice(i + 1, end), style: code, space: false })
          i = end + 1
          continue
        }
      }
      if (c === "*" || c === "_") {
        const triple = src.startsWith(c.repeat(3), i)
        const double = src.startsWith(c.repeat(2), i)
        const n = triple ? 3 : double ? 2 : 1
        const marker = c.repeat(n)
        const end = src.indexOf(marker, i + n)
        const before = i === 0 ? " " : src[i - 1]!
        const opens = c === "*" || !/[A-Za-z0-9]/.test(before)
        if (opens && end > i + n && src[i + n] !== " " && src[end - 1] !== " ") {
          flush()
          const style = n === 3 ? boldItalic : n === 2 ? (base === italic ? boldItalic : bold) : base === bold ? boldItalic : italic
          atoms.push(...inline(src.slice(i + n, end), style))
          i = end + n
          continue
        }
      }
      if (c === "[") {
        const m = /^\[([^\]]+)\]\(([^)\s]+)[^)]*\)/.exec(src.slice(i))
        if (m) {
          flush()
          atoms.push(...inline(m[1]!, link))
          if (m[1] !== m[2]) {
            atoms.push({ text: " ", style: plain, space: true })
            atoms.push({ text: `(${m[2]})`, style: muted, space: false })
          }
          i += m[0].length
          continue
        }
      }
      buf += c
      i++
    }
    flush()
    return atoms
  }

  /** Greedy word wrap of atoms; `first` and `rest` are the prefixes of the first and following rows. */
  function wrapAtoms(atoms: Atom[], width: number, first: Span[], rest: Span[]): Line[] {
    const out: Line[] = []
    const prefixWidth = (p: Span[]) => p.reduce((n, s) => n + widthOf(s.text), 0)
    let line: Line = [...first]
    let used = prefixWidth(first)
    let empty = true
    const newline = () => {
      out.push(line)
      line = [...rest]
      used = prefixWidth(rest)
      empty = true
    }
    const add = (text: string, style: number) => {
      const last = line[line.length - 1]
      if (last && last.style === style) last.text += text
      else line.push({ text, style })
      used += widthOf(text)
      empty = false
    }
    let gap = false
    for (const a of atoms) {
      if (a.space) {
        gap = !empty
        continue
      }
      const w = widthOf(a.text)
      const sep = gap && !empty ? 1 : 0
      gap = false
      if (used + sep + w > width && !empty) newline()
      else if (sep) add(" ", plain)
      if (used + w <= width) {
        add(a.text, a.style)
        continue
      }
      for (const part of chunk(a.text, Math.max(1, width - used))) {
        if (used + widthOf(part) > width && !empty) newline()
        add(part, a.style)
      }
    }
    if (!empty || out.length === 0) {
      out.push(line)
    }
    return out
  }

  function codeLines(rows: string[], width: number): Line[] {
    const out: Line[] = []
    for (const row of rows) {
      for (const part of chunk(row, Math.max(1, width - 2))) out.push([{ text: "  " + part, style: code }])
    }
    return out
  }

  return {
    lines(source: string, width: number): Line[] {
      const w = Math.max(10, width)
      const out: Line[] = []
      const rows = source.replace(/\r\n?/g, "\n").split("\n")
      let para: string[] = []
      const flushPara = () => {
        if (!para.length) return
        out.push(...wrapAtoms(inline(para.join(" "), plain), w, [], []))
        para = []
      }
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i]!
        const fence = /^\s*(```+|~~~+)/.exec(row)
        if (fence) {
          flushPara()
          const marker = fence[1]!
          const body: string[] = []
          i++
          while (i < rows.length && !rows[i]!.trimStart().startsWith(marker)) body.push(rows[i++]!)
          out.push(...codeLines(body, w))
          continue
        }
        if (row.trim() === "") {
          flushPara()
          if (out.length && out[out.length - 1]!.length) out.push([])
          continue
        }
        const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(row)
        if (h) {
          flushPara()
          out.push(...wrapAtoms(inline(h[2]!, heading), w, [], []))
          continue
        }
        if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(row)) {
          flushPara()
          out.push([{ text: "─".repeat(Math.min(w, 40)), style: muted }])
          continue
        }
        const quote = /^\s*>\s?(.*)$/.exec(row)
        if (quote) {
          flushPara()
          out.push(...wrapAtoms(inline(quote[1]!, muted), w, [{ text: "│ ", style: muted }], [{ text: "│ ", style: muted }]))
          continue
        }
        const item = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(row)
        if (item) {
          flushPara()
          const indent = " ".repeat(Math.min(item[1]!.length, 12))
          const marker = /\d/.test(item[2]!) ? item[2]! : "•"
          const pad = " ".repeat(widthOf(marker) + 1)
          out.push(...wrapAtoms(inline(item[3]!, plain), w, [{ text: `${indent}${marker} `, style: plain }], [{ text: indent + pad, style: plain }]))
          continue
        }
        if (/^\s*\|.*\|\s*$/.test(row)) {
          flushPara()
          if (/^[\s|:-]+$/.test(row)) continue
          const cells = row.trim().slice(1, -1).split("|").map((c) => c.trim())
          out.push(...wrapAtoms(inline(cells.join("  │  "), plain), w, [], []))
          continue
        }
        para.push(row.trim())
      }
      flushPara()
      while (out.length && out[out.length - 1]!.length === 0) out.pop()
      return out
    },
  }
}
