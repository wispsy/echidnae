// Independent Python values. Native Number is used only inside explicit floats.
import {GeneratorValue, CoroutineValue, CoroutineIteratorValue, AnextAwaitableValue, AsyncGeneratorValue, AsyncGeneratorAwaitableValue, SuspendedFunctionValue, FrameValue, FrameLocalsValue, generatorRoots, Cell, Environment, CodePool, CodeValue, ModuleValue, FunctionValue, CallArguments, BuiltinValue, AppendValue, ValueMethod, ExceptionValue, ClassValue, HierarchyTransaction, ListSortStorage, ClassNamespaceValue, DictionaryViewValue, NamespaceLookupCache, InstanceValue, BoundMethodValue, SuperValue, PropertyValue, MethodWrapperValue, PropertyAccessorValue, ProtocolIteratorValue, LazyIteratorValue, NotImplementedValue, EllipsisValue, IntegerIdentityRecord, TracebackValue} from "./function-objects.mjs";
import {unicodeCaseIgnorable, unicodeCaseMapping} from "./string-mappings.mjs";
import {isPrintable} from "./string-printability.mjs";
import {STRING_PROPERTY_MASKS, unicodeStringFlags} from "./string-properties.mjs";
import {isIdentifierStart, isIdentifierContinue} from "./source-identifiers.mjs";
import {SeededRandomState} from "./random-state.mjs";
import {divideIntegers, powerIntegers, powerReals, modularPower, roundInteger, roundReal, reprReal, reprComplex, fixedRealDigits, scientificRealDigits, generalRealDigits, shortestRealDigits, decimalDigit, parseInteger, parseReal, parseComplex, complexArithmetic, complexPower} from "./numeric.mjs";
export const VALUE_LIMITS = Object.freeze({digits: 4096, text: 65536, items: 1024, depth: 32});
export const REAL_FORMAT_PRESENTATIONS = "eEfFgG%";
const FORMAT_ALIGNMENTS = new Map([[60, "left"], [62, "right"], [94, "center"], [61, "sign"]]);
const FORMAT_GROUPINGS = new Map([[44, ","], [95, "_"]]);
export const TEXT_CASE_MAPPING_METHODS = new Set(["upper", "casefold", "lower", "title", "capitalize", "swapcase"]);
export const TEXT_PREDICATE_METHODS = new Set(["isascii", "isspace", "isprintable", "isidentifier", ...Object.keys(STRING_PROPERTY_MASKS)]);
const TEXT_CASE_PREDICATES = new Set(["islower", "isupper", "istitle"]);
const TEXT_CASED_MASK = STRING_PROPERTY_MASKS.islower | STRING_PROPERTY_MASKS.isupper | STRING_PROPERTY_MASKS.istitle;
const binaryLineBreak = point => point === 10 || point === 13;
const textLineBreak = point => (point >= 10 && point <= 13) || (point >= 28 && point <= 30) ||
  point === 0x85 || point === 0x2028 || point === 0x2029;
const binaryWhitespace = byte => byte === 32 || byte >= 9 && byte <= 13;
const asciiUpper = byte => byte >= 65 && byte <= 90;
const asciiLower = byte => byte >= 97 && byte <= 122;
const asciiAlpha = byte => asciiUpper(byte) || asciiLower(byte);
const lowerByte = byte => asciiUpper(byte) ? byte + 32 : byte;
const upperByte = byte => asciiLower(byte) ? byte - 32 : byte;
const asciiDigit = byte => byte >= 48 && byte <= 57;
const BINARY_ASCII_PREDICATES = Object.freeze({
  isascii: byte => byte < 128,
  isalpha: asciiAlpha,
  isalnum: byte => asciiAlpha(byte) || asciiDigit(byte),
  isdigit: asciiDigit,
  isspace: binaryWhitespace,
});
const BINARY_CASE_MAPPERS = Object.freeze({
  lower: lowerByte,
  upper: upperByte,
  capitalize: (byte, index) => index === 0 ? upperByte(byte) : lowerByte(byte),
  title: (byte, index, items) => asciiAlpha(items[index - 1]) ? lowerByte(byte) : upperByte(byte),
  swapcase: byte => asciiUpper(byte) ? lowerByte(byte) : upperByte(byte),
});
const BINARY_CASE_CHECKS = new Set(["islower", "isupper", "istitle"]);
export const SEQUENCE_SEARCH_METHODS = new Set(["find", "rfind", "index", "rindex", "count"]);
export const SEQUENCE_PADDING_METHODS = new Set(["center", "ljust", "rjust", "zfill"]);
export const BINARY_ASCII_METHODS = new Set([
  ...Object.keys(BINARY_ASCII_PREDICATES), ...Object.keys(BINARY_CASE_MAPPERS), ...BINARY_CASE_CHECKS,
]);

function codePointEscape(point) {
  const width = point <= 255 ? 2 : point <= 65535 ? 4 : 8;
  const hex = point.toString(16).padStart(width, "0");
  return [92, width === 2 ? 120 : width === 4 ? 117 : 85, ...Array.from(hex, char => char.charCodeAt(0))];
}

function renderStringRepr(points, append, charge) {
  charge(2 * points.length + 1);
  const quote = points.includes(39) && !points.includes(34) ? 34 : 39;
  if (append(quote) === false) return;
  for (const point of points) {
    let added;
    if (point === quote || point === 92) added = append(92, point);
    else if ([9, 10, 13].includes(point)) added = append(92, {9: 116, 10: 110, 13: 114}[point]);
    else if (isPrintable(point, charge)) added = append(point);
    else added = append(...codePointEscape(point));
    if (added === false) return;
  }
  append(quote);
}

export function diagnosticStringRepr(value, limit) {
  let text = "";
  renderStringRepr(value.points, (...points) => {
    text += String.fromCodePoint(...points);
    return text.length < limit;
  }, () => {});
  return text.slice(0, limit);
}

export function syntaxLocationSuffix(filename, line) {
  const haveLine = typeof line === "bigint";
  if (filename === null && !haveLine) return "";
  // The deterministic source profile uses POSIX separators and a signed C long.
  const number = haveLine && (line < -(1n << 63n) || line > (1n << 63n) - 1n) ? -1n : line;
  return " (" + (filename ?? "") + (haveLine ? (filename === null ? "" : ", ") + "line " + number.toString() : "") + ")";
}

function formatCode(point) {
  return point >= 32 && point < 127 ? String.fromCharCode(point) : "\\x" + point.toString(16);
}

// CPython's whitespace includes the C0 information separators and U+0085.
function pythonWhitespace(point) {
  return (point >= 0x09 && point <= 0x0d) || (point >= 0x1c && point <= 0x20) ||
    point === 0x85 || point === 0xa0 || point === 0x1680 ||
    (point >= 0x2000 && point <= 0x200a) || point === 0x2028 || point === 0x2029 ||
    point === 0x202f || point === 0x205f || point === 0x3000;
}

class FloatValue {
  constructor(bits) {
    const buffer = new ArrayBuffer(8), view = new DataView(buffer);
    view.setBigUint64(0, BigInt("0x" + bits));
    this.value = view.getFloat64(0); this.bits = bits; Object.freeze(this);
  }
}
export class StringValue {
  constructor(points, namespaceName, namespaceHash) {
    this.points = Object.freeze([...points]);
    if (namespaceName !== undefined) {
      this.namespaceName = namespaceName;
      this.namespaceHash = namespaceHash;
    }
    Object.freeze(this);
  }
}
export class TextOutputBuffer {
  constructor() { this.points = []; this.first = null; }
}
class TemplateValue {
  constructor(strings, interpolations) {
    this.strings = strings; this.interpolations = interpolations;
    Object.freeze(this);
  }
}
class InterpolationValue {
  constructor(value, expression, conversion, formatSpec) {
    this.value = value; this.expression = expression; this.conversion = conversion; this.format_spec = formatSpec;
    Object.freeze(this);
  }
}
export const TEMPLATE_TYPE_NAMES = Object.freeze(["Template", "Interpolation", "TemplateIter"]);
export const GENERIC_ALIAS_ORIGINS = Object.freeze(["dict", "frozenset", "list", "set", "tuple", "type"]);
export const TYPE_EXPRESSION_MODULES = Object.freeze({
  GenericAlias: "types", Union: "typing", TypeAliasType: "typing",
  TypeVar: "typing", TypeVarTuple: "typing", ParamSpec: "typing",
  ParamSpecArgs: "typing", ParamSpecKwargs: "typing",
  _CallableGenericAlias: "collections.abc",
});
export class NoDefaultValue {}
export class TypeVarValue {
  constructor(name, bound, constraints, defaultValue, emptyConstraints, kind) {
    this.name = name;
    this.kind = kind;
    this.evaluators = {bound, constraints, default: defaultValue};
    this.cached = Object.create(null);
    if (emptyConstraints !== null) this.cached.constraints = emptyConstraints;
  }
}
export class ParamSpecPartValue {
  constructor(origin, part) {
    this.origin = origin;
    this.part = part;
    this.kind = part === "args" ? "ParamSpecArgs" : "ParamSpecKwargs";
    Object.freeze(this);
  }
}
export class GenericAliasValue {
  constructor(origin, args, parameters, unpacked = false, parameterList = false) {
    this.origin = origin;
    this.unpacked = unpacked;
    this.args = args;
    this.parameters = parameters;
    if (parameterList) this.parameterList = true;
    Object.freeze(this);
  }
}
class CallableAliasValue extends GenericAliasValue {}
class UnpackAliasValue extends GenericAliasValue {}
export class UnionValue {
  constructor(args, parameters) {
    this.args = args;
    this.parameters = parameters;
    Object.freeze(this);
  }
}
export class TypeAliasValue {
  constructor(name, evaluator, module, parameters) {
    this.name = name;
    this.evaluator = evaluator;
    this.module = module;
    this.parameters = parameters;
    this.cached = undefined;
  }
}
class ComplexValue {
  constructor(real, imag) { this.real = real; this.imag = imag; Object.freeze(this); }
}
class TupleValue {
  constructor(items) { this.items = Object.freeze([...items]); Object.freeze(this); }
}
class ListValue { constructor(items) { this.items = [...items]; } }
class SliceValue {
  constructor(start, stop, step) { this.start = start; this.stop = stop; this.step = step; Object.freeze(this); }
}
class DictValue {
  constructor(size = 0) {
    this.entries = []; this.version = 0; this.layoutVersion = 0; this.ownedKeys = false;
    this.capacity = 8;
    while (Math.floor(this.capacity * 2 / 3) < size) this.capacity *= 2;
    this.slots = 0; this.usable = Math.floor(this.capacity * 2 / 3);
  }
}
class SetValue {
  constructor(storage, frozen) { this.storage = storage; this.frozen = frozen; Object.freeze(this); }
}
class BinaryValue {
  constructor(items, mutable) { this.items = mutable ? [...items] : Object.freeze([...items]); this.mutable = mutable; }
}
class MemoryViewValue {
  constructor(owner, offset, stride, length, readonly) {
    this.owner = owner; this.offset = offset; this.stride = stride; this.length = length;
    this.readonly = readonly; this.released = false; this.cachedHash = null;
  }
}
class RangeValue {
  constructor(start, stop, step, length) {
    this.start = start; this.stop = stop; this.step = step; this.length = length; Object.freeze(this);
  }
}
export class IteratorValue {
  constructor(value, dictionaryKind = null, reverse = false, owner = value) {
    this.value = value; this.index = value instanceof RangeValue ? 0n : reverse ? value.slots - 1 : 0;
    if (owner !== value) this.owner = owner;
    if (dictionaryKind !== null) { this.dictionaryKind = dictionaryKind; this.reverse = reverse; }
    if (value instanceof DictValue || value instanceof SetValue) {
      const storage = value instanceof SetValue ? value.storage : value;
      this.remaining = storage.entries.length;
      this.size = storage.entries.length; this.version = storage.version;
    }
  }
}

const numeric = value => typeof value === "bigint" || typeof value === "boolean" || value instanceof FloatValue;
const integer = value => typeof value === "boolean" ? BigInt(value) : value;
const HASH_MODULUS = 2305843009213693951n;
const normalizedHash = value => {
  if (value < -9223372036854775808n || value > 9223372036854775807n) value %= HASH_MODULUS;
  return value === -1n ? -2n : value;
};
const sequence = value => value instanceof StringValue || value instanceof TupleValue || value instanceof ListValue || value instanceof BinaryValue;
const elements = value => value instanceof StringValue ? value.points : value.items;
const hashUnits = units => {
  let hash = 2166136261;
  for (const unit of units) hash = Math.imul(hash ^ unit, 16777619);
  return (hash >>> 0).toString(16);
};
const bitsOf = value => {
  if (Number.isNaN(value)) return "7ff8000000000000";
  const view = new DataView(new ArrayBuffer(8)); view.setFloat64(0, value);
  return view.getBigUint64(0).toString(16).padStart(16, "0");
};

