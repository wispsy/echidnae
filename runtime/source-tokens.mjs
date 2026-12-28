// Independent, bounded Python source scanning; no host parser or evaluation.
import {isIdentifierStart, isIdentifierContinue, isPythonIdentifier} from "./source-identifiers.mjs";
export const SOURCE_LIMITS = Object.freeze({bytes: 262144, tokens: 32768, depth: 64,
  indents: 64, work: 4194304, digits: 4096, text: 65536, identifier: 64});
const startsIdentifier = value => value.length > 0 && isIdentifierStart(value.codePointAt(0));
const continuesIdentifier = value => value.length > 0 && isIdentifierContinue(value.codePointAt(0));
export const isIdentifier = isPythonIdentifier;
const KEYWORDS = new Set(("False None True and as assert async await break class continue def del elif else " +
  "except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield").split(" "));
const OPERATORS = ["**=", "//=", "<<=", ">>=", "...", "==", "!=", "<=", ">=", ":=", "->", "**", "//", "<<", ">>",
  "+=", "-=", "*=", "/=", "%=", "@=", "&=", "|=", "^=", "+", "-", "*", "/", "%", "@", "&", "|", "^", "~", "<", ">", "=", "(", ")", "[", "]", "{", "}", ":", ",", ".", ";"];
const DIGITS = "[0-9](?:_?[0-9])*";
const DECIMAL = new RegExp("^(?:" + DIGITS + "\\.(?:" + DIGITS + ")?|\\." + DIGITS + ")(?:[eE][+-]?" + DIGITS + ")?|^" + DIGITS + "[eE][+-]?" + DIGITS + "|^" + DIGITS);
const closingDelimiter = op => ({"(": ")", "[": "]", "{": "}"})[op];
const width = point => point <= 0x7f ? 1 : point <= 0x7ff ? 2 : point <= 0xffff ? 3 : 4;

export class SourceError extends Error {
  constructor(code, message, {filename = "<input>", span = [1, 1, 1, 1], phase = "tokenize", name, syntax} = {}) {
    super(message); this.code = code; this.phase = phase;
    this.name = name || ({SYNTAX: "SyntaxError", UNSUPPORTED: "UnsupportedSyntaxError",
      COMPILE_BUDGET: "CompileLimitError", CANCELLED: "CompileCancelled"}[code] || "SourceError");
    this.location = Object.freeze({filename, span: Object.freeze([...span])});
    if (syntax) this.syntax = Object.freeze({...syntax});
  }
}

// Parser spans use UTF-8 byte columns. Native syntax fields use character
// offsets and a diagnostic-specific text/end range, independently of host spans.
export function syntaxDiagnostic(source, filename, msg, span, {newline = true, text = true, endOffset} = {}) {
  const lines = source.split("\n"), line = lines[span[0] - 1] ?? "";
  const column = (line, byte) => {
    let bytes = 1, count = 1;
    for (const char of line) { if (bytes >= byte) break; bytes += width(char.codePointAt(0)); count++; }
    return count;
  };
  const offset = column(line, span[1]);
  return {msg, filename, lineno: span[0], offset,
    text: text ? line + (newline || span[0] < lines.length ? "\n" : "") : null,
    end_lineno: span[2], end_offset: endOffset ?? column(lines[span[2] - 1] ?? "", span[3])};
}

