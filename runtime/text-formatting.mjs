import {decimalDigit} from "./numeric.mjs";
import {attributeTask, completion, callTask, itemTask, unaryTask, valueTask} from "./operations.mjs";
import {TextFormatBuffer, VALUE_LIMITS} from "./values.mjs";

const OPEN = 123, CLOSE = 125, DOT = 46, LEFT = 91, RIGHT = 93, BANG = 33, COLON = 58;
const MAX_INDEX = (1n << 63n) - 1n;

export function textFormatting({state: execution, values, classes, charge, python}) {
  const append = (output, points, field = null) => {
    if (!points.length && (field === null || output.first === null)) return;
    const first = output.first === null ? [] : classes.payload(output.first).points;
    const size = output.points.length + first.length + points.length;
    values.limit(size <= VALUE_LIMITS.text, "String format result length budget exceeded.");
    charge(points.length);
    if (field !== null && first.length === 0 && output.points.length === 0) {
      values.resize(output, 64, [field]);
      output.first = field;
      return;
    }
    values.resize(output, 64 + 4 * size, []);
    output.first = null;
    for (const point of first) output.points.push(point);
    for (const point of points) output.points.push(point);
  };

  const decimalIndex = (points, start, end) => {
    let index = 0n;
    for (let offset = start; offset < end; offset++) {
      charge(1);
      const digit = decimalDigit(points[offset]);
      if (digit === null) return null;
      index = index * 10n + BigInt(digit);
      if (index > MAX_INDEX) python("ValueError", "Too many decimal digits in format string");
    }
    return index;
  };

  const pathSeparator = point => point === DOT || point === LEFT;
  const keyText = points => points.map(point => String.fromCodePoint(point)).join("");

  const select = (start, record, site) => {
    const {state, position: end, depth} = record;
    const automatic = start === end;
    const index = automatic ? state.numbering.nextIndex : decimalIndex(state.source.points, start, end);
    if (state.mapping !== undefined) {
      if (automatic || index !== null) python("ValueError", "Format string contains positional fields");
      const key = values.string(state.source.points.slice(start, end));
      return itemTask(state.mapping, key, site, completion("text-format-lookup", record), depth);
    }
    if (automatic) {
      if (index === null) python("ValueError", "cannot switch from manual field specification to automatic field numbering");
      state.numbering.nextIndex += 1n;
    } else {
      if (index === null) {
        const points = state.source.points.slice(start, end);
        const name = keyText(points);
        if (!state.named.has(name)) {
          const key = values.string(points);
          python("KeyError", "String format field not found", [key]);
        }
        return resolve(state.named.get(name), record, site);
      }
      if (state.numbering.nextIndex > 0n) python("ValueError", "cannot switch from automatic field numbering to manual field specification");
      state.numbering.nextIndex = null;
    }
    if (index >= BigInt(state.args.length)) python("IndexError", "Replacement index " + index + " out of range for positional args tuple");
    return resolve(state.args[Number(index)], record, site);
  };

  const buffer = () => {
    const output = values.make(64, [], () => new TextFormatBuffer());
    execution.temporaries.push(output);
    return output;
  };

  const format = (receiver, spec, {state, depth, after}, site) =>
    callTask(classes.builtin("format"), spec === null ? [receiver] : [receiver, spec], [], [], site,
      completion("text-format-field", {state, depth, after}), depth);

  const renderSpec = (receiver, record, site) => {
    const {state, spec, depth} = record;
    if (spec === null) return format(receiver, null, record, site);
    execution.temporaries.push(receiver);
    if (!spec.nested)
      return format(receiver, values.string(state.source.points.slice(spec.start, spec.end)), record, site);
    if (state.nested) python("ValueError", "Max string recursion exceeded");
    return next({...state, nested: true, position: spec.start, limit: spec.end, output: null},
      site, completion("text-format-spec", {...record, receiver}), depth);
  };

  const scanSpec = (points, start, limit) => {
    let balance = 0, nested = false;
    for (let end = start; end < limit; end++) {
      charge(1);
      if (points[end] === OPEN) {
        balance++;
        nested = true;
      } else if (points[end] === CLOSE) {
        if (!balance) return {start, end, nested};
        balance--;
      }
    }
    python("ValueError", "unmatched '{' in format spec");
  };

  const convert = (receiver, record, site) => {
    const {conversion, depth} = record;
    if (conversion === null) return renderSpec(receiver, record, site);
    const finish = completion("text-format-converted", record);
    if (conversion === 115) return unaryTask("str", receiver, site, finish, depth);
    if (conversion === 114) return unaryTask("repr", receiver, site, finish, depth);
    if (conversion === 97) return unaryTask("repr", receiver, site, completion("ascii-result", {after: finish}), depth);
    const label = conversion > 32 && conversion < 127 ? String.fromCharCode(conversion) : "\\x" + conversion.toString(16);
    python("ValueError", "Unknown conversion specifier " + label);
  };

  const resolve = (receiver, record, site) => {
    const {state, end, depth} = record;
    const {points} = state.source;
    let {position} = record;
    if (position < end) {
      const marker = points[position++];
      if (marker !== DOT && marker !== LEFT)
        python("ValueError", "Only '.' or '[' may follow ']' in format field specifier");
      const start = position;
      while (position < end && (marker === DOT ? !pathSeparator(points[position]) : points[position] !== RIGHT)) {
        charge(1);
        position++;
      }
      if (start === position) python("ValueError", "Empty attribute in format string");
      if (marker === DOT) {
        const name = keyText(points.slice(start, position));
        return attributeTask(receiver, name, site,
          completion("text-format-lookup", {...record, position}), depth);
      }
      const index = decimalIndex(points, start, position);
      const key = index === null ? values.string(points.slice(start, position)) : values.int(index);
      return itemTask(receiver, key, site,
        completion("text-format-lookup", {...record, position: position + 1}), depth);
    }
    return convert(receiver, record, site);
  };

  const next = (state, site, after, depth) => {
    const {source, limit} = state, {points} = source;
    while (state.position < limit) {
      const literal = state.position;
      while (state.position < limit && points[state.position] !== OPEN && points[state.position] !== CLOSE) {
        charge(1);
        state.position++;
      }
      if (state.output === null && state.position === limit) return valueTask(state.original, site, after);
      const output = state.output ??= buffer();
      append(output, points.slice(literal, state.position));
      if (state.position === limit) break;
      charge(1);
      const point = points[state.position++];
      if (state.position < limit && points[state.position] === point) {
        state.position++;
        append(output, [point]);
        continue;
      }
      if (point === CLOSE) python("ValueError", "Single '}' encountered in format string");
      const start = state.position;
      if (start === limit) python("ValueError", "Single '{' encountered in format string");
      let separator = null;
      while (state.position < limit && ![BANG, COLON, CLOSE].includes(points[state.position])) {
        charge(1);
        const fieldPoint = points[state.position++];
        if (fieldPoint === OPEN) python("ValueError", "unexpected '{' in field name");
        if (pathSeparator(fieldPoint) && separator === null) separator = state.position - 1;
        if (fieldPoint === LEFT) {
          while (state.position < limit && points[state.position] !== RIGHT) { charge(1); state.position++; }
          if (state.position < limit) state.position++;
        }
      }
      if (state.position === limit) python("ValueError", "expected '}' before end of string");
      const end = state.position, position = separator ?? end;
      let conversion = null;
      if (points[state.position] === BANG) {
        if (++state.position === limit) python("ValueError", "end of string while looking for conversion specifier");
        // CPython treats a null conversion character as an omitted conversion.
        conversion = points[state.position] || null;
        state.position++;
        if (state.position === limit) python("ValueError", "unmatched '{' in format spec");
        if (points[state.position] !== CLOSE && points[state.position] !== COLON)
          python("ValueError", "expected ':' after conversion specifier");
      }
      const spec = points[state.position] === COLON ? scanSpec(points, state.position + 1, limit) : null;
      state.position = (spec?.end ?? state.position) + 1;
      return select(start, {state, position, end, conversion, spec, depth, after}, site);
    }
    const {output} = state;
    const result = output === null ? source : output.first ?? values.string(output.points);
    return valueTask(result, site, after);
  };

  return Object.freeze({
    start(original, args, keywords, keywordValues, site, after, depth, mapping = undefined) {
      const source = classes.payload(original);
      const named = new Map(keywords.map((name, index) => [name, keywordValues[index]]));
      return next({original, source, args, named, mapping, output: null, numbering: {nextIndex: 0n},
        position: 0, limit: source.points.length, nested: false}, site, after, depth);
    },
    resume(value, record, site) {
      if (record.kind === "text-format-lookup") return resolve(value, record, site);
      if (record.kind === "text-format-converted") return renderSpec(value, record, site);
      if (record.kind === "text-format-spec") return format(record.receiver, value, record, site);
      const {state, depth, after} = record;
      // Nested specifications use an exact string. The outer writer can keep
      // its first nonempty field until another field or literal needs a copy.
      append(state.output, classes.payload(value).points, state.nested ? null : value);
      return next(state, site, after, depth);
    }
  });
}
