import type { Key } from "./keys.ts"
import { text, type Frame, type Rect } from "./screen.ts"
import { charWidth, truncate, widthOf } from "./width.ts"

// ---------------------------------------------------------------------------------------------
// Text editing (shared by Input and Textarea)

interface EditorState {
  value: string
  cursor: number
  top: number
}

interface EditorOptions {
  id: string
  value: string
  placeholder?: string
  multiline: boolean
  onValueChange: (value: string) => void
  onSubmit: (value: string) => void
}

export interface TextareaApi {
  setValue(value: string): void
}

interface VisualRow {
  start: number
  end: number
  last: boolean
}

function stateOf(frame: Frame, id: string, value: string): EditorState {
  frame.used.add(id)
  let st = frame.widgets.get(id) as EditorState | undefined
  if (!st) {
    st = { value, cursor: value.length, top: 0 }
    frame.widgets.set(id, st)
  }
  // The owner changed the value from outside: take it and put the cursor at its end.
  if (st.value !== value) {
    st.value = value
    st.cursor = value.length
  }
  return st
}

/** Breaks the value into rows of at most `limit` columns, leaving room for the cursor at the end of a row. */
function visualRows(value: string, limit: number): VisualRow[] {
  const rows: VisualRow[] = []
  let offset = 0
  for (const line of value.split("\n")) {
    let start = offset
    let used = 0
    let i = offset
    for (const ch of line) {
      const w = charWidth(ch.codePointAt(0)!)
      if (used + w > limit && i > start) {
        rows.push({ start, end: i, last: false })
        start = i
        used = 0
      }
      used += w
      i += ch.length
    }
    rows.push({ start, end: i, last: true })
    offset += line.length + 1
  }
  return rows
}

function cursorRow(rows: VisualRow[], cursor: number): number {
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r]!
    if (cursor >= row.start && (cursor < row.end || (cursor === row.end && row.last))) return r
  }
  return rows.length - 1
}

function prevIndex(value: string, i: number): number {
  if (i <= 0) return 0
  const c = value.charCodeAt(i - 1)
  return c >= 0xdc00 && c <= 0xdfff && i >= 2 ? i - 2 : i - 1
}

function nextIndex(value: string, i: number): number {
  if (i >= value.length) return value.length
  const c = value.charCodeAt(i)
  return c >= 0xd800 && c <= 0xdbff && i + 1 < value.length ? i + 2 : i + 1
}

const isWordChar = (ch: string) => /[A-Za-z0-9_]/.test(ch)

function wordLeft(value: string, from: number): number {
  let i = from
  while (i > 0 && !isWordChar(value[i - 1]!)) i--
  while (i > 0 && isWordChar(value[i - 1]!)) i--
  return i
}

function wordRight(value: string, from: number): number {
  let i = from
  while (i < value.length && !isWordChar(value[i]!)) i++
  while (i < value.length && isWordChar(value[i]!)) i++
  return i
}

function lineStart(value: string, i: number): number {
  return value.lastIndexOf("\n", i - 1) + 1
}

function lineEnd(value: string, i: number): number {
  const n = value.indexOf("\n", i)
  return n < 0 ? value.length : n
}

