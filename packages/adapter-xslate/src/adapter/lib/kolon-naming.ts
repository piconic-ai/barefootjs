/**
 * Kolon identifier / hash-key conventions for the Text::Xslate adapter.
 *
 * Pure helpers extracted from `xslate-adapter.ts` (domain-module refactor,
 * issue #2018 track D): none read adapter instance state, so they live at
 * module scope as the single source of truth for Kolon-literal escaping and
 * hashref-key quoting.
 */

/**
 * Escape a string for a Kolon/Perl single-quoted literal: backslash first
 * (so it doesn't double-escape the quote we add next), then the quote. Used
 * by every `'…'` hashref key/value emitter.
 */
export function escapeKolonSingleQuoted(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
}

let keepingStrings = false

/**
 * Run `lower` with every integer-like string literal it spells (`'3'`) passed
 * through `$bf.string`: Kolon compiles such a literal to an integer, so a
 * helper that tells a number from a string would take it for a number.
 */
export function keepingKolonStrings<T>(lower: () => T): T {
  const outer = keepingStrings
  keepingStrings = true
  try {
    return lower()
  } finally {
    keepingStrings = outer
  }
}

/**
 * Spell a string value as a Kolon string literal. A single-quoted literal
 * can hold a line break only raw, and a raw line break ends a `:` line, so
 * a value holding `\n` or `\r` is written double-quoted instead. Kolon's
 * double-quoted literal knows only the `\n`, `\r` and `\t` escapes and
 * reads any other `\X` as `X`, and it does not interpolate. Any other
 * value stays single-quoted, as before.
 */
export function kolonStringLiteral(s: string): string {
  if (!/[\n\r]/.test(s)) {
    const literal = `'${escapeKolonSingleQuoted(s)}'`
    return keepingStrings && /^(?:0|-?[1-9][0-9]*)$/.test(s) ? `$bf.string(${literal})` : literal
  }
  const body = s.replace(/[\\"\n\r\t]/g, ch =>
    ch === '\n' ? '\\n' : ch === '\r' ? '\\r' : ch === '\t' ? '\\t' : `\\${ch}`,
  )
  return `"${body}"`
}

/**
 * Spell a string in value position. Kolon compiles the literal `'0'` to the
 * integer 0, which the runtime's JS truthiness test reads as false, so it is
 * passed through `$bf.string`. Hash keys keep {@link kolonStringLiteral}.
 */
export function kolonStringValue(s: string): string {
  return s === '0' ? `$bf.string('0')` : kolonStringLiteral(s)
}

/**
 * Quote a hashref KEY for Kolon when it isn't a bare-identifier-safe name.
 * Kolon parses `data-slot` as `data - slot` (subtraction) and faults on the
 * undefined `data` symbol, so a hyphenated key (`data-slot`, `aria-label`)
 * must be single-quoted: `'data-slot'`. Bare identifiers pass through unquoted.
 */
export function kolonHashKey(name: string): string {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) ? name : kolonStringLiteral(name)
}