export class ValueRuntime {
  constructor({charge = () => {}, fail = null, memory = null, numeric = false} = {}) {
    if (typeof numeric !== "boolean") throw new TypeError("Invalid numeric profile.");
    this.numeric = numeric;
    this.memory = memory;
    this.charge = charge;
    this.fail = fail || ((name, message, code = "PYTHON") => {
      const error = new Error(message); error.name = name; error.code = code; throw error;
    });
    this.nanIds = new WeakMap(); this.nextNan = 1;
    this.identityIds = new WeakMap(); this.nextIdentity = 1n;
    this.integerIdentityIds = new Map();
    this.borrowedViews = new WeakSet();
  }
  make(bytes, children, create) { return this.memory ? this.memory.allocate(bytes, children, create) : create(); }
  resize(value, bytes, children) { this.memory?.resize(value, bytes, children); }
  typeParameters(args) {
    const parameters = new Set();
    for (const item of args.items) {
      if (item instanceof TypeVarValue) parameters.add(item);
      else if (item instanceof GenericAliasValue || item instanceof UnionValue) {
        for (const parameter of item.parameters.items) {
          this.charge(1);
          parameters.add(parameter);
        }
      }
    }
    return this.tuple([...parameters]);
  }
  genericAlias(origin, index, isType) {
    const declaredAlias = origin instanceof TypeAliasValue;
    if (declaredAlias && !origin.parameters.items.length) this.fail("TypeError", "Only generic type aliases are subscriptable");
    const args = index instanceof TupleValue ? index : this.tuple([index]);
    this.charge(args.items.length + 1);
    if (args.items.some(item => !(item === null || item instanceof GenericAliasValue || item instanceof UnionValue || item instanceof TypeAliasValue ||
        item instanceof TypeVarValue || item instanceof EllipsisValue || item instanceof StringValue || isType(item) ||
        declaredAlias && (typeof item === "bigint" || typeof item === "boolean"))))
      this.fail("UnsupportedOperationError", "This generic alias argument is outside the adopted type-expression profile.", "UNSUPPORTED");
    return this.makeGenericAlias(origin, args);
  }
  unpackTypeDefault(value) {
    if (!(value instanceof GenericAliasValue && value.origin instanceof BuiltinValue && value.origin.name === "tuple"))
      this.fail("UnsupportedOperationError", "Starred defaults require a built-in tuple alias in this profile.", "UNSUPPORTED");
    return this.make(80, [value.origin, value.args, value.parameters],
      () => new GenericAliasValue(value.origin, value.args, value.parameters, true));
  }
  unpackTypeParameter(parameter, origin) {
    if (!(parameter instanceof TypeVarValue && parameter.kind === "TypeVarTuple"))
      this.fail("UnsupportedOperationError", "This unpacked type argument requires a TypeVarTuple.", "UNSUPPORTED");
    const args = this.tuple([parameter]);
    return this.make(80, [origin, args], () => new UnpackAliasValue(origin, args, args));
  }
  makeCallableAlias(origin, args) {
    const leave = this.memory?.enter(() => [origin, args]);
    try {
      const parameters = this.tuple([]);
      return this.make(80, [origin, args, parameters], () => new CallableAliasValue(origin, args, parameters));
    } finally { leave?.(); }
  }
  makeGenericAlias(origin, args, {parameterList = false} = {}) {
    const leave = this.memory?.enter(() => [origin, args], {charge: this.charge});
    try {
      const parameters = this.typeParameters(args);
      return this.make(80, [origin, args, parameters], () => new GenericAliasValue(origin, args, parameters, false, parameterList));
    } finally { leave?.(); }
  }
  typeUnion(left, right, noneType) {
    return this.makeTypeUnion([left, right], noneType);
  }
  makeTypeUnion(operands, noneType) {
    const args = [];
    for (const operand of operands) {
      const members = operand instanceof UnionValue ? operand.args.items : [operand ?? noneType];
      for (const item of members) {
        this.charge(1);
        if (!args.some(member => this.equal(member, item))) args.push(item);
      }
    }
    if (args.length === 1) return args[0];
    const members = this.tuple(args);
    const leave = this.memory?.enter(() => [members], {charge: this.charge});
    try {
      const parameters = this.typeParameters(members);
      return this.make(64, [members, parameters], () => new UnionValue(members, parameters));
    } finally { leave?.(); }
  }
  specializationDefault(receiver, count) {
    const parameters = receiver.parameters.items;
    const parameter = parameters.find(item => item.kind !== "TypeVar");
    if (!parameter) return parameters[count]?.evaluators.default ? parameters[count] : null;
    const omitted = parameter.kind === "TypeVarTuple" ? count === parameters.length - 1 : parameters.length === 1 && count === 0;
    return omitted && parameter.evaluators.default ? parameter : null;
  }
  variadicTupleTemplate(receiver) {
    const tuple = value => value instanceof GenericAliasValue && value.origin instanceof BuiltinValue && value.origin.name === "tuple";
    if (tuple(receiver)) return receiver;
    const [inner] = receiver.args.items;
    if (receiver instanceof GenericAliasValue && receiver.origin instanceof BuiltinValue && receiver.origin.name === "list" &&
        receiver.args.items.length === 1 && tuple(inner)) return inner;
    return null;
  }
  rebuildVariadicTuple(receiver, template, items) {
    const result = this.makeGenericAlias(template.origin, this.tuple(items));
    return receiver === template ? result : this.makeGenericAlias(receiver.origin, this.tuple([result]));
  }
  specializeTypeVarTuple(receiver, args, isType, noneType, defaultValue) {
    const parameters = receiver.parameters.items;
    const position = parameters.findIndex(parameter => parameter.kind === "TypeVarTuple");
    const pack = parameters[position];
    const declared = receiver instanceof GenericAliasValue && receiver.origin instanceof TypeAliasValue &&
      receiver.origin.parameters.items.length === 1 && receiver.origin.parameters.items[0].kind === "TypeVarTuple";
    const template = declared ? receiver : this.variadicTupleTemplate(receiver);
    const typeArguments = template?.args.items;
    if (!template || parameters.some(parameter => parameter !== pack && parameter.kind !== "TypeVar"))
      this.fail("UnsupportedOperationError", "This variadic alias specialization is outside the adopted profile.", "UNSUPPORTED");
    const required = parameters.length - 1;
    if (args.length < required) {
      this.fail("TypeError", "Too few arguments for " + this.typeExpressionText(receiver) +
        "; actual " + args.length + ", expected at least " + required);
    }
    if (typeArguments.includes(pack))
      this.fail("TypeError", "Substitution of bare TypeVarTuple is not supported");
    if (typeArguments.filter(item => item instanceof UnpackAliasValue && item.args.items[0] === pack).length !== 1 ||
        typeArguments.some(item => !(item instanceof TypeVarValue || item instanceof UnpackAliasValue || isType(item) || item === null)) ||
        args.some(item => !(isType(item) || item instanceof GenericAliasValue || item instanceof UnionValue || item === null)))
      this.fail("UnsupportedOperationError", "This variadic alias specialization is outside the adopted profile.", "UNSUPPORTED");
    const trailing = parameters.length - position - 1;
    const boundary = args.length - trailing;
    const substitutions = new Map(parameters.slice(0, position).map((item, index) => [item, args[index] ?? noneType]));
    for (let index = 0; index < trailing; index++) substitutions.set(parameters[position + 1 + index], args[boundary + index] ?? noneType);
    const middle = args.slice(position, boundary);
    if (defaultValue !== undefined) {
      if (!(defaultValue instanceof GenericAliasValue && defaultValue.unpacked &&
          defaultValue.args.items.every(item => isType(item) || item instanceof GenericAliasValue || item instanceof UnionValue)))
        this.fail("UnsupportedOperationError", "This omitted TypeVarTuple default is outside the adopted profile.", "UNSUPPORTED");
      middle.push(this.list(defaultValue.args.items));
    }
    const items = typeArguments.flatMap(item => item instanceof UnpackAliasValue ? middle : [substitutions.get(item) ?? item]);
    this.charge(typeArguments.length + args.length);
    return this.rebuildVariadicTuple(receiver, template, items);
  }
  specializeParamSpec(receiver, args, isType, noneType, defaultValue) {
    const [parameter] = receiver.parameters.items;
    const template = this.variadicTupleTemplate(receiver);
    const argumentsTemplate = template?.args.items;
    if (!template || receiver.parameters.items.length !== 1 || parameter.kind !== "ParamSpec" ||
        argumentsTemplate.filter(item => item === parameter).length !== 1 ||
        argumentsTemplate.some(item => item !== parameter && !isType(item)))
      this.fail("UnsupportedOperationError", "This ParamSpec alias specialization is outside the adopted profile.", "UNSUPPORTED");
    if (!args.length && defaultValue === undefined) this.fail("TypeError", "Too few arguments for " + this.typeExpressionText(receiver));
    const first = defaultValue === undefined ? args[0] : defaultValue;
    const sequence = first instanceof TupleValue || first instanceof ListValue;
    if (defaultValue !== undefined && !sequence)
      this.fail("UnsupportedOperationError", "This omitted ParamSpec default is outside the adopted profile.", "UNSUPPORTED");
    const items = sequence && args.length <= 1 ? first.items : args;
    if (items.some(item => item !== null && !isType(item)))
      this.fail("UnsupportedOperationError", "This ParamSpec argument is outside the adopted profile.", "UNSUPPORTED");
    this.charge(items.length + argumentsTemplate.length);
    const normalized = this.tuple(items.map(item => item ?? noneType));
    return this.rebuildVariadicTuple(receiver, template, argumentsTemplate.map(item => item === parameter ? normalized : item));
  }
  specializeType(receiver, args, isType, noneType, defaultValue) {
    const parameters = receiver.parameters.items;
    if (parameters.some(parameter => parameter.kind === "TypeVarTuple"))
      return this.specializeTypeVarTuple(receiver, args, isType, noneType, defaultValue);
    if (parameters.some(parameter => parameter.kind === "ParamSpec"))
      return this.specializeParamSpec(receiver, args, isType, noneType, defaultValue);
    if (!parameters.length) this.fail("TypeError", this.typeExpressionText(receiver) + " is not a generic class");
    if (args.length !== parameters.length) {
      const few = args.length < parameters.length;
      const expected = few ? "at least " + (args.length + 1) : parameters.length;
      this.fail("TypeError", "Too " + (few ? "few" : "many") + " arguments for " + this.typeExpressionText(receiver) +
        "; actual " + args.length + ", expected " + expected);
    }
    const substitutions = new Map();
    for (const [index, item] of args.entries()) {
      this.charge(1);
      if (!(item === null || item instanceof GenericAliasValue || item instanceof UnionValue || item instanceof TypeAliasValue ||
          item instanceof TypeVarValue || isType(item) || typeof item === "bigint" || typeof item === "boolean"))
        this.fail("UnsupportedOperationError", "This type parameter substitution is outside the adopted profile.", "UNSUPPORTED");
      substitutions.set(parameters[index], item ?? noneType);
    }
    const substitute = (part, depth) => {
      this.depth(depth);
      this.charge(1);
      if (part instanceof TypeVarValue) return substitutions.get(part);
      if (!(part instanceof GenericAliasValue || part instanceof UnionValue) || !part.parameters.items.length) return part;
      const items = [];
      const leave = this.memory?.enter(() => items, {charge: this.charge});
      try {
        for (const item of part.args.items) items.push(substitute(item, depth + 1));
        if (part instanceof UnionValue) return this.makeTypeUnion(items, noneType);
        const alias = this.makeGenericAlias(part.origin, this.tuple(items));
        return part.unpacked ? this.unpackTypeDefault(alias) : alias;
      } finally { leave?.(); }
    };
    return substitute(receiver, 0);
  }
  typeExpressionText(value, depth = 0) {
    this.depth(depth);
    this.charge(1);
    if (value instanceof TypeAliasValue || value instanceof TypeVarValue) return this.text(value.name);
    if (value instanceof CallableAliasValue) {
      const items = value.args.items;
      const render = part => this.typeExpressionText(part, depth + 1);
      const parameters = items[0] instanceof EllipsisValue ? "..." :
        "[" + items.slice(0, -1).map(render).join(", ") + "]";
      const text = this.typeExpressionText(value.origin, depth + 1) + "[" + parameters + ", " + render(items.at(-1)) + "]";
      this.limit(text.length <= VALUE_LIMITS.text, "Callable alias representation length budget exceeded.");
      this.charge(text.length);
      return text;
    }
    if (value instanceof TupleValue) {
      const parts = value.items.map(item => {
        if (item instanceof BuiltinValue) return "<class '" + item.name + "'>";
        if (item instanceof ClassValue) return "<class '" + this.typeExpressionText(item, depth + 1) + "'>";
        return this.typeExpressionText(item, depth + 1);
      });
      const length = parts.reduce((size, part) => size + part.length + 2, 2);
      this.limit(length <= VALUE_LIMITS.text, "Type argument tuple representation length budget exceeded.");
      this.charge(length);
      return "(" + parts.join(", ") + (parts.length === 1 ? "," : "") + ")";
    }
    if (value instanceof ListValue) {
      const parts = value.items.map(item => this.typeExpressionText(item, depth + 1));
      const length = parts.reduce((total, part) => total + part.length + 2, 2);
      this.limit(length <= VALUE_LIMITS.text, "Type argument list representation length budget exceeded.");
      this.charge(length);
      return "[" + parts.join(", ") + "]";
    }
    if (value instanceof GenericAliasValue) {
      const classOrigin = value.origin instanceof ClassValue;
      const name = value.origin instanceof TypeAliasValue ? this.text(value.origin.name) :
        classOrigin ? this.typeExpressionText(value.origin, depth + 1) : value.origin.name;
      const parts = value.args.items.map(item => {
        if (value.parameterList && item instanceof TupleValue)
          return "[" + item.items.map(type => this.typeExpressionText(type, depth + 1)).join(", ") + "]";
        if (classOrigin && item instanceof BuiltinValue && item.name === "NoneType") return "NoneType";
        return this.typeExpressionText(item, depth + 1);
      });
      const length = parts.reduce((total, part) => total + part.length + 2, name.length + 2 + Number(value.unpacked));
      this.limit(length <= VALUE_LIMITS.text, "Generic alias representation length budget exceeded.");
      this.charge(length);
      return (value.unpacked ? "*" : "") + name + "[" + (parts.length ? parts.join(", ") : "()") + "]";
    }
    if (value instanceof UnionValue) {
      const parts = value.args.items.map(item => item instanceof BuiltinValue && item.name === "NoneType" ?
        "None" : this.typeExpressionText(item, depth + 1));
      const length = parts.reduce((total, part) => total + part.length + 3, -3);
      this.limit(length <= VALUE_LIMITS.text, "Union representation length budget exceeded.");
      this.charge(length);
      return parts.join(" | ");
    }
    if (value instanceof BuiltinValue) {
      if (value.name === "NoneType") return "None";
      const module = TYPE_EXPRESSION_MODULES[value.name];
      return module ? module + "." + value.name : value.name;
    }
    if (value instanceof ClassValue) {
      const name = this.text(value.identityQualname) ?? value.qualname;
      return value.module === "builtins" ? name : value.module + "." + name;
    }
    if (value instanceof EllipsisValue) return "...";
    return this.text(this.repr(value));
  }
  isTemplate(value) { return value instanceof TemplateValue; }
  isInterpolation(value) { return value instanceof InterpolationValue; }
  isTemplateValue(value) { return this.isTemplate(value) || this.isInterpolation(value); }
  interpolation(value, expression, conversion, formatSpec) {
    return this.make(96, [value, expression, conversion, formatSpec],
      () => new InterpolationValue(value, expression, conversion, formatSpec));
  }
  template(parts, payload = value => value, typeName = value => this.typeName(value)) {
    this.limit(parts.length <= VALUE_LIMITS.items, "Template part budget exceeded.");
    const strings = [], interpolations = [];
    let pending = [], literal = null;
    const leave = this.memory?.enter(() => [...parts, ...strings, ...interpolations, literal], {charge: this.charge});
    const flush = () => {
      const text = pending.length === 1 ? pending[0] : this.joinStringParts(pending.map(payload));
      strings.push(text);
      pending = [];
    };
    try {
      for (const part of parts) {
        this.charge(1);
        if (this.isInterpolation(part)) { flush(); interpolations.push(part); }
        else if (this.isString(payload(part))) pending.push(part);
        else this.fail("TypeError", "Template.__new__ *args need to be of type 'str' or 'Interpolation', got " + typeName(part));
      }
      flush();
      literal = this.tuple(strings);
      const dynamic = this.tuple(interpolations);
      return this.make(80, [literal, dynamic], () => new TemplateValue(literal, dynamic));
    } finally { leave?.(); }
  }
  templateAttribute(value, name) {
    if (this.isTemplate(value)) {
      if (name === "values") return value.interpolations.items.length ?
        this.tuple(value.interpolations.items.map(item => item.value)) : value.interpolations;
      if (name === "strings" || name === "interpolations") return value[name];
    } else if (["value", "expression", "conversion", "format_spec"].includes(name)) return value[name];
    this.fail("AttributeError", "'string.templatelib." + this.typeName(value) + "' object has no attribute '" + name + "'");
  }
  templateAdd(left, right, typeName, payload = value => value) {
    if (this.isTemplate(left) && this.isTemplate(right)) {
      const parts = [];
      for (const source of [left, right]) {
        for (let index = 0; index < source.interpolations.items.length; index++)
          parts.push(source.strings.items[index], source.interpolations.items[index]);
        parts.push(source.strings.items.at(-1));
      }
      return this.template(parts, payload);
    }
    const template = "string.templatelib.Template";
    if (this.isTemplate(left))
      this.fail("TypeError", 'can only concatenate ' + template + ' (not "' + typeName(right) + '") to ' + template);
    if (this.isString(payload(left)))
      this.fail("TypeError", 'can only concatenate str (not "' + template + '") to str');
    this.fail("TypeError", "unsupported operand type(s) for +: '" + typeName(left) + "' and '" + template + "'");
  }
  limit(condition, message) {
    if (!condition) this.fail("ExecutionLimitError", message, "BUDGET");
  }
  depth(depth) { this.limit(depth <= VALUE_LIMITS.depth, "Value nesting exceeds 32."); }
  int(value) {
    this.limit(value.toString().replace(/^-/, "").length <= VALUE_LIMITS.digits, "Integer digit budget exceeded.");
    return this.memory ? this.memory.primitive(value) : value;
  }
  jsonQuote(value, ensureAscii = false) {
    const result = [34];
    const chargePoints = count => {
      this.charge(count);
      this.limit(result.length + count < VALUE_LIMITS.text, "JSON string exceeds the text budget.");
    };
    const shortEscapes = new Map([[8, 98], [9, 116], [10, 110], [12, 102], [13, 114], [34, 34], [92, 92]]);
    const appendHex = point => {
      chargePoints(6);
      const digits = point.toString(16).padStart(4, "0");
      result.push(92, 117, ...Array.from(digits, digit => digit.charCodeAt(0)));
    };
    for (const point of value.points) {
      const short = shortEscapes.get(point);
      if (short !== undefined) {
        chargePoints(2);
        result.push(92, short);
      } else if (point < 32 || ensureAscii && point >= 127) {
        if (point <= 65535) appendHex(point);
        else {
          const supplementary = point - 65536;
          appendHex(0xd800 + (supplementary >> 10));
          appendHex(0xdc00 + (supplementary & 1023));
        }
      } else {
        chargePoints(1);
        result.push(point);
      }
    }
    result.push(34);
    return this.string(result);
  }
  float(value) { return this.make(64, [], () => new FloatValue(bitsOf(value))); }
  complex(real, imag) { return this.make(80, [], () => new ComplexValue(real, imag)); }
  isFloat(value) { return value instanceof FloatValue; }
  isComplex(value) { return value instanceof ComplexValue; }
  isRange(value) { return value instanceof RangeValue; }
  range(args) {
    if (!args.length || args.length > 3 || args.some(value => !["bigint", "boolean"].includes(typeof value)))
      this.fail("TypeError", "range() requires one to three integer arguments");
    const parts = args.map(integer), start = parts.length === 1 ? 0n : parts[0],
      stop = parts.length === 1 ? parts[0] : parts[1], step = parts.length === 3 ? parts[2] : 1n;
    if (step === 0n) this.fail("ValueError", "range() arg 3 must not be zero");
    this.charge(parts.reduce((size, value) => size + value.toString().length, 1));
    const distance = step > 0n ? stop - start : start - stop, stride = step > 0n ? step : -step;
    this.charge(distance.toString().length * stride.toString().length);
    const length = this.int(distance <= 0n ? 0n : (distance - 1n) / stride + 1n);
    return this.make(112, [start, stop, step, length], () => new RangeValue(start, stop, step, length));
  }
  rangeSearchIndex(value, key) {
    key = integer(key);
    if (typeof key !== "bigint" || value.length === 0n) return -1n;
    this.charge(key.toString().length + value.start.toString().length + value.step.toString().length);
    const offset = key - value.start;
    if (offset % value.step !== 0n) return -1n;
    const index = offset / value.step;
    return index >= 0n && index < value.length ? index : -1n;
  }
  rangeAttribute(value, name) {
    this.charge(1);
    if (["start", "stop", "step"].includes(name)) return value[name];
    this.fail("UnsupportedOperationError", "This range attribute requires a later sequence stage.", "UNSUPPORTED");
  }
  complexAttribute(value, name) {
    if (["real", "imag"].includes(name)) return this.float(value[name]);
    this.fail("UnsupportedOperationError", "This complex attribute requires a later numeric stage.", "UNSUPPORTED");
  }
  complexConstructor(args) {
    if (!args.length) return this.complex(0, 0);
    const first = args[0];
    if (args.length === 1) {
      if (first instanceof ComplexValue) return first;
      if (first instanceof StringValue) return this.complex(...parseComplex(this.text(first), {charge:this.charge,fail:this.fail}));
      return this.complex(this.number(first), 0);
    }
    const second = args[1];
    if (first instanceof StringValue || second instanceof StringValue) this.fail("TypeError", "complex() with two arguments requires numbers");
    const real = first instanceof ComplexValue ? first.real : this.number(first);
    const imag = second instanceof ComplexValue ? second.real : this.number(second);
    return this.complex(second instanceof ComplexValue ? real - second.imag : real,
      first instanceof ComplexValue ? first.imag + imag : imag);
  }
  isPrimitive(value, name) {
    return name === "int" ? typeof value === "bigint" || typeof value === "boolean" :
      name === "bool" ? typeof value === "boolean" : name === "complex" ? value instanceof ComplexValue : name === "float" && value instanceof FloatValue;
  }
  realConstructor(name, args, explicitBase = false) {
    const value = args.length ? args[0] : 0n, controls = {charge:this.charge, fail:this.fail, digits:VALUE_LIMITS.digits};
    if (name === "int") {
      let base = 10n;
      if (explicitBase) {
        base = args[1];
        if (!["bigint", "boolean"].includes(typeof base)) this.fail("TypeError", "int() base must be an integer");
        base = integer(base);
        if (base !== 0n && (base < 2n || base > 36n)) this.fail("ValueError", "int() base must be 0 or 2-36");
        if (!(value instanceof StringValue)) this.fail("TypeError", "int() cannot convert a non-string with explicit base");
      }
      if (value instanceof StringValue) return this.int(parseInteger(this.text(value), Number(base), controls));
      if (value instanceof FloatValue) {
        if (Number.isNaN(value.value)) this.fail("ValueError", "cannot convert float NaN to integer");
        if (!Number.isFinite(value.value)) this.fail("OverflowError", "cannot convert float infinity to integer");
        this.charge(1075); return this.int(BigInt(Math.trunc(value.value)));
      }
      if (["bigint", "boolean"].includes(typeof value)) return this.int(integer(value));
    } else {
      if (value instanceof FloatValue) return value;
      if (value instanceof StringValue) return this.float(parseReal(this.text(value), controls));
      if (["bigint", "boolean"].includes(typeof value)) return this.float(this.number(value));
    }
    this.fail("TypeError", name + "() argument has an unsupported type");
  }
  string(points) {
    this.limit(points.length <= VALUE_LIMITS.text, "String length budget exceeded.");
    this.charge(points.length + 1); return this.make(64 + 4 * points.length, [], () => new StringValue(points));
  }
  namespaceName(name) {
    const codepoints = () => Array.from(name, char => char.codePointAt(0));
    if (!this.memory) return this.string(codepoints());
    this.charge(1);
    // Account for the arena's index as part of the name's allocation.
    return this.memory.namespaceName(name, () => {
      const points = codepoints();
      this.limit(points.length <= VALUE_LIMITS.text, "String length budget exceeded.");
      this.charge(points.length);
      const hash = this.stringScalarHash(points);
      return this.make(104 + 4 * points.length + 2 * name.length, [], () => new StringValue(points, name, hash));
    });
  }
  joinStringParts(parts) {
    const length = parts.reduce((total, part) => total + part.points.length, 0);
    this.limit(length <= VALUE_LIMITS.text, "String length budget exceeded.");
    this.charge(length);
    const points = [];
    for (const part of parts) for (const point of part.points) points.push(point);
    return this.string(points);
  }
  text(value) {
    if (!(value instanceof StringValue)) return null;
    this.charge(value.points.length + 1);
    return value.points.map(point => String.fromCodePoint(point)).join("");
  }
  isString(value) { this.charge(1); return value instanceof StringValue; }
  stripText(receiver, chars, exact, side) {
    const points = receiver.points;
    let matches = pythonWhitespace;
    if (chars !== null) {
      this.charge(chars.points.length);
      const characters = new Set(chars.points);
      matches = point => characters.has(point);
    }
    let start = 0, end = points.length;
    while (side !== "rstrip" && start < end) {
      this.charge(1);
      if (!matches(points[start])) break;
      start++;
    }
    while (side !== "lstrip" && end > start) {
      this.charge(1);
      if (!matches(points[end - 1])) break;
      end--;
    }
    return exact && start === 0 && end === points.length ? receiver : this.string(points.slice(start, end));
  }
  *sequenceMatches(points, needle, start, end, reverse = false) {
    if (needle.length > end - start) return;
    if (!needle.length) {
      for (let index = 0; index <= end - start; index++) {
        this.charge(1);
        yield reverse ? end - index : start + index;
      }
      return;
    }
    // Prefix lengths keep searches linear even for repetitive inputs.
    const prefix = new Uint32Array(needle.length);
    const patternAt = index => needle[reverse ? needle.length - 1 - index : index];
    const advance = (matched, point) => {
      this.charge(1);
      while (matched && patternAt(matched) !== point) {
        this.charge(1);
        matched = prefix[matched - 1];
      }
      return patternAt(matched) === point ? matched + 1 : matched;
    };
    for (let i = 1; i < needle.length; i++) prefix[i] = advance(prefix[i - 1], patternAt(i));
    let matched = 0;
    for (let index = 0; index < end - start; index++) {
      const cursor = reverse ? end - 1 - index : start + index;
      matched = advance(matched, points[cursor]);
      if (matched === needle.length) {
        yield reverse ? cursor : cursor + 1 - matched;
        matched = 0;
      }
    }
  }
  textMakeTranslation(from, to, deleted) {
    if (from.points.length !== to.points.length)
      this.fail("ValueError", "the first two maketrans arguments must have equal length");
    const entries = new Map();
    const remember = (point, replacement) => {
      this.charge(1);
      this.limit(entries.has(point) || entries.size < VALUE_LIMITS.items, "Container length budget exceeded.");
      entries.set(point, replacement);
    };
    for (let index = 0; index < from.points.length; index++) remember(from.points[index], to.points[index]);
    for (const point of deleted?.points ?? []) remember(point, null);
    return this.dict([...entries].map(([point, replacement]) =>
      [this.int(BigInt(point)), replacement === null ? null : this.int(BigInt(replacement))]));
  }
  textCaseMapping(value, name, exact) {
    const points = value.points;
    if (exact && points.length === 0) return value;
    if (name === "lower") {
      this.charge(points.length);
      if (points.every(point => point < 128)) return this.string(points.map(lowerByte));
    }
    const result = [], charge = amount => this.charge(amount);
    const contextual = name !== "upper" && name !== "casefold";
    let previousCased = false, precededByCased = false;
    for (let index = 0; index < points.length; index++) {
      const point = points[index];
      const flags = contextual ? unicodeStringFlags(point, charge) : 0;
      let mapping = name;
      if (name === "capitalize") mapping = index === 0 ? "title" : "lower";
      else if (name === "title") mapping = previousCased ? "lower" : "title";
      else if (name === "swapcase") {
        if (flags & STRING_PROPERTY_MASKS.isupper) mapping = "lower";
        else if (flags & STRING_PROPERTY_MASKS.islower) mapping = "upper";
        else mapping = null;
      }
      const finalSigma = mapping === "lower" && point === 0x3a3 && precededByCased &&
        !this.followingCased(points, index + 1, charge);
      const mapped = finalSigma ? [0x3c2] : mapping === null ? null : unicodeCaseMapping(point, mapping, charge);
      if (mapped) this.appendTextRange(result, mapped);
      else {
        this.limit(result.length < VALUE_LIMITS.text, "String length budget exceeded.");
        this.charge(1);
        result.push(point);
      }
      previousCased = (flags & TEXT_CASED_MASK) !== 0;
      if (contextual && !unicodeCaseIgnorable(point, charge)) precededByCased = previousCased;
    }
    return this.string(result);
  }
  followingCased(points, start, charge) {
    for (let index = start; index < points.length; index++) {
      const point = points[index];
      if (!unicodeCaseIgnorable(point, charge))
        return (unicodeStringFlags(point, charge) & TEXT_CASED_MASK) !== 0;
    }
    return false;
  }
  textPredicate(value, name) {
    const points = value.points;
    const charge = amount => this.charge(amount);
    if (name === "isprintable") return points.every(point => isPrintable(point, charge));
    if (points.length === 0) return name === "isascii";
    if (TEXT_CASE_PREDICATES.has(name)) return this.textCasePredicate(points, name, charge);
    if (Object.hasOwn(STRING_PROPERTY_MASKS, name)) {
      const mask = STRING_PROPERTY_MASKS[name];
      return points.every(point => (unicodeStringFlags(point, charge) & mask) !== 0);
    }
    const matches = name === "isascii" ? point => point < 128 :
      name === "isspace" ? pythonWhitespace :
      (point, index) => index === 0 ? isIdentifierStart(point) : isIdentifierContinue(point);
    return points.every((point, index) => {
      this.charge(1);
      return matches(point, index);
    });
  }
  textCasePredicate(points, name, charge) {
    let sawCased = false, previousCased = false;
    for (const point of points) {
      const flags = unicodeStringFlags(point, charge);
      const cased = (flags & TEXT_CASED_MASK) !== 0;
      if (cased) {
        const expected = name === "istitle" && previousCased ? STRING_PROPERTY_MASKS.islower : STRING_PROPERTY_MASKS[name];
        if (!(flags & expected)) return false;
        sawCased = true;
      }
      previousCased = cased;
    }
    return sawCased;
  }
  textHasAffix(receiver, affix, lower, upper, suffix) {
    return this.hasAffix(receiver.points, {items: affix.points, start: 0, length: affix.points.length}, lower, upper, suffix);
  }
  hasAffix(items, affix, lower, upper, suffix) {
    this.charge(1);
    const length = BigInt(items.length);
    const relative = index => index < -length ? 0n : index < 0n ? index + length : index;
    const start = relative(lower), stop = upper === null ? length : relative(upper);
    const end = stop > length ? length : stop;
    const size = BigInt(affix.length);
    if (size > end - start) return false;
    const offset = Number(suffix ? end - size : start);
    for (let index = 0; index < affix.length; index++) {
      this.charge(1);
      if (items[offset + index] !== affix.items[affix.start + index]) return false;
    }
    return true;
  }
  sequenceSearch(items, needle, lower, upper, name, missingMessage) {
    const length = BigInt(items.length);
    const relative = index => index < -length ? 0n : index < 0n ? index + length : index;
    const start = relative(lower), stop = relative(upper ?? length);
    const end = stop > length ? length : stop;
    const reverse = name === "rfind" || name === "rindex";
    if (name === "count" && needle.length === 0 && start <= end) return this.int(end - start + 1n);
    const matches = this.sequenceMatches(items, needle, Number(start > length ? length + 1n : start), Number(end), reverse);
    if (name === "count") {
      let count = 0n;
      for (const match of matches) count++;
      return this.int(count);
    }
    const match = matches.next().value;
    if (match === undefined && (name === "index" || name === "rindex"))
      this.fail("ValueError", missingMessage);
    return this.int(BigInt(match ?? -1));
  }
  appendTextRange(result, points, start = 0, end = points.length) {
    this.limit(result.length + end - start <= VALUE_LIMITS.text, "String length budget exceeded.");
    this.charge(end - start);
    for (let cursor = start; cursor < end; cursor++) result.push(points[cursor]);
  }
  replaceText(receiver, oldText, newText, count, exact, same) {
    const points = receiver.points;
    const unchanged = () => exact ? receiver : this.string(points);
    if (same || count === 0n) return unchanged();
    const result = [];
    let offset = 0, changed = false;
    for (const match of this.sequenceMatches(points, oldText.points, 0, points.length)) {
      this.appendTextRange(result, points, offset, match);
      this.appendTextRange(result, newText.points);
      offset = match + oldText.points.length;
      changed = true;
      if (count > 0n && --count === 0n) break;
    }
    if (!changed) return unchanged();
    this.appendTextRange(result, points, offset);
    return this.string(result);
  }
  textSplitRanges(points, separator, count, reverse) {
    return this.splitRanges(points, separator?.points ?? null, count, reverse, pythonWhitespace);
  }
  isBinary(value) { return value instanceof BinaryValue; }
  isView(value) { return value instanceof MemoryViewValue; }
  supportsContiguousExport(value) { return !value.released && (value.length === 1 || value.stride === 1n); }
  liveView(value) { if (value.released) this.fail("ValueError", "operation forbidden on released memoryview object"); }
  checkBufferResize(owner) {
    if (this.memory?.liveValues(MemoryViewValue).some(view => !view.released && view.owner === owner)) this.fail("BufferError", "Existing exports of data: object cannot be re-sized");
  }
  view(owner, readonly = null) {
    if (owner instanceof InstanceValue && owner.nativePayload instanceof BinaryValue) {
      const payload = owner.nativePayload;
      return this.viewValue(payload, 0n, 1n, payload.items.length, readonly ?? !payload.mutable, owner);
    }
    if (owner instanceof MemoryViewValue) {
      this.liveView(owner); return this.viewValue(owner.owner, owner.offset, owner.stride, owner.length, readonly ?? owner.readonly, owner.sourceObject);
    }
    if (!(owner instanceof BinaryValue)) this.fail("TypeError", "memoryview requires an adopted bytes-like object");
    return this.viewValue(owner, 0n, 1n, owner.items.length, readonly ?? !owner.mutable);
  }
  viewValue(owner, offset, stride, length, readonly, sourceObject = null) {
    this.charge(1); return this.make(112 + (sourceObject ? 8 : 0), [owner, ...(sourceObject ? [sourceObject] : [])], () => {
      const view = new MemoryViewValue(owner, offset, stride, length, readonly); if (sourceObject) view.sourceObject = sourceObject; return view;
    });
  }
  borrowView(value) {
    if (!(value instanceof MemoryViewValue)) return this.view(value);
    this.liveView(value);
    // The transient export roots the source view across owned callbacks.
    const borrow = this.viewValue(value.owner, value.offset, value.stride, value.length, value.readonly, value);
    this.borrowedViews.add(value);
    return borrow;
  }
  viewItems(value) {
    this.liveView(value); const items = [];
    for (let index = 0; index < value.length; index++) { this.charge(1); items.push(value.owner.items[Number(value.offset + value.stride * BigInt(index))]); }
    return items;
  }
  viewMethod(name) {
    if (["release", "tobytes", "tolist", "toreadonly", "hex", "__enter__", "__exit__"].includes(name)) return true;
    if (["cast", "count", "index"].includes(name))
      this.fail("UnsupportedOperationError", "This buffer-view API requires a later value stage.", "UNSUPPORTED");
    return false;
  }
  viewAttribute(value, name) {
    this.liveView(value); this.charge(1);
    if (name === "obj") return value.sourceObject ?? value.owner;
    if (name === "readonly") return value.readonly;
    if (name === "format") return this.string([66]);
    if (["itemsize", "ndim"].includes(name)) return 1n;
    if (name === "nbytes") return this.int(BigInt(value.length));
    if (name === "shape") return this.tuple([this.int(BigInt(value.length))]);
    if (name === "strides") return this.tuple([this.int(value.stride)]);
    if (name === "suboffsets") return this.tuple([]);
    if (["contiguous", "c_contiguous", "f_contiguous"].includes(name)) return value.length === 1 || value.stride === 1n;
    this.fail("AttributeError", "memoryview has no attribute '" + name + "'");
  }
  releaseView(value) {
    if (value.released) return null;
    if (this.borrowedViews.has(value)) {
      const exports = this.memory?.liveValues(MemoryViewValue).filter(view => !view.released && view.sourceObject === value).length ?? 0;
      if (exports) this.fail("BufferError", "memoryview has " + exports + " exported buffer" + (exports === 1 ? "" : "s"));
      this.borrowedViews.delete(value);
    }
    this.charge(1); this.resize(value, 112, []); value.owner = null; if (value.sourceObject) value.sourceObject = null; value.released = true; return null;
  }
  binaryValue(items, mutable = false) {
    this.limit(items.length <= VALUE_LIMITS.text, "Binary length budget exceeded."); this.charge(items.length + 1);
    return this.make(64 + items.length, [], () => new BinaryValue(items, mutable));
  }
  binaryCount(count, mutable = false) {
    count = integer(count);
    if (typeof count !== "bigint") this.fail("TypeError", "Binary length requires an integer");
    if (count < -9223372036854775808n || count > 9223372036854775807n) this.fail("OverflowError", "cannot fit count into an index-sized integer");
    if (count < 0n) this.fail("ValueError", "negative count");
    this.limit(count <= BigInt(VALUE_LIMITS.text), "Binary length budget exceeded.");
    return this.binaryValue(new Array(Number(count)).fill(0), mutable);
  }
  byte(value) {
    value = integer(value);
    if (typeof value !== "bigint") this.fail("TypeError", "A byte value requires an integer");
    if (value < 0n || value > 255n) this.fail("ValueError", "byte must be in range(0, 256)");
    return Number(value);
  }
  appendByte(value, item, checkExport = false) {
    const byte = this.byte(item);
    if (checkExport) this.checkBufferResize(value);
    this.limit(value.items.length < VALUE_LIMITS.text, "Binary length budget exceeded."); this.charge(1);
    this.resize(value, 65 + value.items.length, []); value.items.push(byte); return null;
  }
  checkBytearrayIndex(index) {
    if (index < -(1n << 63n) || index >= 1n << 63n)
      this.fail("OverflowError", "Python int too large to convert to C ssize_t");
  }
  popByte(value, index) {
    this.checkBytearrayIndex(index);
    const length = value.items.length;
    if (length === 0) this.fail("IndexError", "pop from empty bytearray");
    if (index < 0n) index += BigInt(length);
    if (index < 0n || index >= BigInt(length)) this.fail("IndexError", "pop index out of range");
    return this.removeByteAt(value, Number(index), true);
  }
  deleteByte(value, key, keyType = null) {
    const index = integer(key);
    if (typeof index !== "bigint")
      this.fail("TypeError", "bytearray indices must be integers or slices, not " + (keyType ?? this.typeName(key)));
    if (index < -(1n << 63n) || index >= 1n << 63n)
      this.fail("IndexError", "cannot fit '" + (keyType ?? this.typeName(key)) + "' into an index-sized integer");
    const length = BigInt(value.items.length), offset = index < 0n ? index + length : index;
    if (offset < 0n || offset >= length) this.fail("IndexError", "bytearray index out of range");
    return this.removeByteAt(value, Number(offset), false);
  }
  removeByte(value, item) {
    const byte = this.byte(item);
    this.charge(value.items.length);
    const position = value.items.indexOf(byte);
    if (position === -1) this.fail("ValueError", "value not found in bytearray");
    return this.removeByteAt(value, position, false);
  }
  removeByteAt(value, position, returnByte) {
    this.checkBufferResize(value);
    const length = value.items.length;
    this.charge(length - position);
    const result = returnByte ? this.int(BigInt(value.items[position])) : null;
    this.resize(value, 64 + (length - 1), []);
    value.items.splice(position, 1);
    return result;
  }
  insertByte(value, index, item) {
    const byte = this.byte(item);
    const length = value.items.length;
    const offset = index < 0n ? index + BigInt(length) : index;
    const position = offset < 0n ? 0 : offset > BigInt(length) ? length : Number(offset);
    this.checkBufferResize(value);
    this.limit(length < VALUE_LIMITS.text, "Binary length budget exceeded.");
    this.charge(length - position + 1);
    this.resize(value, 65 + length, []);
    value.items.splice(position, 0, byte);
    return null;
  }
  resizeBytes(value, size) {
    this.checkBytearrayIndex(size);
    if (size < 0n) this.fail("ValueError", "Can only resize to positive sizes, got " + size);
    const previous = value.items.length;
    if (size === BigInt(previous)) return null;
    this.checkBufferResize(value);
    this.limit(size <= BigInt(VALUE_LIMITS.text), "Binary length budget exceeded.");
    const next = Number(size);
    this.charge(Math.abs(next - previous));
    this.resize(value, 64 + next, []);
    value.items.length = next;
    if (next > previous) value.items.fill(0, previous);
    return null;
  }
  clearBytes(value) { return this.resizeBytes(value, 0n); }
  extendBytes(value, items, offset = 0, count = items.length) {
    if (!count) return null;
    this.checkBufferResize(value);
    const start = value.items.length;
    this.limit(start + count <= VALUE_LIMITS.text, "Binary length budget exceeded.");
    this.charge(count);
    this.resize(value, 64 + start + count, []);
    for (let index = 0; index < count; index++) value.items[start + index] = items[offset + index];
    return null;
  }
  concatBytesInPlace(value, source, valueType = "bytearray", sourceType = null) {
    // The operand's temporary buffer export blocks resizing when it is also the receiver.
    if (source === value && source.items.length)
      this.fail("BufferError", "Existing exports of data: object cannot be re-sized");
    if (source instanceof BinaryValue) this.extendBytes(value, source.items);
    else if (source instanceof MemoryViewValue && this.supportsContiguousExport(source))
      this.extendBytes(value, source.owner.items, Number(source.offset), source.length);
    else this.fail("TypeError", "can't concat " + (sourceType ?? this.typeName(source)) + " to " + valueType);
    return value;
  }
  repeatBytesInPlace(value, key, keyType = null) {
    const count = integer(key);
    if (typeof count !== "bigint")
      this.fail("TypeError", "'" + (keyType ?? this.typeName(key)) + "' object cannot be interpreted as an integer");
    if (count < -(1n << 63n) || count >= 1n << 63n)
      this.fail("OverflowError", "cannot fit '" + (keyType ?? this.typeName(key)) + "' into an index-sized integer");
    const previous = value.items.length, length = count <= 0n ? 0n : BigInt(previous) * count;
    if (length === BigInt(previous)) return value;
    if (length === 0n) {
      this.resizeBytes(value, 0n);
      return value;
    }
    this.checkBufferResize(value);
    this.limit(length <= BigInt(VALUE_LIMITS.text), "Binary length budget exceeded.");
    const next = Number(length);
    this.charge(next - previous);
    this.resize(value, 64 + next, []);
    for (let index = previous; index < next; index++) value.items[index] = value.items[index % previous];
    return value;
  }
  reverseBytes(value) {
    this.charge(value.items.length + 1);
    value.items.reverse();
    return null;
  }
  binaryMethod(value, name) {
    if (BINARY_ASCII_METHODS.has(name) || SEQUENCE_PADDING_METHODS.has(name) || SEQUENCE_SEARCH_METHODS.has(name)) return;
    if (["decode", "hex", "fromhex", "expandtabs", "splitlines", "maketrans", "translate", "join", "startswith", "endswith", "removeprefix", "removesuffix", "strip", "lstrip", "rstrip", "partition", "rpartition", "split", "rsplit", "replace"].includes(name) || value.mutable && ["append", "pop", "clear", "reverse", "resize", "insert", "remove", "copy", "extend"].includes(name)) return;
    this.fail("AttributeError", "Binary value has no attribute '" + name + "'");
  }
  binaryHex(value, separator, group) {
    const view = this.isView(value);
    if (view) this.liveView(value);
    const items = view ? value.owner.items : value.items;
    const length = view ? value.length : items.length;
    const width = separator === null ? 0 : Math.abs(group);
    const separators = width && length ? Math.floor((length - 1) / width) : 0;
    this.limit(2 * length + separators <= VALUE_LIMITS.text, "String length budget exceeded.");
    this.charge(length);
    const digits = "0123456789abcdef", points = [];
    let offset = view ? Number(value.offset) : 0;
    const stride = view ? Number(value.stride) : 1;
    for (let i = 0; i < length; i++, offset += stride) {
      if (width && i && (group < 0 ? i : length - i) % width === 0) points.push(separator);
      const byte = items[offset];
      points.push(digits.charCodeAt(byte >> 4), digits.charCodeAt(byte & 15));
    }
    return this.string(points);
  }
  contiguousBytes(value) {
    if (!this.isView(value)) return {items: value.items, start: 0, length: value.items.length};
    this.liveView(value);
    if (!this.supportsContiguousExport(value)) this.fail("BufferError", "memoryview: underlying buffer is not C-contiguous");
    return {items: value.owner.items, start: Number(value.offset), length: value.length};
  }
  binaryMakeTranslation(from, to) {
    if (from.length !== to.length) this.fail("ValueError", "maketrans arguments must have same length");
    this.charge(256 + from.length);
    const table = Array.from({length: 256}, (_, index) => index);
    for (let index = 0; index < from.length; index++) table[from.items[from.start + index]] = to.items[to.start + index];
    return this.binaryValue(table);
  }
  binaryAsciiMethod(value, name, exactBytes) {
    if (Object.hasOwn(BINARY_CASE_MAPPERS, name)) {
      if (exactBytes && value.items.length === 0) return value;
      this.charge(value.items.length);
      return this.binaryValue(value.items.map(BINARY_CASE_MAPPERS[name]), value.mutable);
    }
    if (BINARY_CASE_CHECKS.has(name)) return this.binaryCaseCheck(value.items, name);

    if (name !== "isascii" && value.items.length === 0) return false;
    const predicate = BINARY_ASCII_PREDICATES[name];
    for (const byte of value.items) {
      this.charge(1);
      if (!predicate(byte)) return false;
    }
    return true;
  }
  binaryCaseCheck(items, name) {
    let previousCased = false, sawCased = false;
    for (const byte of items) {
      this.charge(1);
      const upper = asciiUpper(byte), lower = asciiLower(byte);
      const cased = upper || lower;
      if (cased) {
        const expectedUpper = name === "isupper" || name === "istitle" && !previousCased;
        if (upper !== expectedUpper) return false;
        sawCased = true;
      }
      previousCased = cased;
    }
    return sawCased;
  }
  binarySliceResult(value, start, stop, preserveIdentity) {
    if (start === 0 && stop === value.items.length)
      return preserveIdentity ? value : this.binaryValue(value.items, value.mutable);
    return this.binaryValue(value.items.slice(start, stop), value.mutable);
  }
  binaryPad(value, name, width, fill, preserveIdentity) {
    const result = this.padSequence(value.items, name, width, fill, "Binary length budget exceeded.");
    return preserveIdentity && result === value.items ? value : this.binaryValue(result, value.mutable);
  }
  textPad(value, name, width, fill, exact) {
    const result = this.padSequence(value.points, name, width, fill, "String length budget exceeded.");
    return exact && result === value.points ? value : this.string(result);
  }
  padSequence(items, name, width, fill, limitMessage) {
    const length = items.length;
    if (width <= BigInt(length)) return items;
    this.limit(width <= BigInt(VALUE_LIMITS.text), limitMessage);
    const size = Number(width), padding = size - length;
    this.charge(size);
    const result = new Array(size).fill(fill);
    let offset = name === "ljust" ? 0 : padding;
    if (name === "center") offset = Math.floor(padding / 2) + (padding & size & 1);
    for (let index = 0; index < length; index++) result[offset + index] = items[index];
    if (name === "zfill" && (items[0] === 43 || items[0] === 45)) {
      result[0] = items[0];
      result[offset] = fill;
    }
    return result;
  }
  binaryRemoveAffix(value, affix, suffix, preserveIdentity) {
    const length = value.items.length;
    const removed = affix.length && this.hasAffix(value.items, affix, 0n, null, suffix) ? affix.length : 0;
    const start = suffix ? 0 : removed, stop = suffix ? length - removed : length;
    return this.binarySliceResult(value, start, stop, preserveIdentity);
  }
  binaryTrim(value, chars, name, preserveIdentity) {
    let start = 0, stop = value.items.length;
    if (chars?.length === 0) return this.binarySliceResult(value, start, stop, preserveIdentity);
    const selected = chars === null ? null : new Uint8Array(256);
    if (selected) {
      this.charge(selected.length + chars.length);
      for (let index = 0; index < chars.length; index++) selected[chars.items[chars.start + index]] = 1;
    }
    const trimmable = byte => {
      this.charge(1);
      return selected ? selected[byte] : binaryWhitespace(byte);
    };
    if (name !== "rstrip") while (start < stop && trimmable(value.items[start])) start++;
    if (name !== "lstrip") while (stop > start && trimmable(value.items[stop - 1])) stop--;
    return this.binarySliceResult(value, start, stop, preserveIdentity);
  }
  binaryReplace(value, oldBytes, newBytes, count, preserveIdentity) {
    const items = value.items;
    const unchanged = () => this.binarySliceResult(value, 0, items.length, preserveIdentity);
    if (count === 0n || (!oldBytes.length && !newBytes.length)) return unchanged();
    const result = [];
    const append = (source, start, stop) => {
      const length = stop - start;
      this.limit(result.length + length <= VALUE_LIMITS.text, "Binary length budget exceeded.");
      this.charge(length);
      for (let index = start; index < stop; index++) result.push(source[index]);
    };
    let offset = 0, changed = false;
    for (const match of this.sequenceMatches(items, oldBytes, 0, items.length)) {
      append(items, offset, match);
      append(newBytes, 0, newBytes.length);
      offset = match + oldBytes.length;
      changed = true;
      if (count > 0n && --count === 0n) break;
    }
    if (!changed) return unchanged();
    append(items, offset, items.length);
    return this.binaryValue(result, value.mutable);
  }
  binaryExpandTabs(value, tabsize, exactBytes) {
    if (exactBytes && value.items.length === 0) return value;
    const result = this.expandTabs(value.items, tabsize, "Binary length budget exceeded.");
    return this.binaryValue(result, value.mutable);
  }
  textExpandTabs(value, tabsize, exact) {
    const result = this.expandTabs(value.points, tabsize, "String length budget exceeded.");
    return exact && result === value.points ? value : this.string(result);
  }
  expandTabs(items, tabsize, limitMessage) {
    const result = [];
    let lineStart = 0, changed = false;
    for (const point of items) {
      this.charge(1);
      if (point === 9) {
        changed = true;
        if (tabsize <= 0) continue;
        const start = result.length, spaces = tabsize - (start - lineStart) % tabsize;
        this.limit(start + spaces <= VALUE_LIMITS.text, limitMessage);
        this.charge(spaces);
        result.length = start + spaces;
        result.fill(32, start);
      } else {
        this.limit(result.length < VALUE_LIMITS.text, limitMessage);
        result.push(point);
        if (binaryLineBreak(point)) lineStart = result.length;
      }
    }
    return changed ? result : items;
  }
  binaryLineRanges(items, keepends) {
    return this.lineRanges(items, keepends, binaryLineBreak);
  }
  textLineRanges(points, keepends) {
    return this.lineRanges(points, keepends, textLineBreak);
  }
  *lineRanges(items, keepends, isLineBreak) {
    let start = 0;
    for (let index = 0; index < items.length; index++) {
      this.charge(1);
      const newline = items[index];
      if (!isLineBreak(newline)) continue;
      const stop = index;
      if (newline === 13 && items[index + 1] === 10) {
        this.charge(1);
        index++;
      }
      yield [start, keepends ? index + 1 : stop];
      start = index + 1;
    }
    if (start < items.length) yield [start, items.length];
  }
  binarySplitRanges(items, separator, maxsplit, reverse) {
    return this.splitRanges(items, separator, maxsplit, reverse, binaryWhitespace);
  }
  *splitRanges(items, separator, maxsplit, reverse, isWhitespace) {
    const length = items.length;
    let remaining = maxsplit < 0n ? Infinity : Number(maxsplit);
    if (separator !== null) {
      if (!separator.length) this.fail("ValueError", "empty separator");
      let start = 0, stop = length;
      if (remaining) for (const match of this.sequenceMatches(items, separator, 0, length, reverse)) {
        if (reverse) {
          yield [match + separator.length, stop];
          stop = match;
        } else {
          yield [start, match];
          start = match + separator.length;
        }
        if (--remaining === 0) break;
      }
      yield [start, stop];
      return;
    }
    const whitespaceAt = index => {
      this.charge(1);
      return isWhitespace(items[reverse ? length - index - 1 : index]);
    };
    for (let cursor = 0; cursor < length;) {
      while (cursor < length && whitespaceAt(cursor)) cursor++;
      if (cursor === length) break;
      const start = cursor;
      if (remaining === 0) cursor = length;
      else while (cursor < length && !whitespaceAt(cursor)) cursor++;
      yield reverse ? [length - cursor, length - start] : [start, cursor];
      if (remaining-- === 0) break;
    }
  }
  binaryJoin(separator, parts) {
    const length = parts.reduce((count, part) => count + part.length, Math.max(0, parts.length - 1) * separator.items.length);
    this.limit(length <= VALUE_LIMITS.text, "Binary length budget exceeded.");
    this.charge(parts.length + length);
    const result = new Array(length);
    let position = 0;
    for (let index = 0; index < parts.length; index++) {
      if (index) for (const byte of separator.items) result[position++] = byte;
      const {items, start, length: size} = parts[index];
      for (let offset = 0; offset < size; offset++) result[position++] = items[start + offset];
    }
    return this.binaryValue(result, separator.mutable);
  }
  binaryTranslate(value, table, deleted, preserveIdentity) {
    const removed = deleted === null ? null : new Uint8Array(256);
    if (removed) {
      this.charge(removed.length + deleted.length);
      for (let index = 0; index < deleted.length; index++) removed[deleted.items[deleted.start + index]] = 1;
    }
    this.charge(value.items.length);
    const output = [];
    let unchanged = true;
    for (const byte of value.items) {
      if (removed?.[byte]) {
        unchanged = false;
        continue;
      }
      const next = table === null ? byte : table.items[table.start + byte];
      if (next !== byte) unchanged = false;
      output.push(next);
    }
    return unchanged && preserveIdentity ? value : this.binaryValue(output, value.mutable);
  }
  binaryFromHex(value, mutable) {
    const text = value instanceof StringValue;
    const {items, start, length} = text ? {items: value.points, start: 0, length: value.points.length} : this.contiguousBytes(value);
    const end = start + length;
    const invalid = index => this.fail("ValueError", "non-hexadecimal number found in fromhex() arg at position " + (index - start));
    const digit = point => {
      if (point >= 48 && point <= 57) return point - 48;
      if (point >= 65 && point <= 70) return point - 55;
      if (point >= 97 && point <= 102) return point - 87;
      return -1;
    };
    this.charge(length + 1);
    if (text) {
      const nonAscii = items.findIndex(point => point > 127);
      if (nonAscii >= 0) invalid(nonAscii);
    }
    const result = [];
    for (let index = start; index < end;) {
      const point = items[index];
      if (binaryWhitespace(point)) { index++; continue; }
      const high = digit(point);
      if (high < 0) invalid(index);
      if (++index === end) this.fail("ValueError", "fromhex() arg must contain an even number of hexadecimal digits");
      const low = digit(items[index]);
      if (low < 0) invalid(index);
      result.push((high << 4) | low);
      index++;
    }
    return this.binaryValue(result, mutable);
  }
  codecErrorPolicy(errors) {
    const policy = errors === undefined ? "strict" : this.text(errors);
    if (policy === null) this.fail("TypeError", "errors must be a string");
    if (!["strict", "ignore", "replace", "backslashreplace", "xmlcharrefreplace"].includes(policy))
      this.fail("UnsupportedOperationError", "This codec error policy requires a later value stage.", "UNSUPPORTED");
    return policy;
  }
  codecName(encoding) {
    const name = encoding === undefined ? "utf8" : this.text(encoding);
    if (name === null) this.fail("TypeError", "encoding must be a string");
    this.charge(name.length + 1);
    const normalized = name.toLowerCase().replace(/[-_ ]/g, "");
    if (["utf8", "utf", "u8"].includes(normalized)) return "utf8";
    if (["ascii", "usascii", "646"].includes(normalized)) return "ascii";
    if (["latin1", "latin", "l1", "iso88591", "isoir100", "cp819", "8859"].includes(normalized)) return "latin1";
    if (/^(utf|cp|iso|unicode|rawunicode|koi8|shift|euc|gb|big5|hz|mac|rot13|punycode|idna)/.test(normalized))
      this.fail("UnsupportedOperationError", "This encoding requires a later codec profile.", "UNSUPPORTED");
    this.fail("LookupError", "unknown encoding: " + name);
  }
  encodeText(value, encoding, errors, mutable = false, original = value, countOnly = false) {
    const policy = this.codecErrorPolicy(errors);
    const codec = this.codecName(encoding), result = [];
    let size = 0;
    if (!(value instanceof StringValue)) this.fail("TypeError", "Encoding requires a string");
    const utf8 = codec === "utf8", limit = codec === "ascii" ? 128 : 256;
    const rejected = utf8 ? point => point >= 0xd800 && point <= 0xdfff : point => point >= limit;
    for (let index = 0; index < value.points.length; index++) {
      let point = value.points[index];
      this.charge(1);
      if (rejected(point)) {
        if (policy === "ignore") continue;
        if (policy === "strict") {
          let end = index + 1;
          while (end < value.points.length && rejected(value.points[end])) { this.charge(1); end++; }
          const encoding = utf8 ? "utf-8" : codec === "ascii" ? "ascii" : "latin-1";
          const reason = utf8 ? "surrogates not allowed" : "ordinal not in range(" + limit + ")";
          this.fail("UnicodeEncodeError", "Character cannot be encoded by the selected strict codec", "PYTHON", null,
            {encoding, object: original, start: index, end, reason});
        }
        if (policy !== "replace") {
          const escape = policy === "backslashreplace" ? codePointEscape(point) :
            Array.from("&#" + point + ";", char => char.charCodeAt(0));
          this.charge(escape.length);
          if (countOnly) size += escape.length;
          else {
            this.limit(result.length + escape.length <= VALUE_LIMITS.text, "Binary length budget exceeded.");
            result.push(...escape);
          }
          continue;
        }
        point = 63;
      }
      if (countOnly) {
        size += !utf8 || point < 128 ? 1 : point < 2048 ? 2 : point < 65536 ? 3 : 4;
        continue;
      }
      const bytes = !utf8 || point < 128 ? [point] : point < 2048 ? [192 | point >> 6, 128 | point & 63] :
        point < 65536 ? [224 | point >> 12, 128 | point >> 6 & 63, 128 | point & 63] :
        [240 | point >> 18, 128 | point >> 12 & 63, 128 | point >> 6 & 63, 128 | point & 63];
      this.limit(result.length + bytes.length <= VALUE_LIMITS.text, "Binary length budget exceeded."); result.push(...bytes);
    }
    return countOnly ? this.int(BigInt(size)) : this.binaryValue(result, mutable);
  }
  decodeBinary(value, encoding, errors) {
    const policy = this.codecErrorPolicy(errors);
    const codec = this.codecName(encoding), points = [], bytes = value.items;
    const invalid = (start, end, reason) => {
      if (policy === "strict")
        this.fail("UnicodeDecodeError", "Invalid input for the selected strict codec", "PYTHON", null,
          {encoding: codec === "ascii" ? "ascii" : "utf-8", object: this.binaryValue(bytes), start, end, reason});
      if (policy === "replace") points.push(0xfffd);
      if (policy === "xmlcharrefreplace")
        this.fail("TypeError", "don't know how to handle UnicodeDecodeError in error callback");
      if (policy === "backslashreplace") {
        for (let index = start; index < end; index++) this.appendTextRange(points, codePointEscape(bytes[index]));
      }
    };
    sequence: for (let index = 0; index < bytes.length;) {
      this.charge(1); const start = index, byte = bytes[index++];
      if (codec === "latin1" || byte < 128) { points.push(byte); continue; }
      if (codec === "ascii") {
        invalid(start, index, "ordinal not in range(128)");
        continue;
      }
      const count = byte >= 194 && byte <= 223 ? 1 : byte >= 224 && byte <= 239 ? 2 : byte >= 240 && byte <= 244 ? 3 : 0;
      if (!count) {
        invalid(start, index, "invalid start byte");
        continue;
      }
      let point = byte & (count === 1 ? 31 : count === 2 ? 15 : 7);
      for (let offset = 0; offset < count; offset++) {
        if (index === bytes.length) {
          invalid(start, index, "unexpected end of data");
          break sequence;
        }
        this.charge(1); const next = bytes[index];
        const minimum = offset === 0 && (byte === 224 || byte === 240) ? byte === 224 ? 160 : 144 : 128;
        const maximum = offset === 0 && (byte === 237 || byte === 244) ? byte === 237 ? 159 : 143 : 191;
        if (next < minimum || next > maximum) {
          invalid(start, index, "invalid continuation byte");
          continue sequence;
        }
        index++; point = point * 64 + (next & 63);
      }
      points.push(point);
    }
    return this.string(points);
  }
  binaryRepr(value, bytearrayName = "bytearray") {
    const quote = value.items.includes(39) && !value.items.includes(34) ? "\"" : "'";
    const escapedQuote = value.mutable ? 39 : quote.charCodeAt(0);
    const parts = [value.mutable ? bytearrayName + "(b" : "b", quote];
    this.charge(value.items.length + 1);
    for (const byte of value.items) {
      parts.push(byte === 92 || byte === escapedQuote ? "\\" + String.fromCharCode(byte) :
        [9, 10, 13].includes(byte) ? "\\" + {9: "t", 10: "n", 13: "r"}[byte] :
        byte >= 32 && byte < 127 ? String.fromCharCode(byte) : "\\x" + byte.toString(16).padStart(2, "0"));
    }
    parts.push(quote, value.mutable ? ")" : "");
    return this.string(Array.from(parts.join(""), char => char.codePointAt(0)));
  }
  repr(value) {
    if (value instanceof ParamSpecPartValue)
      return this.string([...value.origin.name.points, 46, ...Array.from(value.part, char => char.codePointAt(0))]);
    if (value instanceof TypeAliasValue || value instanceof TypeVarValue) return value.name;
    if (value instanceof NoDefaultValue) return this.string(Array.from("typing.NoDefault", char => char.codePointAt(0)));
    if (value instanceof GenericAliasValue || value instanceof UnionValue)
      return this.string(Array.from(this.typeExpressionText(value), char => char.codePointAt(0)));
    if (value instanceof FloatValue) return this.string(Array.from(reprReal(value.value, this.charge), char => char.codePointAt(0)));
    if (value instanceof ComplexValue)
      return this.string(Array.from(reprComplex(value.real, value.imag, this.charge), char => char.charCodeAt(0)));
    if (value instanceof BinaryValue) return this.binaryRepr(value);
    if (value instanceof EllipsisValue) return this.string(Array.from("Ellipsis", char => char.codePointAt(0)));
    if (value instanceof NotImplementedValue) return this.string(Array.from('NotImplemented', char => char.codePointAt(0)));
    if (value instanceof StringValue) {
      const points = [];
      renderStringRepr(value.points, (...items) => {
        this.limit(points.length + items.length <= VALUE_LIMITS.text, "String representation length budget exceeded.");
        this.charge(items.length); points.push(...items);
      }, this.charge);
      return this.string(points);
    }
    const text = value === null ? "None" : typeof value === "boolean" ? value ? "True" : "False" :
      typeof value === "bigint" ? value.toString() : null;
    if (text === null) this.fail("UnsupportedOperationError", "Representation of this value is outside the adopted profile.", "UNSUPPORTED");
    return this.string(Array.from(text, char => char.codePointAt(0)));
  }
  asciiRepresentation(value, original) {
    this.charge(value.points.length + 1);
    const first = value.points.findIndex(point => point > 127);
    if (first === -1) return original;
    const points = value.points.slice(0, first);
    for (let index = first; index < value.points.length; index++) {
      const point = value.points[index];
      const part = point <= 127 ? [point] : codePointEscape(point);
      this.limit(points.length + part.length <= VALUE_LIMITS.text, "ASCII representation length budget exceeded.");
      this.charge(part.length);
      points.push(...part);
    }
    return this.string(points);
  }
  parseFormatSpec(spec, typeName, defaultPresentation) {
    const points = spec.points;
    const invalid = message => this.fail("ValueError", message);
    let position = 0, fill = null;
    if (FORMAT_ALIGNMENTS.has(points[1])) fill = points[position++];
    const alignment = FORMAT_ALIGNMENTS.get(points[position]);
    if (alignment) position++;
    const sign = [43, 45, 32].includes(points[position]) ? points[position++] : null;
    const coerceZero = points[position] === 122;
    if (coerceZero) position++;
    const alternate = points[position] === 35;
    if (alternate) position++;
    const zeroFill = fill === null && points[position] === 48;
    if (zeroFill) {
      fill = 48;
      position++;
    }
    const readCount = () => {
      let count = null;
      while (position < points.length) {
        this.charge(1);
        const digit = decimalDigit(points[position]);
        if (digit === null) break;
        count = (count ?? 0n) * 10n + BigInt(digit);
        if (count > 0x7fffffffffffffffn) invalid("Too many decimal digits in format string");
        position++;
      }
      return count;
    };
    const width = readCount() ?? 0n;
    const readGrouping = () => {
      const grouping = FORMAT_GROUPINGS.get(points[position]);
      if (!grouping) return null;
      const second = FORMAT_GROUPINGS.get(points[++position]);
      if (second && second !== grouping) invalid("Cannot specify both ',' and '_'.");
      return grouping;
    };
    const grouping = readGrouping();
    let precision = null, fractionGrouping = null;
    if (points[position] === 46) {
      position++;
      precision = readCount();
      fractionGrouping = readGrouping();
      if (precision === null && fractionGrouping === null) invalid("Format specifier missing precision");
    }
    if (points.length - position > 1) invalid("Invalid format specifier '" + this.text(spec) + "' for object of type '" + typeName + "'");
    const presentation = points[position] ?? defaultPresentation;
    const code = String.fromCodePoint(presentation);
    const groupable = grouping === "_" ? "bdoxXeEfFgG%\0" : "deEfFgG%\0";
    const rejectedGrouping = grouping && !groupable.includes(code) ? grouping : code === "n" ? fractionGrouping : null;
    if (rejectedGrouping) invalid("Cannot specify '" + rejectedGrouping + "' with '" + formatCode(presentation) + "'.");
    return {code, alignment, fill, zeroFill, sign, coerceZero, alternate, width, grouping, fractionGrouping, precision};
  }
  formatString(value, original, spec, typeName) {
    const {code, alignment, fill, sign, coerceZero, alternate, width, precision} = this.parseFormatSpec(spec, typeName, 115);
    const invalid = message => this.fail("ValueError", message);
    if (code !== "s") invalid("Unknown format code '" + formatCode(code.codePointAt(0)) + "' for object of type '" + typeName + "'");
    if (sign !== null) invalid((sign === 32 ? "Space" : "Sign") + " not allowed in string format specifier");
    if (coerceZero) invalid("Negative zero coercion (z) not allowed in string format specifier");
    if (alternate) invalid("Alternate form (#) not allowed in string format specifier");
    if (alignment === "sign") invalid("'=' alignment not allowed in string format specifier");

    this.limit(width <= BigInt(VALUE_LIMITS.text), "String format width budget exceeded.");
    const length = precision !== null && precision < BigInt(value.points.length) ? Number(precision) : value.points.length;
    const padding = Math.max(0, Number(width) - length);
    if (!padding && length === value.points.length) return original;
    const left = alignment === "right" ? padding : alignment === "center" ? Math.floor(padding / 2) : 0;
    this.charge(length + padding);
    const padded = new Array(length + padding).fill(fill ?? 32);
    for (let index = 0; index < length; index++) padded[left + index] = value.points[index];
    return this.string(padded);
  }
  formatInteger(value, format, typeName) {
    const {code, alignment, fill, sign, coerceZero, alternate, width, precision} = format;
    if (REAL_FORMAT_PRESENTATIONS.includes(code)) {
      this.charge(valueLayout(value).work);
      return this.formatReal(this.number(value), format);
    }
    const radix = {b: 2, o: 8, d: 10, n: 10, x: 16, X: 16}[code];
    if (radix === undefined && code !== "c") {
      this.fail("ValueError", "Unknown format code '" + formatCode(code.codePointAt(0)) + "' for object of type '" + typeName + "'");
    }
    if (precision !== null) this.fail("ValueError", "Precision not allowed in integer format specifier");
    if (coerceZero) this.fail("ValueError", "Negative zero coercion (z) not allowed in integer format specifier");
    const integer = BigInt(value), negative = integer < 0n;
    if (code === "c") {
      if (sign !== null) this.fail("ValueError", "Sign not allowed with integer format specifier 'c'");
      if (alternate) this.fail("ValueError", "Alternate form (#) not allowed with integer format specifier 'c'");
      if (integer < -(1n << 63n) || integer >= (1n << 63n)) this.fail("OverflowError", "Python int too large to convert to C long");
      if (negative || integer > 0x10ffffn) this.fail("OverflowError", "%c arg not in range(0x110000)");
      this.limit(width <= BigInt(VALUE_LIMITS.text), "Integer format width budget exceeded.");
      const size = Math.max(1, Number(width)), padding = size - 1;
      this.charge(size);
      const points = new Array(size).fill(fill ?? 32);
      const position = alignment === "left" ? 0 : alignment === "center" ? Math.floor(padding / 2) : padding;
      points[position] = Number(integer);
      return this.string(points);
    }
    this.limit(width <= BigInt(VALUE_LIMITS.text), "Integer format width budget exceeded.");
    this.charge(valueLayout(integer).work);
    let digits = (negative ? -integer : integer).toString(radix);
    if (code === "X") digits = digits.toUpperCase();
    const prefix = alternate && radix !== 10 ? "0" + code : "";
    const signText = negative ? "-" : sign === 43 ? "+" : sign === 32 ? " " : "";
    return this.formatNumericField(format, {head: signText + prefix, digits, groupSize: radix === 10 ? 3 : 4}, "Integer");
  }
  formatFloat(value, spec, typeName) {
    const format = this.parseFormatSpec(spec, typeName, 0);
    if (format.code !== "\0" && format.code !== "n" && !REAL_FORMAT_PRESENTATIONS.includes(format.code))
      this.fail("ValueError", "Unknown format code '" + formatCode(format.code.codePointAt(0)) + "' for object of type '" + typeName + "'");
    return this.formatReal(this.number(value), format);
  }
  formatReal(value, format) {
    return this.formatNumericField(format, this.realFormatParts(value, format), "Float");
  }
  realFormatParts(value, format, minimumFraction = true) {
    const {code, sign, coerceZero, alternate, width, precision} = format;
    if (precision !== null && precision > 0x7fffffffn) this.fail("ValueError", "precision too big");
    this.limit(width <= BigInt(VALUE_LIMITS.text), "Float format width budget exceeded.");
    const percent = code === "%" ? "%" : "";
    if (percent) value *= 100;
    const scientific = code === "e" || code === "E";
    const general = code === "g" || code === "G" || code === "n";
    let negative = value < 0 || Object.is(value, -0);
    let parts;
    if (!Number.isFinite(value)) {
      const word = Number.isNaN(value) ? "nan" : "inf";
      parts = {digits: "", suffix: "EFG".includes(code) ? word.toUpperCase() : word};
    } else {
      const count = Number(precision ?? 6n);
      this.limit(count < VALUE_LIMITS.text, "Float format precision budget exceeded.");
      const charge = amount => this.charge(amount);
      const absolute = Math.abs(value);
      if (code === "\0") {
        parts = precision === null ? shortestRealDigits(absolute, charge) :
          generalRealDigits(absolute, count, alternate, "e", charge, minimumFraction);
        if (minimumFraction && !parts.suffix && !parts.fraction) parts.fraction = "0";
      } else if (general) {
        parts = generalRealDigits(absolute, count, alternate, code === "G" ? "E" : "e", charge);
      } else {
        const minimumLength = count + 1 + Number(count !== 0 || alternate) + percent.length + (scientific ? 4 : 0);
        this.limit(minimumLength <= VALUE_LIMITS.text, "Float format result length budget exceeded.");
        parts = scientific ? scientificRealDigits(absolute, count, code, charge) : fixedRealDigits(absolute, count, charge);
      }
      parts.decimal = parts.fraction.length !== 0 || alternate;
      if (coerceZero && parts.zero) negative = false;
    }
    const head = negative ? "-" : sign === 43 ? "+" : sign === 32 ? " " : "";
    return {...parts, head, suffix: (parts.suffix ?? "") + percent};
  }
  formatNumericField(format, parts, kind) {
    return this.string(this.numericFieldPoints(format, parts, kind));
  }
  numericFieldPoints(format, {head, digits, decimal = false, fraction = "", suffix = "", groupSize = 3}, kind) {
    const {alignment, fill, zeroFill, width, grouping, fractionGrouping} = format;
    const align = alignment ?? (zeroFill ? "sign" : "right");
    const fractionSeparators = fractionGrouping && fraction.length > 0 ? Math.floor((fraction.length - 1) / 3) : 0;
    const tailLength = Number(decimal) + fraction.length + fractionSeparators + suffix.length;
    let digitCount = digits.length;
    if (grouping && digitCount && align === "sign" && fill === 48) {
      // The minimum width includes separators inserted between padding zeros.
      const digitWidth = Math.max(1, Number(width) - head.length - tailLength);
      const separators = Math.floor((digitWidth - 1) / (groupSize + 1));
      digitCount = Math.max(digitCount, digitWidth - separators);
    }
    const separatorCount = grouping && digitCount ? Math.floor((digitCount - 1) / groupSize) : 0;
    const length = head.length + digitCount + separatorCount + tailLength;
    const size = Math.max(Number(width), length);
    this.limit(size <= VALUE_LIMITS.text, kind + " format result length budget exceeded.");
    this.charge(size);
    const padding = size - length;
    const left = align === "right" ? padding : align === "center" ? Math.floor(padding / 2) : 0;
    const points = new Array(size).fill(fill ?? 32);
    for (let index = 0; index < head.length; index++) points[left + index] = head.charCodeAt(index);
    let position = left + head.length + (align === "sign" ? padding : 0);
    const zeroes = digitCount - digits.length;
    for (let index = 0; index < digitCount; index++) {
      if (grouping && index && (digitCount - index) % groupSize === 0) points[position++] = grouping.charCodeAt(0);
      points[position++] = index < zeroes ? 48 : digits.charCodeAt(index - zeroes);
    }
    if (decimal) points[position++] = 46;
    for (let index = 0; index < fraction.length; index++) {
      if (fractionGrouping && index && index % 3 === 0) points[position++] = fractionGrouping.charCodeAt(0);
      points[position++] = fraction.charCodeAt(index);
    }
    for (let index = 0; index < suffix.length; index++) points[position++] = suffix.charCodeAt(index);
    return points;
  }
  formatComplex(value, spec, typeName) {
    const format = this.parseFormatSpec(spec, typeName, 0);
    const {code, alignment, fill, width} = format;
    if (code !== "\0" && code !== "n" && (!REAL_FORMAT_PRESENTATIONS.includes(code) || code === "%"))
      this.fail("ValueError", "Unknown format code '" + formatCode(code.codePointAt(0)) + "' for object of type '" + typeName + "'");
    if (fill === 48) this.fail("ValueError", "Zero padding is not allowed in complex format specifier");
    if (alignment === "sign") this.fail("ValueError", "'=' alignment flag is not allowed in complex format specifier");
    this.limit(width <= BigInt(VALUE_LIMITS.text), "Complex format width budget exceeded.");
    const component = {...format, alignment: null, fill: null, width: 0n};
    const implicit = code === "\0";
    const imaginaryOnly = implicit && Object.is(value.real, 0);
    const parentheses = implicit && !imaginaryOnly;
    const real = imaginaryOnly ? [] :
      this.numericFieldPoints(component, this.realFormatParts(value.real, component, false), "Complex");
    const imaginarySpec = imaginaryOnly ? component : {...component, sign: 43};
    const imag = this.numericFieldPoints(component, this.realFormatParts(value.imag, imaginarySpec, false), "Complex");
    const length = real.length + imag.length + 1 + (parentheses ? 2 : 0);
    const size = Math.max(Number(width), length);
    this.limit(size <= VALUE_LIMITS.text, "Complex format result length budget exceeded.");
    this.charge(size);
    const padding = size - length;
    let position = alignment === "left" ? 0 : alignment === "center" ? Math.floor(padding / 2) : padding;
    const points = new Array(size).fill(fill ?? 32);
    if (parentheses) points[position++] = 40;
    for (const point of real) points[position++] = point;
    for (const point of imag) points[position++] = point;
    points[position++] = 106;
    if (parentheses) points[position] = 41;
    return this.string(points);
  }
  isSlice(value) { return value instanceof SliceValue; }
  isSequence(value) { return sequence(value) || value instanceof RangeValue || value instanceof MemoryViewValue; }
  sliceKey(start, stop, step) { return this.make(88, [start, stop, step], () => new SliceValue(start, stop, step)); }
  sliceAttribute(value, name) {
    this.charge(1);
    if (["start", "stop", "step"].includes(name)) return value[name];
    this.fail("UnsupportedOperationError", "This slice attribute requires a later sequence stage.", "UNSUPPORTED");
  }
  isList(value) { this.charge(1); return value instanceof ListValue; }
  isTuple(value) { return value instanceof TupleValue; }
  representationKind(value) {
    return value instanceof ListValue ? "list" : value instanceof TupleValue ? "tuple" : value instanceof DictValue ? "dict" : null;
  }
  isSequenceType(value, name) {
    return name === "list" ? value instanceof ListValue : name === "tuple" ? value instanceof TupleValue :
      name === "range" && value instanceof RangeValue;
  }
  containerDirectoryType(value) {
    if (value instanceof StringValue) return "str";
    if (value instanceof ListValue) return "list";
    if (value instanceof TupleValue) return "tuple";
    if (value instanceof DictValue) return "dict";
    if (value instanceof SetValue) return value.frozen ? "frozenset" : "set";
    if (value instanceof BinaryValue) return value.mutable ? "bytearray" : "bytes";
    if (value instanceof MemoryViewValue) return "memoryview";
    return null;
  }
  typeName(value) {
    this.charge(1);
    if (value instanceof CallableAliasValue) return "_CallableGenericAlias";
    if (value instanceof GenericAliasValue) return "GenericAlias";
    if (value instanceof UnionValue) return "Union";
    if (value instanceof TypeAliasValue) return "TypeAliasType";
    if (value instanceof TypeVarValue || value instanceof ParamSpecPartValue) return value.kind;
    if (value instanceof NoDefaultValue) return "NoDefaultType";
    if (this.isTemplate(value)) return "Template";
    if (this.isInterpolation(value)) return "Interpolation";
    if (value instanceof EllipsisValue) return "ellipsis";
    if (value === null) return "NoneType";
    if (typeof value === "boolean") return "bool";
    if (typeof value === "bigint") return "int";
    if (value instanceof FloatValue) return "float";
    if (value instanceof ComplexValue) return "complex";
    if (value instanceof StringValue) return "str";
    if (value instanceof ListValue) return "list";
    if (value instanceof TupleValue) return "tuple";
    if (value instanceof AnextAwaitableValue) return "anext_awaitable";
    if (value instanceof CoroutineIteratorValue) return "coroutine_wrapper";
    if (value instanceof AsyncGeneratorValue) return "async_generator";
    if (value instanceof AsyncGeneratorAwaitableValue) return value.operation === "send" ? "async_generator_asend" : "async_generator_athrow";
    if (value instanceof FrameLocalsValue) return "FrameLocalsProxy";
    if (value instanceof TracebackValue) return "traceback";
    if (value instanceof ClassNamespaceValue) return "mappingproxy";
    if (value instanceof DictionaryViewValue) return ['dict_keys', 'dict_values', 'dict_items'][value.kind];
    if (value instanceof DictValue) return "dict";
    if (value instanceof RangeValue) return "range";
    if (value instanceof SliceValue) return "slice";
    if (value instanceof SetValue) return value.frozen ? "frozenset" : "set";
    if (value instanceof BinaryValue) return value.mutable ? "bytearray" : "bytes";
    if (value instanceof MemoryViewValue) return "memoryview";
    if (value instanceof IteratorValue) {
      if (value.value instanceof TemplateValue) return "TemplateIter";
      if (value.dictionaryKind !== undefined) return 'dict_' + (value.reverse ? 'reverse' : '') + ['key', 'value', 'item'][value.dictionaryKind] + 'iterator';
      if (value.value instanceof StringValue) {
        this.charge(value.value.points.length);
        return value.value.points.every(point => point < 128) ? "str_ascii_iterator" : "str_iterator";
      }
      if (value.value instanceof RangeValue) {
        const {start, stop, step, length} = value.value, minimum = -9223372036854775808n, maximum = 9223372036854775807n;
        // Canonical native layouts follow the pinned 64-bit C-long oracle.
        this.charge(1);
        return [start, stop, step].some(item => item < minimum || item > maximum) || length > maximum ||
          length > 0n && (step > 0n ? stop > maximum - (step - 1n) : stop < minimum + (-1n - step)) ? "longrange_iterator" : "range_iterator";
      }
      // Plain dictionary iterators drop their storage on exhaustion.
      if (value.value === null || value.value instanceof DictValue) return "dict_keyiterator";
      return {list: "list_iterator", tuple: "tuple_iterator", dict: "dict_keyiterator",
        set: "set_iterator", frozenset: "set_iterator", bytes: "bytes_iterator", bytearray: "bytearray_iterator", memoryview: "memory_iterator"}[this.typeName(value.value)];
    }
    return null;
  }
  checkConstructionHint(value, bytearray = false) {
    const range = value instanceof IteratorValue && value.value instanceof RangeValue ? value.value : value;
    if (!(range instanceof RangeValue)) return;
    const length = value instanceof IteratorValue ? value.exhausted ? 0n : range.length - value.index : range.length;
    if (length > 9223372036854775807n)
      this.fail("OverflowError", "Python int too large to convert to " + (bytearray ? "C ssize_t" : "length hint"));
  }
  emptyConstructionHint(value) {
    if (value instanceof IteratorValue) {
      if (value.exhausted) return true;
      const source = value.value;
      if (source instanceof DictValue || source instanceof SetValue)
        return value.remaining === 0 || value.size !== (source instanceof SetValue ? source.storage : source).entries.length;
      if (source instanceof RangeValue || source instanceof MemoryViewValue) return value.index >= source.length;
      return value.index >= elements(source).length;
    }
    if (sequence(value)) return elements(value).length === 0;
    if (value instanceof RangeValue) return value.length === 0n;
    if (value instanceof DictValue) return value.entries.length === 0;
    if (value instanceof ClassNamespaceValue) return this.classNamespaceDictionary(value).entries.length === 0;
    if (value instanceof DictionaryViewValue) return value.dictionary.entries.length === 0;
    if (value instanceof SetValue) return value.storage.entries.length === 0;
    if (value instanceof MemoryViewValue) return value.length === 0;
    return false;
  }
  isDict(value) { return value instanceof DictValue; }
  isSet(value) { return value instanceof SetValue; }
  newSet(frozen = false, storage = null) {
    storage ??= this.dict([]);
    return this.make(64, [storage], () => new SetValue(storage, frozen));
  }
  exactViewKey(key) { return key === null || typeof key === "bigint" || typeof key === "boolean" || key instanceof StringValue; }
  hasExactViewEntries(dictionary, items = false) {
    for (const {key, value} of dictionary.entries) {
      this.charge(1);
      if (!this.exactViewKey(key) || items && !this.exactViewKey(value)) return false;
    }
    return true;
  }
  copyNativeViewKeys(dictionary) {
    return dictionary.entries.length >= 32 && this.hasExactViewEntries(dictionary) ?
      this.setFromDistinctEntries(dictionary.entries) : null;
  }
  setFromDistinctEntries(entries, items = false) {
    this.limit(entries.length <= VALUE_LIMITS.items, "Container length budget exceeded.");
    const storage = new DictValue(entries.length);
    storage.entries = entries.map((entry, position) => {
      this.charge(1);
      if (!items) return {key: entry.key, value: null, hash: entry.hash, position};
      const key = new TupleValue([entry.key, entry.value]);
      let hash = 14695981039346656037n;
      for (const part of key.items) hash = this.combineHash(hash, this.exactScalarHash(part));
      return {key, value: null, hash: normalizedHash(BigInt.asIntN(64, hash ^ 2n)), position};
    });
    storage.slots = entries.length;
    storage.usable -= entries.length;
    storage.ownedKeys = true;
    const {bytes, children} = valueLayout(storage);
    return this.newSet(false, this.make(bytes, children, () => storage));
  }
  exactViewIndex(entries) {
    const index = new Map();
    for (const entry of entries) {
      this.charge(1);
      const hash = typeof entry.hash === "bigint" ? entry.hash : this.exactScalarHash(entry.key);
      if (index.has(hash)) return null;
      index.set(hash, entry);
    }
    return index;
  }
  withExactViewIndexes(left, right, items, use) {
    if (Math.min(left.entries.length, right.entries.length) < 32 ||
        !this.hasExactViewEntries(left, items) || !this.hasExactViewEntries(right, items)) return null;
    const release = this.memory?.external(128 + 64 * (left.entries.length + right.entries.length));
    try {
      const first = this.exactViewIndex(left.entries), second = first && this.exactViewIndex(right.entries);
      return second === null ? null : use(first, second);
    } finally { release?.(false); }
  }
  exactViewMatch(entry, candidate, items) {
    return candidate !== undefined && (entry.key === candidate.key || this.equal(entry.key, candidate.key)) &&
      (!items || entry.value === candidate.value || this.equal(entry.value, candidate.value));
  }
  scanExactViews(receiver, source, items, expectedMember, exhausted) {
    return this.withExactViewIndexes(receiver, source, items, (target, input) => {
      for (const [hash, entry] of input) {
        this.charge(1);
        if (this.exactViewMatch(entry, target.get(hash), items) !== expectedMember) return !exhausted;
      }
      return exhausted;
    });
  }
  combineExactViews(left, right, items, operation) {
    return this.withExactViewIndexes(left, right, items, (first, second) => {
      const entries = [];
      if (operation === "bit-and") {
        // Intersection keeps the objects yielded by the smaller input. The
        // right input supplies them on a size tie.
        const [input, target] = first.size < second.size ? [first, second] : [second, first];
        for (const [hash, entry] of input) {
          this.charge(1);
          if (this.exactViewMatch(entry, target.get(hash), items)) entries.push(entry);
        }
      } else {
        // Items XOR contributes unpaired right items before the residual left items.
        if (items && operation === "bit-xor") [first, second] = [second, first];
        for (const [hash, entry] of first) {
          this.charge(1);
          if (operation === "bit-or" || !this.exactViewMatch(entry, second.get(hash), items)) entries.push(entry);
        }
        if (operation !== "subtract") {
          for (const [hash, entry] of second) {
            this.charge(1);
            if (!this.exactViewMatch(entry, first.get(hash), items)) entries.push(entry);
          }
        }
      }
      return this.setFromDistinctEntries(entries, items);
    });
  }
  setLookupKey(value) { return value instanceof SetValue && !value.frozen ? this.newSet(true, value.storage) : value; }
  setMethod(value, name) {
    if (["copy", "union", "intersection", "difference", "symmetric_difference", "isdisjoint", "issuperset", "issubset"].includes(name) ||
        !value.frozen && ["add", "discard", "remove", "pop", "clear", "update", "intersection_update",
          "difference_update", "symmetric_difference_update"].includes(name)) return;
    this.fail("AttributeError", "Set value has no attribute '" + name + "'");
  }
  copySet(value, frozen = value.frozen) {
    if (value.frozen && frozen) return value;
    const result = this.newSet(frozen);
    for (const entry of value.storage.entries) {
      this.charge(1); this.commitDictionary(result.storage, entry.key, null, this.dictionaryEntryHash(entry), -1);
    }
    return result;
  }
  popSet(value) {
    const storage = value.storage, position = storage.entries.length - 1;
    if (position < 0) return undefined;
    const {key} = storage.entries[position];
    const leave = this.memory?.enter(() => [storage, key]);
    try {
      this.commitDictionary(storage, key, null, null, position, true);
      return key;
    } finally { leave?.(); }
  }
  clearSet(value) {
    if (!value.storage.entries.length) return null;
    this.charge(value.storage.entries.length + 1); this.resize(value.storage, 96, []);
    value.storage.entries = []; value.storage.version++; value.storage.layoutVersion++; return null;
  }
  replaceSetContents(receiver, result) {
    const destination = receiver.storage, source = result.storage;
    if (destination.entries.length === source.entries.length) {
      this.charge(destination.entries.length + source.entries.length);
      const existing = new Set(destination.entries.map(entry => entry.key));
      if (source.entries.every(entry => existing.has(entry.key))) return null;
    }
    this.cloneDictionaryEntries(destination, source);
    return null;
  }
  primitiveSet(value) {
    if (this.hasUserEquality(value)) this.fail("UnsupportedOperationError", "Set algebra with user keys requires a later value stage.", "UNSUPPORTED");
  }
  findSet(value, key) {
    key = this.setLookupKey(key);
    const hash = this.pythonHash(key);
    for (let index = 0; index < value.storage.entries.length; index++) {
      this.charge(1); const entry = value.storage.entries[index];
      if (hash === this.dictionaryEntryHash(entry) && (entry.key === key || this.equal(entry.key, key))) return index;
    }
    return -1;
  }
  setAlgebra(operation, left, right, inplace = false) {
    if (!(left instanceof SetValue && right instanceof SetValue)) this.fail("TypeError", "Set operators require set operands");
    this.primitiveSet(left); this.primitiveSet(right);
    const result = this.newSet(inplace ? false : left.frozen);
    const add = entry => { if (this.findSet(result, entry.key) < 0) this.commitDictionary(result.storage, entry.key, null, this.dictionaryEntryHash(entry), -1); };
    for (const entry of left.storage.entries) {
      const present = this.findSet(right, entry.key) >= 0;
      if (operation === "bit-or" || (operation === "bit-and" ? present : !present)) add(entry);
    }
    if (["bit-or", "bit-xor"].includes(operation)) for (const entry of right.storage.entries)
      if (operation === "bit-or" || this.findSet(left, entry.key) < 0) add(entry);
    if (!inplace || left.frozen) return result;
    this.resize(left.storage, valueLayout(result.storage).bytes, valueLayout(result.storage).children);
    left.storage.entries = result.storage.entries; left.storage.version++; left.storage.layoutVersion++; left.storage.ownedKeys = true; return left;
  }
  comparisonSequence(value) {
    if (value instanceof SliceValue) return [value.start, value.stop, value.step];
    return value instanceof ListValue || value instanceof TupleValue ? value.items : null;
  }
  sameSequenceKind(left, right) { return this.comparisonSequence(left) !== null && left.constructor === right?.constructor; }
  hasUserEquality(value) {
    const pending = [value], seen = new Set();
    while (pending.length) {
      const item = pending.pop();
      if (item instanceof FrameLocalsValue || item instanceof InstanceValue || (item instanceof ModuleValue || item instanceof ExceptionValue) && item.type instanceof ClassValue || item instanceof ClassValue && item.metaclass !== null || item instanceof SliceValue || item instanceof ClassNamespaceValue || item instanceof DictionaryViewValue) return true;
      if (item instanceof SetValue) { pending.push(...item.storage.entries.map(entry => entry.key)); continue; }
      if (item instanceof DictValue && item.ownedKeys) return true;
      if (item instanceof BoundMethodValue && item.pythonMethod && !seen.has(item)) {
        if (item.callable instanceof BoundMethodValue || item.callable instanceof AppendValue || item.callable instanceof ValueMethod) return true;
        seen.add(item); pending.push(item.callable); continue;
      }
      if (!(item instanceof ListValue || item instanceof TupleValue || item instanceof DictValue) || seen.has(item)) continue;
      seen.add(item); this.charge(1);
      pending.push(...(item instanceof DictValue ? item.entries.flatMap(entry => [entry.key, entry.value]) : item.items));
    }
    return false;
  }
  inplace(operation, left, right) {
    this.charge(1);
    if (left instanceof BinaryValue && left.mutable) {
      if (operation === "add") return this.concatBytesInPlace(left, right);
      if (operation === "multiply") return this.repeatBytesInPlace(left, right);
    }
    if (left instanceof SetValue && ["bit-or", "bit-and", "bit-xor", "subtract"].includes(operation))
      return this.setAlgebra(operation, left, right, !left.frozen);
    if (!(left instanceof ListValue)) return this.binary(operation, left, right);
    if (operation === "add") {
      let items;
      if (right instanceof ListValue || right instanceof TupleValue) items = right.items.slice();
      else if (right instanceof DictValue) items = right.entries.map(entry => entry.key);
      else if (right instanceof StringValue) {
        this.limit(left.items.length + right.points.length <= VALUE_LIMITS.items, "Container length budget exceeded.");
        for (const point of right.points) this.binary("append", left, this.string([point]));
        return left;
      } else if (right instanceof IteratorValue || right instanceof ProtocolIteratorValue) this.fail("UnsupportedOperationError", "List += with an iterator is outside the source profile.", "UNSUPPORTED");
      else { this.iterator(right); this.fail("UnsupportedOperationError", "This iterable extension is outside the source profile.", "UNSUPPORTED"); }
      this.limit(left.items.length + items.length <= VALUE_LIMITS.items, "Container length budget exceeded.");
      for (const item of items) this.binary("append", left, item);
      return left;
    }
    if (operation === "multiply") {
      if (!["bigint", "boolean"].includes(typeof right)) return this.binary(operation, left, right);
      const count = integer(right); this.charge(count.toString().length);
      this.limit(count >= -BigInt(VALUE_LIMITS.items) && count <= BigInt(VALUE_LIMITS.items), "In-place repeat factor budget exceeded.");
      const size = count < 0n ? 0 : left.items.length * Number(count);
      this.limit(size <= VALUE_LIMITS.items, "Container length budget exceeded.");
      this.charge(size + 1);
      const original = left.items, items = Array.from({length: size}, (_, index) => original[index % original.length]);
      this.resize(left, 64 + 8 * items.length, items); left.items = items; return left;
    }
    return this.binary(operation, left, right);
  }
  repeat(value, count) {
    count = integer(count);
    if (count < -9223372036854775808n || count > 9223372036854775807n)
      this.fail("OverflowError", "cannot fit repetition into an index-sized integer");
    this.charge(count.toString().length);
    const text = value instanceof StringValue, source = text ? value.points : value.items;
    const size = BigInt(source.length) * (count < 0n ? 0n : count);
    this.limit(size <= BigInt(text ? VALUE_LIMITS.text : VALUE_LIMITS.items), "Sequence length budget exceeded.");
    this.charge(Number(size) + 1);
    if ((text || value instanceof TupleValue) && (count === 1n || source.length === 0)) return value;
    const items = Array.from({length: Number(size)}, (_, index) => source[index % source.length]);
    return text ? this.string(items) : value instanceof TupleValue ? this.tuple(items) : this.list(items);
  }
  list(items) { this.limit(items.length <= VALUE_LIMITS.items, "Container length budget exceeded."); this.charge(items.length + 1); return this.make(64 + 8 * items.length, items, () => new ListValue(items)); }
  tuple(items) { this.limit(items.length <= VALUE_LIMITS.items, "Container length budget exceeded."); this.charge(items.length + 1); return this.make(64 + 8 * items.length, items, () => new TupleValue(items)); }
  dict(pairs) {
    const result = this.make(96, [], () => new DictValue(pairs.length)); this.charge(1);
    for (const [key, value] of pairs) this.set(result, key, value);
    return result;
  }
  decode(record, options = {}) {
    const value = this.decodeRecord(record, options);
    options.retain?.(value);
    return value;
  }
  decodeRecord(record, {immutable = false, depth = 0, retain = null} = {}) {
    this.depth(depth); this.charge(1);
    if (!record || typeof record !== "object" || Array.isArray(record)) this.fail("TypeError", "Expected a tagged Python value.");
    const fields = {none: ["type"], bool: ["type", "value"], int: ["type", "value"],
      float: ["type", "bits"], complex: ["type", "real_bits", "imag_bits"], str: ["type", "codepoints"], bytes: ["type", "bytes"], bytearray: ["type", "bytes"], tuple: ["type", "items"], list: ["type", "items"], dict: ["type", "entries"]};
    const keys = typeof record.type === "string" && Object.hasOwn(fields, record.type) ? fields[record.type] : null;
    if (!keys || Object.keys(record).length !== keys.length || !keys.every(key => Object.hasOwn(record, key))) this.fail("TypeError", "Invalid tagged value fields.");
    if (record.type === "none") return null;
    if (record.type === "bool" && typeof record.value === "boolean") return record.value;
    if (record.type === "int" && typeof record.value === "string" &&
        record.value.length <= VALUE_LIMITS.digits + 1 && /^(0|[1-9][0-9]*|-[1-9][0-9]*)$/.test(record.value)) {
      this.charge(record.value.length); return this.int(BigInt(record.value));
    }
    if (record.type === "float" && typeof record.bits === "string" && /^[0-9a-f]{16}$/.test(record.bits)) return this.make(64, [], () => new FloatValue(record.bits));
    if (record.type === "complex" && this.numeric && [record.real_bits, record.imag_bits].every(bits => typeof bits === "string" && /^[0-9a-f]{16}$/.test(bits))) {
      const number = bits => { const view = new DataView(new ArrayBuffer(8)); view.setBigUint64(0,BigInt('0x'+bits)); return view.getFloat64(0); };
      return this.complex(number(record.real_bits), number(record.imag_bits));
    }
    if (record.type === "str" && Array.isArray(record.codepoints) && record.codepoints.length <= VALUE_LIMITS.text &&
        Array.from(record.codepoints).every(point => Number.isInteger(point) && point >= 0 && point <= 0x10ffff)) return this.string(record.codepoints);
    if (["bytes", "bytearray"].includes(record.type) && this.numeric && Array.isArray(record.bytes) && record.bytes.length <= VALUE_LIMITS.text &&
        Array.from(record.bytes).every(byte => Number.isInteger(byte) && byte >= 0 && byte <= 255)) {
      if (immutable && record.type === "bytearray") this.fail("TypeError", "Mutable constants require construction instructions.");
      return this.binaryValue(record.bytes, record.type === "bytearray");
    }
    if (["tuple", "list"].includes(record.type) && Array.isArray(record.items) && record.items.length <= VALUE_LIMITS.items) {
      if (immutable && record.type === "list") this.fail("TypeError", "Mutable constants require construction instructions.");
      const items = Array.from(record.items, item => this.decode(item, {immutable, depth: depth + 1, retain}));
      return record.type === "tuple" ? this.tuple(items) : this.list(items);
    }
    if (record.type === "dict" && Array.isArray(record.entries) && record.entries.length <= VALUE_LIMITS.items) {
      if (immutable) this.fail("TypeError", "Mutable constants require construction instructions.");
      return this.dict(Array.from(record.entries, pair => {
        if (!Array.isArray(pair) || pair.length !== 2) this.fail("TypeError", "Dictionary entries require key/value pairs.");
        return pair.map(item => this.decode(item, {immutable, depth: depth + 1, retain}));
      }));
    }
    this.fail("TypeError", "Invalid or unimplemented tagged value.");
  }
  encode(value, depth = 0, active = new Set()) {
    this.depth(depth); this.charge(1);
    if (value === null) return {type: "none"};
    if (typeof value === "boolean") return {type: "bool", value};
    if (typeof value === "bigint") { const text = value.toString(); this.charge(text.length); return {type: "int", value: text}; }
    if (value instanceof FloatValue) return {type: "float", bits: value.bits};
    if (value instanceof ComplexValue) return {type: "complex", real_bits: bitsOf(value.real), imag_bits: bitsOf(value.imag)};
    if (value instanceof StringValue) { this.charge(value.points.length); return {type: "str", codepoints: [...value.points]}; }
    if (value instanceof BinaryValue) { this.charge(value.items.length); return {type: value.mutable ? "bytearray" : "bytes", bytes: [...value.items]}; }
    if (active.has(value)) this.fail("ValueError", "Cyclic values require a handle transport.");
    active.add(value);
    try {
      if (value instanceof TupleValue || value instanceof ListValue) return {
        type: value instanceof TupleValue ? "tuple" : "list",
        items: value.items.map(item => this.encode(item, depth + 1, active))};
      if (value instanceof DictValue) return {type: "dict", entries: value.entries.map(entry => [
        this.encode(entry.key, depth + 1, active), this.encode(entry.value, depth + 1, active)])};
      this.fail("TypeError", "Value has no adopted by-value encoding.");
    } finally { active.delete(value); }
  }
  number(value) {
    if (!numeric(value)) this.fail("TypeError", "Float conversion requires an adopted number.");
    const result = value instanceof FloatValue ? value.value : Number(integer(value));
    if (!(value instanceof FloatValue) && !Number.isFinite(result)) this.fail("OverflowError", "int too large to convert to float");
    return result;
  }
  truth(value) {
    this.charge(1);
    if (this.isTemplateValue(value) || value instanceof GenericAliasValue || value instanceof UnionValue ||
        value instanceof TypeAliasValue || value instanceof TypeVarValue || value instanceof ParamSpecPartValue ||
        value instanceof NoDefaultValue || value instanceof EllipsisValue) return true;
    if (value instanceof MemoryViewValue) { this.liveView(value); return value.length !== 0; }
    if (value instanceof NotImplementedValue) this.fail("TypeError", "NotImplemented should not be used in a boolean context");
    if (value === null) return false;
    if (value instanceof RangeValue) return value.length !== 0n;
    if (value instanceof ComplexValue) return value.real !== 0 || value.imag !== 0;
    if (numeric(value)) return value instanceof FloatValue ? value.value !== 0 : integer(value) !== 0n;
    if (sequence(value)) return elements(value).length !== 0;
    if (value instanceof DictValue) return value.entries.length !== 0;
    if (value instanceof SetValue) return value.storage.entries.length !== 0;
    if (value instanceof ClassNamespaceValue) return this.classNamespaceDictionary(value).entries.length !== 0;
    if (value instanceof DictionaryViewValue) return value.dictionary.entries.length !== 0;
    if (value instanceof SuspendedFunctionValue || value instanceof IteratorValue || value instanceof ProtocolIteratorValue || value instanceof SliceValue || value instanceof TracebackValue) return true;
    if (value instanceof FunctionValue || value instanceof BuiltinValue || value instanceof ExceptionValue || value instanceof ModuleValue ||
        value instanceof ClassValue || value instanceof InstanceValue || value instanceof BoundMethodValue || value instanceof SuperValue || value instanceof PropertyValue || value instanceof MethodWrapperValue || value instanceof PropertyAccessorValue || value instanceof FrameValue || value instanceof FrameLocalsValue || value instanceof Cell || value instanceof CodeValue) return true;
    this.fail("TypeError", "Truthiness is outside the adopted values.");
  }
  nativeMethodIdentity(value) {
    if (value instanceof BoundMethodValue && !value.pythonMethod && value.callable instanceof BuiltinValue)
      return [value.receiver, value.callable.name];
    if (value instanceof AppendValue || value instanceof ValueMethod) {
      const owner = value.receiver instanceof GeneratorValue ? "generator" : value.receiver instanceof CoroutineValue ? "coroutine" : this.typeName(value.receiver);
      return [value.receiver, owner + "." + value.name];
    }
    return null;
  }
  equal(left, right, depth = 0) {
    this.depth(depth); this.charge(1);
    if (left instanceof ParamSpecPartValue || right instanceof ParamSpecPartValue)
      return left instanceof ParamSpecPartValue && right instanceof ParamSpecPartValue &&
        left.origin === right.origin && left.part === right.part;
    if (left instanceof UnionValue || right instanceof UnionValue)
      return left === right || left instanceof UnionValue && right instanceof UnionValue &&
        left.args.items.length === right.args.items.length &&
        left.args.items.every(item => right.args.items.some(other => this.equal(item, other, depth + 1)));
    if (left instanceof GenericAliasValue || right instanceof GenericAliasValue)
      return left === right || left instanceof GenericAliasValue && right instanceof GenericAliasValue &&
        left.origin === right.origin && left.unpacked === right.unpacked && this.equal(left.args, right.args, depth + 1);
    if (this.isTemplateValue(left) || this.isTemplateValue(right) || left instanceof EllipsisValue || right instanceof EllipsisValue) return left === right;
    const nativeLeft = this.nativeMethodIdentity(left), nativeRight = this.nativeMethodIdentity(right);
    if (nativeLeft && nativeRight) return nativeLeft[0] === nativeRight[0] && nativeLeft[1] === nativeRight[1];
    if (left instanceof ClassNamespaceValue || right instanceof ClassNamespaceValue)
      return this.equal(left instanceof ClassNamespaceValue ? this.classNamespaceDictionary(left) : left,
        right instanceof ClassNamespaceValue ? this.classNamespaceDictionary(right) : right, depth + 1);
    if (left instanceof DictionaryViewValue || right instanceof DictionaryViewValue) {
      if (left instanceof DictionaryViewValue && left.kind !== 1 || right instanceof DictionaryViewValue && right.kind !== 1)
        this.fail("UnsupportedOperationError", "Dictionary view set comparison is owned by #116/#117.", "UNSUPPORTED");
      return left === right;
    }
    if (left instanceof MemoryViewValue || right instanceof MemoryViewValue) {
      if (left === right) return true;
      if (left instanceof MemoryViewValue && left.released || right instanceof MemoryViewValue && right.released) return false;
      if (!(left instanceof MemoryViewValue || left instanceof BinaryValue) || !(right instanceof MemoryViewValue || right instanceof BinaryValue)) return false;
      const a = left instanceof MemoryViewValue ? this.viewItems(left) : left.items, b = right instanceof MemoryViewValue ? this.viewItems(right) : right.items;
      this.charge(Math.min(a.length, b.length) + 1); return a.length === b.length && a.every((byte, index) => byte === b[index]);
    }
    if (left instanceof BinaryValue || right instanceof BinaryValue) {
      if (!(left instanceof BinaryValue && right instanceof BinaryValue)) return false;
      this.charge(Math.min(left.items.length, right.items.length) + 1);
      return left.items.length === right.items.length && left.items.every((byte, index) => byte === right.items[index]);
    }
    if (left instanceof SetValue || right instanceof SetValue) {
      if (!(left instanceof SetValue && right instanceof SetValue)) return false;
      this.primitiveSet(left); this.primitiveSet(right);
      return left.storage.entries.length === right.storage.entries.length && left.storage.entries.every(entry => this.findSet(right, entry.key) >= 0);
    }
    if (left instanceof RangeValue || right instanceof RangeValue) return left instanceof RangeValue && right instanceof RangeValue &&
      left.length === right.length && (left.length === 0n || left.start === right.start && (left.length === 1n || left.step === right.step));
    if (left instanceof ComplexValue || right instanceof ComplexValue) {
      if (left instanceof ComplexValue && right instanceof ComplexValue) return left.real === right.real && left.imag === right.imag;
      const value = left instanceof ComplexValue ? left : right, other = left instanceof ComplexValue ? right : left;
      if (value.imag !== 0 || !numeric(other)) return false;
      if (other instanceof FloatValue) return value.real === other.value;
      return Number.isFinite(value.real) && Number.isInteger(value.real) && BigInt(value.real) === integer(other);
    }
    if (left instanceof SliceValue || right instanceof SliceValue)
      this.fail("UnsupportedOperationError", "Slice comparisons require the later equality/sequence profile.", "UNSUPPORTED");
    if (numeric(left) && numeric(right)) {
      this.charge(Math.max(left instanceof FloatValue ? 16 : integer(left).toString().length,
                           right instanceof FloatValue ? 16 : integer(right).toString().length));
      if (left instanceof FloatValue && right instanceof FloatValue) return left.value === right.value;
      if (!(left instanceof FloatValue) && !(right instanceof FloatValue)) return integer(left) === integer(right);
      const floating = left instanceof FloatValue ? left.value : right.value;
      const integral = integer(left instanceof FloatValue ? right : left);
      return Number.isFinite(floating) && Number.isInteger(floating) && BigInt(floating) === integral;
    }
    if (left === right) return true;
    if (left instanceof BoundMethodValue && right instanceof BoundMethodValue)
      return left.callable === right.callable && left.receiver === right.receiver &&
        Boolean(left.callable instanceof BuiltinValue && !left.pythonMethod) === Boolean(right.callable instanceof BuiltinValue && !right.pythonMethod);
    if (left instanceof AppendValue && right instanceof AppendValue || left instanceof ValueMethod && right instanceof ValueMethod)
      return left.receiver === right.receiver && left.name === right.name;
    if (left instanceof StringValue && right instanceof StringValue) {
      this.charge(Math.max(left.points.length, right.points.length));
      return left.points.length === right.points.length && left.points.every((point, i) => point === right.points[i]);
    }
    if ((left instanceof TupleValue && right instanceof TupleValue) || (left instanceof ListValue && right instanceof ListValue)) {
      this.charge(Math.min(left.items.length, right.items.length));
      return left.items.length === right.items.length && left.items.every((item, i) =>
        item === right.items[i] || this.equal(item, right.items[i], depth + 1));
    }
    if (left instanceof DictValue && right instanceof DictValue) {
      return left.entries.length === right.entries.length && left.entries.every(entry => {
        const found = this.find(right, entry.key);
        return found >= 0 && (entry.value === right.entries[found].value || this.equal(entry.value, right.entries[found].value, depth + 1));
      });
    }
    return false;
  }
  less(left, right, depth = 0) {
    this.depth(depth); this.charge(1);
    if (left instanceof MemoryViewValue || right instanceof MemoryViewValue) this.fail("TypeError", "memoryview does not support ordering");
    if (left instanceof BinaryValue || right instanceof BinaryValue) {
      if (!(left instanceof BinaryValue && right instanceof BinaryValue)) this.fail("TypeError", "Binary ordering requires binary operands");
      for (let index = 0; index < Math.min(left.items.length, right.items.length); index++) {
        this.charge(1); if (left.items[index] !== right.items[index]) return left.items[index] < right.items[index];
      }
      return left.items.length < right.items.length;
    }
    if (left instanceof SetValue || right instanceof SetValue) {
      if (!(left instanceof SetValue && right instanceof SetValue)) this.fail("TypeError", "Set ordering requires sets");
      this.primitiveSet(left); this.primitiveSet(right);
      return left.storage.entries.length < right.storage.entries.length && left.storage.entries.every(entry => this.findSet(right, entry.key) >= 0);
    }
    if (left instanceof SliceValue || right instanceof SliceValue)
      this.fail("UnsupportedOperationError", "Slice comparisons require the later equality/sequence profile.", "UNSUPPORTED");
    if (numeric(left) && numeric(right)) {
      this.charge(Math.max(left instanceof FloatValue ? 16 : integer(left).toString().length,
                           right instanceof FloatValue ? 16 : integer(right).toString().length));
      return (left instanceof FloatValue ? left.value : integer(left)) < (right instanceof FloatValue ? right.value : integer(right));
    }
    if ((left instanceof StringValue && right instanceof StringValue) ||
        (left instanceof TupleValue && right instanceof TupleValue) || (left instanceof ListValue && right instanceof ListValue)) {
      const a = elements(left), b = elements(right);
      for (let i = 0; i < Math.min(a.length, b.length); i++) {
        this.charge(1);
        if (left instanceof StringValue) { this.charge(1); if (a[i] !== b[i]) return a[i] < b[i]; }
        else if (!(a[i] === b[i] || this.equal(a[i], b[i], depth + 1))) return this.less(a[i], b[i], depth + 1);
      }
      return a.length < b.length;
    }
    this.fail("TypeError", "Ordering requires matching adopted sequences or numeric values.");
  }
  hash(value, depth = 0) {
    if (value instanceof ParamSpecPartValue) {
      const type = "typing." + value.kind;
      this.fail("TypeError", "cannot use '" + type + "' as a dict key (unhashable type: '" + type + "')");
    }
    if (value instanceof GenericAliasValue || value instanceof UnionValue || value instanceof TypeAliasValue || value instanceof TypeVarValue)
      return "p:" + this.pythonHash(value, depth);
    this.depth(depth); this.charge(1);
    if (this.isTemplateValue(value)) return "identity:" + this.identityHash(value);
    if (value instanceof FrameLocalsValue) this.fail("TypeError", "unhashable type: 'FrameLocalsProxy'");
    if (value instanceof ClassNamespaceValue) this.fail("TypeError", "unhashable type: 'mappingproxy'");
    if (value instanceof DictionaryViewValue) return 'p:' + this.pythonHash(value, depth);
    if (value instanceof MemoryViewValue) return 'p:' + this.pythonHash(value, depth);
    if (value instanceof BinaryValue || value instanceof RangeValue) return 'p:' + this.pythonHash(value, depth);
    if (value instanceof SetValue) return 'p:' + this.pythonHash(value, depth);
    if (value instanceof ClassValue || value instanceof InstanceValue || value instanceof BoundMethodValue || value instanceof SuperValue || value instanceof PropertyValue || value instanceof MethodWrapperValue || value instanceof PropertyAccessorValue)
      this.fail("UnsupportedOperationError", "Object dictionary keys require the later identity-hash profile.", "UNSUPPORTED");
    if (value === null) return "none";
    if (value instanceof EllipsisValue) return "ellipsis";
    if (value instanceof ComplexValue) {
      if (Number.isNaN(value.real) || Number.isNaN(value.imag)) {
        if (!this.nanIds.has(value)) this.nanIds.set(value, this.nextNan++);
        return 'nan:' + this.nanIds.get(value);
      }
      const part = number => Number.isFinite(number) && Number.isInteger(number) ? 'n:' + BigInt(number) % 2305843009213693951n : 'f:' + bitsOf(number);
      return value.imag === 0 ? part(value.real) : 'c:' + part(value.real) + ':' + part(value.imag);
    }
    if (typeof value === "bigint" || typeof value === "boolean") {
      const integral = integer(value); this.charge(integral.toString().length);
      return "n:" + integral % 2305843009213693951n;
    }
    if (value instanceof FloatValue) {
      if (Number.isNaN(value.value)) {
        if (!this.nanIds.has(value)) this.nanIds.set(value, this.nextNan++);
        return "nan:" + this.nanIds.get(value);
      }
      return Number.isFinite(value.value) && Number.isInteger(value.value) ? "n:" + BigInt(value.value) % 2305843009213693951n : "f:" + value.bits;
    }
    if (value instanceof StringValue) { this.charge(value.points.length); return "s:" + hashUnits(value.points); }
    if (value instanceof TupleValue) {
      const text = value.items.map(item => {
      const hash = this.hash(item, depth + 1); this.charge(hash.length); return hash.length + ":" + hash;
      }).join("");
      return "t:" + hashUnits(Array.from(text, character => character.charCodeAt(0)));
    }
    if (value instanceof ListValue || value instanceof DictValue) {
      const type = value instanceof ListValue ? "list" : "dict";
      this.fail("TypeError", "cannot use '" + type + "' as a dict key (unhashable type: '" + type + "')");
    }
    this.fail("UnsupportedOperationError", "Hashing this value is deferred.", "UNSUPPORTED");
  }
  objectId(value) {
    this.charge(1);
    if (value === null) return this.int(1n);
    if (typeof value === "boolean") return this.int(value ? 2n : 3n);
    if (typeof value === "bigint") {
      let identity;
      if (this.memory) identity = this.memory.integerIdentity(value);
      else {
        if (!this.integerIdentityIds.has(value)) this.integerIdentityIds.set(value, this.nextIdentity++);
        identity = this.integerIdentityIds.get(value);
      }
      return this.int(identity + 3n);
    }
    return this.int(this.identityHash(value) + 3n);
  }
  identityHash(value) {
    this.charge(1);
    if (this.memory) return this.int(this.memory.identityHash(value));
    if (!this.identityIds.has(value)) this.identityIds.set(value, this.nextIdentity++);
    return this.int(this.identityIds.get(value));
  }
  hashResult(value) {
    if (typeof value !== "bigint" && typeof value !== "boolean") this.fail("TypeError", "__hash__ method should return an integer");
    return this.int(normalizedHash(integer(value)));
  }
  hashParts(value) {
    // Equal ranges describe the same sequence even when their stops differ.
    if (value instanceof RangeValue) {
      const {length, start, step} = value;
      return [length, length === 0n ? null : start, length <= 1n ? null : step];
    }
    return value instanceof SliceValue ? [value.start, value.stop, value.step] : value instanceof TupleValue ? value.items : null;
  }
  combineHash(hash, item) { return BigInt.asUintN(64, (hash ^ BigInt.asUintN(64, item)) * 1099511628211n); }
  stringScalarHash(points) {
    let hash = 14695981039346656037n;
    for (const point of points) { this.charge(1); hash = this.combineHash(hash, BigInt(point)); }
    return normalizedHash(BigInt.asIntN(64, hash ^ BigInt(points.length)));
  }
  exactScalarHash(value) {
    if (value === null) return BigInt.asIntN(64, 0x9e3779b97f4a7c15n);
    if (value instanceof StringValue) return value.namespaceHash ?? this.stringScalarHash(value.points);
    const number = integer(value);
    this.charge(number.toString().length);
    return normalizedHash(number % HASH_MODULUS);
  }
  nameHash(name) {
    this.charge(1);
    let hash = 14695981039346656037n, length = 0;
    for (const char of name) { this.charge(1); length++; hash = this.combineHash(hash, BigInt(char.codePointAt(0))); }
    return normalizedHash(BigInt.asIntN(64, hash ^ BigInt(length)));
  }
  callbackKeyMayMatch(dictionary, name) {
    if (!dictionary.ownedKeys) return false;
    const hash = this.nameHash(name);
    return dictionary.entries.some(entry => this.needsOwnedHash(entry.key) && this.dictionaryEntryHash(entry) === hash);
  }
  pythonHash(value, depth = 0) {
    this.depth(depth); this.charge(1);
    if (value instanceof ParamSpecPartValue) this.fail("TypeError", "unhashable type: 'typing." + value.kind + "'");
    if (value instanceof GenericAliasValue)
      return this.hashResult(this.identityHash(value.origin) ^ this.pythonHash(value.args, depth + 1));
    if (value instanceof UnionValue) {
      let hash = 0n;
      for (const item of value.args.items) hash ^= this.combineHash(1927868237n, this.pythonHash(item, depth + 1));
      return this.hashResult(BigInt.asIntN(64, hash));
    }
    // The exact scalar path already produces a bounded integer. Dictionary
    // probes keep this number in host-local arithmetic until a Python result
    // or a retained value puts it into the arena.
    if (this.exactViewKey(value)) return this.exactScalarHash(value);
    if (value instanceof FrameLocalsValue) this.fail("TypeError", "unhashable type: 'FrameLocalsProxy'");
    if (value instanceof ClassNamespaceValue) this.fail("TypeError", "unhashable type: 'mappingproxy'");
    if (value instanceof DictionaryViewValue && value.kind !== 1) this.fail("TypeError", "unhashable dictionary view");
    const receiverHash = receiver => receiver === null ? this.pythonHash(null) : typeof receiver === "boolean" || typeof receiver === "bigint" ? this.objectId(receiver) : this.identityHash(receiver);
    const native = this.nativeMethodIdentity(value);
    if (native) return this.hashResult(receiverHash(native[0]) ^ (this.nativeCallableDescriptor ? this.identityHash(this.nativeCallableDescriptor(native[1])) :
      BigInt('0x' + hashUnits(Array.from(native[1], char => char.codePointAt(0))))));
    if (value instanceof BoundMethodValue)
      return this.hashResult(this.identityHash(value.callable) ^ receiverHash(value.receiver));
    if (value instanceof MemoryViewValue) {
      if (value.cachedHash !== null) return value.cachedHash;
      this.liveView(value);
      if (!value.readonly) this.fail("ValueError", "cannot hash writable memoryview object");
      if (value.owner.mutable) this.fail("TypeError", "unhashable type: 'bytearray'");
      const hash = this.pythonHash(this.binaryValue(this.viewItems(value)), depth + 1);
      value.cachedHash = hash; return hash;
    }
    if (value instanceof BinaryValue && value.mutable) this.fail("TypeError", "unhashable type: 'bytearray'");
    if (value instanceof SetValue) {
      if (!value.frozen) this.fail("TypeError", "unhashable type: 'set'");
      // Set construction already retained the normalized hash for each key.
      // An immutable aggregate never dispatches to those key callbacks again.
      let hash = 1927868237n;
      for (const entry of value.storage.entries) {
        this.charge(1); const part = BigInt.asUintN(64, this.dictionaryEntryHash(entry));
        hash ^= BigInt.asUintN(64, (part ^ (part << 16n) ^ 89869747n) * 3644798167n);
      }
      return this.hashResult(BigInt.asIntN(64, hash ^ BigInt(value.storage.entries.length) * 69069n));
    }
    const modulus = HASH_MODULUS;
    if (value instanceof ComplexValue) {
      const part = number => {
        if (Number.isNaN(number)) return this.identityHash(value);
        if (!Number.isFinite(number)) return number < 0 ? -314159n : 314159n;
        const bits = BigInt('0x'+bitsOf(number)), exponent = Number((bits>>52n)&2047n);
        const mantissa = (bits&((1n<<52n)-1n)) | (exponent ? 1n<<52n : 0n), power = exponent ? exponent-1075 : -1074;
        let hash = (mantissa%modulus)*(1n<<BigInt((power%61+61)%61))%modulus;
        if (bits>>63n) hash = -hash;
        return hash === -1n ? -2n : hash;
      };
      return this.hashResult(BigInt.asIntN(64,part(value.real)+1000003n*part(value.imag)));
    }
    if (value instanceof FloatValue) {
      if (Number.isNaN(value.value)) return this.identityHash(value);
      if (!Number.isFinite(value.value)) return this.int(value.value < 0 ? -314159n : 314159n);
      const bits = BigInt('0x' + value.bits), exponent = Number((bits >> 52n) & 2047n);
      const mantissa = (bits & ((1n << 52n) - 1n)) | (exponent ? 1n << 52n : 0n);
      const power = exponent ? exponent - 1075 : -1074;
      const shift = BigInt((power % 61 + 61) % 61);
      let hash = (mantissa % modulus) * (1n << shift) % modulus;
      if (bits >> 63n) hash = -hash;
      return this.hashResult(hash);
    }
    if (value instanceof TupleValue || value instanceof BinaryValue || value instanceof SliceValue || value instanceof RangeValue) {
      let hash = 14695981039346656037n;
      const parts = this.hashParts(value) || value.items;
      for (const part of parts) {
        this.charge(1);
        const item = value instanceof BinaryValue ? BigInt(part) : this.pythonHash(part, depth + 1);
        hash = this.combineHash(hash, item);
      }
      return this.hashResult(BigInt.asIntN(64, hash ^ BigInt(parts.length)));
    }
    if (value instanceof ListValue || value instanceof DictValue)
      this.fail("TypeError", "unhashable type: '" + this.typeName(value) + "'");
    if (value instanceof InstanceValue || value instanceof PropertyAccessorValue)
      this.fail("UnsupportedOperationError", "This hash value family requires its separate protocol stage.", "UNSUPPORTED");
    return this.identityHash(value);
  }
  needsOwnedHash(value) {
    const pending = [value], seen = new Set();
    while (pending.length) {
      const item = pending.pop();
      if (item instanceof SliceValue || item instanceof GeneratorValue || item instanceof InstanceValue || item instanceof ClassValue || item instanceof FunctionValue || item instanceof BuiltinValue ||
          item instanceof BoundMethodValue || item instanceof SuperValue || item instanceof PropertyValue || item instanceof MethodWrapperValue ||
          item instanceof DictionaryViewValue || item instanceof NotImplementedValue || item instanceof ModuleValue || item instanceof ProtocolIteratorValue || item instanceof IteratorValue ||
          item instanceof ExceptionValue || item instanceof FloatValue && Number.isNaN(item.value) ||
          item instanceof ComplexValue && (Number.isNaN(item.real) || Number.isNaN(item.imag))) return true;
      if (item instanceof SetValue && item.frozen && !seen.has(item)) {
        // Frozen keys hash without callbacks, but probing an equal key can
        // compare their members and therefore needs the owned dispatcher.
        seen.add(item);
        this.charge(item.storage.entries.length + 1);
        for (const entry of item.storage.entries) pending.push(entry.key);
      }
      if (item instanceof TupleValue && !seen.has(item)) { seen.add(item); this.charge(1); pending.push(...item.items); }
    }
    return false;
  }
  dictionaryNeedsProtocol(dict, key) { return dict instanceof DictValue && (dict.ownedKeys || this.needsOwnedHash(key)); }
  dictionaryEntryHash(entry) {
    if (typeof entry.hash === "bigint") { this.charge(1); return entry.hash; }
    if (!entry.hash.startsWith('p:')) return this.pythonHash(entry.key);
    const digits = entry.hash.slice(2);
    this.charge(digits.length);
    return BigInt(digits);
  }
  dictionarySlotPlan(dictionary) {
    if (dictionary.usable > 0) return {capacity: dictionary.capacity, slots: dictionary.slots, usable: dictionary.usable, compact: false};
    let capacity = 8;
    while (capacity < dictionary.entries.length * 3) capacity *= 2;
    this.charge(dictionary.entries.length + 1);
    return {capacity, slots: dictionary.entries.length, usable: Math.floor(capacity * 2 / 3) - dictionary.entries.length, compact: true};
  }
  commitDictionarySlot(dictionary, plan) {
    if (plan.compact) {
      dictionary.entries.forEach((entry, position) => { entry.position = position; });
      dictionary.layoutVersion++;
    }
    dictionary.capacity = plan.capacity; dictionary.slots = plan.slots + 1; dictionary.usable = plan.usable - 1;
    return plan.slots;
  }
  prepareDictionarySlot(dictionary) { return this.commitDictionarySlot(dictionary, this.dictionarySlotPlan(dictionary)); }
  commitDictionary(dict, key, item, hash, position, remove = false) {
    this.charge(1);
    if (remove) {
      const entries = dict.entries.filter((_, index) => index !== position);
      const bytes = 96 + (dict.namespace ? 16 : 0) + entries.reduce((sum, entry) => sum + (dict.namespace ? 56 : 48) + storedHashBytes(entry.hash), 0);
      this.resize(dict, bytes, entries.flatMap(entry => [entry.key, entry.value]));
      dict.entries = entries; dict.version++; return null;
    }
    if (position >= 0) {
      this.replaceDictionaryValue(dict, position, item);
    } else {
      this.limit(dict.entries.length < VALUE_LIMITS.items, "Container length budget exceeded.");
      const plan = this.dictionarySlotPlan(dict);
      this.resize(dict, valueLayout(dict).bytes + (dict.namespace ? 56 : 48) + storedHashBytes(hash),
        [...dict.entries.flatMap(entry => [entry.key, entry.value]), key, item]);
      dict.entries.push({hash, key, value: item, position: this.commitDictionarySlot(dict, plan), ...(dict.namespace ? {serial: dict.namespace.serial++} : {})}); dict.version++;
    }
    dict.ownedKeys = true; return null;
  }
  replaceDictionaryValue(dictionary, position, item) {
    if (this.memory && !this.memory.reserveReplacement(dictionary, item)) {
      const children = dictionary.entries.flatMap((entry, index) => [entry.key, index === position ? item : entry.value]);
      this.resize(dictionary, valueLayout(dictionary).bytes, children);
    }
    dictionary.entries[position].value = item;
  }
  copyDictionary(dictionary, {fresh = false} = {}) {
    if (!(dictionary instanceof DictValue)) this.fail("TypeError", "Dictionary copy requires a dict.");
    if (this.memory && !this.memory.hasLiveValue(dictionary)) this.memory.primitive(dictionary);
    this.charge(dictionary.entries.length + 1);
    const result = new DictValue();
    result.entries = fresh ? dictionary.entries.map(({key, value, hash}) => ({key, value, hash})) :
      dictionary.entries.map(entry => ({...entry}));
    if (!fresh && dictionary.entries.length >= Math.floor(dictionary.slots * 2 / 3)) {
      result.capacity = dictionary.capacity; result.slots = dictionary.slots; result.usable = dictionary.usable;
    } else {
      while (Math.floor(result.capacity * 2 / 3) < result.entries.length) result.capacity *= 2;
      result.slots = result.entries.length; result.usable = Math.floor(result.capacity * 2 / 3) - result.entries.length;
      result.entries.forEach((entry, position) => { entry.position = position; });
    }
    result.ownedKeys = dictionary.ownedKeys;
    if (!fresh && dictionary.namespace) { result.namespace = {serial: result.entries.length}; result.entries.forEach((entry, serial) => { entry.serial = serial; }); }
    const layout = valueLayout(result);
    return this.make(layout.bytes, layout.children, () => result);
  }
  clearDictionary(dictionary) {
    this.charge(dictionary.entries.length + 1);
    this.resize(dictionary, 96 + (dictionary.namespace ? 16 : 0), []);
    if (dictionary.entries.length) {
      dictionary.version++;
      dictionary.layoutVersion++;
    }
    dictionary.entries = [];
    dictionary.capacity = 8;
    dictionary.slots = 0;
    dictionary.usable = 5;
  }
  cloneDictionaryEntries(destination, source) {
    this.charge(source.entries.length + 1);
    const namespace = destination.namespace;
    const start = namespace?.serial ?? 0;
    const entries = source.entries.map(({key, value, hash, position}, index) =>
      ({key, value, hash, position, ...(namespace ? {serial: start + index} : {})}));
    const bytes = 96 + (namespace ? 16 : 0) +
      entries.reduce((sum, entry) => sum + (namespace ? 56 : 48) + storedHashBytes(entry.hash), 0);
    this.resize(destination, bytes, entries.flatMap(entry => [entry.key, entry.value]));
    destination.entries = entries;
    destination.capacity = source.capacity;
    destination.slots = source.slots;
    destination.usable = source.usable;
    destination.ownedKeys ||= source.ownedKeys;
    destination.version++;
    destination.layoutVersion++;
    if (namespace) namespace.serial += entries.length;
  }
  popDictionaryItem(dictionary) {
    const position = dictionary.entries.length - 1;
    if (position < 0) this.fail("KeyError", "popitem(): dictionary is empty");
    const entry = dictionary.entries[position], result = this.tuple([entry.key, entry.value]);
    const leave = this.memory?.enter(() => [dictionary, result]);
    try {
      this.commitDictionary(dictionary, entry.key, null, null, position, true);
      dictionary.slots = entry.position;
      return result;
    } finally { leave?.(); }
  }
  environmentDictionary(environment) {
    if (environment.dictionary !== null) return environment.dictionaryIdentity ?? environment.dictionary;
    const roots = [environment], leave = this.memory?.enter(() => roots);
    try {
      const entries = [];
      for (const name of environment.order) {
        this.charge(name.length + 1);
        const cell = environment.cells.get(name);
        if (!cell?.bound || name.startsWith("@source:")) continue;
        this.limit(entries.length < VALUE_LIMITS.items, "Container length budget exceeded.");
        const key = this.namespaceName(name);
        roots.push(key);
        const position = entries.length;
        entries.push({key, value: cell.value, hash: this.hash(key), position, serial: position});
      }
      // Ordered environment names are already unique exact strings. Lay out
      // one dictionary so publication needs only one reservation for its edges.
      const prepared = new DictValue(entries.length);
      prepared.entries = entries;
      prepared.version = entries.length;
      prepared.slots = entries.length;
      prepared.usable -= entries.length;
      prepared.namespace = {serial: entries.length};
      const {bytes, children} = valueLayout(prepared);
      const dictionary = this.make(bytes, children, () => prepared);
      roots.push(dictionary);
      // Cells cease to own stale values once the whole snapshot is available.
      const internal = [...environment.cells].filter(([name]) => name.startsWith("@source:"));
      this.resize(environment, 72 + internal.reduce((size, [name]) => size + 32 + 2 * name.length, 0), [dictionary, ...internal.map(([,cell]) => cell)]);
      environment.dictionary = dictionary; environment.cells.clear();
      for (const [name, cell] of internal) environment.cells.set(name, cell);
      return dictionary;
    } finally { leave?.(); }
  }
  find(dict, key) {
    const hash = this.hash(key);
    let pythonHash;
    for (let i = 0; i < dict.entries.length; i++) {
      this.charge(1); const entry = dict.entries[i];
      if ((hash === entry.hash || (typeof entry.hash === "bigint" || entry.hash.startsWith("p:")) && (pythonHash ??= this.pythonHash(key)) === this.dictionaryEntryHash(entry)) &&
          (entry.key === key || this.equal(entry.key, key))) return i;
    }
    return -1;
  }
  classNamespaceEntry(receiver, key) {
    this.charge(1);
    if (this.memory && !this.memory.hasLiveValue(receiver)) this.memory.primitive(receiver);
    const name = this.text(key), owner = receiver.owner;
    if (owner instanceof ClassNamespaceValue || owner instanceof DictValue || owner instanceof InstanceValue || owner.namespaceDictionary) {
      const dictionary = this.classNamespaceDictionary(receiver), position = this.find(dictionary, key);
      return {found: position >= 0, value: position >= 0 ? dictionary.entries[position].value : null};
    }
    if (name === null) {
      // Validate primitive hashability without invoking unadopted key callbacks.
      if (this.needsOwnedHash(key))
        this.fail("UnsupportedOperationError", "Callback-bearing namespace keys require their own stage.", "UNSUPPORTED");
      this.hash(key);
      for (const [stored, value] of owner.namespace) if (typeof stored !== "string" && this.equal(stored, key)) return {found: true, value};
      return {found: false, value: null};
    }
    this.charge(name.length + 1);
    if (name === "__qualname__" || name === "__classcell__") return {found: false, value: null};
    if (owner.namespace.has(name)) return {found: true, value: owner.namespace.get(name)};
    if (name === "__doc__") return {found: true, value: null};
    if (name === "__module__") return {found: true, value: this.string(Array.from(owner.module, char => char.codePointAt(0)))};
    if (["__dict__", "__weakref__", "__firstlineno__", "__static_attributes__"].includes(name))
      this.fail("UnsupportedOperationError", "Native namespace entries require their own layout contract.", "UNSUPPORTED");
    return {found: false, value: null};
  }
  index(value, index) {
    if (value instanceof ClassNamespaceValue) {
      const entry = this.classNamespaceEntry(value, index);
      if (!entry.found) this.fail("KeyError", "Class namespace key not found", "PYTHON", [index]);
      return entry.value;
    }
    if (value instanceof MemoryViewValue) {
      this.liveView(value); index = integer(index);
      if (typeof index !== "bigint") this.fail("TypeError", "memoryview: invalid slice key");
      if (index < 0n) index += BigInt(value.length);
      if (index < 0n || index >= BigInt(value.length)) this.fail("IndexError", "index out of bounds on dimension 1");
      this.charge(1); return this.int(BigInt(value.owner.items[Number(value.offset + value.stride * index)]));
    }
    if (value instanceof DictValue) {
      const found = this.find(value, index);
      if (found < 0) this.fail("KeyError", "Dictionary key not found.", "PYTHON", [index]);
      return value.entries[found].value;
    }
    if (!sequence(value) && !(value instanceof RangeValue)) this.fail("TypeError", "Value is not subscriptable in this stage.");
    index = integer(index);
    if (typeof index !== "bigint") {
      const type = this.typeName(value);
      const keyType = this.typeName(index);
      if (keyType === null) this.fail("TypeError", "Sequence indices must be integers.");
      if (type === "str") this.fail("TypeError", "string indices must be integers, not '" + keyType + "'");
      const label = type === "bytes" ? "byte" : type;
      this.fail("TypeError", label + " indices must be integers or slices, not " + keyType);
    }
    const items = value instanceof RangeValue ? null : elements(value), size = value instanceof RangeValue ? value.length : BigInt(items.length);
    if (index < 0n) index += size;
    if (index < 0n || index >= size) {
      const type = this.typeName(value);
      if (type === "bytes") this.fail("IndexError", "index out of range");
      const label = type === "str" ? "string" : type === "range" ? "range object" : type;
      this.fail("IndexError", label + " index out of range");
    }
    this.charge(1);
    if (value instanceof RangeValue) {
      this.charge(value.start.toString().length + value.step.toString().length * index.toString().length);
      return this.int(value.start + value.step * index);
    }
    return value instanceof StringValue ? this.string([items[Number(index)]]) : value instanceof BinaryValue ? this.int(BigInt(items[Number(index)])) : items[Number(index)];
  }
  set(value, key, item) {
    if (value instanceof MemoryViewValue) {
      this.liveView(value);
      if (value.readonly) this.fail("TypeError", "cannot modify read-only memory");
      key = integer(key);
      if (typeof key !== "bigint") this.fail("TypeError", "memoryview indices must be integers");
      if (key < 0n) key += BigInt(value.length);
      if (key < 0n || key >= BigInt(value.length)) this.fail("IndexError", "memoryview index out of bounds");
      const byte = this.byte(item); this.charge(1); value.owner.items[Number(value.offset + value.stride * key)] = byte; return null;
    }
    if (value instanceof BinaryValue) {
      if (!value.mutable) this.fail("TypeError", "bytes object does not support item assignment");
      key = integer(key);
      if (typeof key !== "bigint") this.fail("TypeError", "Byte indices must be integers");
      if (key < 0n) key += BigInt(value.items.length);
      if (key < 0n || key >= BigInt(value.items.length)) this.fail("IndexError", "bytearray index out of range");
      const byte = this.byte(item); this.charge(1); value.items[Number(key)] = byte; return null;
    }
    if (value instanceof DictValue) {
      const hash = this.hash(key), found = this.find(value, key);
      if (found >= 0) {
        this.replaceDictionaryValue(value, found, item);
      }
      else {
        this.limit(value.entries.length < VALUE_LIMITS.items, "Container length budget exceeded.");
        this.charge(1); const plan = this.dictionarySlotPlan(value);
        this.resize(value, valueLayout(value).bytes + (value.namespace ? 56 : 48) + 2 * hash.length,
          [...value.entries.flatMap(entry => [entry.key, entry.value]), key, item]);
        value.entries.push({hash, key, value: item, position: this.commitDictionarySlot(value, plan), ...(value.namespace ? {serial: value.namespace.serial++} : {})}); value.version++;
      }
      return null;
    }
    if (!(value instanceof ListValue)) this.fail("TypeError", "Item assignment requires a list or dict.");
    key = integer(key);
    if (typeof key !== "bigint") this.fail("TypeError", "List indices must be integers.");
    if (key < 0n) key += BigInt(value.items.length);
    if (key < 0n || key >= BigInt(value.items.length)) this.fail("IndexError", "list assignment index out of range");
    this.charge(1);
    this.resize(value, 64 + 8 * value.items.length, value.items.map((original, index) => index === Number(key) ? item : original));
    value.items[Number(key)] = item; return null;
  }
  append(value, item) {
    if (!(value instanceof ListValue)) this.fail("TypeError", "append requires a list.");
    this.limit(value.items.length < VALUE_LIMITS.items, "Container length budget exceeded.");
    this.charge(1);
    this.resize(value, 64 + 8 * (value.items.length + 1), [...value.items, item]);
    value.items.push(item);
    this.markListGrowth(value);
    return null;
  }
  markListGrowth(value) { if (value.sortMutated === false) value.sortMutated = true; }
  remove(value, key) {
    if (value instanceof MemoryViewValue) { this.liveView(value); this.fail("TypeError", "cannot delete memory"); }
    if (value instanceof BinaryValue) {
      if (!value.mutable) this.fail("TypeError", "'bytes' object doesn't support item deletion");
      return this.deleteByte(value, key);
    }
    if (value instanceof ListValue) {
      key = integer(key);
      if (typeof key !== "bigint") this.fail("TypeError", "List indices must be integers.");
      if (key < 0n) key += BigInt(value.items.length);
      if (key < 0n || key >= BigInt(value.items.length)) this.fail("IndexError", "list assignment index out of range");
      this.charge(value.items.length);
      const items = value.items.filter((_, index) => index !== Number(key));
      this.resize(value, 64 + 8 * items.length, items); value.items = items; return null;
    }
    if (!(value instanceof DictValue)) this.fail("TypeError", "Dictionary deletion requires a dict.");
    const found = this.find(value, key);
    if (found < 0) this.fail("KeyError", "Dictionary key not found.", "PYTHON", [key]);
    this.charge(value.entries.length); value.entries.splice(found, 1); value.version++; return null;
  }
  sliceBounds(length, start, stop, step) {
    step = step === null ? 1n : integer(step);
    if (typeof step !== "bigint") this.fail("TypeError", "slice indices must be integers or None");
    if (step === 0n) this.fail("ValueError", "slice step cannot be zero");
    const positive = step > 0n;
    const low = positive ? 0n : -1n, high = positive ? length : length - 1n;
    const normalize = (index, fallback) => {
      if (index === null) return fallback;
      index = integer(index);
      if (typeof index !== "bigint") this.fail("TypeError", "slice indices must be integers or None");
      if (index < 0n) index += length;
      return index < low ? low : index > high ? high : index;
    };
    start = normalize(start, positive ? 0n : length - 1n);
    stop = normalize(stop, positive ? length : -1n);
    return {start, stop, step, positive};
  }
  mutateViewSlice(value, parts, source) {
    this.liveView(value);
    const {start, stop, step, positive} = this.sliceBounds(BigInt(value.length), ...parts);
    const distance = positive ? stop - start : start - stop;
    const count = distance <= 0n ? 0 : Number((distance - 1n) / (positive ? step : -step) + 1n);
    if (count !== source.length)
      this.fail("ValueError", "memoryview assignment: lvalue and rvalue have different structures");
    const replacement = this.viewItems(source);
    this.charge(count);
    this.releaseView(source);
    let position = value.offset + start * value.stride;
    const stride = step * value.stride;
    for (const item of replacement) {
      value.owner.items[Number(position)] = item;
      position += stride;
    }
    return null;
  }
  mutateByteSlice(value, parts, replacement) {
    const previous = value.items.length;
    const {start, stop, step, positive} = this.sliceBounds(BigInt(previous), ...parts);
    const distance = positive ? stop - start : start - stop;
    const count = distance <= 0n ? 0 : Number((distance - 1n) / (positive ? step : -step) + 1n);
    const added = replacement?.length ?? 0;
    if (step !== 1n && added && added !== count)
      this.fail("ValueError", "attempt to assign bytes of size " + added + " to extended slice of size " + count);
    const length = previous - count + added;
    if (length !== previous || step !== 1n && added === 0) this.checkBufferResize(value);
    this.limit(length <= VALUE_LIMITS.text, "Binary length budget exceeded.");
    if (length === previous) {
      this.charge(added);
      for (let position = start, index = 0; index < added; position += step, index++)
        value.items[Number(position)] = replacement[index];
      return null;
    }
    if (step === 1n) {
      const first = Number(start);
      this.charge(previous - first - count + added);
      this.resize(value, 64 + length, []);
      if (added > count) value.items.length = length;
      value.items.copyWithin(first + added, first + count, previous);
      for (let index = 0; index < added; index++) value.items[first + index] = replacement[index];
      value.items.length = length;
    } else {
      this.charge(previous);
      const first = positive ? start : start + step * BigInt(count - 1);
      const stride = positive ? step : -step;
      this.resize(value, 64 + length, []);
      let selected = first, skipped = 0, written = 0;
      for (let index = 0; index < previous; index++) {
        if (skipped < count && BigInt(index) === selected) {
          selected += stride;
          skipped++;
        } else value.items[written++] = value.items[index];
      }
      value.items.length = length;
    }
    return null;
  }