function editorKeys(st: EditorState, opts: EditorOptions, limit: () => number, k: Key): boolean {
  const set = (value: string, cursor: number) => {
    const changed = value !== st.value
    st.value = value
    st.cursor = Math.max(0, Math.min(cursor, value.length))
    if (changed) opts.onValueChange(value)
  }
  const insert = (s: string) => set(st.value.slice(0, st.cursor) + s + st.value.slice(st.cursor), st.cursor + s.length)
  const remove = (from: number, to: number) => set(st.value.slice(0, from) + st.value.slice(to), from)
  const v = st.value
  const c = st.cursor
  const ctrl = k.ctrl && !k.alt
  const alt = k.alt && !k.ctrl

  if (k.name === "paste") {
    const clean = k.text.replace(/\r\n?/g, "\n")
    insert(opts.multiline ? clean : clean.replace(/\n/g, " "))
    return true
  }
  if (k.name === "char") {
    if (!k.ctrl && !k.alt) {
      insert(k.text)
      return true
    }
    if (ctrl) {
      switch (k.text) {
        case "j":
          if (!opts.multiline) return false
          insert("\n")
          return true
        case "a":
          set(v, lineStart(v, c))
          return true
        case "e":
          set(v, lineEnd(v, c))
          return true
        case "b":
          set(v, prevIndex(v, c))
          return true
        case "f":
          set(v, nextIndex(v, c))
          return true
        case "d":
          if (c >= v.length) return false
          remove(c, nextIndex(v, c))
          return true
        case "k":
          remove(c, c < lineEnd(v, c) ? lineEnd(v, c) : nextIndex(v, c))
          return true
        case "u":
          remove(lineStart(v, c), c)
          return true
        case "w":
          remove(wordLeft(v, c), c)
          return true
        default:
          return false
      }
    }
    if (alt) {
      if (k.text === "b") return set(v, wordLeft(v, c)), true
      if (k.text === "f") return set(v, wordRight(v, c)), true
      if (k.text === "d") return remove(c, wordRight(v, c)), true
    }
    return false
  }
  switch (k.name) {
    case "enter":
      if (opts.multiline && (k.alt || k.shift)) {
        insert("\n")
        return true
      }
      opts.onSubmit(v)
      return true
    case "backspace":
      if (k.alt || k.ctrl) remove(wordLeft(v, c), c)
      else remove(prevIndex(v, c), c)
      return true
    case "delete":
      remove(c, k.alt || k.ctrl ? wordRight(v, c) : nextIndex(v, c))
      return true
    case "left":
      set(v, k.alt || k.ctrl ? wordLeft(v, c) : prevIndex(v, c))
      return true
    case "right":
      set(v, k.alt || k.ctrl ? wordRight(v, c) : nextIndex(v, c))
      return true
    case "home":
      set(v, lineStart(v, c))
      return true
    case "end":
      set(v, lineEnd(v, c))
      return true
    case "up":
    case "down": {
      if (!opts.multiline) return false
      const rows = visualRows(v, limit())
      const r = cursorRow(rows, c)
      const target = rows[r + (k.name === "up" ? -1 : 1)]
      if (!target) return false
      const here = rows[r]!
      const col = widthOf(v.slice(here.start, c))
      let i = target.start
      let used = 0
      while (i < target.end) {
        const w = charWidth(v.codePointAt(i)!)
        if (used + w > col) break
        used += w
        i = nextIndex(v, i)
      }
      set(v, i)
      return true
    }
    default:
      return false
  }
}

function drawEditor(frame: Frame, opts: EditorOptions, rect: Rect, autoFocus: boolean): EditorState {
  const st = stateOf(frame, opts.id, opts.value)
  const limit = () => Math.max(1, rect.columns - 1)
  const rows = opts.multiline ? visualRows(st.value, limit()) : [{ start: 0, end: st.value.length, last: true }]
  const cur = opts.multiline ? cursorRow(rows, st.cursor) : 0
  if (cur < st.top) st.top = cur
  if (cur >= st.top + rect.rows) st.top = cur - rect.rows + 1
  st.top = Math.max(0, Math.min(st.top, Math.max(0, rows.length - rect.rows)))

  // A single row scrolls sideways so the cursor stays in view.
  let skip = 0
  if (!opts.multiline) {
    let w = widthOf(st.value.slice(0, st.cursor))
    for (const ch of st.value) {
      if (w < rect.columns) break
      w -= charWidth(ch.codePointAt(0)!)
      skip += ch.length
    }
  }

  if (st.value === "" && opts.placeholder) {
    text(frame, rect.x, rect.y, truncate(opts.placeholder, rect.columns), frame.styles.style(frame.theme.muted))
  } else {
    for (let i = 0; i < rect.rows; i++) {
      const row = rows[st.top + i]
      if (!row) break
      text(frame, rect.x, rect.y + i, st.value.slice(Math.max(row.start, skip), row.end), 0)
    }
  }
  if (autoFocus) {
    const row = rows[cur]!
    const col = widthOf(st.value.slice(Math.max(row.start, skip), st.cursor))
    frame.cursor = { x: rect.x + Math.min(col, rect.columns - 1), y: rect.y + cur - st.top }
    frame.focusKeys = (k) => editorKeys(st, opts, limit, k)
  }
  return st
}

