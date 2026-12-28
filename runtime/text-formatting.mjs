import {decimalDigit} from "./numeric.mjs";
import {completion, callTask, valueTask} from "./operations.mjs";
import {TextFormatBuffer, VALUE_LIMITS} from "./values.mjs";

const OPEN = 123, CLOSE = 125;
const MAX_INDEX = (1n << 63n) - 1n;

export function textFormatting({state: execution, values, classes, charge, python, hard}) {
  const append = (output, points) => {
    if (!points.length) return;
    const size = output.points.length + points.length;
    values.limit(size <= VALUE_LIMITS.text, "String format result length budget exceeded.");
    charge(points.length);
    values.resize(output, 64 + 4 * size, []);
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

  const select = (state, start, end) => {
    const automatic = start === end;
    const index = automatic ? state.nextIndex : decimalIndex(state.source.points, start, end);
    if (automatic) {
      if (index === null) python("ValueError", "cannot switch from manual field specification to automatic field numbering");
      state.nextIndex += 1n;
    } else {
      if (index === null) {
        const points = state.source.points.slice(start, end);
        const name = points.map(point => String.fromCodePoint(point)).join("");
        if (!state.named.has(name)) {
          const key = values.string(points);
          python("KeyError", "String format field not found", [key]);
        }
        return state.named.get(name);
      }
      if (state.nextIndex > 0n) python("ValueError", "cannot switch from automatic field numbering to manual field specification");
      state.nextIndex = null;
    }
    if (index >= BigInt(state.args.length)) python("IndexError", "Replacement index " + index + " out of range for positional args tuple");
    return state.args[Number(index)];
  };

  const next = (state, site, after, depth) => {
    const {source, output} = state, {points} = source;
    while (state.position < points.length) {
      const literal = state.position;
      while (state.position < points.length && points[state.position] !== OPEN && points[state.position] !== CLOSE) {
        charge(1);
        state.position++;
      }
      if (!state.changed && state.position === points.length) return valueTask(state.original, site, after);
      append(output, points.slice(literal, state.position));
      if (state.position === points.length) break;
      charge(1);
      const point = points[state.position++];
      state.changed = true;
      if (points[state.position] === point) {
        state.position++;
        append(output, [point]);
        continue;
      }
      if (point === CLOSE) python("ValueError", "Single '}' encountered in format string");
      const start = state.position;
      if (start === points.length) python("ValueError", "Single '{' encountered in format string");
      while (state.position < points.length && points[state.position] !== CLOSE) {
        charge(1);
        const fieldPoint = points[state.position++];
        if (fieldPoint === OPEN) python("ValueError", "unexpected '{' in field name");
        if ([33, 46, 58, 91].includes(fieldPoint))
          hard("UNSUPPORTED", "UnsupportedOperationError", "String format field traversal, conversions and specifications require a later formatting stage.");
      }
      if (state.position === points.length) python("ValueError", "expected '}' before end of string");
      const receiver = select(state, start, state.position++);
      return callTask(classes.builtin("format"), [receiver], [], [], site,
        completion("text-format-field", {state, depth, after}), depth);
    }
    return valueTask(state.changed ? values.string(output.points) : state.original, site, after);
  };

  return Object.freeze({
    start(original, args, keywords, keywordValues, site, after, depth) {
      const source = classes.payload(original);
      const named = new Map(keywords.map((name, index) => [name, keywordValues[index]]));
      const output = values.make(64, [], () => new TextFormatBuffer());
      execution.temporaries.push(output);
      return next({original, source, args, named, output, nextIndex: 0n, position: 0, changed: false}, site, after, depth);
    },
    resume(value, {state, depth, after}, site) {
      append(state.output, classes.payload(value).points);
      return next(state, site, after, depth);
    }
  });
}