  mutateSlice(value, start, stop, step, item, remove = false) {
    if (!(value instanceof ListValue)) this.fail("TypeError", "Slice mutation requires a list.");
    const bounds = this.sliceBounds(BigInt(value.items.length), start, stop, step);
    ({start, stop, step} = bounds);
    const {positive} = bounds;
    const positions = [];
    for (let index = start; positive ? index < stop : index > stop; index += step) { this.charge(1); positions.push(Number(index)); }
    let replacement = [];
    if (!remove) {
      if (item instanceof ListValue || item instanceof TupleValue) { this.charge(item.items.length); replacement = item.items.slice(); }
      else if (sequence(item) || item instanceof DictValue || item instanceof IteratorValue || item instanceof InstanceValue)
        this.fail("UnsupportedOperationError", "This slice-assignment iterable requires a later iteration stage.", "UNSUPPORTED");
      else this.fail("TypeError", "can only assign an iterable");
      if (step !== 1n && replacement.length !== positions.length) this.fail("ValueError", "Extended slice assignment requires equal sizes.");
    }
    let items;
    if (!remove && step === 1n) items = [...value.items.slice(0, Number(start)), ...replacement, ...value.items.slice(Number(stop < start ? start : stop))];
    else {
      const selected = new Set(positions);
      items = remove ? value.items.filter((_, index) => !selected.has(index)) : value.items.slice();
      if (!remove) positions.forEach((index, offset) => { items[index] = replacement[offset]; });
    }
    this.limit(items.length <= VALUE_LIMITS.items, "Container length budget exceeded."); this.charge(value.items.length + items.length);
    const grew = items.length > value.items.length;
    this.resize(value, 64 + 8 * items.length, items); value.items = items;
    if (grew) this.markListGrowth(value);
    return null;
  }
  slice(value, start, stop, step) {
    if (value instanceof MemoryViewValue) this.liveView(value);
    if (!sequence(value) && !(value instanceof RangeValue || value instanceof MemoryViewValue)) this.fail("TypeError", "Slicing requires an adopted sequence.");
    const items = value instanceof RangeValue || value instanceof MemoryViewValue ? null : elements(value),
      length = value instanceof RangeValue ? value.length : value instanceof MemoryViewValue ? BigInt(value.length) : BigInt(items.length);
    step = step === null ? 1n : integer(step);
    if (typeof step !== "bigint") this.fail("TypeError", "slice indices must be integers or None");
    if (step === 0n) this.fail("ValueError", "slice step cannot be zero");
    if (value instanceof MemoryViewValue) step = step < -9223372036854775807n ? -9223372036854775807n : step > 9223372036854775807n ? 9223372036854775807n : step;
    const positive = step > 0n, low = positive ? 0n : -1n, high = positive ? length : length - 1n;
    const normalize = (index, fallback) => {
      if (index === null) return fallback;
      index = integer(index);
      if (typeof index !== "bigint") this.fail("TypeError", "slice indices must be integers or None");
      if (index < 0n) index += length;
      return index < low ? low : index > high ? high : index;
    };
    start = normalize(start, positive ? 0n : length - 1n); stop = normalize(stop, positive ? length : -1n);
    if (value instanceof MemoryViewValue) {
      const stride = value.stride * step;
      if (stride < -9223372036854775808n || stride > 9223372036854775807n)
        this.fail("UnsupportedOperationError", "Nested buffer strides outside the signed-size range require a later value stage.", "UNSUPPORTED");
      const distance = positive ? stop - start : start - stop, magnitude = positive ? step : -step;
      return this.viewValue(value.owner, value.offset + value.stride * start, stride, Number(distance <= 0n ? 0n : (distance - 1n) / magnitude + 1n), value.readonly, value.sourceObject);
    }
    if (value instanceof RangeValue) {
      this.charge((value.step.toString().length + 1) * (start.toString().length + stop.toString().length + step.toString().length));
      return this.range([this.int(value.start + value.step * start), this.int(value.start + value.step * stop), this.int(value.step * step)]);
    }
    const result = [];
    for (let index = start; positive ? index < stop : index > stop; index += step) { this.charge(1); result.push(items[Number(index)]); }
    return value instanceof StringValue ? this.string(result) : value instanceof BinaryValue ? this.binaryValue(result, value.mutable) : value instanceof TupleValue ? this.tuple(result) : this.list(result);
  }
  classNamespaceOwner(proxy) {
    let owner = proxy.owner;
    while (owner instanceof ClassNamespaceValue) { this.charge(1); owner = owner.owner; }
    return owner;
  }
  classNamespaceDictionary(proxy) {
    const owner = this.classNamespaceOwner(proxy);
    const dictionary = owner instanceof DictValue ? owner : owner instanceof InstanceValue ? owner.nativePayload : owner.namespaceDictionary;
    if (!(dictionary instanceof DictValue)) throw new TypeError("A materialized namespace dictionary is required.");
    this.memory?.primitive(dictionary); return dictionary;
  }
  enableNamespace(dictionary) {
    if (dictionary.namespace) return dictionary;
    if (dictionary.entries.some(entry => entry.position === undefined)) {
      dictionary.slots = dictionary.entries.length;
      while (Math.floor(dictionary.capacity * 2 / 3) < dictionary.slots) dictionary.capacity *= 2;
      dictionary.usable = Math.floor(dictionary.capacity * 2 / 3) - dictionary.slots;
      dictionary.entries.forEach((entry, position) => { entry.position = position; });
    }
    const bytes = valueLayout(dictionary).bytes + 16 + 8 * dictionary.entries.length;
    this.resize(dictionary, bytes, dictionary.entries.flatMap(entry => [entry.key, entry.value]));
    dictionary.namespace = {serial: dictionary.entries.length};
    dictionary.entries.forEach((entry, serial) => { entry.serial = serial; }); return dictionary;
  }
  dictionaryPosition(dictionary, position, reverse = false) {
    let lower = 0, upper = dictionary.entries.length;
    while (lower < upper) {
      this.charge(1); const middle = Math.floor((lower + upper) / 2), slot = dictionary.entries[middle].position;
      if (slot < position || reverse && slot === position) lower = middle + 1; else upper = middle;
    }
    return reverse ? lower - 1 : lower < dictionary.entries.length ? lower : -1;
  }
  dictionaryIterator(dictionary, kind = 0, reverse = false, owner = dictionary) {
    this.enableNamespace(dictionary); this.charge(1);
    return this.make(owner === dictionary ? 96 : 104, owner === dictionary ? [dictionary] : [dictionary, owner],
      () => new IteratorValue(dictionary, kind, reverse, owner));
  }
  dictionaryView(dictionary, kind, owner = dictionary) {
    return this.make(owner === dictionary ? 56 : 64, owner === dictionary ? [dictionary] : [dictionary, owner],
      () => new DictionaryViewValue(dictionary, kind, owner));
  }
  iterator(value) {
    if (value instanceof ClassNamespaceValue) return this.dictionaryIterator(this.classNamespaceDictionary(value));
    if (value instanceof DictionaryViewValue) return this.dictionaryIterator(value.dictionary, value.kind, false, value.owner ?? value.dictionary);
    if (value instanceof DictValue && value.namespace) return this.dictionaryIterator(value);
    if (value instanceof IteratorValue) return value;
    if (value instanceof RangeValue) { this.charge(1); return this.make(80, [value, 0n], () => new IteratorValue(value)); }
    if (value instanceof MemoryViewValue) this.liveView(value);
    if (!sequence(value) && !(value instanceof DictValue || value instanceof SetValue || value instanceof MemoryViewValue || value instanceof TemplateValue)) this.fail("TypeError", "Value is not iterable in this stage.");
    this.charge(1); return this.make(value.namespace ? 80 : 64, [value], () => new IteratorValue(value));
  }
  isIterator(value) { this.charge(1); return value instanceof GeneratorValue || value instanceof CoroutineIteratorValue || value instanceof IteratorValue || value instanceof ProtocolIteratorValue; }
  finishDictionaryIterator(iterator, name = "StopIteration", message = "") {
    this.resize(iterator, iterator.dictionaryKind === undefined ? 64 : 96, []);
    iterator.value = null;
    delete iterator.owner;
    iterator.exhausted = true;
    this.fail(name, message);
  }
  next(iterator) {
    if (!(iterator instanceof IteratorValue)) this.fail("TypeError", "next requires an iterator.");
    const value = iterator.value; this.charge(1);
    if (iterator.exhausted) this.fail("StopIteration", "");
    if (value instanceof TemplateValue) {
      const count = value.interpolations.items.length;
      while (iterator.index <= count * 2) {
        this.charge(1);
        const index = iterator.index++;
        if (index % 2) return value.interpolations.items[(index - 1) / 2];
        const text = value.strings.items[index / 2];
        if ((text instanceof StringValue ? text : text.nativePayload).points.length !== 0) return text;
      }
      iterator.exhausted = true;
      this.fail("StopIteration", "");
    }
    if (value instanceof MemoryViewValue) {
      this.liveView(value);
      if (iterator.index >= value.length) { iterator.exhausted = true; this.fail("StopIteration", ""); }
      return this.index(value, BigInt(iterator.index++));
    }
    if (value instanceof RangeValue) {
      if (iterator.index >= value.length) { iterator.exhausted = true; this.fail("StopIteration", ""); }
      this.charge(value.start.toString().length + value.step.toString().length * iterator.index.toString().length);
      const item = value.start + value.step * iterator.index, index = this.int(iterator.index + 1n);
      this.resize(iterator, 80, [value, index]); iterator.index = index;
      return this.int(item);
    }
    if (value instanceof DictValue || value instanceof SetValue) {
      const storage = value instanceof SetValue ? value.storage : value, label = value instanceof SetValue ? "Set" : "dictionary";
      if (iterator.invalidated || iterator.size !== storage.entries.length) {
        iterator.invalidated = true; this.fail("RuntimeError", label + " changed size during iteration");
      }
      if (value instanceof DictValue) {
        if (storage.namespace && iterator.dictionaryKind === undefined) {
          this.resize(iterator, 96, [value]); iterator.dictionaryKind = 0; iterator.reverse = false;
        }
        const index = this.dictionaryPosition(storage, iterator.index, iterator.reverse);
        const entry = index < 0 ? null : storage.entries[index];
        if (!entry) return this.finishDictionaryIterator(iterator);
        if (!iterator.reverse && iterator.remaining === 0) return this.finishDictionaryIterator(iterator, "RuntimeError", "dictionary keys changed during iteration");
        const item = iterator.dictionaryKind === 1 ? entry.value : iterator.dictionaryKind === 2 ? this.tuple([entry.key, entry.value]) : entry.key;
        iterator.index = entry.position + (iterator.reverse ? -1 : 1);
        iterator.remaining--;
        return item;
      }
      if (iterator.version !== storage.version) this.fail("UnsupportedOperationError", "Equal-size set mutation during iteration is deferred.", "UNSUPPORTED");
      const index = this.dictionaryPosition(storage, iterator.index);
      if (index < 0) { iterator.exhausted = true; this.fail("StopIteration", ""); }
      iterator.index = storage.entries[index].position + 1; iterator.remaining--; return storage.entries[index].key;
    }
    const items = elements(value);
    if (iterator.index >= items.length) { iterator.exhausted = true; this.fail("StopIteration", ""); }
    const item = items[iterator.index++];
    return value instanceof StringValue ? this.string([item]) : value instanceof BinaryValue ? this.int(BigInt(item)) : item;
  }
  contains(key, value) {
    if (value instanceof ClassNamespaceValue) return this.classNamespaceEntry(value, key).found;
    if (value instanceof MemoryViewValue) return this.viewItems(value).some(byte => this.equal(this.int(BigInt(byte)), key));
    if (value instanceof BinaryValue) {
      if (["bigint", "boolean"].includes(typeof key)) { const byte = this.byte(key); this.charge(value.items.length + 1); return value.items.includes(byte); }
      if (!(key instanceof BinaryValue || key instanceof MemoryViewValue)) this.fail("TypeError", "Binary membership requires a byte integer or binary sequence");
      const items = key instanceof MemoryViewValue ? this.viewItems(key) : key.items;
      this.charge((value.items.length + 1) * (items.length + 1));
      for (let index = 0; index <= value.items.length - items.length; index++)
        if (items.every((byte, offset) => byte === value.items[index + offset])) return true;
      return false;
    }
    if (value instanceof SetValue) return this.findSet(value, key) >= 0;
    if (value instanceof RangeValue) {
      if (key instanceof ComplexValue) { if (key.imag !== 0) return false; key = key.real; }
      else if (key instanceof FloatValue) key = key.value;
      if (typeof key === "number") { if (!Number.isFinite(key) || !Number.isInteger(key)) return false; key = BigInt(key); }
      return this.rangeSearchIndex(value, key) >= 0n;
    }
    if (value instanceof DictValue) return this.find(value, key) >= 0;
    if (value instanceof TupleValue || value instanceof ListValue) return value.items.some(item => {
      this.charge(1); return item === key || this.equal(item, key);
    });
    if (value instanceof StringValue) {
      if (!(key instanceof StringValue)) this.fail("TypeError", "String membership requires a str left operand.");
      const a = value.points, b = key.points; this.charge((a.length + 1) * (b.length + 1));
      for (let i = 0; i <= a.length - b.length; i++) if (b.every((point, j) => point === a[i + j])) return true;
      return false;
    }
    this.fail("TypeError", "Membership requires an adopted container.");
  }
  unary(operation, value) {
    this.charge(1);
    if (operation === "truth") return this.truth(value);
    if (operation === "not") return !this.truth(value);
    if (operation === "len") {
      if (value instanceof ClassNamespaceValue) return this.int(BigInt(this.classNamespaceDictionary(value).entries.length));
      if (value instanceof DictionaryViewValue) return this.int(BigInt(value.dictionary.entries.length));
      if (value instanceof MemoryViewValue) { this.liveView(value); return this.int(BigInt(value.length)); }
      if (value instanceof RangeValue) {
        if (value.length > 9223372036854775807n) this.fail("OverflowError", "Python int too large to convert to length");
        return value.length;
      }
      if (sequence(value)) return BigInt(elements(value).length);
      if (value instanceof DictValue) return BigInt(value.entries.length);
      if (value instanceof SetValue) return BigInt(value.storage.entries.length);
      this.fail("TypeError", "Value has no len() in this stage.");
    }
    if (operation === "iter") return this.iterator(value);
    if (operation === "next") return this.next(value);
    if (operation === "invert" && this.numeric) {
      if (!["bigint", "boolean"].includes(typeof value)) this.fail("TypeError", "Bitwise inversion requires an integer.");
      this.charge(integer(value).toString().length); return this.int(~integer(value));
    }
    if (!["negative", "positive"].includes(operation)) this.fail("UnsupportedOperationError", "Unknown unary operation.", "UNSUPPORTED");
    if (value instanceof ComplexValue) return operation === "positive" ? value : this.complex(-value.real, -value.imag);
    if (!numeric(value)) this.fail("TypeError", "Unary numeric operation requires a number.");
    return value instanceof FloatValue ? this.float(operation === "negative" ? -value.value : value.value) :
      this.int(operation === "negative" ? -integer(value) : integer(value));
  }
  binary(operation, left, right) {
    this.charge(1);
    if (operation === "matmul") this.fail("TypeError", "unsupported operand types for @");
    if (operation === "equal") return this.equal(left, right);
    if (operation === "not-equal") return !this.equal(left, right);
    if (operation === "less") return this.less(left, right);
    if (operation === "greater") return this.less(right, left);
    if (operation === "less-equal") return this.less(left, right) || this.equal(left, right);
    if (operation === "greater-equal") return this.less(right, left) || this.equal(left, right);
    if (operation === "is") {
      if (left === null || right === null) return left === right;
      if (!this.numeric && (typeof left === "bigint" || typeof right === "bigint"))
        this.fail("UnsupportedOperationError", "Integer identity requires the current source value profile.", "UNSUPPORTED");
      if (typeof left === "bigint" && typeof right === "bigint") this.charge(valueLayout(left).work + valueLayout(right).work);
      return left === right;
    }
    if (operation === "contains") return this.contains(left, right);
    if (operation === "getitem") return this.index(left, right);
    if (operation === "append") return this.append(left, right);
    if (operation === "dict-delete") return this.remove(left, right);
    if (left instanceof BinaryValue && operation === "add" && (right instanceof BinaryValue || right instanceof MemoryViewValue))
      return this.binaryValue([...left.items, ...(right instanceof MemoryViewValue ? this.viewItems(right) : right.items)], left.mutable);
    if (operation === "multiply" && (left instanceof BinaryValue || right instanceof BinaryValue)) {
      const value = left instanceof BinaryValue ? left : right, count = integer(value === left ? right : left);
      if (typeof count !== "bigint") this.fail("TypeError", "Binary repetition requires an integer");
      if (count < -9223372036854775808n || count > 9223372036854775807n) this.fail("OverflowError", "cannot fit repetition into an index-sized integer");
      this.charge(count.toString().length); const size = BigInt(value.items.length) * (count < 0n ? 0n : count);
      this.limit(size <= BigInt(VALUE_LIMITS.text), "Binary length budget exceeded.");
      this.charge(Number(size)); return this.binaryValue(Array.from({length: Number(size)}, (_, index) => value.items[index % value.items.length]), value.mutable);
    }
    if ((left instanceof SetValue || right instanceof SetValue) && ["bit-and", "bit-or", "bit-xor", "subtract"].includes(operation))
      return this.setAlgebra(operation, left, right);
    if (left instanceof ComplexValue || right instanceof ComplexValue) {
      if (!["add", "subtract", "multiply", "divide", "power"].includes(operation)) this.fail("TypeError", "This operator does not accept complex values");
      const parts = value => value instanceof ComplexValue ? [value.real,value.imag] : [this.number(value),0];
      const a = parts(left), b = parts(right), controls = {charge:this.charge,fail:this.fail};
      if (operation === "power") {
        if (b[1] !== 0) this.fail("UnsupportedOperationError", "Non-real complex exponents require a later numeric stage.", "UNSUPPORTED");
        return this.complex(...complexPower(a,b[0],controls));
      }
      if (!(left instanceof ComplexValue) || !(right instanceof ComplexValue)) {
        if (![...a,...b].every(Number.isFinite)) this.fail("UnsupportedOperationError", "Non-finite complex arithmetic requires a later numeric stage.", "UNSUPPORTED");
        if (operation === "add") return this.complex(a[0]+b[0],left instanceof ComplexValue ? a[1] : b[1]);
        if (operation === "subtract") return this.complex(a[0]-b[0],left instanceof ComplexValue ? a[1] : -b[1]);
        if (operation === "multiply") return this.complex(a[0]*b[0],left instanceof ComplexValue ? a[1]*b[0] : a[0]*b[1]);
        if (!(right instanceof ComplexValue)) {
          if (b[0] === 0) this.fail("ZeroDivisionError", "complex division by zero", "ZERO_DIVISION");
          return this.complex(a[0]/b[0],a[1]/b[0]);
        }
        if (b[0] === 0 && b[1] === 0) this.fail("ZeroDivisionError", "complex division by zero", "ZERO_DIVISION");
        if (Math.abs(b[0]) >= Math.abs(b[1])) {
          const ratio = b[1]/b[0], scale = b[0]+b[1]*ratio;
          return this.complex(a[0]/scale,-a[0]*ratio/scale);
        }
        const ratio = b[0]/b[1], scale = b[0]*ratio+b[1];
        return this.complex(a[0]*ratio/scale,-a[0]/scale);
      }
      return this.complex(...complexArithmetic(operation,a,b,controls));
    }
    if (this.numeric && ["bit-and", "bit-or", "bit-xor", "left-shift", "right-shift", "power"].includes(operation)) {
      if (!["bigint", "boolean"].includes(typeof left) || !["bigint", "boolean"].includes(typeof right)) {
        if (operation === "power" && numeric(left) && numeric(right))
          return this.float(powerReals(this.number(left), this.number(right), {fail: this.fail}));
        this.fail("TypeError", "This operator requires adopted integers.");
      }
      const a = integer(left), b = integer(right);
      this.charge(a.toString().length + b.toString().length);
      if (operation === "power") {
        const result = powerIntegers(a, b, {charge: this.charge, fail: this.fail, digits: VALUE_LIMITS.digits});
        return typeof result === "bigint" ? this.int(result) : this.float(result);
      }
      if (["left-shift", "right-shift"].includes(operation)) {
        if (b < 0n) this.fail("ValueError", "negative shift count");
        if (a === 0n) return this.int(0n);
        const bits = BigInt((a < 0n ? -a : a).toString(2).length);
        if (operation === "right-shift") return this.int(b >= bits ? a < 0n ? -1n : 0n : a >> b);
        if (b + bits > BigInt(Math.ceil(VALUE_LIMITS.digits * Math.log2(10))))
          this.fail("ExecutionLimitError", "Integer shift exceeds the digit budget.", "BUDGET");
        this.charge(Number(b) + Number(bits)); return this.int(a << b);
      }
      const result = operation === "bit-and" ? a & b : operation === "bit-or" ? a | b : a ^ b;
      return typeof left === "boolean" && typeof right === "boolean" ? result !== 0n : this.int(result);
    }
    if (operation === "add" && sequence(left) && left.constructor === right?.constructor) {
      const a = elements(left), b = elements(right);
      this.limit(a.length + b.length <= (left instanceof StringValue ? VALUE_LIMITS.text : VALUE_LIMITS.items), "Sequence length budget exceeded.");
      return left instanceof StringValue ? this.string([...a, ...b]) : left instanceof TupleValue ? this.tuple([...a, ...b]) : this.list([...a, ...b]);
    }
    if (!["add", "subtract", "multiply", "floor-divide", "modulo", "divide"].includes(operation)) this.fail("UnsupportedOperationError", "Unknown binary operation.", "UNSUPPORTED");
    if (operation === "multiply" && ((sequence(left) && ["bigint", "boolean"].includes(typeof right)) ||
        (sequence(right) && ["bigint", "boolean"].includes(typeof left)))) {
      if (!this.numeric) this.fail("UnsupportedOperationError", "Sequence repetition requires the source value profile.", "UNSUPPORTED");
      const value = sequence(left) ? left : right, count = value === left ? right : left;
      return this.repeat(value, count);
    }
    if (!numeric(left) || !numeric(right)) this.fail("TypeError", "Numeric operation requires adopted numbers.");
    const cost = value => value instanceof FloatValue ? 16 : integer(value).toString().replace(/^-/, "").length;
    this.charge(["multiply", "floor-divide", "modulo", "divide"].includes(operation) ? cost(left) * cost(right) : Math.max(cost(left), cost(right)));
    if (!(left instanceof FloatValue) && !(right instanceof FloatValue)) {
      const a = integer(left), b = integer(right);
      if (operation === "add") return this.int(a + b);
      if (operation === "subtract") return this.int(a - b);
      if (operation === "multiply") return this.int(a * b);
      if (operation === "divide") {
        if (!this.numeric) this.fail("UnsupportedOperationError", "Integer true division is outside this bytecode profile.", "UNSUPPORTED");
        return this.float(divideIntegers(a, b, {charge: this.charge, fail: this.fail}));
      }
      if (b === 0n) this.fail("ZeroDivisionError", "division by zero", "ZERO_DIVISION");
      let quotient = a / b;
      if (a % b !== 0n && (a < 0n) !== (b < 0n)) quotient--;
      return this.int(operation === "floor-divide" ? quotient : a - quotient * b);
    }
    const a = this.number(left), b = this.number(right);
    if (operation === "add") return this.float(a + b);
    if (operation === "subtract") return this.float(a - b);
    if (operation === "multiply") return this.float(a * b);
    if (b === 0) this.fail("ZeroDivisionError", "division by zero", "ZERO_DIVISION");
    if (operation === "divide") return this.float(a / b);
    // Python divmod adjusts the remainder sign and rounds a near-integral quotient.
    let remainder = a % b, quotient = (a - remainder) / b;
    if (remainder !== 0) { if ((b < 0) !== (remainder < 0)) { remainder += b; quotient--; } }
    else remainder = b < 0 || Object.is(b, -0) ? -0 : 0;
    let floor;
    if (quotient !== 0) { floor = Math.floor(quotient); if (quotient - floor > 0.5) floor++; }
    else floor = (a / b < 0 || Object.is(a / b, -0)) ? -0 : 0;
    return this.float(operation === "floor-divide" ? floor : remainder);
  }
  numericCall(name, args) {
    const controls = {charge: this.charge, fail: this.fail};
    const whole = value => {
      if (!["bigint", "boolean"].includes(typeof value)) this.fail("TypeError", "An integer argument is required.");
      return integer(value);
    };
    const text = value => this.string(Array.from(value, character => character.codePointAt(0)));
    if (name === "abs") {
      if (args[0] instanceof ComplexValue) {
        const result = Math.hypot(args[0].real,args[0].imag);
        if (!Number.isFinite(result) && Number.isFinite(args[0].real) && Number.isFinite(args[0].imag)) this.fail("OverflowError", "absolute value too large");
        return this.float(result);
      }
      if (args[0] instanceof FloatValue) return this.float(Math.abs(args[0].value));
      const value = whole(args[0]); return this.int(value < 0n ? -value : value);
    }
    if (name === "pow") {
      if (args[2] === null) return this.binary("power", args[0], args[1]);
      return this.int(modularPower(whole(args[0]), whole(args[1]), whole(args[2]), controls));
    }
    if (name === "round") {
      const ndigits = args[1] === null ? null : whole(args[1]);
      const result = args[0] instanceof FloatValue ? roundReal(args[0].value, ndigits, controls) : roundInteger(whole(args[0]), ndigits, controls);
      return typeof result === "bigint" ? this.int(result) : this.float(result);
    }
    if (name === "ord") {
      if (args[0] instanceof BinaryValue) {
        if (args[0].items.length !== 1) this.fail("TypeError", "ord() requires a one-byte binary value");
        return this.int(BigInt(args[0].items[0]));
      }
      if (!(args[0] instanceof StringValue) || args[0].points.length !== 1) this.fail("TypeError", "ord() requires a one-character string.");
      return this.int(BigInt(args[0].points[0]));
    }
    const value = whole(args[0]);
    if (name === "chr") {
      if (value < 0n || value > 0x10ffffn) this.fail("ValueError", "chr() argument is outside Unicode.");
      return this.string([Number(value)]);
    }
    const absolute = value < 0n ? -value : value, base = {bin: 2, oct: 8, hex: 16}[name];
    if (!base) this.fail("UnsupportedOperationError", "Unknown numeric builtin.", "UNSUPPORTED");
    this.charge(absolute.toString(2).length);
    return text((value < 0n ? "-" : "") + {bin: "0b", oct: "0o", hex: "0x"}[name] + absolute.toString(base));
  }
}