class Scanner {
  constructor(input, options, deferFormattedErrors) {
    if (options === null || typeof options !== "object" || Array.isArray(options)) throw new TypeError("Expected source options.");
    this.filename = options.filename ?? "<input>";
    this.mode = options.mode ?? "exec";
    if (typeof this.filename !== "string" || !this.filename && !options.mode || this.filename.length > 256 || this.filename.includes("\0")) throw new TypeError("Expected a bounded logical filename.");
    this.limits = {};
    for (const [key, cap] of [["maxBytes", SOURCE_LIMITS.bytes], ["maxTokens", SOURCE_LIMITS.tokens],
      ["maxDepth", SOURCE_LIMITS.depth], ["maxIndent", SOURCE_LIMITS.indents], ["maxWork", SOURCE_LIMITS.work]]) {
      const value = options[key] ?? cap;
      if (!Number.isSafeInteger(value) || value < 1 || value > cap) throw new TypeError("Invalid source limit: " + key);
      this.limits[key] = value;
    }
    this.onWork = options.onWork;
    this.shouldCancel = options.shouldCancel ?? null;
    if (this.shouldCancel !== null && typeof this.shouldCancel !== "function") throw new TypeError("Invalid compilation cancellation callback.");
    this.offset = 0; this.line = 1; this.column = 1; this.work = 0;
    if (input instanceof Uint8Array) {
      if (input.byteLength > this.limits.maxBytes) this.fail("COMPILE_BUDGET", "Source byte budget exceeded.");
      try { this.source = new TextDecoder("utf-8", {fatal: true}).decode(input); }
      catch { this.fail("SYNTAX", "Source is not valid UTF-8."); }
      this.bytes = input.byteLength;
      if (options.mode) {
        const cookie = this.source.split("\n", 2).map(line => /^\s*#.*?coding[:=]\s*([-\w.]+)/.exec(line)?.[1]).find(Boolean);
        if (cookie && !/^utf[-_]?8$/i.test(cookie)) this.fail("UNSUPPORTED", "Dynamic source bytes require the adopted UTF-8 encoding");
      }
      if (this.onWork) this.charge(input.byteLength);
    } else if (typeof input === "string") {
      if (input.length > this.limits.maxBytes) this.fail("COMPILE_BUDGET", "Source byte budget exceeded.");
      this.bytes = 0;
      for (const char of input) {
        this.charge(); const point = char.codePointAt(0);
        if (point >= 0xd800 && point <= 0xdfff) this.fail("SYNTAX", "Source contains a lone surrogate.");
        this.bytes += width(point);
      }
      this.source = input;
    } else throw new TypeError("Source requires a string or UTF-8 byte array.");
    if (this.bytes > this.limits.maxBytes) this.fail("COMPILE_BUDGET", "Source byte budget exceeded.");
    this.source = this.source.replace(/\r\n?/g, "\n");
    if (this.source.includes("\0")) this.fail("SYNTAX", "Source cannot contain null bytes.");
    this.tokens = []; this.delimiters = []; this.indents = [[0, 0, ""]];
    this.formattedComments = Object.create(null);
    this.deferFormattedErrors = deferFormattedErrors;
    this.deferredFormatted = null;
    this.lineStart = true; this.joined = false; this.hasCode = false;
  }
  point() { return [this.line, this.column]; }
  fail(code, message, start = this.point(), name, syntax) {
    throw new SourceError(code, message, {filename: this.filename, span: [...start, this.line, this.column], name, syntax});
  }
  diagnostic(message, start, repair, {newline = false, stripNewline = false, endOffset} = {}) {
    const result = syntaxDiagnostic(this.source, this.filename, message, [...start, ...start], {newline, endOffset});
    if (stripNewline) result.text = result.text.replace(/\n$/, "");
    result.metadata = this.source + (this.mode === "exec" && !this.source.endsWith("\n") ? "\n" : "");
    return {...result, repair};
  }
  charge(amount = 1) {
    this.onWork?.(amount);
    if ((this.work += amount) > this.limits.maxWork) this.fail("COMPILE_BUDGET", "Source work budget exceeded.");
    if (this.shouldCancel?.()) this.fail("CANCELLED", "Compilation cancelled.");
  }
  peek() { return this.source.codePointAt(this.offset) === undefined ? "" : String.fromCodePoint(this.source.codePointAt(this.offset)); }
  take() {
    const char = this.peek(); if (!char) return char;
    this.charge(); this.offset += char.length;
    if (char === "\n") { this.line++; this.column = 1; } else this.column += width(char.codePointAt(0));
    return char;
  }
  token(kind, value, start, offset, literal, fields) {
    this.charge();
    if (this.tokens.length >= this.limits.maxTokens) this.fail("COMPILE_BUDGET", "Source token budget exceeded.", start);
    this.tokens.push(Object.freeze({kind, value, span: Object.freeze([...start, this.line, this.column]),
      start: offset, end: this.offset, ...(literal === undefined ? {} : {literal}), ...fields}));
  }
  indentation() {
    const start = this.point(), offset = this.offset;
    let visual = 0, alternate = 0;
    while ([" ", "\t", "\f"].includes(this.peek()) && this.peek()) {
      const char = this.take();
      if (char === "\f") { visual = 0; alternate = 0; }
      else { visual = char === "\t" ? (Math.floor(visual / 8) + 1) * 8 : visual + 1; alternate++; }
    }
    this.lineStart = false;
    if (this.delimiters.length || this.joined) { this.joined = false; return; }
    if (!this.peek() || this.peek() === "#" || this.peek() === "\n") return;
    const top = this.indents.at(-1);
    const failure = (message, name, nativeMessage, replacement) => {
      const syntax = this.diagnostic(nativeMessage, start,
        this.source.slice(0, offset) + replacement + this.source.slice(this.offset), {newline: this.mode === "exec", endOffset: name === "TabError" ? 0 : -1});
      if (name !== "TabError") syntax.offset = Array.from(syntax.text).length;
      this.fail("SYNTAX", message, start, name, syntax);
    };
    const tabs = replacement => failure("Inconsistent use of tabs and spaces in indentation.", "TabError",
      "inconsistent use of tabs and spaces in indentation", replacement);
    if (visual === top[0]) {
      if (alternate !== top[1]) tabs(top[2]);
    } else if (visual > top[0]) {
      if (alternate <= top[1]) tabs(top[2]);
      if (this.indents.length >= this.limits.maxIndent + 1) this.fail("COMPILE_BUDGET", "Indentation depth budget exceeded.", start);
      this.indents.push([visual, alternate, this.source.slice(offset, this.offset)]); this.token("indent", "", start, offset);
    } else {
      while (this.indents.length > 1 && this.indents.at(-1)[0] > visual) {
        this.indents.pop(); this.token("dedent", "", this.point(), this.offset);
      }
      if (this.indents.at(-1)[0] !== visual) failure("Unindent does not match an outer indentation level.", "IndentationError",
        "unindent does not match any outer indentation level", top[2]);
      if (this.indents.at(-1)[1] !== alternate) tabs(this.indents.at(-1)[2]);
    }
  }
  string(prefix, start, offset) {
    if (/t/i.test(prefix)) this.fail("UNSUPPORTED", "Template strings are outside this source profile.", start);
    if (/f/i.test(prefix)) return this.formattedString(prefix, start, offset);
    const quote = this.take(), triple = this.source.startsWith(quote + quote, this.offset);
    if (triple) { this.take(); this.take(); }
    const closing = quote.repeat(triple ? 3 : 1), raw = /r/i.test(prefix), bytes = /b/i.test(prefix), points = [];
    const unterminated = () => {
      const newline = this.source[this.offset - 1] === "\n";
      this.fail("SYNTAX", "Unterminated string literal.", start, undefined,
        this.diagnostic("unterminated " + (triple ? "triple-quoted " : "") + "string literal (detected at line " + (this.line - (newline ? 1 : 0)) + ")", start,
          this.source.slice(0, offset) + "''" + this.source.slice(this.offset - (newline && !triple ? 1 : 0)), {stripNewline: true}));
    };
    const add = point => {
      if (points.length >= SOURCE_LIMITS.text) this.fail("COMPILE_BUDGET", "String literal budget exceeded.", start);
      points.push(bytes ? point & 255 : point);
    };
    while (this.peek()) {
      if (this.source.startsWith(closing, this.offset)) {
        for (let i = 0; i < closing.length; i++) this.take();
        this.token("string", this.source.slice(offset, this.offset), start, offset,
          Object.freeze(bytes ? {type: "bytes", bytes: Object.freeze(points)} : {type: "str", codepoints: Object.freeze(points)})); return;
      }
      const char = this.take();
      if (bytes && char.codePointAt(0) > 127) this.fail("SYNTAX", "Bytes literals can only contain ASCII literal characters.", start);
      if (char === "\n" && !triple) unterminated();
      if (char !== "\\") { add(char.codePointAt(0)); continue; }
      if (!this.peek()) break;
      this.stringEscape(raw, bytes, start, add);
    }
    unterminated();
  }
  stringEscape(raw, bytes, start, add) {
    const hex = count => {
      let value = "";
      for (let i = 0; i < count; i++) {
        if (!/^[0-9a-f]$/i.test(this.peek())) this.fail("SYNTAX", "Truncated Unicode/hexadecimal escape.", start);
        value += this.take();
      }
      const point = Number.parseInt(value, 16);
      if (point > 0x10ffff) this.fail("SYNTAX", "Unicode escape is outside the Unicode range.", start);
      return point;
    };
    const next = this.take();
    if (bytes && next.codePointAt(0) > 127) this.fail("SYNTAX", "Bytes literals can only contain ASCII literal characters.", start);
    if (raw) { add(92); add(next.codePointAt(0)); return; }
    const escapes = {a: 7, b: 8, f: 12, n: 10, r: 13, t: 9, v: 11, "\\": 92, "'": 39, '"': 34};
    if (Object.hasOwn(escapes, next)) add(escapes[next]);
    else if (next === "\n") { /* Explicit physical continuation contributes no point. */ }
    else if (next === "x") add(hex(2));
    else if (next === "u" && !bytes) add(hex(4));
    else if (next === "U" && !bytes) add(hex(8));
    else if (next === "N" && !bytes) this.fail("UNSUPPORTED", "Named Unicode escapes require a separately adopted name database.", start);
    else if (/^[0-7]$/.test(next)) {
      let octal = next;
      while (octal.length < 3 && /^[0-7]$/.test(this.peek())) octal += this.take();
      add(Number.parseInt(octal, 8));
    } else { add(92); add(next.codePointAt(0)); }
  }
  formattedString(prefix, start, offset) {
    const quote = this.take();
    const triple = this.source.startsWith(quote.repeat(2), this.offset);
    if (triple) { this.take(); this.take(); }
    const closing = quote.repeat(triple ? 3 : 1), raw = /r/i.test(prefix);
    this.token("f-start", this.source.slice(offset, this.offset), start, offset);
    const context = {closing, triple, raw, offset, start, complete: 0};
    const nested = this.deferFormattedErrors && this.delimiters.some(delimiter => delimiter.formatted);
    try {
      this.formattedText(context, start);
    } catch (error) {
      if (!this.deferFormattedErrors || nested || !context.complete || !(error instanceof SourceError) ||
          error.code !== "SYNTAX" || !error.syntax ||
          !["Single closing brace in formatted string.", "Unterminated formatted string literal.",
            "Unclosed formatted string replacement field.", "Expected a newline after a continuation character.",
            "Unterminated string literal.", "Mismatched closing delimiter."].includes(error.message)) throw error;
      // Retain a complete field prefix. A half-tokenized field is never parsed.
      this.tokens.length = context.complete;
      this.deferredFormatted = Object.freeze({error, start: offset});
      return;
    }
    const end = this.point(), endOffset = this.offset;
    for (const char of closing) this.take();
    this.token("f-end", closing, end, endOffset);
  }
  formattedText(context, start, specDepth = null) {
    const specification = specDepth !== null;
    let textStart = this.point(), textOffset = this.offset, points = [], escapedEnd = false;
    const add = point => {
      if (points.length >= SOURCE_LIMITS.text) this.fail("COMPILE_BUDGET", "String literal budget exceeded.", textStart);
      points.push(point);
    };
    const flush = () => {
      if (points.length) this.token("f-text", "", textStart, textOffset,
        Object.freeze({type: "str", codepoints: Object.freeze(points)}));
      points = [];
    };
    while (this.peek()) {
      if (this.source.startsWith(context.closing, this.offset)) {
        if (specification && this.line !== start[0]) {
          const missing = "}".repeat(this.delimiters.filter(item => item.formatted === context).length);
          const repaired = this.source.slice(0, this.offset) + missing + this.source.slice(this.offset);
          const syntax = this.diagnostic("'{' was never closed", start, repaired, {stripNewline: true, endOffset: 0});
          this.fail("SYNTAX", "Unclosed formatted string replacement field.", start, undefined, syntax);
        }
        flush();
        return !specification;
      }
      const char = this.peek();
      if (char === "\n" && !context.triple) break;
      if (char === "{" || char === "}") {
        const braceStart = this.point(), braceOffset = this.offset;
        if (specification && char === "}") { flush(); return true; }
        if (!specification && this.source[this.offset + 1] === char) { this.take(); this.take(); add(char.codePointAt(0)); continue; }
        if (char === "}") {
          const repaired = this.source.slice(0, braceOffset) + "}" + this.source.slice(braceOffset);
          const syntax = this.diagnostic("f-string: single '}' is not allowed", braceStart, repaired, {stripNewline: true});
          this.fail("SYNTAX", "Single closing brace in formatted string.", braceStart, undefined, syntax);
        }
        flush();
        this.take();
        this.token("op", "{", braceStart, braceOffset);
        if (specDepth === 2) {
          const syntax = this.diagnostic("f-string: expressions nested too deeply", braceStart, undefined, {stripNewline: true});
          syntax.end_offset = --syntax.offset;
          this.fail("SYNTAX", "Formatted string expressions nested too deeply.", braceStart, undefined, syntax);
        }
        if (!this.formattedField(context, braceStart, braceOffset, specification ? specDepth + 1 : 0)) return false;
        if (!specification) context.complete = this.tokens.length;
        textStart = this.point();
        textOffset = this.offset;
      } else if (this.take() === "\\") {
        const next = this.peek();
        if (["{", "}"].includes(next)) add(92);
        else if (next) this.stringEscape(context.raw, false, textStart, add);
        if (!next || next === "\n" && !this.peek()) {
          escapedEnd = true;
          break;
        }
      } else add(char.codePointAt(0));
    }
    if (specification && !context.triple && !escapedEnd && (this.peek() === "\n" || this.mode === "exec")) {
      const message = "f-string: newlines are not allowed in format specifiers for single quoted f-strings";
      const syntax = this.diagnostic(message, this.point(), undefined, {stripNewline: true});
      this.fail("SYNTAX", "Unterminated formatted string literal.", start, undefined, syntax);
    }
    const detected = this.line - Number(!this.peek() && this.source[this.offset - 1] === "\n");
    const message = "unterminated " + (context.triple ? "triple-quoted " : "") +
      "f-string literal (detected at line " + detected + ")";
    const repaired = this.source.slice(0, context.offset) + "''" + this.source.slice(this.offset);
    const syntax = this.diagnostic(message, context.start, repaired, {stripNewline: true});
    this.fail("SYNTAX", "Unterminated formatted string literal.", start, undefined, syntax);
  }
  formattedField(context, start, opening, depth) {
    if (this.delimiters.length >= this.limits.maxDepth) this.fail("COMPILE_BUDGET", "Delimiter depth budget exceeded.", start);
    const field = {op: "{", start, formatted: context}, fieldDepth = this.delimiters.length;
    this.delimiters.push(field);
    let conversion = false;
    while (this.peek()) {
      const char = this.peek(), top = this.delimiters.at(-1) === field;
      if ([" ", "\t", "\f", "\n"].includes(char)) { this.take(); continue; }
      if (char === "#") {
        const offset = this.offset;
        while (this.peek() && this.peek() !== "\n") this.take();
        (this.formattedComments[opening] ??= []).push(Object.freeze([offset, this.offset]));
        continue;
      }
      if (char === "\\") {
        const site = this.point();
        this.take();
        const next = this.peek();
        if (!next && this.mode === "exec") break;
        if (next !== "\n") {
          const syntax = this.diagnostic("unexpected character after line continuation character",
            next ? this.point() : site, undefined, {newline: this.mode === "exec", endOffset: 0});
          this.fail("SYNTAX", "Expected a newline after a continuation character.", site, undefined, syntax);
        }
        this.take();
        continue;
      }
      if (top && char === ":") {
        const site = this.point(), offset = this.offset;
        this.take();
        this.token("op", ":", site, offset, undefined, {formatSpecifier: true});
        if (!this.formattedText(context, start, depth)) {
          this.delimiters.pop();
          return false;
        }
        this.codeToken(this.point(), this.offset, "}");
        return true;
      }
      if (top && char === "!" && this.source[this.offset + 1] !== "=") {
        const site = this.point(), offset = this.offset;
        this.take();
        this.token("op", "!", site, offset);
        conversion = true;
        continue;
      }
      const site = this.point(), offset = this.offset;
      if (["$", "?", "`"].includes(char)) {
        this.take();
        this.token("f-invalid", char, site, offset);
        continue;
      }
      try {
        this.codeToken(site, offset, char);
      } catch (error) {
        if (!(error instanceof SourceError) || error.message !== "Unterminated string literal.") throw error;
        const prefix = conversion && top ? /^(?:br|rb|r|u|b)(?=['"])/i.exec(this.source.slice(offset, offset + 3))?.[0] : undefined;
        const quoteOffset = offset + (prefix?.length ?? 0);
        const closing = this.source.startsWith(context.closing, quoteOffset) &&
          (context.triple || !this.source.startsWith(context.closing.repeat(3), quoteOffset));
        if (!closing) throw error;
        if (conversion) {
          if (!top) throw error;
          // Let the parser see conversion and expression errors before the quote.
          this.offset = quoteOffset;
          this.line = site[0];
          this.column = site[1] + quoteOffset - offset;
          this.token("f-conversion-end", "", site, offset);
          this.delimiters.pop();
          return false;
        }
        // A successful same-quote string is an ordinary embedded expression.
        // At an unpaired outer quote the repair closes the intervening fields.
        const missing = this.delimiters.slice(fieldDepth).toReversed().map(item => closingDelimiter(item.op)).join("");
        const repaired = this.source.slice(0, offset) + missing + this.source.slice(offset);
        const syntax = this.diagnostic("f-string: expecting '}'", site, repaired, {stripNewline: true});
        this.fail("SYNTAX", error.message, site, undefined, syntax);
      }
      if (top && char === "}") return true;
    }
    this.unclosedDelimiter("Unclosed formatted string replacement field.", start);
  }
  number(start, offset) {
    const tail = this.source.slice(this.offset);
    let raw, integer = true;
    if (/^0[xob]/i.test(tail)) {
      raw = /^[0-9A-Za-z_]+/.exec(tail)[0];
      const valid = /^0x_?[0-9a-f](?:_?[0-9a-f])*$/i.test(raw) || /^0o_?[0-7](?:_?[0-7])*$/i.test(raw) || /^0b_?[01](?:_?[01])*$/i.test(raw);
      if (!valid) this.fail("SYNTAX", "Invalid integer literal.", start);
    } else {
      raw = DECIMAL.exec(tail)?.[0];
      if (!raw) this.fail("SYNTAX", "Invalid numeric literal.", start);
      integer = !/[.eE]/.test(raw);
    }
    for (let i = 0; i < raw.length; i++) this.take();
    const imaginary = this.peek() === "j" || this.peek() === "J";
    if (imaginary) this.take();
    else if (integer && !/^0[xob]/i.test(raw) && /^0[0-9_]+$/.test(raw) && /[1-9]/.test(raw)) this.fail("SYNTAX", "Leading zeros in decimal integer literals are not permitted.", start);
    if (continuesIdentifier(this.peek())) this.fail("SYNTAX", "Invalid numeric literal.", start);
    if (raw.replace(/_/g, "").length > SOURCE_LIMITS.digits) this.fail("COMPILE_BUDGET", "Numeric literal digit budget exceeded.", start);
    let literal;
    if (imaginary) {
      const view = new DataView(new ArrayBuffer(8)); view.setFloat64(0, Number(raw.replace(/_/g, "")));
      literal = {type: "complex", real_bits: "0000000000000000", imag_bits: view.getBigUint64(0).toString(16).padStart(16, "0")};
      raw += "j";
    } else if (integer) {
      const value = BigInt(raw.replace(/_/g, "")).toString(); this.charge(value.length);
      if (value.length > SOURCE_LIMITS.digits) this.fail("COMPILE_BUDGET", "Integer digit budget exceeded.", start);
      literal = {type: "int", value};
    } else {
      const view = new DataView(new ArrayBuffer(8)); view.setFloat64(0, Number(raw.replace(/_/g, "")));
      literal = {type: "float", bits: view.getBigUint64(0).toString(16).padStart(16, "0")};
    }
    this.token("number", raw, start, offset, Object.freeze(literal));
  }
  codeToken(start, offset, char) {
    if (char === "'" || char === '"') { this.string("", start, offset); return; }
    if (startsIdentifier(char)) {
      let raw = this.take(); while (continuesIdentifier(this.peek())) raw += this.take();
      if (/^(?:r|u|b|f|t|br|rb|fr|rf|tr|rt)$/i.test(raw) && ["'", '"'].includes(this.peek())) { this.string(raw, start, offset); return; }
      this.charge(raw.length); const value = raw.normalize("NFKC");
      if (!isIdentifier(value)) this.fail("UNSUPPORTED", "Identifier is outside the normalized 64-code-point source profile.", start);
      this.token(KEYWORDS.has(raw) ? "keyword" : "name", value, start, offset); return;
    }
    if (/^[0-9]$/.test(char) || (char === "." && /^[0-9]$/.test(this.source[this.offset + 1] || ""))) { this.number(start, offset); return; }
    const op = OPERATORS.find(value => this.source.startsWith(value, this.offset));
    if (!op) this.fail("SYNTAX", "Invalid source character.", start);
    if (["(", "[", "{"].includes(op)) {
      if (this.delimiters.length >= this.limits.maxDepth) this.fail("COMPILE_BUDGET", "Delimiter depth budget exceeded.", start);
      this.delimiters.push({op, start});
    } else if ([")", "]", "}"].includes(op)) {
      const opening = this.delimiters.pop();
      if (!opening || closingDelimiter(opening.op) !== op) {
        const message = opening?.formatted ? "f-string: unmatched '" + op + "'" :
          !opening ? "unmatched '" + op + "'" : "closing parenthesis '" + op + "' does not match opening parenthesis '" + opening.op + "'" +
          (opening.start[0] !== start[0] ? " on line " + opening.start[0] : "");
        const replacement = opening?.formatted && this.source[offset + 1] === "}" ? "" :
          opening ? closingDelimiter(opening.op) : "0";
        const insert = op === "}" && this.delimiters.at(-1)?.formatted;
        const repaired = this.source.slice(0, offset) + replacement + this.source.slice(offset + (insert ? 0 : 1));
        this.fail("SYNTAX", "Mismatched closing delimiter.", start, undefined,
          this.diagnostic(message, start, repaired, {stripNewline: true}));
      }
    }
    for (let i = 0; i < op.length; i++) this.take();
    this.token("op", op, start, offset);
  }
  unclosedDelimiter(message, start) {
    const opening = this.delimiters.at(-1);
    const formatted = this.delimiters.findIndex(item => item.formatted);
    const outer = formatted < 0 ? this.delimiters : this.delimiters.slice(0, formatted);
    const closing = outer.toReversed().map(item => closingDelimiter(item.op)).join("");
    // The unterminated literal can contain additional incomplete fields.
    // Check the surrounding source by replacing that literal as a unit.
    const repaired = (formatted < 0 ? this.source :
      this.source.slice(0, this.delimiters[formatted].formatted.offset) + "''") + closing;
    const stripNewline = formatted < 0 ? opening.start[0] < this.source.split("\n").length :
      opening.start[0] < this.line - Number(this.source.endsWith("\n"));
    const syntax = this.diagnostic("'" + opening.op + "' was never closed", opening.start, repaired,
      {newline: this.mode === "exec", stripNewline, endOffset: 0});
    this.fail("SYNTAX", message, start, undefined, syntax);
  }
  run() {
    while (!this.deferredFormatted && this.peek()) {
      if (this.lineStart) this.indentation();
      const start = this.point(), offset = this.offset, char = this.peek();
      if (!char) break;
      if ([" ", "\t", "\f"].includes(char)) { this.take(); continue; }
      if (char === "#") { while (this.peek() && this.peek() !== "\n") this.take(); continue; }
      if (char === "\n") {
        this.take();
        if (!this.delimiters.length && this.hasCode) { this.token("newline", "", start, offset); this.hasCode = false; }
        this.lineStart = true; continue;
      }
      if (char === "\\") {
        this.take();
        if (this.peek() !== "\n") this.fail("SYNTAX", "Expected a newline after a continuation character.", start);
        this.take(); this.lineStart = true; this.joined = true;
        if (!this.peek()) this.fail("SYNTAX", "Unexpected end of source after a continuation character.", start);
        continue;
      }
      this.hasCode = true;
      this.codeToken(start, offset, char);
    }
    if (this.deferredFormatted) {
      this.token("f-error", "", this.point(), this.offset);
    } else {
      if (this.delimiters.length) this.unclosedDelimiter("Unclosed delimiter.", this.delimiters[0].start);
      if (this.hasCode) this.token("newline", "", this.point(), this.offset);
      while (this.indents.length > 1) { this.indents.pop(); this.token("dedent", "", this.point(), this.offset); }
    }
    this.token("eof", "", this.point(), this.offset);
    for (const ranges of Object.values(this.formattedComments)) Object.freeze(ranges);
    return Object.freeze({source: this.source, filename: this.filename, tokens: Object.freeze(this.tokens),
      formattedComments: Object.freeze(this.formattedComments),
      ...(this.deferredFormatted ? {deferredFormatted: this.deferredFormatted} : {}),
      stats: Object.freeze({bytes: this.bytes, tokens: this.tokens.length, work: this.work})});
  }
}

export function tokenize(source, options = {}, deferFormattedErrors = false) {
  return new Scanner(source, options, deferFormattedErrors).run();
}