export interface FieldOptions {
  id: string
  value: string
  placeholder?: string
  autoFocus?: boolean
  onValueChange: (value: string) => void
  onSubmit: (value: string) => void
}

/** A multi-line message box. Enter submits; Alt-Enter and Ctrl-J add a line. */
export function textarea(frame: Frame, opts: FieldOptions, rect: Rect): TextareaApi {
  const full: EditorOptions = { ...opts, multiline: true }
  const st = drawEditor(frame, full, rect, opts.autoFocus ?? false)
  return {
    setValue(value: string) {
      st.value = value
      st.cursor = value.length
      st.top = 0
    },
  }
}

/** A single-line field. */
export function input(frame: Frame, opts: FieldOptions, rect: Rect): void {
  drawEditor(frame, { ...opts, multiline: false }, rect, opts.autoFocus ?? false)
}

// ---------------------------------------------------------------------------------------------
// List

export interface ListItem {
  value: string
  label: string
}

export interface ListOptions {
  id: string
  items: ListItem[]
  autoFocus?: boolean
  /** Called when the highlighted item changes, and for the first item when the list opens. */
  onHighlight?: (value: string) => void
  /** Called when the user picks an item with Enter. */
  onValueChange: (value: string) => void
}

interface ListState {
  highlight: number
  first: number
  reported: string | null
}

/** A list of items: Up/Down, PgUp/PgDn and Home/End move the highlight, Enter picks it. */
export function listbox(frame: Frame, opts: ListOptions, rect: Rect): void {
  frame.used.add(opts.id)
  let st = frame.widgets.get(opts.id) as ListState | undefined
  if (!st) {
    st = { highlight: 0, first: 0, reported: null }
    frame.widgets.set(opts.id, st)
  }
  const state = st
  const count = opts.items.length
  state.highlight = Math.max(0, Math.min(state.highlight, count - 1))
  if (state.highlight < state.first) state.first = state.highlight
  if (state.highlight >= state.first + rect.rows) state.first = state.highlight - rect.rows + 1

  const selected = frame.styles.style(frame.theme.selected)
  for (let i = 0; i < rect.rows; i++) {
    const item = opts.items[state.first + i]
    if (!item) break
    const on = state.first + i === state.highlight
    text(frame, rect.x, rect.y + i, truncate((on ? "› " : "  ") + item.label, rect.columns), on ? selected : 0)
  }
  const current = opts.items[state.highlight]
  if (current && state.reported !== current.value) {
    state.reported = current.value
    opts.onHighlight?.(current.value)
  }
  if (!opts.autoFocus) return
  frame.focusKeys = (k) => {
    const move = (to: number) => {
      state.highlight = Math.max(0, Math.min(count - 1, to))
      const item = opts.items[state.highlight]
      if (item) {
        state.reported = item.value
        opts.onHighlight?.(item.value)
      }
    }
    const page = Math.max(1, rect.rows - 1)
    if (k.name === "up" || (k.ctrl && k.name === "char" && k.text === "p")) move(state.highlight - 1)
    else if (k.name === "down" || (k.ctrl && k.name === "char" && k.text === "n")) move(state.highlight + 1)
    else if (k.name === "pageup") move(state.highlight - page)
    else if (k.name === "pagedown") move(state.highlight + page)
    else if (k.name === "home") move(0)
    else if (k.name === "end") move(count - 1)
    else if (k.name === "enter") {
      const item = opts.items[state.highlight]
      if (item) opts.onValueChange(item.value)
    } else return false
    return true
  }
}