export function encodeValue(value) {
  let work = 0;
  return new ValueRuntime({charge: amount => {
    if ((work += amount) > 1_000_000) {
      const error = new Error("By-value encoding work budget exceeded."); error.name = "ExecutionLimitError"; error.code = "BUDGET"; throw error;
    }
  }}).encode(value);
}

// Logical byte costs and explicit edges for the lifetime/accounting layer.
// Primitive BigInts are conservatively counted per root/edge; object aliases once.
const layoutTupleValue = value => ({bytes: 64 + 8 * value.items.length, children: value.items});
const layoutNotImplementedValue = () => ({bytes: 48, children: []});
// Owned probes already normalize Python hashes to a fixed-width value.
const storedHashBytes = hash => typeof hash === "bigint" ? 8 : 2 * hash.length;

const vmLayouts = new Map([
  [StringValue.prototype, value => ({bytes: 64 + 4 * value.points.length +
    (value.namespaceName === undefined ? 0 : 40 + 2 * value.namespaceName.length), children: []})],
  [Cell.prototype, value => ({bytes: 48, children: value.bound ? [value.value] : []})],
  [PropertyAccessorValue.prototype, value => ({bytes: 64, children: [value.property]})],
  [AppendValue.prototype, value => ({bytes: 64, children: [value.receiver]})],
  [ValueMethod.prototype, value => ({bytes: 64 + 2 * value.name.length, children: [value.receiver]})],
  [BuiltinValue.prototype, value => ({bytes: (value.abcParents ? 16 + 16 * value.abcParents.length : 0) + (value.namespaceKeys ? 8 + 8 * value.namespaceKeys.length : 0) + 48 + 2 * value.name.length + (value.nativeOwner ? 8 : 0) + (value.namespaceDictionary ? 8 : 0) + (value.qualifiedName === undefined ? 0 : 8),
    children: [...(value.namespaceKeys || []), ...(value.nativeOwner ? [value.nativeOwner] : []), ...(value.namespaceDictionary ? [value.namespaceDictionary] : []), ...(value.qualifiedName === undefined ? [] : [value.qualifiedName])]})],
  [CodePool.prototype, value => ({bytes: value.bytes + (value.source === null ? 0 : 32 + 2 * value.source.source.length) + (value.codeObjects === null ? 0 : 8 + 8 * value.codeObjects.size), children: [...value.code.constants, ...(value.module ? [value.module] : []), ...(value.codeObjects?.values() ?? [])]})],
  [DictValue.prototype, value => {
    let bytes = value.namespace ? 112 : 96;
    const cellBytes = value.namespace ? 56 : 48;
    const children = [];
    for (const entry of value.entries) {
      bytes += cellBytes + storedHashBytes(entry.hash);
      children.push(entry.key, entry.value);
    }
    return {bytes, children};
  }],
  [Environment.prototype, value => {
    let bytes = 64;
    const children = [];
    if (value.dictionary !== null) {
      bytes += 8;
      children.push(value.dictionary);
      if (value.dictionaryIdentity) {
        bytes += 8;
        children.push(value.dictionaryIdentity);
      }
    }
    for (const [key, cell] of value.cells) {
      bytes += 32 + 2 * key.length;
      children.push(cell);
    }
    return {bytes, children};
  }],
  [FunctionValue.prototype, value => {
      const metadata = [value.identityName, value.identityQualname, value.identityModule, value.builtins, value.closureTuple,
        value.annotator, value.annotations, value.annotationClass, value.annotationNamespace, value.typeParameters].filter(item => item != null);
      const defaults = [...(Array.isArray(value.positionalDefaults) ? value.positionalDefaults : [value.positionalDefaults]),
        ...(value.keywordDefaults instanceof Map ? value.keywordDefaults.values() : [value.keywordDefaults])].filter(item => item != null);
      return {bytes: 80 + 8 * (value.closure.size + defaults.length + (value.attributes === null ? 0 : 1) + (value.documentation === null ? 0 : 1) + metadata.length),
        children: [value.pool, value.globals, ...value.closure.values(), ...defaults, ...(value.attributes === null ? [] : [value.attributes]), ...(value.documentation === null ? [] : [value.documentation]), ...metadata]};
  }],
  [TupleValue.prototype, layoutTupleValue],
  [ListValue.prototype, layoutTupleValue],
  [NoDefaultValue.prototype, () => ({bytes: 48, children: []})],
  [TypeVarValue.prototype, value => {
      const children = [value.name, ...Object.values(value.evaluators).filter(Boolean), ...Object.values(value.cached)];
      return {bytes: 40 + 8 * children.length, children};
  }],
  [GenericAliasValue.prototype, value => ({bytes: 80, children: [value.origin, value.args, value.parameters]})],
  [UnionValue.prototype, value => ({bytes: 64, children: [value.args, value.parameters]})],
  [ParamSpecPartValue.prototype, value => ({bytes: 56, children: [value.origin]})],
  [TypeAliasValue.prototype, value => {
      const children = [value.name, value.evaluator, value.module, value.parameters];
      if (value.cached !== undefined) children.push(value.cached);
      return {bytes: 48 + 8 * children.length, children};
  }],
  [TemplateValue.prototype, value => ({bytes: 80, children: [value.strings, value.interpolations]})],
  [InterpolationValue.prototype, value => ({bytes: 96, children: [value.value, value.expression, value.conversion, value.format_spec]})],
  [TextOutputBuffer.prototype, value => ({bytes: 64 + 4 * value.points.length, children: value.first === null ? [] : [value.first]})],
  [ListSortStorage.prototype, value => ({bytes: 96, children: [value.owner, value.working]})],
  [IntegerIdentityRecord.prototype, value => ({bytes: 64 + 2 * (value.integer.toString().length + value.identity.toString().length), children: []})],
  [FloatValue.prototype, value => ({bytes: 64, children: []})],
  [SeededRandomState.prototype, () => ({bytes: SeededRandomState.storageBytes, children: []})],
  [ComplexValue.prototype, value => ({bytes: 80, children: []})],
  [RangeValue.prototype, value => ({bytes: 112, children: [value.start, value.stop, value.step, value.length]})],
  [BinaryValue.prototype, value => ({bytes: 64 + value.items.length, children: []})],
  [MemoryViewValue.prototype, value => ({bytes: 112 + (value.sourceObject ? 8 : 0), children: value.released ? [] : [value.owner, ...(value.sourceObject ? [value.sourceObject] : [])]})],
  [SetValue.prototype, value => ({bytes: 64, children: [value.storage]})],
  [DictionaryViewValue.prototype, value => ({bytes: value.owner === undefined ? 56 : 64,
    children: value.owner === undefined ? [value.dictionary] : [value.dictionary, value.owner]})],
  [IteratorValue.prototype, value => value.dictionaryKind !== undefined ? {bytes: value.owner === undefined ? 96 : 104,
    children: value.value === null ? [] : value.owner === undefined ? [value.value] : [value.value, value.owner]} : value.value?.namespace ? {bytes: 80, children: [value.value]} : value.value instanceof RangeValue ? {bytes: 80, children: [value.value, value.index]} : {bytes: 64, children: value.value === null ? [] : [value.value]}],
  [AnextAwaitableValue.prototype, value => ({bytes: 48, children: [value.awaitable, value.fallback]})],
  [CoroutineIteratorValue.prototype, value => ({bytes: 40, children: [value.coroutine]})],
  [AsyncGeneratorAwaitableValue.prototype, value => ({
    bytes: 64 + (value.throwArgs === null ? 0 : 8 + 8 * value.throwArgs.length),
    children: [value.generator, value.initialValue, ...(value.throwArgs ?? [])]})],
  [SuspendedFunctionValue.prototype, value => ({bytes: 152 + 8 * ([value.reflector, value.identityName, value.identityQualname, value.origin].filter(item => item != null).length) + 48 * (value.frame?.tasks.length ?? 0) + 32 * (value.frame?.locals.size ?? value.bindings.size) + 8 * (value.frame?.tasks.reduce((sum, task) => sum + (task.stack?.length ?? 0), 0) ?? 0), children: generatorRoots(value)})],
  [FrameValue.prototype, value => {
    const overlays = value.raw.inlineFrames ?? [];
    const cells = overlays.flatMap(frame => [...frame.locals.values(), ...frame.closure.values()]);
    return {bytes: 128 + 32 * overlays.length + 8 * (value.locals.size + value.closure.size + cells.length +
      (value.keys === null ? 0 : 1) + (value.extras === null ? 0 : 1)) +
      (value.nameKeys === null ? 0 : 8 + [...value.nameKeys.keys()].reduce((sum, name) => sum + 32 + 2 * name.length, 0)),
      children: [value.pool, value.callable, value.back, ...value.locals.values(), ...value.closure.values(), ...cells,
        value.keys, value.extras, ...(value.nameKeys?.values() ?? []), ...(value.raw.namespaceEnvironment ? [value.raw.namespaceEnvironment] : [])]};
  }],
  [FrameLocalsValue.prototype, value => ({bytes: 48, children: [value.frame]})],
  [LazyIteratorValue.prototype, value => ({bytes: 104 + 8 * value.iterators.length, children: [...value.iterators, value.callable, value.index]})],
  [ProtocolIteratorValue.prototype, value => ({bytes: 88, children: [value.source, value.sentinel, value.index]})],
  [NotImplementedValue.prototype, layoutNotImplementedValue],
  [EllipsisValue.prototype, layoutNotImplementedValue],
  [SliceValue.prototype, value => ({bytes: 88, children: [value.start, value.stop, value.step]})],
  [CodeValue.prototype, value => ({bytes: 56 + 24 * value.metadata.size, children: [value.pool, ...value.metadata.values()]})],
  [ModuleValue.prototype, value => ({bytes: 112 + 2 * value.name.length + (value.type ? 8 : 0) + (value.origin ? 8 : 0), children: [value.environment, value.pool, ...(value.type ? [value.type] : []), ...(value.origin ? [value.origin] : [])]})],
  [CallArguments.prototype, value => ({bytes: 80 + (value.keywordMap === null ? 0 : 8) + 8 * value.args.length + value.keywords.reduce((sum, key) => sum + 24 + 2 * key.length, 0),
    children: [value.callable, ...value.args, ...value.keywordValues, ...(value.keywordMap === null ? [] : [value.keywordMap])]})],
  [ClassValue.prototype, value => ({bytes: (value.parameterAliases ? 8 + 16 * value.parameterAliases.length : 0) + (value.abcParents ? 16 + 16 * value.abcParents.length : 0) + (value.storage?.explicit || value.storage?.count ? 48 + value.storage.ownNames.reduce((sum, name) => sum + 8 + 2 * name.length, 0) : 0) + (value.namespaceKeys ? 8 + 8 * value.namespaceKeys.length : 0) + 128 + 2 * (value.name.length + value.qualname.length + value.module.length) +
    8 * ((value.annotationGlobals ? 1 : 0) + value.bases.length + value.mro.length + (value.identityName === undefined ? 0 : 1) + (value.identityQualname === undefined ? 0 : 1) + (value.metaclass === null ? 0 : 1) + (value.namespaceDictionary ? 1 : 0)) + (value.protocolNames === null ? 0 : 8 + value.protocolNames.reduce((sum, name) => sum + 8 + 2 * name.length, 0)) + (value.namespaceEntries === null ? 0 : 8 + value.namespaceEntries.reduce((sum, entry) => sum + 40 + storedHashBytes(entry.hash), 0)) + (value.staticAttributes || []).reduce((sum, name) => sum + 8 + 2 * name.length, 0) + [...value.namespace.keys()].reduce((sum, key) => sum + 32 + (typeof key === "string" ? 2 * key.length : 8), 0),
    children: [...(value.annotationGlobals ? [value.annotationGlobals] : []), ...(value.parameterAliases || []).flat(), ...(value.namespaceKeys || []), ...value.bases, ...value.mro.filter(item => item !== value), ...[...value.namespace.keys()].filter(key => typeof key !== "string"), ...value.namespace.values(), ...(value.namespaceEntries || []).map(entry => entry.key), ...(value.namespaceDictionary ? [value.namespaceDictionary] : []), ...(value.metaclass === null ? [] : [value.metaclass]), ...(value.identityName === undefined ? [] : [value.identityName]), ...(value.identityQualname === undefined ? [] : [value.identityQualname])]})],
  [NamespaceLookupCache.prototype, value => ({bytes: 64 + value.entries.reduce((sum, entry) => sum + 48 + 2 * entry.name.length, 0),
    children: value.entries.flatMap(entry => [entry.owner, entry.dictionary, entry.key])})],
  [HierarchyTransaction.prototype, value => ({bytes: 96 + 8 * value.bases.length + value.snapshots.reduce((sum, entry) => sum + 64 + 8 * (entry.bases.length + entry.mro.length + (entry.installed?.length || 0)), 0),
    children: [value.type, ...value.bases, ...value.snapshots.flatMap(entry => [entry.type, ...entry.bases, ...entry.mro, ...(entry.installed || [])])]})],
  [ClassNamespaceValue.prototype, value => ({bytes: 48, children: [value.owner]})],
  [InstanceValue.prototype, value => value.attributes instanceof Map ?
    {bytes: 80 + (value.nativePayload === undefined ? 0 : 8) + (value.slotValues ? 8 + 8 * value.type.storage.count : 0) + [...value.attributes.keys()].reduce((sum, key) => sum + 32 + 2 * key.length, 0),
      children: [value.type, ...(value.nativePayload === undefined ? [] : [value.nativePayload]), ...value.attributes.values(), ...(value.slotValues?.values() || [])]} : {bytes: 88 + (value.nativePayload === undefined ? 0 : 8) + (value.slotValues ? 8 + 8 * value.type.storage.count : 0), children: [value.type, value.attributes, ...(value.nativePayload === undefined ? [] : [value.nativePayload]), ...(value.slotValues?.values() || [])]}],
  [BoundMethodValue.prototype, value => ({bytes: 64, children: [value.callable, value.receiver]})],
  [SuperValue.prototype, value => ({bytes: 72, children: [value.thisclass, value.self, value.selfClass]})],
  [PropertyValue.prototype, value => ({bytes: 80 + (value.propertyName === undefined ? 0 : 8) + (value.documentation == null ? 0 : 8),
    children: [value.fget, value.fset, value.fdel, ...(value.propertyName === undefined ? [] : [value.propertyName]), ...(value.documentation == null ? [] : [value.documentation])]})],
  [MethodWrapperValue.prototype, value => ({bytes: 64 + (value.attributes === null ? 0 : 8), children: [value.callable, ...(value.attributes === null ? [] : [value.attributes])]})],
  [TracebackValue.prototype, value => ({bytes: 112 + (value.site.lasti === undefined ? 0 : 16) + 2 * (value.site.function.length + (value.site.location?.filename.length || 0)),
    children: [value.site.frame, value.next]})],
  [ExceptionValue.prototype, value => {
      const entries = value.attributes instanceof Map ? [...value.attributes] : null;
      return {bytes: 96 + Math.max(0, value.args.length - 1) * 8 + (value.argsTuple === undefined ? 0 : 8) +
        (value.type ? 8 : 0) + (value.attributes === null ? 0 : entries ? 32 + entries.reduce((sum, [key]) => sum + 32 + 2 * key.length, 0) : 8) +
        (value.slotValues ? 8 + 8 * value.type.storage.count : 0) +
        (value.cause === undefined ? 0 : 8) + (Object.hasOwn(value, "stopValue") ? 8 : 0) + 2 * (value.name.length + value.message.length) +
        (value.tracebackView ? 8 : 0) + (value.nativeFields ? 32 + 8 * value.nativeFields.size : 0) +
        (value.nativeFieldBoundaries ? 32 + 8 * value.nativeFieldBoundaries.size : 0) +
        value.traceback.reduce((sum, frame) => sum + 64 + 2 * (frame.function.length + (frame.location?.filename.length || 0)), 0),
        children: [...value.args, ...(value.argsTuple === undefined ? [] : [value.argsTuple]), ...(value.context ? [value.context] : []),
          ...(value.cause == null ? [] : [value.cause]), ...(Object.hasOwn(value, "stopValue") ? [value.stopValue] : []),
          ...value.traceback.map(site => site.frame), ...(value.tracebackView ? [value.tracebackView] : []), ...(value.nativeFields?.values() || []),
          ...(value.type ? [value.type] : []), ...(value.attributes === null ? [] : entries ? entries.map(([, item]) => item) : [value.attributes]),
          ...(value.slotValues?.values() || [])]};
  }],
]);

export function valueLayout(value) {
  if (value === null || typeof value === "boolean") return {bytes: 8, children: []};
  if (typeof value === "bigint") {
    const digits = (value < 0n ? -value : value).toString().length;
    return {bytes: 24 + 2 * digits, children: [], work: digits};
  }
  if (value !== null && typeof value === "object") {
    for (let prototype = Object.getPrototypeOf(value); prototype !== null; prototype = Object.getPrototypeOf(prototype)) {
      const layout = vmLayouts.get(prototype);
      if (layout) return layout(value);
    }
  }
  throw new TypeError("Only adopted VM values have an allocation layout.");
}
