// A small terminal UI toolkit for freehand. It uses only plain functions, interfaces and
// closures, the static subset of TypeScript that tsn compiles ahead of time, and Node's
// process.stdin / process.stdout, so the same code runs on Node and as a native executable.
export { createTestApp, runApp, type App, type AppOptions, type TestApp, type TestCell } from "./app.ts"
export { key, KeyParser, type Key, type MouseEvent } from "./keys.ts"
export { createMarkdown, type Markdown } from "./markdown.ts"
export { drawLines, split, text, type Cell, type Frame, type Rect } from "./screen.ts"
export { defaultTheme, Styles, type Color, type Line, type Span, type StyleSpec, type Theme } from "./style.ts"
export { input, listbox, textarea, type FieldOptions, type ListItem, type ListOptions, type TextareaApi } from "./widgets.ts"
export { charWidth, truncate, widthOf, wrap } from "./width.ts"
