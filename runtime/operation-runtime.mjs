import {dynamicImporter} from "./dynamic-imports.mjs";
import {textFormatting} from "./text-formatting.mjs";
import {allowsRendererSearch, rendererHtmlToken, rendererHtmlUnescape, rendererMatch, rendererPattern, rendererUrlHostInfo, rendererUrlSplit} from "./renderer-text.mjs";
import {stableSorting} from "./sorting.mjs";
import {lazyIteration} from "./lazy-iteration.mjs";
import {addCompensated, reprReal, totalCompensated} from "./numeric.mjs";
import {SeededRandomState} from "./random-state.mjs";
import {dynamicEvaluator} from "./dynamic-evaluation.mjs";
import {dynamicCompiler} from "./dynamic-source.mjs";
import {isPythonIdentifier} from "./source-identifiers.mjs";
import {NATIVE_SUBCLASS_BASES, CONTAINER_METHODS, CONTAINER_METHOD_NAMES, BYTEARRAY_LOOKUP_METHODS, ASYNC_FUNCTION_METHODS} from "./class-values.mjs";
import {ARITHMETIC_SLOTS, ORDERING_SLOTS, CLASS_PROTOCOL_NAMES, NATIVE_PROTOCOL_KEYS, allowsClassSpecial} from "./class-policy.mjs";
import {VALUE_LIMITS, TEXT_CASE_MAPPING_METHODS, TEXT_PREDICATE_METHODS, BINARY_ASCII_METHODS, SEQUENCE_PADDING_METHODS, SEQUENCE_SEARCH_METHODS, REAL_FORMAT_PRESENTATIONS, StringValue, TextOutputBuffer, GenericAliasValue, UnionValue, TypeAliasValue, TypeVarValue, ParamSpecPartValue, NoDefaultValue, TYPE_EXPRESSION_MODULES, TEMPLATE_TYPE_NAMES, syntaxLocationSuffix} from "./values.mjs";
import {RegistryError} from "./module-registry.mjs";
import {ModuleValue, FrameValue, FrameLocalsValue, Environment, SOURCE_BUILTINS, environmentCell, GeneratorValue, CoroutineValue, CoroutineIteratorValue, AnextAwaitableValue, AsyncGeneratorValue, AsyncGeneratorAwaitableValue, exhaustAsyncGeneratorStep, SuspendedFunctionValue, inlineComprehension, FunctionValue, CallArguments, Cell, CodeValue, SuperValue, BuiltinValue, AppendValue, ValueMethod, ExceptionValue, EXCEPTIONS, EXCEPTION_GROUP_TYPES, EXCEPTION_BASES, EXCEPTION_LAYOUTS, matchesException, isException, ClassValue, ClassNamespaceValue, DictionaryViewValue, NamespaceLookupCache, NamespaceLookupRequest, InstanceValue, BoundMethodValue, PropertyValue, MethodWrapperValue, PropertyAccessorValue, ProtocolIteratorValue, LazyIteratorValue, NotImplementedValue, EllipsisValue, TracebackValue} from "./function-objects.mjs";
import {completion as continuation, completionRoots, callTask, constructTask, unaryTask, valueTask, itemTask, attributeTask, instanceTask, subclassTask, sliceTask, containsTask, compareTask, dictionaryTask, dictionaryBuildTask, namespaceCreateTask, hierarchyTask, arithmeticTask, numericTask, consumeTask, operationRoots} from "./operations.mjs";

export class Raised { constructor(value) { this.value = value; } }

const NATIVE_COMPARISONS = Object.freeze({__eq__: "equal", __ne__: "not-equal",
  ...Object.fromEntries(Object.entries(ORDERING_SLOTS).map(([op, slots]) => [slots[0], op]))});
const MATCH_SELF_TYPES = new Set(["bool", "bytearray", "bytes", "dict", "float", "frozenset", "int", "list", "set", "str", "tuple"]);
const EXACT_INDEX_COMPLETIONS = new Set(["coroutine-origin-depth", "traceback-constructor", "random-index", "bytearray-index", "bytearray-insert-index", "bytearray-delete-index", "bytearray-repeat-count", "binary-hex-group",
  "binary-split-count", "text-split-count", "expand-tabs", "padding-width", "binary-search-byte", "binary-replace-count"]);
const SLICE_INDEX_ERROR = "slice indices must be integers or None or have an __index__ method";
const exactIndexError = completion => completion?.kind === "slice-method-bound" ||
  EXACT_INDEX_COMPLETIONS.has(completion?.kind) || completion?.kind === "consume-byte" &&
  ["bytearray-extend", "bytearray-slice-source"].includes(completion.after?.kind);
const NATIVE_ARITIES = Object.freeze({
  ...Object.fromEntries(["__eq__", "__ne__", "__lt__", "__le__", "__gt__", "__ge__", "__getattribute__", "__delattr__", "__getitem__", "__delitem__", "__contains__", "__delete__"].map(key => [key, [1, 1]])),
  ...Object.fromEntries(["__hash__", "__len__", "__bool__", "__iter__", "__next__", "__neg__", "__pos__", "__invert__", "__int__", "__float__", "__complex__", "__index__", "__abs__", "__bytes__", "__repr__", "__str__"].map(key => [key, [0, 0]])),
  ...Object.fromEntries(Object.values(ARITHMETIC_SLOTS).flatMap(stem => ["", "r", ...(stem === "divmod" ? [] : ["i"])].map(prefix => ["__" + prefix + stem + "__", stem === "pow" ? [1, 2] : [1, 1]]))),
  __get__: [1, 2], __set__: [2, 2], __setattr__: [2, 2], __setitem__: [2, 2],
  __round__: [0, 1], __dir__: [0, 0],
});

// Fixed phases of the existing machine. Python callbacks enter its ordinary
// frames; destinations use its block stack and single unwinder.
export function operationRuntime({state, memory, values, classes, moduleContext, maxDepth,
  allocate, mutate, python, nameError, addTrace, registryException, hard, charge, enter, bind, block, store, onOutput, setCell, load, loadName, builtinLookup, reflectFrame, generatorFrame, visibleFrame, classNamespace, classFallback, classModule, beginClass, enterClass, classQualification, classFirstline, classEnd, handlerType, raiseException, settle, resumeGenerator, yieldGenerator, delegateResult, injectDelegateThrow, withResult, awaitForItem, raiseInvalidAsyncForAwait, starPartitioned, starMerged, exceptionTraceback}) {
  const compiler = dynamicCompiler({state, memory, values, classes, allocate, charge, python, hard});
  const textFormat = textFormatting({state, values, classes, charge, python});
  const sorting = stableSorting({state, values, allocate, mutate, charge, python});
  const lazy = lazyIteration({state, values, allocate, mutate, charge, python});
  const evaluator = dynamicEvaluator({state, values, classes, allocate, enter, bind, loadName, classModule, compiler, python});
  const importer = dynamicImporter({state, moduleContext, values, classes, builtinLookup, python, hard});
  const userProtocol = value => classes.protocolObject(value);
  const viewSliceBound = record => record?.kind === "slice-index" &&
    record.operation === "set" && values.isView(record.receiver);
  const setSourceAcquisition = record => ["set-scan-iter", "set-match-iter"].includes(record?.kind) ||
    record?.kind === "consume-iter" && ["set-update-source", "set-symmetric-operand"].includes(record.after?.kind) ||
    record?.kind === "view-set-iter" && record.after?.kind === "set-difference-source";
  const mathSlotCall = (callable, site, after, depth) => {
    if (!classes.callable(callable))
      python("TypeError", "'" + classes.typeOf(callable).name + "' object is not callable");
    return callTask(callable, [], [], [], site, after, depth);
  };
  const mathSlot = (plan, site, after, depth) => plan.kind === "value" ?
    mathSlotCall(plan.value, site, after, depth) :
    callTask(plan.callable, plan.args, [], [], site, continuation("math-bound-slot", {after, depth}), depth);
  const mathRoundResult = (name, real, site, after) => {
    if (Number.isNaN(real)) python("ValueError", "cannot convert float NaN to integer");
    if (!Number.isFinite(real)) python("OverflowError", "cannot convert float infinity to integer");
    charge(1075);
    const rounded = name === "floor" ? Math.floor(real) : name === "ceil" ? Math.ceil(real) : Math.trunc(real);
    return valueTask(values.int(BigInt(rounded)), site, after);
  };
  const mathRealResult = (name, real, site, after) => {
    if (name === "isfinite") return valueTask(Number.isFinite(real), site, after);
    if (name === "isinf") return valueTask(real === Infinity || real === -Infinity, site, after);
    if (name === "isnan") return valueTask(Number.isNaN(real), site, after);
    if (name === "fabs") return valueTask(values.float(Math.abs(real)), site, after);
    if (name === "floor" || name === "ceil") return mathRoundResult(name, real, site, after);
    if (real < 0) python("ValueError", "expected a nonnegative input, got " + reprReal(real, charge));
    return valueTask(values.float(Math.sqrt(real)), site, after);
  };
  const mathRealCall = (name, receiver, site, after, depth) => {
    const payload = classes.payload(receiver);
    if (values.isFloat(payload)) return mathRealResult(name, values.number(payload), site, after);
    if (userProtocol(receiver)) {
      charge(1);
      const receiverType = classes.typeOf(receiver).name;
      for (const slot of ["__float__", "__index__"]) {
        const plan = classes.special(receiver, slot);
        if (!plan) continue;
        const finish = continuation("math-real-result", {name, slot, receiverType, after});
        return mathSlot(plan, site, finish, depth);
      }
    }
    if (typeof payload === "bigint" || typeof payload === "boolean")
      return mathRealResult(name, values.number(payload), site, after);
    python("TypeError", "must be real number, not " + classes.typeOf(receiver).name);
  };
  const mathRoundCall = (name, receiver, site, after, depth) => {
    if (typeof receiver === "bigint") return valueTask(receiver, site, after);
    if (typeof receiver === "boolean") return valueTask(values.int(BigInt(receiver)), site, after);
    if (userProtocol(receiver)) {
      charge(1);
      const plan = classes.special(receiver, "__" + name + "__");
      if (plan) return mathSlot(plan, site, after, depth);
    }
    if (name === "trunc") {
      if (values.isFloat(receiver)) return mathRoundResult(name, values.number(receiver), site, after);
      python("TypeError", "type " + classes.typeOf(receiver).name + " doesn't define __trunc__ method");
    }
    return mathRealCall(name, receiver, site, after, depth);
  };
  const nonSubscriptable = value => python("TypeError", "'" + classes.typeOf(value).name + "' object is not subscriptable");
  const requireAsyncIterator = (value, forLoop) => {
    if (value instanceof AsyncGeneratorValue) return;
    const type = classes.typeOf(value);
    if (!classes.hasSlot(type, "__anext__"))
      python("TypeError", forLoop ? "'async for' received an object from __aiter__ that does not implement __anext__: " + type.name :
        "aiter() returned not an async iterator of type '" + type.name + "'");
  };
  const innermostAnext = wrapper => {
    charge(1);
    while (wrapper.awaitable instanceof AnextAwaitableValue) {
      charge(1);
      wrapper = wrapper.awaitable;
    }
    return wrapper;
  };
  const awaitIteratorError = value => {
    if (value instanceof CoroutineValue) return "__await__() returned a coroutine";
    if (!values.isIterator(value) && !(value instanceof LazyIteratorValue || value instanceof AnextAwaitableValue || value instanceof AsyncGeneratorAwaitableValue) &&
        !(userProtocol(value) && classes.hasSlot(classes.checkingType(value), "__next__")))
      return "__await__() returned non-iterator of type '" + classes.typeOf(value).name + "'";
    return null;
  };
  const asyncForAwaitFailure = (awaitable, cause, synthetic, site) =>
    unaryTask("async-for-await-failure", cause, site, continuation("async-for-await-failure", {awaitable, synthetic}));
  const throwArityError = (name, count) => count === 0 ?
    name + " expected at least 1 argument, got 0" : name + " expected at most 3 arguments, got " + count;
  const driveAsyncGenerator = (step, mode, value, site, after, throwArgs = null) => {
    const generator = step.generator, directClose = mode === "close", fresh = step.status === "created";
    const sendStep = step.operation === "send";
    const directThrow = mode === "throw";
    if (step.status === "closed") {
      if (directClose) return valueTask(null, site, after);
      python("RuntimeError", "cannot reuse already awaited " + (sendStep ? "__anext__()/asend()" : "aclose()/athrow()"));
    }
    if (step.status !== "running" && generator.runningAsync) {
      step.status = "closed";
      python("RuntimeError", (sendStep ? "anext" : "a" + step.operation) + "(): asynchronous generator is already running");
    }
    if (generator.status === "running") python("ValueError", "async generator already executing");
    if (generator.status === "closed" && !directThrow) {
      step.status = "closed";
      if (directClose) return valueTask(null, site, after);
      python(sendStep ? "StopAsyncIteration" : "StopIteration", "", []);
    }
    if (directThrow && throwArgs !== null && (throwArgs.length === 0 || throwArgs.length > 3)) {
      exhaustAsyncGeneratorStep(step);
      python("TypeError", throwArityError("throw", throwArgs.length));
    }
    if (fresh && sendStep && mode === "send" && value === null) value = step.initialValue;
    if (value !== null && fresh && !sendStep && mode === "send") python("RuntimeError", "can't send non-None value to a just-started coroutine");
    if (value !== null && sendStep && generator.status === "created" && mode === "send") {
      step.status = "closed";
      python("TypeError", "can't send non-None value to a just-started async generator");
    }
    let drive = mode, argument = value;
    if (fresh && mode === "send" && step.operation === "close") {
      drive = generator.status === "created" ? "close" : "throw";
      if (drive === "throw") argument = allocate(ExceptionValue, "GeneratorExit", [], "");
    } else if (directThrow || fresh && mode === "send" && step.operation === "throw") {
      drive = "throw";
      if (!directThrow) {
        throwArgs = step.throwArgs;
        argument = step.initialValue;
      }
      if (throwArgs !== null) argument = throwArgs[0] ?? null;
    }
    step.status = "running"; generator.runningAsync = true;
    if (throwArgs !== null && (throwArgs.length === 0 || throwArgs.length > 3))
      python("TypeError", throwArityError("athrow", throwArgs.length));
    return resumeGenerator(generator, drive, argument, site,
      continuation("async-generator-step", {receiver: step, directClose, after}), false, throwArgs);
  };
  const anextAwaitStep = (awaitable, mode, argument, site, after, legacyArgs = null) => {
    if (awaitable instanceof AsyncGeneratorAwaitableValue) {
      const method = allocate(ValueMethod, awaitable, mode);
      return callTask(method, mode === "close" ? [] : legacyArgs ?? [argument], [], [], site, after);
    }
    const plan = userProtocol(awaitable) ? classes.special(awaitable, "__await__") : null;
    if (!plan) python("TypeError", "'" + classes.typeOf(awaitable).name + "' object can't be awaited");
    const finish = continuation("anext-await-iterator", {mode, argument, legacyArgs, after});
    return plan.kind === "value" ? callTask(plan.value, [], [], [], site, finish) :
      callTask(plan.callable, plan.args, [], [], site,
        continuation("invoke", {args: [], keywords: [], keywordValues: [], depth: 0, after: finish}));
  };
  const driveAnext = (wrapper, mode, argument, site, after, legacyArgs = null) => {
    const receiver = innermostAnext(wrapper);
    const finish = continuation("anext-direct", {fallback: receiver.fallback, after});
    const awaitable = receiver.awaitable;
    if (awaitable instanceof CoroutineValue) {
      const method = allocate(ValueMethod, awaitable, mode);
      return callTask(method, mode === "close" ? [] : legacyArgs ?? [argument], [], [], site, finish);
    }
    return anextAwaitStep(awaitable, mode, argument, site, finish, legacyArgs);
  };
  const sourceDisplay = () => state.frames.at(-1)?.pool.code.version >= 4;
  const containerDisplay = value => sourceDisplay() &&
    (values.representationKind(value) !== null || protocolProxyOwner(value) !== null);
  const nativeClassDisplay = value => sourceDisplay() && value instanceof BuiltinValue && classes.isType(value);
  const requiresDisplay = value => userProtocol(value) || exceptionDisplay(value) || containerDisplay(value) ||
    value instanceof GenericAliasValue || value instanceof UnionValue || value instanceof TypeAliasValue || value instanceof TypeVarValue ||
    value instanceof NoDefaultValue || nativeClassDisplay(value) || typeExpressionType(value) || values.isTemplateValue(value) || templateType(value);
  const typeExpressionType = value => value instanceof BuiltinValue && Object.hasOwn(TYPE_EXPRESSION_MODULES, value.name);
  const templateType = value => value instanceof BuiltinValue && TEMPLATE_TYPE_NAMES.includes(value.name);
  const unionOperand = value => value === null || classes.isType(value) || value instanceof GenericAliasValue ||
    value instanceof UnionValue || value instanceof TypeAliasValue || value instanceof TypeVarValue;
  const specializeDefaultedType = (receiver, args, site, after, depth, defaultValue) => {
    let parameter;
    while (defaultValue === undefined && (parameter = values.specializationDefault(receiver, args.length))) {
      const variadic = parameter.kind !== "TypeVar";
      charge(1);
      if (!Object.hasOwn(parameter.cached, "default")) {
        const resume = continuation("type-specialization-default", {receiver, args, variadic, depth, after});
        return callTask(parameter.evaluators.default, [1n], [], [], site,
          continuation("type-var-result", {receiver: parameter, field: "default", after: resume}), depth);
      }
      if (variadic) defaultValue = parameter.cached.default;
      else args = [...args, parameter.cached.default];
    }
    state.temporaries.push(...args);
    if (defaultValue !== undefined) state.temporaries.push(defaultValue);
    const result = values.specializeType(receiver, args, value => classes.isType(value) && !(value instanceof ClassValue && value.metaclass),
      classes.builtin("NoneType"), defaultValue);
    return valueTask(result, site, after);
  };
  const paramSpecClassSubscription = (receiver, key, parameter, site, after, depth, defaultValue) => {
    const args = values.isTuple(key) ? key.items : [key];
    const first = args[0];
    const packed = values.isTuple(first) || values.isList(first);
    const cacheable = !values.isList(first);
    const cache = receiver.parameterAliases ?? [];
    const type = value => classes.isType(value) && !(value instanceof ClassValue && value.metaclass);
    const className = "<class '" + values.typeExpressionText(receiver) + "'>";
    if (packed && args.length > 1)
      python("TypeError", "Too many arguments for " + className + "; actual " + args.length + ", expected 1");
    if (cacheable) {
      const cached = cache.find(([previous]) => values.equal(key, previous));
      if (cached) return valueTask(cached[1], site, after);
    }
    if (!args.length && defaultValue === undefined) {
      if (!parameter.evaluators.default) python("TypeError", "Too few arguments for " + className);
      if (!Object.hasOwn(parameter.cached, "default")) {
        const resume = continuation("variadic-class-default", {receiver, key, parameter, depth, after});
        return callTask(parameter.evaluators.default, [1n], [], [], site,
          continuation("type-var-result", {receiver: parameter, field: "default", after: resume}), depth);
      }
      defaultValue = parameter.cached.default;
    }
    const argument = defaultValue === undefined ? first : defaultValue;
    const sequence = values.isList(argument) || values.isTuple(argument);
    const ellipsis = argument instanceof EllipsisValue && args.length <= 1;
    const items = sequence ? argument.items : args;
    if (!ellipsis && (defaultValue !== undefined && !sequence || items.some(item => !type(item))))
      hard("UNSUPPORTED", "UnsupportedOperationError", "This ParamSpec class argument is outside the adopted profile.");
    state.temporaries.push(receiver, key, argument);
    const pack = ellipsis ? argument : values.tuple(items);
    state.temporaries.push(pack);
    const alias = values.makeGenericAlias(receiver, values.tuple([pack]), {parameterList: true});
    if (cacheable) rememberClassAlias(receiver, cache, key, alias);
    return valueTask(alias, site, after);
  };
  const rememberClassAlias = (receiver, cache, key, alias) => {
    state.temporaries.push(alias);
    mutate(receiver, () => {
      receiver.parameterAliases = [...cache.slice(-127), [key, alias]];
      return () => {
        if (cache.length) receiver.parameterAliases = cache;
        else delete receiver.parameterAliases;
      };
    });
  };
  const tuplePackClassSubscription = (receiver, key, parameter, site, after, depth, defaultValue, prefix = 0, suffix = 0) => {
    const cache = receiver.parameterAliases ?? [];
    const previous = cache.find(([old]) => values.equal(old, key));
    if (previous) return valueTask(previous[1], site, after);
    let args = values.isTuple(key) ? key.items : [key];
    const required = prefix + suffix;
    if (args.length < required) {
      const expected = args.length < prefix ? prefix : required;
      python("TypeError", "Too few arguments for <class '" + values.typeExpressionText(receiver) +
        "'>; actual " + args.length + ", expected at least " + expected);
    }
    if (args.length === required && parameter.evaluators.default) {
      if (defaultValue === undefined) {
        if (!Object.hasOwn(parameter.cached, "default")) {
          const resume = continuation("variadic-class-default", {receiver, key, parameter, depth, after, prefix, suffix});
          return callTask(parameter.evaluators.default, [1n], [], [], site,
            continuation("type-var-result", {receiver: parameter, field: "default", after: resume}), depth);
        }
        defaultValue = parameter.cached.default;
      }
      if (!(defaultValue instanceof GenericAliasValue && defaultValue.unpacked && defaultValue.origin.name === "tuple"))
        hard("UNSUPPORTED", "UnsupportedOperationError", "This TypeVarTuple class default is outside the adopted profile.");
      args = [...args.slice(0, prefix), ...defaultValue.args.items, ...args.slice(prefix)];
    }
    const adopted = value => value === null || value instanceof EllipsisValue || classes.isType(value) ||
      value instanceof GenericAliasValue && (!required || !value.unpacked) || value instanceof UnionValue;
    if (args.some(value => !adopted(value) && !(values.isTuple(value) && value.items.every(adopted))))
      hard("UNSUPPORTED", "UnsupportedOperationError", "This TypeVarTuple class argument is outside the adopted profile.");
    const noneType = classes.builtin("NoneType");
    const normalized = values.tuple(args.map(value => value ?? noneType));
    state.temporaries.push(normalized, receiver, key);
    const alias = values.makeGenericAlias(receiver, normalized, {parameterList: true});
    rememberClassAlias(receiver, cache, key, alias);
    return valueTask(alias, site, after);
  };
  const genericClassSubscription = (receiver, key, site, after, depth) => {
    const hasGenericBase = classes.mro(receiver).some(base => base instanceof ClassValue &&
      base.module === "typing" && base.name === "Generic" && base === classes.builtin("typing.Generic"));
    if (!hasGenericBase || receiver === classes.builtin("typing.Generic")) return null;
    const parameters = classes.lookup(receiver, "__parameters__", false).value;
    const name = "<class '" + values.typeExpressionText(receiver) + "'>";
    if (!values.isTuple(parameters) || !parameters.items.length) python("TypeError", name + " is not a generic class");
    if (parameters.items.some(parameter => !(parameter instanceof TypeVarValue)))
      python("TypeError", "Generic class parameters must be type variables");
    if (parameters.items.length === 1 && parameters.items[0].kind === "ParamSpec")
      return paramSpecClassSubscription(receiver, key, parameters.items[0], site, after, depth);
    if (parameters.items.length === 1 && parameters.items[0].kind === "TypeVarTuple")
      return tuplePackClassSubscription(receiver, key, parameters.items[0], site, after, depth);
    const [head, pack, tail] = parameters.items;
    if (parameters.items.length <= 3 && head.kind === "TypeVar" && !head.evaluators.default &&
        pack?.kind === "TypeVarTuple" && (!tail ||
          tail.kind === "TypeVar" && !tail.evaluators.default && !pack.evaluators.default))
      return tuplePackClassSubscription(receiver, key, pack, site, after, depth, undefined, 1, tail ? 1 : 0);
    if (parameters.items.some(parameter => parameter.kind !== "TypeVar"))
      hard("UNSUPPORTED", "UnsupportedOperationError", "Variadic type parameter specialization is outside the adopted profile.");
    const args = values.isTuple(key) ? key.items : [key];
    const required = parameters.items.filter(parameter => parameter.evaluators.default === null).length;
    if (args.length < required || args.length > parameters.items.length) {
      const few = args.length < required;
      const expected = few ? "at least " + (args.length + 1) : parameters.items.length;
      python("TypeError", "Too " + (few ? "few" : "many") + " arguments for " + name +
        "; actual " + args.length + ", expected " + expected);
    }
    state.temporaries.push(parameters);
    const template = values.makeGenericAlias(receiver, parameters); state.temporaries.push(template);
    return specializeDefaultedType(template, args, site, after, depth);
  };
  const cIntValue = value => {
    if (value < -2147483648n || value > 2147483647n)
      python("OverflowError", "Python int too large to convert to C int");
    return Number(value);
  };
  const cIndexTask = (operand, site, after, depth) => {
    const value = classes.payload(operand);
    if (typeof value === "bigint" || typeof value === "boolean")
      return valueTask(typeof value === "boolean" ? values.int(BigInt(value)) : value, site, after);
    return unaryTask("index", operand, site, after, depth);
  };
  const binaryBufferOperand = (operand, allowStrided = false) => {
    const source = classes.payload(operand);
    if (!values.isBinary(source) && !values.isView(source))
      python("TypeError", "a bytes-like object is required, not '" + classes.typeOf(operand).name + "'");
    if (allowStrided && values.isView(source) && !values.supportsContiguousExport(source)) {
      const items = values.viewItems(source);
      return {items, start: 0, length: items.length};
    }
    return values.contiguousBytes(source);
  };
  const binaryAsciiMethod = (owner, name, original, count, keywords, site, after) => {
    const label = owner + "." + name + "() ";
    if (keywords.length) python("TypeError", label + "takes no keyword arguments");
    if (count) python("TypeError", label + "takes no arguments (" + count + " given)");
    const exactBytes = classes.typeOf(original) === classes.builtin("bytes");
    return valueTask(values.binaryAsciiMethod(classes.payload(original), name, exactBytes), site, after);
  };
  const paddingTask = (owner, name, receiver, args, keywords, site, after, depth) => {
    const label = owner + "." + name + "() ";
    if (keywords.length) python("TypeError", label + "takes no keyword arguments");
    if (name === "zfill") {
      if (args.length !== 1) python("TypeError", label + "takes exactly one argument (" + args.length + " given)");
    } else {
      if (!args.length) python("TypeError", name + " expected at least 1 argument, got 0");
      if (args.length > 2) python("TypeError", name + " expected at most 2 arguments, got " + args.length);
    }
    return cIndexTask(args[0], site, continuation("padding-width", {receiver, name, fill: args[1], after}), depth);
  };
  const binaryPartition = (name, original, args, keywords, site, after) => {
    const receiver = classes.payload(original), label = values.typeName(receiver) + "." + name + "() ";
    if (keywords.length) python("TypeError", label + "takes no keyword arguments");
    if (args.length !== 1) python("TypeError", label + "takes exactly one argument (" + args.length + " given)");
    const separator = binaryBufferOperand(args[0], receiver.mutable);
    if (!separator.length) python("ValueError", "empty separator");
    charge(separator.length);
    const needle = separator.items.slice(separator.start, separator.start + separator.length);
    const reverse = name === "rpartition", {items, mutable} = receiver;
    const match = values.sequenceMatches(items, needle, 0, items.length, reverse).next().value;
    const piece = bytes => {
      const value = values.binaryValue(bytes, mutable);
      state.temporaries.push(value);
      return value;
    };
    if (match === undefined) {
      const whole = mutable ? piece(items) : original;
      const empty = !mutable && !items.length && classes.typeOf(original) === classes.builtin("bytes") ? original : piece([]);
      const other = mutable ? piece([]) : empty;
      return valueTask(values.tuple(reverse ? [empty, other, whole] : [whole, empty, other]), site, after);
    }
    const left = piece(items.slice(0, match)), middle = mutable ? piece(needle) : args[0];
    const right = piece(items.slice(match + needle.length));
    return valueTask(values.tuple([left, middle, right]), site, after);
  };
  const binaryAffix = (receiver, key, start, stop, name, site, after) => {
    const source = classes.payload(receiver), candidate = classes.payload(key), suffix = name === "endswith";
    if (values.isTuple(candidate)) {
      for (const item of candidate.items) {
        charge(1);
        if (values.hasAffix(source.items, binaryBufferOperand(item), start, stop, suffix))
          return valueTask(true, site, after);
      }
      return valueTask(false, site, after);
    }
    if (!values.isBinary(candidate) && !values.isView(candidate))
      python("TypeError", name + " first arg must be bytes or a tuple of bytes, not " + classes.typeOf(key).name);
    return valueTask(values.hasAffix(source.items, binaryBufferOperand(key), start, stop, suffix), site, after);
  };
  const binarySequence = operand => {
    const {items, start, length} = binaryBufferOperand(operand);
    if (start === 0 && length === items.length) return items;
    charge(length);
    return items.slice(start, start + length);
  };
  const finishBinaryReplace = (receiver, sources, count, site, after) => {
    const limit = textCount(count);
    const [oldBytes, newBytes] = sources.map(binarySequence);
    const exactBytes = classes.typeOf(receiver) === classes.builtin("bytes");
    return valueTask(values.binaryReplace(classes.payload(receiver), oldBytes, newBytes, limit, exactBytes), site, after);
  };
  const binaryReplaceTask = (owner, receiver, args, keywords, site, after, depth) => {
    if (keywords.length) python("TypeError", owner + ".replace() takes no keyword arguments");
    if (args.length < 2) python("TypeError", "replace expected at least 2 arguments, got " + args.length);
    if (args.length > 3) python("TypeError", "replace expected at most 3 arguments, got " + args.length);
    const [oldBytes, newBytes, count] = args, sources = [oldBytes, newBytes];
    // Validate both buffer arguments before invoking the count's index slot.
    for (const operand of sources) binaryBufferOperand(operand);
    if (count === undefined) return finishBinaryReplace(receiver, sources, -1n, site, after);
    const borrows = [];
    try {
      for (let index = 0; index < sources.length; index++) {
        const source = classes.payload(sources[index]);
        if (!values.isView(source) && !source.mutable) continue;
        const borrow = values.borrowView(source);
        state.temporaries.push(borrow);
        borrows.push(borrow);
        sources[index] = borrow;
      }
      return cIndexTask(count, site, continuation("binary-replace-count", {receiver, sources, borrows, after}), depth);
    } catch (error) {
      for (const borrow of borrows) values.releaseView(borrow);
      throw error;
    }
  };
  const binarySearch = (receiver, key, start, stop, name, site, after, depth) => {
    const original = classes.payload(receiver), needle = classes.payload(key);
    if (values.isBinary(needle) || values.isView(needle))
      return valueTask(values.sequenceSearch(original.items, binarySequence(key), start, stop, name, "subsection not found"), site, after);
    const direct = typeof needle === "bigint" || typeof needle === "boolean";
    if (!direct && !(userProtocol(key) && classes.hasSlot(classes.checkingType(key), "__index__")))
      python("TypeError", "argument should be integer or bytes-like object, not '" + classes.typeOf(key).name + "'");
    return cIndexTask(key, site, continuation("binary-search-byte", {receiver, name, start, stop, after}), depth);
  };
  const sliceMethod = (receiver, key, start, stop, name, site, after, depth) => {
    const payload = classes.payload(receiver), binary = values.isBinary(payload);
    if (SEQUENCE_SEARCH_METHODS.has(name)) {
      if (binary) return binarySearch(receiver, key, start, stop, name, site, after, depth);
      const needle = classes.payload(key);
      const result = values.sequenceSearch(payload.points, needle.points, start, stop, name, "substring not found");
      return valueTask(result, site, after);
    }
    const affix = binary ? binaryAffix : textAffix;
    return affix(receiver, key, start, stop, name, site, after);
  };
  const sliceMethodTask = (name, receiver, args, keywords, site, after, depth) => {
    const payload = classes.payload(receiver);
    if (keywords.length) python("TypeError", values.typeName(payload) + "." + name + "() takes no keyword arguments");
    if (!args.length) python("TypeError", name + " expected at least 1 argument, got 0");
    if (args.length > 3) python("TypeError", name + " expected at most 3 arguments, got " + args.length);
    const [key, start, stop = null] = args;
    if (values.isString(payload) && SEQUENCE_SEARCH_METHODS.has(name) && !values.isString(classes.payload(key)))
      python("TypeError", name + "() argument 1 must be str, not " + (key === null ? "None" : classes.typeOf(key).name));
    if (start == null && stop === null) return sliceMethod(receiver, key, 0n, null, name, site, after, depth);
    return cIndexTask(start ?? 0n, site,
      continuation("slice-method-bound", {receiver, key, stop, start: null, name, depth, after}), depth);
  };
  const binaryMakeTranslation = (owner, args, keywords, site, after) => {
    if (keywords.length) python("TypeError", owner + ".maketrans() takes no keyword arguments");
    if (args.length !== 2) python("TypeError", "maketrans expected 2 arguments, got " + args.length);
    const from = binaryBufferOperand(args[0]), to = binaryBufferOperand(args[1]);
    return valueTask(values.binaryMakeTranslation(from, to), site, after);
  };
  const binaryTranslateTask = (original, args, keywords, keywordValues, site, after) => {
    const count = args.length + keywords.length;
    if (count > 2) python("TypeError", "translate() takes at most 2 arguments (" + count + " given)");
    if (!args.length) python("TypeError", "translate() takes at least 1 positional argument (0 given)");
    if (keywords.length && keywords[0] !== "delete")
      python("TypeError", "translate() got an unexpected keyword argument '" + keywords[0] + "'");
    const table = args[0] === null ? null : binaryBufferOperand(args[0]);
    if (table !== null && table.length !== 256) python("ValueError", "translation table must be 256 characters long");
    const operand = keywords.length ? keywordValues[0] : args[1];
    const deleted = operand === undefined ? null : binaryBufferOperand(operand);
    const preserveIdentity = classes.typeOf(original) === classes.builtin("bytes");
    return valueTask(values.binaryTranslate(classes.payload(original), table, deleted, preserveIdentity), site, after);
  };
  const binaryFromHexTask = (owner, receiver, args, keywords, site, after, depth) => {
    const label = owner + ".fromhex() ";
    if (keywords.length) python("TypeError", label + "takes no keyword arguments");
    if (args.length !== 1) python("TypeError", label + "takes exactly one argument (" + args.length + " given)");
    const source = classes.payload(args[0]);
    if (!values.isString(source) && !values.isBinary(source) && !values.isView(source))
      python("TypeError", "fromhex() argument must be str or bytes-like, not " + classes.typeOf(args[0]).name);
    const exact = receiver === classes.builtin(owner);
    const decoded = values.binaryFromHex(source, exact && owner === "bytearray");
    if (exact) return valueTask(decoded, site, after);
    state.temporaries.push(decoded);
    return callTask(receiver, [decoded], [], [], site, after, depth);
  };
  const bindClinicOptions = (method, labels, args, keywords, keywordValues) => {
    const label = method + "()", count = args.length + keywords.length;
    if (count > labels.length) {
      const argumentsLabel = labels.length === 1 ? " argument (" : " arguments (";
      python("TypeError", label + " takes at most " + labels.length + argumentsLabel + count + " given)");
    }
    const operands = [...args];
    for (let index = 0; index < keywords.length; index++) {
      const name = keywords[index], position = labels.indexOf(name);
      if (position < 0) python("TypeError", label + " got an unexpected keyword argument '" + name + "'");
      if (position < args.length) python("TypeError", "argument for " + label + " given by name ('" + name + "') and position (" + (position + 1) + ")");
      operands[position] = keywordValues[index];
    }
    return operands;
  };
  const binarySplit = (original, operand, maxsplit, reverse, site, after) => {
    const count = textCount(maxsplit), receiver = classes.payload(original);
    const source = operand === null ? null : binaryBufferOperand(operand);
    let separator = null;
    if (source) {
      charge(source.length);
      separator = source.items.slice(source.start, source.start + source.length);
    }
    const preserveIdentity = classes.typeOf(original) === classes.builtin("bytes") && (source !== null || count !== 0n);
    const ranges = values.binarySplitRanges(receiver.items, separator, count, reverse);
    return valueTask(binaryParts(receiver, ranges, preserveIdentity, reverse), site, after);
  };
  const binaryParts = (receiver, ranges, preserveIdentity, reverse = false) => {
    const parts = [];
    for (const [start, stop] of ranges) {
      if (parts.length >= VALUE_LIMITS.items) hard("BUDGET", "ExecutionLimitError", "Container length budget exceeded.");
      const part = values.binarySliceResult(receiver, start, stop, preserveIdentity);
      state.temporaries.push(part);
      parts.push(part);
    }
    if (reverse) parts.reverse();
    return values.list(parts);
  };
  const binaryHexTask = (receiver, args, keywords, keywordValues, site, after, depth) => {
    const [separator, group] = bindClinicOptions("hex", ["sep", "bytes_per_sep"], args, keywords, keywordValues);
    if (group === undefined) return binaryHexStart(receiver, separator, 1, site, after, depth);
    return cIndexTask(group, site, continuation("binary-hex-group", {receiver, separator, depth, after}), depth);
  };
  const binaryHexStart = (receiver, separator, group, site, after, depth) => {
    if (separator === undefined) return valueTask(values.binaryHex(receiver, null, 0), site, after);
    let borrow = null;
    if (values.isView(receiver)) {
      values.liveView(receiver);
      if (values.supportsContiguousExport(receiver)) borrow = values.borrowView(receiver);
      else receiver = values.binaryValue(values.viewItems(receiver));
    } else if (receiver.mutable) borrow = values.borrowView(receiver);
    return unaryTask("len", separator, site,
      continuation("binary-hex-separator", {receiver, separator, group, borrow, after}), depth);
  };
  const bytearrayRepeatTask = (receiver, operand, site, after, depth) =>
    cIndexTask(operand, site, continuation("bytearray-repeat-count", {
      receiver, keyType: classes.typeOf(operand).name, after,
    }), depth);
  const tracebackConstructor = (args, keywords, keywordValues, site, after, depth) => {
    const names = ["tb_next", "tb_frame", "tb_lasti", "tb_lineno"], count = args.length + keywords.length;
    if (count > names.length) python("TypeError", "traceback() takes at most 4 arguments (" + count + " given)");
    const fields = names.map((name, position) => {
      if (position < args.length) return args[position];
      const keyword = keywords.indexOf(name);
      if (keyword < 0) python("TypeError", "traceback() missing required argument '" + name + "' (pos " + (position + 1) + ")");
      return keywordValues[keyword];
    });
    const [next, frame, lasti, line] = fields;
    if (!(frame instanceof FrameValue))
      python("TypeError", "traceback() argument 'tb_frame' must be frame, not " + (frame === null ? "None" : classes.typeOf(frame).name));
    return cIndexTask(lasti, site, continuation("traceback-constructor", {next, frame, line, depth, after}), depth);
  };
  const checkTracebackDescriptorArguments = (descriptor, operation, count, keywords) => {
    if (descriptor?.nativeOwner?.name !== "traceback") return;
    if (keywords.length) python("TypeError", "wrapper " + operation + "() takes no keyword arguments");
    if (operation === "__get__" && (count < 1 || count > 2))
      python("TypeError", "__get__ expected " + (count < 1 ? "at least 1 argument" : "at most 2 arguments") + ", got " + count);
    if (operation === "__set__" && count !== 2) python("TypeError", "__set__ expected 2 arguments, got " + count);
    if (operation === "__delete__" && count !== 1) python("TypeError", "expected 1 argument, got " + count);
  };
  const exceptionDisplay = value => value instanceof ExceptionValue && (value.name === "KeyError" || EXCEPTION_GROUP_TYPES.includes(value.name) || ["UnicodeTranslateError", "UnicodeEncodeError", "UnicodeDecodeError"].includes(value.name) || value.nativeFields?.has("msg") || value.args.length > 1 ||
    value.args.length === 1 && !(value.args[0] === null || ["bigint", "boolean"].includes(typeof value.args[0]) || value.args[0] instanceof StringValue));
  const genericHash = value => value === null ? values.pythonHash(null) : typeof value === "boolean" || typeof value === "bigint" ? values.objectId(value) : values.identityHash(value);
  const methodCompare = (receiver, other, invert, site, after, depth) => {
    if (receiver.callable === other.callable) return valueTask(invert !== (receiver.receiver === other.receiver), site, after);
    return compareTask("equal", receiver.callable, other.callable, site,
      continuation("native-method-compare", {receiver, other, invert, depth, after}), depth);
  };
  const arithmeticOrder = (task, order, site) => arithmeticTask(task.operation, task.args, site, task.completion,
    task.depth, task.position, order, task.nativeInplace, task.active);
  classes.transactions = state.transactions;
  const resolveClassBases = (record, site) => {
    if (!record.originalBases && record.bases.every(base => classes.isType(base))) return beginClass(record, site);
    if (!record.originalBases) {
      const originalBases = values.tuple(record.bases); state.temporaries.push(originalBases);
      record = {...record, originalBases, resolved: [], position: 0, changed: false};
    }
    while (record.position < record.bases.length) {
      const base = record.bases[record.position];
      if (base instanceof GenericAliasValue && classes.isType(base.origin)) {
        record = {...record, resolved: [...record.resolved, base.origin],
          position: record.position + 1, changed: true};
        continue;
      }
      if (!classes.isType(base) && (base instanceof InstanceValue || base instanceof FunctionValue || base instanceof MethodWrapperValue ||
          base instanceof ModuleValue || base instanceof SuperValue || classes.isPythonMethod(base)))
        return attributeTask(base, "__mro_entries__", site, continuation("class-base-lookup", record));
      record = {...record, resolved: [...record.resolved, base], position: record.position + 1};
    }
    if (record.resolved.length > 16) hard("BUDGET", "ExecutionLimitError", "Class base budget exceeded.");
    return beginClass({...record, bases: record.resolved, originalBases: record.changed ? record.originalBases : null}, site);
  };
  const prepareClass = (record, rawModule, site) => {
    const meta = record.metaclass;
    const factory = meta instanceof InstanceValue || meta instanceof FunctionValue || meta instanceof MethodWrapperValue;
    if (!factory && (!(meta instanceof ClassValue) || !classes.hasSlot(meta, "__prepare__") && !["__getattribute__", "__getattr__"].some(name => classes.hasAttributeHook(meta, name))))
      return enterClass(record, rawModule, site);
    const nameValue = values.string(Array.from(record.callable.pool.code.functions[record.callable.index].name, char => char.codePointAt(0)));
    state.temporaries.push(nameValue);
    const basesTuple = values.tuple(record.bases); state.temporaries.push(basesTuple);
    return attributeTask(meta, "__prepare__", site, continuation("class-prepare-lookup", {...record, rawModule, nameValue, basesTuple}));
  };
  const preparedClass = (record, prepared, site) => {
    const type = classes.checkingType(prepared);
    if (!values.isDict(prepared) && !(type && classes.hasSlot(type, "__getitem__"))) python("TypeError", "__prepare__() must return a mapping");
    state.temporaries.push(prepared);
    return enterClass({...record, prepared}, record.rawModule, site);
  };
  const count = tag => { state.transitions[tag] = (state.transitions[tag] || 0) + 1; };
  const interpolationConstructor = (args, keywords, keywordValues) => {
    const names = ["value", "expression", "conversion", "format_spec"], count = args.length + keywords.length;
    if (count > names.length) python("TypeError", "Interpolation() takes at most 4 arguments (" + count + " given)");
    const arguments_ = [...args];
    for (const key of names) {
      const position = names.indexOf(key), keyword = keywords.indexOf(key);
      if (keyword < 0) continue;
      if (position < args.length)
        python("TypeError", "argument for Interpolation() given by name ('" + key + "') and position (" + (position + 1) + ")");
      arguments_[position] = keywordValues[keyword];
    }
    if (arguments_[0] === undefined) python("TypeError", "Interpolation() missing required argument 'value' (pos 1)");
    const unknown = keywords.find(key => !names.includes(key));
    if (unknown !== undefined) python("TypeError", "Interpolation() got an unexpected keyword argument '" + unknown + "'");
    const empty = values.string([]); state.temporaries.push(empty);
    if (arguments_[1] === undefined) arguments_[1] = empty;
    if (arguments_[2] === undefined) arguments_[2] = null;
    if (arguments_[3] === undefined) arguments_[3] = empty;
    for (const index of [1, 2, 3]) {
      const argument = arguments_[index];
      if (index === 2 && argument === null) continue;
      const text = values.text(classes.payload(argument));
      if (text === null)
        python("TypeError", "Interpolation() argument '" + names[index] + "' must be str, not " +
          (argument === null ? "None" : classes.typeOf(argument).name));
      if (index === 2 && !["s", "a", "r"].includes(text))
        python("ValueError", "Interpolation() argument 'conversion' must be one of 's', 'a' or 'r'");
    }
    return values.interpolation(...arguments_);
  };
  const nativeFormat = (receiver, spec, owner, site, after, depth) => {
    if (!spec.points.length) return unaryTask("str", receiver, site, after, depth);
    if (owner === "object") python("TypeError", "unsupported format string passed to " + classes.typeOf(receiver).name + ".__format__");
    if (owner === "str") return valueTask(values.formatString(classes.payload(receiver), receiver, spec, classes.typeOf(receiver).name), site, after);
    if (owner === "int" || owner === "bool") {
      const typeName = classes.typeOf(receiver).name;
      const format = values.parseFormatSpec(spec, typeName, 100);
      if (REAL_FORMAT_PRESENTATIONS.includes(format.code) && userProtocol(receiver))
        return numericTask("float", [receiver], site, continuation("float-format-result", {spec, after}), depth);
      return valueTask(values.formatInteger(classes.payload(receiver), format, typeName), site, after);
    }
    if (owner === "float") return valueTask(values.formatFloat(classes.payload(receiver), spec, classes.typeOf(receiver).name), site, after);
    return valueTask(values.formatComplex(classes.payload(receiver), spec, classes.typeOf(receiver).name), site, after);
  };
  const display = value => {
    if (value instanceof NotImplementedValue) return "NotImplemented";
    if (value instanceof EllipsisValue) return "Ellipsis";
    if (value instanceof NoDefaultValue) return "typing.NoDefault";
    if (value instanceof ParamSpecPartValue) return values.text(value.origin.name) + "." + value.part;
    if (value === null) return "None";
    if (typeof value === "boolean") return value ? "True" : "False";
    if (typeof value === "bigint") return value.toString();
    if (value instanceof ExceptionValue) return value.message;
    if (values.isBinary(value) || sourceDisplay() && (values.isFloat(value) || values.isComplex(value)))
      return values.text(values.repr(value));
    const text = values.text(value);
    if (text !== null) return text;
    hard("UNSUPPORTED", "UnsupportedOperationError", "Formatting this value is outside the function stage.");
  };
  const representationActive = (receiver, after) => {
    const contains = record => {
      for (; record; record = record.after) {
        charge(1);
        if (record.kind === "container-repr" && record.receiver === receiver) return true;
      }
      return false;
    };
    return contains(after) || state.frames.some(frame => contains(frame.completion));
  };
  const representationNext = (record, site) => {
    const {receiver, parts, depth, after} = record, kind = values.representationKind(receiver);
    charge(1); state.temporaries.push(receiver, parts);
    let item, index;
    if (kind === "dict") {
      index = values.dictionaryPosition(receiver, record.index);
      if (index >= 0) {
        const entry = receiver.entries[index];
        return unaryTask("repr", entry.key, site, continuation("container-repr", {...record,
          index: entry.position + 1, phase: "key", item: entry.value, keyText: null}), depth);
      }
    } else if (record.index < receiver.items.length) {
      item = receiver.items[record.index];
      return unaryTask("repr", item, site, continuation("container-repr", {...record,
        index: record.index + 1, phase: "item", item: null, keyText: null}), depth);
    }
    const singleton = kind === "tuple" && parts.items.length === 1;
    if (record.size + Number(singleton) > VALUE_LIMITS.text) hard("BUDGET", "ExecutionLimitError", "Container representation length budget exceeded.");
    const points = [kind === "list" ? 91 : kind === "tuple" ? 40 : 123];
    for (let i = 0; i < parts.items.length; i++) {
      if (i) points.push(44, 32);
      for (const point of parts.items[i].points) points.push(point);
    }
    if (singleton) points.push(44);
    points.push(kind === "list" ? 93 : kind === "tuple" ? 41 : 125);
    charge(points.length); return valueTask(values.string(points), site, after);
  };
  const representContainer = (receiver, site, after, depth) => {
    const kind = values.representationKind(receiver), empty = kind === "dict" ? !receiver.entries.length : !receiver.items.length;
    if (empty || representationActive(receiver, after)) {
      const text = empty ? {list: "[]", tuple: "()", dict: "{}"}[kind] : {list: "[...]", tuple: "(...)", dict: "{...}"}[kind];
      return valueTask(values.string(Array.from(text, char => char.codePointAt(0))), site, after);
    }
    if (++depth > maxDepth) python("RecursionError", "maximum container representation depth exceeded");
    state.temporaries.push(receiver);
    const parts = values.list([]); state.temporaries.push(parts);
    return representationNext({receiver, parts, index: 0, phase: "item", size: 2, depth, after}, site);
  };
  const makeException = (name, args, type = null, newOnly = false) => {
    const scalar = args.length === 1 && (args[0] === null || ["bigint", "boolean"].includes(typeof args[0]) || args[0] instanceof StringValue);
    const value = allocate(ExceptionValue, name, args, scalar ? display(args[0]) : "", type);
    if (newOnly && name === "StopIteration") {
      state.temporaries.push(value);
      mutate(value, () => { value.stopValue = null; return () => { delete value.stopValue; }; });
    }
    return value;
  };
  const makeExceptionGroup = (name, args, keywords, subtype = null) => {
    if (args.length !== 2)
      python("TypeError", "BaseExceptionGroup.__new__() takes exactly 2 arguments (" + args.length + " given)");
    const [label, children] = args, rawLabel = classes.payload(label);
    if (!(rawLabel instanceof StringValue))
      python("TypeError", "BaseExceptionGroup.__new__() argument 1 must be str, not " + classes.typeOf(label).name);
    const tuple = values.isTuple(children);
    if (!tuple && !values.isList(children)) {
      const raw = classes.payload(children);
      if (raw instanceof StringValue || values.isBinary(raw) || values.isRange(raw) ||
          values.isList(raw) || values.isTuple(raw) || classes.hasSlot(classes.typeOf(children), "__getitem__"))
        hard("UNSUPPORTED", "UnsupportedOperationError", "Exception group construction currently requires an exact list or tuple of exceptions.");
      python("TypeError", "second argument (exceptions) must be a sequence");
    }
    const {items} = children;
    if (!items.length) python("ValueError", "second argument (exceptions) must be a non-empty sequence");
    let onlyOrdinary = true;
    for (const [index, item] of items.entries()) {
      charge(1);
      if (!(item instanceof ExceptionValue))
        python("ValueError", "Item " + index + " of second argument (exceptions) is not an exception");
      onlyOrdinary = onlyOrdinary && isException(item, "Exception");
    }
    if (!onlyOrdinary) {
      if (subtype !== null && classes.subclass(subtype, classes.builtin("Exception")))
        python("TypeError", "Cannot nest BaseExceptions in '" + subtype.name + "'");
      if (name === "ExceptionGroup") python("TypeError", "Cannot nest BaseExceptions in an ExceptionGroup");
    }
    const kind = subtype === null ? onlyOrdinary ? "ExceptionGroup" : "BaseExceptionGroup" : name;
    if (keywords.length) python("TypeError", kind + "() takes no keyword arguments");
    const exceptions = tuple ? children : values.tuple(items);
    state.temporaries.push(exceptions);
    const display = values.text(rawLabel) + " (" + items.length + " sub-exception" + (items.length === 1 ? "" : "s") + ")";
    const group = allocate(ExceptionValue, kind, args, display, subtype);
    state.temporaries.push(group);
    mutate(group, () => {
      group.nativeFields.set("message", label); group.nativeFields.set("exceptions", exceptions);
      return () => { group.nativeFields.set("message", null); group.nativeFields.set("exceptions", null); };
    });
    return group;
  };
  const copyGroupNotes = notes => {
    if (notes === undefined || notes === null) return null;
    if (values.isList(notes) || values.isTuple(notes)) return values.list(notes.items);
    if (notes instanceof StringValue || values.isBinary(notes) || values.isRange(notes) ||
        classes.hasSlot(classes.typeOf(notes), "__getitem__"))
      hard("UNSUPPORTED", "UnsupportedOperationError", "Exception group partitioning requires native list or tuple note sequences.");
    return null;
  };
  const copyGroupMetadata = (source, result) => {
    const trace = exceptionTraceback(source);
    if (trace !== null) setTraceback(result, trace);
    mutate(result, () => {
      const before = [result.cause, result.context, result.suppressContext];
      result.cause = source.cause ?? null;
      result.context = source.context;
      result.suppressContext = true;
      return () => { [result.cause, result.context, result.suppressContext] = before; };
    });
  };
  const deriveGroup = (source, children) => {
    state.temporaries.push(children);
    const derived = makeExceptionGroup("BaseExceptionGroup", [source.nativeFields.get("message"), children], []);
    copyGroupMetadata(source, derived);
    const attributes = source.attributes;
    const originalNotes = attributes instanceof Map ? attributes.get("__notes__") : attributes?.entries.find(entry =>
      entry.key instanceof StringValue && values.text(entry.key) === "__notes__")?.value;
    const notes = copyGroupNotes(originalNotes);
    if (notes !== null) {
      state.temporaries.push(notes);
      values.set(classes.functionDictionary(derived), values.namespaceName("__notes__"), notes);
    }
    return derived;
  };
  const deriveGroupTask = (source, children, site, after, depth) => source.type ?
    attributeTask(source, "derive", site, continuation("group-derive-method", {source, children, depth, after}), depth) :
    valueTask(deriveGroup(source, children), site, after);
  const groupMatches = (source, types) => {
    const actual = classes.typeOf(source);
    return types.some(expected => classes.subclass(actual, expected));
  };
  const testGroupCandidate = (record, candidate, frames, site) => {
    charge(1);
    const fields = {...record, candidate, frames};
    if (record.predicate === null) {
      const {identities = null} = record;
      const matches = identities === null ? groupMatches(candidate, record.types) : identities.has(candidate);
      return valueTask(matches, site, continuation("group-candidate-truth", fields));
    }
    return callTask(record.predicate, [candidate], [], [], site,
      continuation("group-candidate-result", fields), record.depth);
  };
  const finishGroupSelected = (record, selected, site) => {
    const frame = record.frames.at(-1);
    const parent = {...record, frames: record.frames.slice(0, -1)};
    if (frame.remainder?.items.length) {
      const after = continuation("group-partition-remainder", {...parent, selected});
      return deriveGroupTask(frame.group, frame.remainder, site, after, record.depth);
    }
    return finishGroupBranch(parent, selected, null, site);
  };
  const finishGroupBranch = (record, selected, remaining, site) => {
    const frames = record.frames.slice();
    while (frames.length) {
      const frame = frames.at(-1);
      if (selected !== null) values.append(frame.matched, selected);
      if (remaining !== null) values.append(frame.remainder, remaining);
      const children = frame.group.nativeFields.get("exceptions").items;
      if (frame.index < children.length) {
        frames[frames.length - 1] = {...frame, index: frame.index + 1};
        return testGroupCandidate(record, children[frame.index], frames, site);
      }
      if (frame.matched.items.length) {
        const after = continuation("group-partition-matched", {...record, frames});
        return deriveGroupTask(frame.group, frame.matched, site, after, record.depth);
      }
      if (frame.remainder?.items.length)
        return finishGroupSelected({...record, frames}, null, site);
      frames.pop();
    }
    return valueTask(record.split ? values.tuple([selected, remaining]) : selected, site, record.after);
  };
  const resumeGroupCandidate = (record, matches, site) => {
    const {candidate, split, depth, frames} = record;
    if (!matches && EXCEPTION_GROUP_TYPES.includes(candidate.name)) {
      if (depth + frames.length >= maxDepth)
        hard("BUDGET", "ExecutionLimitError", "Exception group partition depth exceeded.");
      const matched = values.list([]);
      state.temporaries.push(matched);
      const remainder = split ? values.list([]) : null;
      state.temporaries.push(remainder);
      const walk = [...frames, {group: candidate, index: 1, matched, remainder}];
      return testGroupCandidate(record, candidate.nativeFields.get("exceptions").items[0], walk, site);
    }
    return finishGroupBranch(record, matches ? candidate : null, split && !matches ? candidate : null, site);
  };
  const groupMethod = (receiver, method, args, keywords, site, after, depth) => {
    if (keywords.length) python("TypeError", "BaseExceptionGroup." + method + "() takes no keyword arguments");
    if (args.length !== 1)
      python("TypeError", "BaseExceptionGroup." + method + "() takes exactly one argument (" + args.length + " given)");
    const argument = args[0];
    if (method === "derive") return valueTask(makeExceptionGroup("BaseExceptionGroup", [receiver.nativeFields.get("message"), argument], []), site, after);
    const selector = classes.payload(argument), tuple = values.isTuple(selector);
    const types = tuple ? selector.items : [argument], base = classes.builtin("BaseException");
    const split = method === "split";
    if (types.some(type => !classes.isType(type) || !classes.subclass(type, base))) {
      if (!tuple && !classes.isType(argument) && classes.callable(argument))
        return testGroupCandidate({predicate: argument, types: [], split, depth, after}, receiver, [], site);
      python("TypeError", "expected an exception type, a tuple of exception types, or a callable (other than a class)");
    }
    return testGroupCandidate({predicate: null, types, split, depth, after}, receiver, [], site);
  };
  const wrapStar = children => {
    state.temporaries.push(children);
    const label = values.string([]);
    state.temporaries.push(label);
    return makeExceptionGroup("BaseExceptionGroup", [label, children], []);
  };
  const splitStar = (source, types, site, after) => {
    if (source !== null && EXCEPTION_GROUP_TYPES.includes(source.name))
      return testGroupCandidate({predicate: null, types, split: true, depth: 0, after}, source, [], site);
    if (source !== null && groupMatches(source, types)) {
      const wrapped = wrapStar(values.tuple([source]));
      return valueTask(values.tuple([wrapped, null]), site, after);
    }
    return valueTask(values.tuple([null, source]), site, after);
  };
  const collectGroupLeaves = (value, leaves, depth) => {
    charge(1);
    if (!EXCEPTION_GROUP_TYPES.includes(value.name)) {
      leaves.add(value);
      return;
    }
    if (depth >= maxDepth) hard("BUDGET", "ExecutionLimitError", "Exception group partition depth exceeded.");
    for (const child of value.nativeFields.get("exceptions").items) collectGroupLeaves(child, leaves, depth + 1);
  };
  const finishStarMerge = (errors, site, after) =>
    valueTask(errors.length > 1 ? wrapStar(values.list(errors)) : errors[0] ?? null, site, after);
  const mergeStar = (original, raised, remainder, site, after) => {
    if (!EXCEPTION_GROUP_TYPES.includes(original.name)) return valueTask(raised[0] ?? remainder, site, after);
    const trace = exceptionTraceback(original);
    const surviving = new Set();
    const errors = [];
    if (remainder !== null) collectGroupLeaves(remainder, surviving, 0);
    for (const error of raised) {
      if ((error.cause ?? null) === (original.cause ?? null) && error.context === original.context &&
          exceptionTraceback(error) === trace) {
        collectGroupLeaves(error, surviving, 0);
      } else {
        errors.push(error);
      }
    }
    if (!surviving.size) return finishStarMerge(errors, site, after);
    // Select surviving identities from the original tree to restore shape and order.
    const merged = continuation("star-merge-projection", {errors, after});
    return testGroupCandidate({predicate: null, types: [], identities: surviving, split: false, depth: 0, after: merged},
      original, [], site);
  };
  const initializeException = (receiver, args, keywords, keywordValues, owner) => {
    if (keywords.length && EXCEPTION_GROUP_TYPES.includes(receiver.name))
      python("TypeError", classes.typeOf(receiver).name + "() takes no keyword arguments");
    const importing = ["ImportError", "ModuleNotFoundError"].includes(owner);
    const fields = ["NameError", "UnboundLocalError"].includes(owner) ? ["name"] : owner === "AttributeError" ? ["name", "obj"] : importing ? ["name", "path", "name_from"] : null;
    if (!fields && keywords.length) python("TypeError", ["UnicodeTranslateError", "UnicodeEncodeError", "UnicodeDecodeError"].includes(owner) ? classes.typeOf(receiver).name + "() takes no keyword arguments" : "Exception initialization does not accept keywords");
    mutate(receiver, () => {
      const before = [receiver.args, receiver.argsTuple, receiver.message, receiver.messageArgs, receiver.stopValue];
      const hadValue = Object.hasOwn(receiver, "stopValue");
      if (receiver.name === "StopIteration") receiver.stopValue = owner === "StopIteration" ? args[0] ?? null : classes.exceptionValue(receiver);
      receiver.args = args; receiver.argsTuple = undefined; receiver.messageArgs = false;
      if (!EXCEPTION_GROUP_TYPES.includes(receiver.name)) {
        const first = args[0]; receiver.message = args.length === 1 && (first === null || ["bigint", "boolean"].includes(typeof first) || first instanceof StringValue) ? display(first) : "";
      }
      return () => { [receiver.args, receiver.argsTuple, receiver.message, receiver.messageArgs, receiver.stopValue] = before; if (!hadValue) delete receiver.stopValue; };
    });
    // Structured initializers replace args before validating keywords. On a
    // keyword error, their old native fields remain intact.
    if (fields) {
      if (keywords.some(key => !fields.includes(key))) python("TypeError", "Invalid " + owner + " keyword argument");
      mutate(receiver, () => {
        const before = new Map(receiver.nativeFields);
        const boundaries = receiver.nativeFieldBoundaries;
        const present = receiver.attributeFields;
        for (const key of fields) receiver.nativeFields.set(key, keywords.includes(key) ? keywordValues[keywords.indexOf(key)] : null);
        if (owner === "AttributeError") receiver.attributeFields = (keywords.includes("name") ? 1 : 0) | (keywords.includes("obj") ? 2 : 0);
        if (importing) receiver.nativeFields.set("msg", args.length === 1 ? args[0] : null);
        receiver.nativeFieldBoundaries = undefined;
        return () => { receiver.nativeFields = before; receiver.nativeFieldBoundaries = boundaries; receiver.attributeFields = present; };
      });
    }
    if (matchesException(owner, "SyntaxError") && args.length) mutate(receiver, () => {
      const before = receiver.nativeFields.get("msg");
      const legacy = receiver.legacySyntaxMessage;
      const boundary = receiver.nativeFieldBoundaries?.delete("msg");
      receiver.nativeFields.set("msg", args[0]); receiver.legacySyntaxMessage = false;
      return () => { receiver.nativeFields.set("msg", before); receiver.legacySyntaxMessage = legacy; if (boundary) receiver.nativeFieldBoundaries.add("msg"); };
    });
  };
  const syntaxDetails = (receiver, args, site, after, depth, result) => args.length === 2 ?
    consumeTask("syntax-details", args[1], site, continuation("syntax-details", {receiver, result, after}), depth) : valueTask(result, site, after);
  const translateIndex = (record, site) => {
    const raw = classes.payload(record.args[record.position]);
    const finish = continuation(record.args.length === 5 ? "unicode-codec-index" : "unicode-translate-index", record);
    // PyArg's native ssize_t conversion bypasses an int subtype's __index__.
    return typeof raw === "bigint" || typeof raw === "boolean" ?
      valueTask(typeof raw === "boolean" ? values.int(BigInt(raw)) : raw, site, finish) :
      unaryTask("index", record.args[record.position], site, finish, record.depth);
  };
  const translateInitialize = (receiver, args, site, after, depth, result) => {
    if (args.length !== 4) python("TypeError", "function takes exactly 4 arguments (" + args.length + " given)");
    if (!(classes.payload(args[0]) instanceof StringValue)) python("TypeError", "argument 1 must be str, not " + classes.typeOf(args[0]).name);
    return translateIndex({receiver, args, position: 1, result, depth, after}, site);
  };
  const translateMessage = (value, site, after, depth) => {
    if (value.legacyUnicodeMessage) return exceptionString(value, site, after, depth);
    if (++depth > maxDepth) python("RecursionError", "maximum exception formatting depth exceeded");
    if (!(value.unicodeFields & 1)) return valueTask(values.string([]), site, after);
    const finish = continuation("unicode-translate-message", {receiver: value, after});
    return value.unicodeFields & 2 ? unaryTask("str", value.nativeFields.get("reason"), site, finish, depth) :
      valueTask(values.string(Array.from("<NULL>", char => char.codePointAt(0))), site, finish);
  };
  const codecInitialize = (receiver, args, site, after, depth, result) => {
    if (args.length !== 5) python("TypeError", "function takes exactly 5 arguments (" + args.length + " given)");
    for (const position of (receiver.name === "UnicodeDecodeError" ? [0] : [0, 1])) if (!(classes.payload(args[position]) instanceof StringValue))
      python("TypeError", "argument " + (position + 1) + " must be str, not " + (args[position] === null ? "None" : classes.typeOf(args[position]).name));
    return translateIndex({receiver, args, position: 2, result, depth, after}, site);
  };
  const codecMessage = (value, site, after, depth) => {
    if (value.legacyUnicodeMessage || value.nativeFieldBoundaries?.has("object")) return exceptionString(value, site, after, depth);
    if (++depth > maxDepth) python("RecursionError", "maximum exception formatting depth exceeded");
    if (!(value.unicodeFields & 1)) return valueTask(values.string([]), site, after);
    return codecFieldString(value, "reason", 2, site, continuation("unicode-codec-reason", {receiver: value, depth, after}), depth);
  };
  const codecFieldString = (receiver, name, bit, site, after, depth) => receiver.unicodeFields & bit ?
    unaryTask("str", receiver.nativeFields.get(name), site, after, depth) :
    valueTask(values.string(Array.from("<NULL>", char => char.codePointAt(0))), site, after);
  const syntaxMessage = (value, site, after, depth) => {
    if (value.legacySyntaxMessage || value.nativeFieldBoundaries?.has("msg")) return exceptionString(value, site, after, depth);
    if (++depth > maxDepth) python("RecursionError", "maximum exception formatting depth exceeded");
    state.temporaries.push(value);
    const raw = classes.payload(value.nativeFields.get("filename")), line = value.nativeFields.get("lineno");
    let filename = null;
    if (raw instanceof StringValue) {
      charge(raw.points.length);
      filename = values.string(raw.points.slice(raw.points.lastIndexOf(47) + 1)); state.temporaries.push(filename);
    }
    const text = syntaxLocationSuffix(values.text(filename), line);
    if (!text) return unaryTask("str", value.nativeFields.get("msg"), site, after, depth);
    const suffix = values.string(Array.from(text, char => char.codePointAt(0))); state.temporaries.push(suffix);
    return unaryTask("str", value.nativeFields.get("msg"), site, continuation("syntax-message", {receiver: value, suffix, after}), depth);
  };
  const exceptionString = (value, site, after, depth, owner = "BaseException") => {
    if (++depth > maxDepth) python("RecursionError", "maximum exception formatting depth exceeded");
    if (EXCEPTION_GROUP_TYPES.includes(owner))
      return valueTask(values.string(Array.from(value.message, char => char.codePointAt(0))), site, after);
    if (owner === "ImportError" && !value.nativeFieldBoundaries?.has("msg")) {
      const message = value.nativeFields.get("msg");
      if (message instanceof StringValue) return valueTask(message, site, after);
    }
    if (value.args.length > 1) return unaryTask("repr", classes.exceptionArgs(value), site, after, depth);
    return value.args.length ? unaryTask(owner === "KeyError" ? "repr" : "str", value.args[0], site, after, depth) :
      valueTask(values.string(Array.from(value.message, char => char.codePointAt(0))), site, after);
  };
  const objectRepr = (receiver, site, after, qualify = true) => {
    const type = classes.typeOf(receiver);
    const module = !qualify ? null : type instanceof ClassValue &&
      (type.namespaceDictionary || type.namespace.has("__module__")) ?
      values.text(classes.payload(classes.ownNamespaceEntry(type, "__module__").value)) :
      type.module;
    const qualified = module !== null && module !== undefined && module !== "builtins" ?
      module + "." + (type.qualname ?? type.name) : type.name;
    const identity = values.objectId(receiver).toString(16);
    const points = Array.from("<" + qualified + " object at 0x" + identity + ">", char => char.codePointAt(0));
    charge(points.length);
    return valueTask(values.string(points), site, after);
  };
  const finishExceptionRepr = (name, rendered, single, site, after) => {
    const prefix = Array.from(name, char => char.codePointAt(0));
    const points = rendered === null ? [] : classes.payload(rendered).points;
    const parentheses = rendered === null || single;
    values.limit(prefix.length + points.length + (parentheses ? 2 : 0) <= VALUE_LIMITS.text,
      "Exception representation length budget exceeded.");
    return valueTask(values.string(parentheses ? [...prefix, 40, ...points, 41] : [...prefix, ...points]), site, after);
  };
  const exceptionRepr = (receiver, site, after, depth, owner = receiver.name) => {
    if (++depth > maxDepth) python("RecursionError", "maximum exception representation depth exceeded");
    const name = receiver.type?.name ?? receiver.name;
    let args = classes.exceptionArgs(receiver);
    const childForm = args.items[1];
    if (EXCEPTION_GROUP_TYPES.includes(owner) && (values.isList(childForm) || values.isTuple(childForm))) {
      const children = receiver.nativeFields.get("exceptions");
      const sequence = values.isList(childForm) ? values.list(children.items) : children;
      state.temporaries.push(sequence);
      args = values.tuple([receiver.nativeFields.get("message"), sequence]);
    }
    if (!args.items.length) return finishExceptionRepr(name, null, false, site, after);
    const single = args.items.length === 1;
    return unaryTask("repr", single ? args.items[0] : args, site,
      continuation("exception-repr", {receiver, name, single, after}), depth);
  };
  const write = text => {
    if (moduleContext) { moduleContext.write(text, hard); return; }
    if ((state.outputLength += text.length) > 65536) hard("BUDGET", "ExecutionLimitError", "Output budget exceeded.");
    state.outputLeases.push(memory.external(32 + 2 * text.length)); onOutput(text);
  };
  const numericNames = new Set(["range","int","float","complex","abs","round","bin","oct","hex","chr","ord","pow","divmod"]);
  const optimizedBindings = () => {
    const inline = frame => ["<listcomp>", "<dictcomp>", "<setcomp>"].includes(frame.fn.name);
    let index = state.frames.length - 1;
    const overlays = [];
    while (index > 0 && inline(state.frames[index])) overlays.unshift(state.frames[index--]);
    // Module/class comprehensions have an isolated optimized namespace. Their
    // containing live mapping is never substituted with a snapshot.
    const frame = state.frames[index].fn.kind === "function" ? state.frames[index] : overlays.shift() || state.frames[index];
    if (frame.fn.kind !== "function")
      hard("UNSUPPORTED", "UnsupportedOperationError", "This scope requires its own live or comprehension namespace contract.");
    for (const block of frame.fn.blocks) for (const instruction of block.instructions) {
      charge(1);
    }
    const cells = new Map([...frame.locals, ...frame.closure]);
    const targetCells = new Set();
    // Each inlined group hides its nested target slots. A referenced free cell
    // is a different binding and survives until this loop binds the name.
    for (const overlay of overlays) for (const name of overlay.fn.namespace || overlay.fn.locals) {
      charge(name.length + 1);
      if (!name.startsWith("@source:")) {
        const local = overlay.locals.get(name);
        if (local) targetCells.add(local);
        cells.set(name, local || overlay.closure.get(name) || frame.closure.get(name));
      }
    }
    const iteratorName = frame.fn.name === "<genexpr>" ? frame.fn.params.posonly[0] : null;
    const cellNames = [...(frame.fn.namespaceCells || []), ...frame.closure.keys()];
    const ordered = (frame.fn.namespace || frame.fn.locals).filter(name => !cellNames.includes(name) || targetCells.has(cells.get(name)));
    return [...new Set([...ordered, ...cellNames])]
      .map(name => [name === iteratorName ? ".0" : name, cells.get(name)]).filter(([name, cell]) => {
      charge(name.length + 1); return cell?.bound && !name.startsWith("@source:");
    });
  };
  const moduleMissing = (record, site) => {
    if (record.mode === "import") {
      const frame = state.frames.at(-1);
      let result;
      try { result = moduleContext.planAttribute(record.receiver, record.name, true, frame.pool.module.name, record.skipNamespace); }
      catch (error) { if (error instanceof RegistryError && error.code === "IMPORT") throw new Raised(registryException(error)); throw error; }
      if (result.kind === "load") { state.pendingImport = {plan: result.plan, inheritedException: frame.activeException}; return null; }
      return valueTask(result.value, site, record.after);
    }
    python("AttributeError", "module has no attribute " + record.name);
  };
  const moduleHook = (record, site, found, hook) => {
    if (found) return callTask(hook, [record.key], [], [], site,
      continuation("module-missing", record), record.depth);
    if (record.name === "__dir__") return valueTask(allocate(ValueMethod, record.receiver, "module.__dir__"), site, record.after);
    return moduleMissing(record, site);
  };
  const moduleEntry = (record, site, found, value) => {
    if (found) return valueTask(value, site, record.after);
    if (record.name === "__class__") return valueTask(classes.typeOf(record.receiver), site, record.after);
    const environment = record.receiver.environment;
    if (record.name === "__annotations__") {
      const dictionary = environment.dictionary;
      const next = continuation("namespace-annotation-lookup", {receiver: record.receiver, after: record.after});
      if (dictionary !== null) {
        const key = values.string(Array.from("__annotate__", char => char.codePointAt(0))); state.temporaries.push(key);
        return dictionaryTask(dictionary, key, site, next, record.depth, "probe");
      }
      const annotator = environmentCell(environment, "__annotate__");
      return annotationValue(record.receiver, annotator?.bound ? annotator.value : null, site, record.after, record.depth);
    }
    if (NATIVE_PROTOCOL_KEYS.includes(record.name)) {
      const entry = classes.nativeProtocolEntry(classes.builtin("module"), record.name);
      if (entry.found) return valueTask(classes.bindAttribute(entry.value, record.receiver, classes.typeOf(record.receiver)).value, site, record.after);
    }
    if (record.mode === "native-get") return moduleMissing(record, site);
    if (record.name === "__dir__") return valueTask(allocate(ValueMethod, record.receiver, "module.__dir__"), site, record.after);
    if (environment.dictionary !== null) {
      const key = values.string(Array.from("__getattr__", char => char.codePointAt(0))); state.temporaries.push(key);
      return dictionaryTask(environment.dictionary, key, site, continuation("module-hook", record), record.depth, "probe");
    }
    const hook = environmentCell(environment, "__getattr__");
    return moduleHook(record, site, !!hook?.bound, hook?.value);
  };
  const annotationValue = (receiver, annotator, site, after, depth) => {
    const cache = continuation("namespace-annotation-result", {receiver, after});
    return annotator === null ? valueTask(values.dict([]), site, cache) :
      callTask(annotator, [1n], [], [], site, cache, depth);
  };
  const moduleDirectory = (record, found, hook, site) => {
    if (found) return callTask(hook, [], [], [], site, record.after, record.depth);
    const environment = record.receiver.environment;
    const names = environment.dictionary !== null ? environment.dictionary.entries.map(entry => entry.key) :
      [...environment.order].filter(name => environment.cells.get(name)?.bound).map(name => values.string(Array.from(name, char => char.codePointAt(0))));
    state.temporaries.push(...names);
    return valueTask(values.list(names), site, record.after);
  };
  const nativeModuleDirectory = (receiver, site, after, depth) => {
    const environment = receiver.environment, record = {receiver, depth, after};
    if (environment.dictionary !== null) {
      const key = values.string(Array.from("__dir__", char => char.codePointAt(0))); state.temporaries.push(key);
      return dictionaryTask(environment.dictionary, key, site, continuation("module-native-dir", record), depth, "probe");
    }
    const hook = environmentCell(environment, "__dir__"); return moduleDirectory(record, !!hook?.bound, hook?.value, site);
  };
  const namespaceSnapshot = bindings => {
    const result = values.dict([]); state.temporaries.push(result);
    for (const [name, cell] of bindings) {
      const key = values.string(Array.from(name, char => char.codePointAt(0))); state.temporaries.push(key);
      values.set(result, key, cell.value);
    }
    return result;
  };
  const sortedDirectory = result => {
    state.temporaries.push(result);
    for (const item of result.items) {
      charge(1);
      if (!values.isString(item)) hard("UNSUPPORTED", "UnsupportedOperationError", "Non-string directory entries require a separate ordering contract.");
    }
    const items = [...result.items];
    items.sort((left, right) => values.less(left, right) ? -1 : values.less(right, left) ? 1 : 0);
    return values.list(items);
  };
  const sequenceScanMatch = (record, site) => {
    const {receiver: original, name, position, after} = record;
    if (name === "index") return valueTask(values.int(BigInt(position)), site, after);
    const receiver = classes.payload(original);
    // Equality and truth callbacks can replace or remove the matched slot.
    if (position < receiver.items.length) values.remove(receiver, BigInt(position));
    return valueTask(null, site, after);
  };
  const sequenceScan = (record, site) => {
    const receiver = classes.payload(record.receiver);
    const range = values.isRange(receiver);
    while (BigInt(record.position) < record.stop && (range || record.position < receiver.items.length)) {
      charge(1);
      const candidate = range ? values.index(receiver, BigInt(record.position)) : receiver.items[record.position];
      if (candidate !== record.key) return compareTask("equal", candidate, record.key, site,
        continuation("sequence-scan-equal", {...record, candidate}), record.depth);
      if (record.name !== "count") return sequenceScanMatch(record, site);
      record = {...record, position: record.position + 1, count: record.count + 1};
    }
    if (record.name === "index")
      python("ValueError", range ? "sequence.index(x): x not in sequence" : "Sequence index value not found");
    if (record.name === "remove") python("ValueError", "list.remove(x): x not in list");
    return valueTask(values.int(BigInt(record.count)), site, record.after);
  };
  const bindNamed = (labels, args, keywords, keywordValues) => {
    if (args.length > labels.length) python("TypeError", "Too many positional arguments");
    const bound = new Map(labels.slice(0, args.length).map((name, index) => [name, args[index]]));
    for (let index = 0; index < keywords.length; index++) {
      const name = keywords[index];
      if (!labels.includes(name) || bound.has(name)) python("TypeError", "Invalid or duplicate keyword argument");
      bound.set(name, keywordValues[index]);
    }
    return bound;
  };
  const textIndex = (operand, site, after, depth) => {
    const raw = classes.payload(operand);
    if (typeof raw === "bigint") return valueTask(raw, site, after);
    return unaryTask("index", operand, site, after, depth);
  };
  const textParts = (text, ranges, preserve, reverse = false) => {
    const parts = [];
    for (const [start, end] of ranges) {
      if (parts.length >= VALUE_LIMITS.items) hard("BUDGET", "ExecutionLimitError", "Container length budget exceeded.");
      const part = preserve && start === 0 && end === text.points.length ? text : values.string(text.points.slice(start, end));
      parts.push(part);
      state.temporaries.push(part);
    }
    if (reverse) parts.reverse();
    return values.list(parts);
  };
  const textTranslationReplacement = item => {
    const replacement = classes.payload(item);
    if (replacement === null) return null;
    if (values.isString(replacement)) return replacement.points;
    if (typeof replacement === "bigint" || typeof replacement === "boolean") {
      if (replacement < 0n || replacement > 0x10ffffn)
        python("ValueError", "character mapping must be in range(0x110000)");
      return [Number(replacement)];
    }
    python("TypeError", "character mapping must return integer, None or str");
  };
  const textTranslationNext = (record, site, position = record.position) => {
    const {text, table, output, cache, depth, after} = record;
    while (position < text.points.length) {
      charge(1);
      const point = text.points[position], cached = cache?.[point];
      if (cached === undefined) {
        const key = values.int(BigInt(point));
        return itemTask(table, key, site, continuation("mapping-lookup-default", {
          fallback: key, after: continuation("text-translate-item", {...record, position}),
        }), depth);
      }
      if (cached !== null) appendTranslation(output, [cached]);
      position++;
    }
    return valueTask(values.string(output.points), site, after);
  };
  const appendTranslation = (output, replacement) => {
    const size = output.points.length + replacement.length;
    values.limit(size <= VALUE_LIMITS.text, "String length budget exceeded.");
    values.resize(output, 64 + 4 * size, []);
    values.appendTextRange(output.points, replacement);
  };
  const textTranslationItem = (item, record, site) => {
    const replacement = textTranslationReplacement(item);
    const {position, cache, deleting, text, output} = record;
    if (cache) {
      // The ASCII prefix caches single ASCII results and deletions. A wider
      // result switches to the general path and looks up this character again.
      if (replacement !== null && (replacement.length !== 1 || replacement[0] >= 128))
        return textTranslationNext({...record, cache: null}, site);
      cache[text.points[position]] = replacement === null ? null : replacement[0];
    } else if (deleting && replacement !== null) {
      // The first character after a deletion run is looked up again.
      return textTranslationNext({...record, deleting: false}, site);
    }
    if (replacement !== null) appendTranslation(output, replacement);
    return textTranslationNext({...record, deleting: !cache && replacement === null}, site, position + 1);
  };
  const textTranslate = (original, args, keywords, site, after, depth) => {
    if (keywords.length) python("TypeError", "str.translate() takes no keyword arguments");
    if (args.length !== 1) python("TypeError", "str.translate() takes exactly one argument (" + args.length + " given)");
    const text = classes.payload(original), points = text.points, table = args[0];
    if (!points.length) return valueTask(original === text ? text : values.string([]), site, after);
    const dictionary = values.isDict(table);
    if (dictionary && !table.ownedKeys || values.isList(table) || values.isTuple(table)) {
      const result = [];
      for (const point of points) {
        charge(1);
        const item = dictionary ? table.entries[values.find(table, BigInt(point))]?.value : table.items[point];
        const replacement = item === undefined ? [point] : textTranslationReplacement(item);
        if (replacement !== null) values.appendTextRange(result, replacement);
      }
      return valueTask(values.string(result), site, after);
    }
    charge(points.length);
    const cache = points.every(point => point < 128) ? Array(128) : null;
    const output = values.make(64, [], () => new TextOutputBuffer());
    state.temporaries.push(text, table, output);
    return textTranslationNext({text, table, output, cache, deleting: false, position: 0, depth, after}, site);
  };
  const textTranslationDictionaryNext = (record, site) => {
    const {source, result, position, depth, after} = record;
    const index = values.dictionaryPosition(source, position);
    if (index < 0) return valueTask(result, site, after);
    charge(1);
    const entry = source.entries[index], key = classes.payload(entry.key);
    let translated = entry.key;
    if (values.isString(key)) {
      if (key.points.length !== 1) python("ValueError", "string keys in translatetable must be of length 1");
      translated = values.int(BigInt(key.points[0]));
    } else if (typeof key !== "bigint" && typeof key !== "boolean") {
      python("TypeError", "keys in translate table mustbe strings or integers");
    }
    return dictionaryTask(result, translated, site, continuation("text-maketrans-next", {
      source, result, position: entry.position + 1, depth, after,
    }), depth, "set", entry.value);
  };
  const textMakeTranslation = (args, keywords, site, after, depth) => {
    if (keywords.length) python("TypeError", "str.maketrans() takes no keyword arguments");
    if (!args.length) python("TypeError", "maketrans expected at least 1 argument, got 0");
    if (args.length > 3) python("TypeError", "maketrans expected at most 3 arguments, got " + args.length);
    if (args.length === 1) {
      const source = args[0];
      if (!values.isDict(source)) python("TypeError", "if you give only one argument to maketrans it must be a dict");
      const result = values.dict([]);
      state.temporaries.push(result);
      return textTranslationDictionaryNext({source, result, position: 0, after, depth}, site);
    }
    const [from, to, deleted] = args.map(arg => classes.payload(arg));
    if (!values.isString(to))
      python("TypeError", "maketrans() argument 2 must be str, not " + (args[1] === null ? "None" : classes.typeOf(args[1]).name));
    if (deleted !== undefined && !values.isString(deleted))
      python("TypeError", "maketrans() argument 3 must be str, not " + (args[2] === null ? "None" : classes.typeOf(args[2]).name));
    if (!values.isString(from)) python("TypeError", "first maketrans argument must be a string if there is a second argument");
    return valueTask(values.textMakeTranslation(from, to, deleted), site, after);
  };
  const textPartition = (name, original, args, keywords, site, after) => {
    const label = "str." + name + "() ";
    if (keywords.length) python("TypeError", label + "takes no keyword arguments");
    if (args.length !== 1) python("TypeError", label + "takes exactly one argument (" + args.length + " given)");
    const separator = classes.payload(args[0]);
    if (!values.isString(separator)) python("TypeError", "must be str, not " + classes.typeOf(args[0]).name);
    const needle = separator.points;
    if (!needle.length) python("ValueError", "empty separator");
    const text = classes.payload(original), points = text.points, reverse = name === "rpartition";
    const match = values.sequenceMatches(points, needle, 0, points.length, reverse).next().value;
    let empty = points.length === 0 && original === text ? original : null;
    const piece = (start, stop) => {
      if (start === stop && empty !== null) return empty;
      const part = values.string(points.slice(start, stop));
      state.temporaries.push(part);
      if (start === stop) empty = part;
      return part;
    };
    if (match === undefined) {
      const missing = piece(0, 0);
      return valueTask(values.tuple(reverse ? [missing, missing, original] : [original, missing, missing]), site, after);
    }
    return valueTask(values.tuple([piece(0, match), args[0], piece(match + needle.length, points.length)]), site, after);
  };
  const textAffix = (receiver, key, start, stop, name, site, after) => {
    const suffix = name === "endswith", text = classes.payload(receiver), operand = classes.payload(key);
    if (values.isString(operand)) return valueTask(values.textHasAffix(text, operand, start, stop, suffix), site, after);
    if (!values.isTuple(operand))
      python("TypeError", name + " first arg must be str or a tuple of str, not " + classes.typeOf(key).name);
    for (const candidate of operand.items) {
      charge(1);
      const affix = classes.payload(candidate);
      if (!values.isString(affix))
        python("TypeError", "tuple for " + name + " must only contain str, not " + classes.typeOf(candidate).name);
      if (values.textHasAffix(text, affix, start, stop, suffix)) return valueTask(true, site, after);
    }
    return valueTask(false, site, after);
  };
  const setTraceback = (receiver, link) => {
    if (link !== null && !(link instanceof TracebackValue))
      python("TypeError", "__traceback__ must be a traceback or None");
    mutate(receiver, () => {
      const previous = receiver.tracebackView, records = receiver.traceback;
      receiver.tracebackView = link;
      receiver.traceback = [];
      return () => {
        receiver.traceback = records;
        if (previous === undefined) delete receiver.tracebackView;
        else receiver.tracebackView = previous;
      };
    });
  };
  const legacyThrowReady = (receiver, error, traceback, site, after) => {
    state.temporaries.push(error);
    if (traceback !== null) setTraceback(error, traceback);
    return valueTask(error, site, continuation("generator-throw-resume", {receiver, after}));
  };
  const legacyThrow = (receiver, args, site, after, depth) => {
    if (args.length > 3) python("TypeError", throwArityError("throw", args.length));
    if (receiver.status === "suspended" && receiver.frame.tasks.at(-1)?.type === "delegate")
      return resumeGenerator(receiver, "throw", args[0], site, after, false, args);
    return normalizeLegacyThrow(receiver, args, site, after, depth);
  };
  const legacyThrowError = (after, message) => {
    if (after?.kind === "async-generator-step") exhaustAsyncGeneratorStep(after.receiver);
    python("TypeError", message);
  };
  const normalizeLegacyThrow = (receiver, args, site, after, depth = 0) => {
    const [type, value, traceback = null] = args;
    if (traceback !== null && !(traceback instanceof TracebackValue))
      legacyThrowError(after, "throw() third argument must be a traceback object");
    if (type instanceof ExceptionValue) {
      if (value !== null) legacyThrowError(after, "instance exception may not have a separate value");
      return legacyThrowReady(receiver, type, traceback, site, after);
    }
    if (!classes.isType(type) || !classes.subclass(type, classes.builtin("BaseException")))
      legacyThrowError(after, "exceptions must be classes or instances deriving from BaseException, not " + classes.typeOf(type).name);
    if (value instanceof ExceptionValue && classes.subclass(classes.typeOf(value), type))
      return legacyThrowReady(receiver, value, traceback, site, after);
    const operand = classes.payload(value);
    const positional = value === null ? [] : values.isTuple(operand) ? operand.items : [value];
    return callTask(type, positional, [], [], site,
      continuation("generator-throw-normalize", {receiver, type, legacy: true, traceback, after}), depth);
  };
  const textCount = value => {
    if (value < -(1n << 63n) || value >= 1n << 63n) python("OverflowError", "Python int too large to convert to C ssize_t");
    return value;
  };
  const joinText = (receiver, items, site, after) => {
    const separator = classes.payload(receiver);
    const pieces = items.map((item, index) => {
      const piece = classes.payload(item);
      if (!values.isString(piece))
        python("TypeError", "sequence item " + index + ": expected str instance, " + classes.typeOf(item).name + " found");
      return piece;
    });
    if (pieces.length === 1 && pieces[0] === items[0]) return valueTask(items[0], site, after);
    const points = [];
    for (let index = 0; index < pieces.length; index++) {
      if (index) values.appendTextRange(points, separator.points);
      values.appendTextRange(points, pieces[index].points);
    }
    return valueTask(values.string(points), site, after);
  };
  const beginJoin = (receiver, source, site, after, depth) => {
    if (values.isSequenceType(source, "list") || values.isSequenceType(source, "tuple"))
      return finishJoin(receiver, source.items, site, after);
    const separator = classes.payload(receiver);
    const borrow = values.isBinary(separator) && separator.mutable ? values.borrowView(separator) : null;
    return unaryTask("iter", source, site, continuation("join-iter", {receiver, borrow, depth, after}), depth);
  };
  const finishJoin = (receiver, items, site, after, borrow = null) => {
    const separator = classes.payload(receiver);
    if (values.isString(separator)) return joinText(receiver, items, site, after);
    try {
      if (!separator.mutable && items.length === 1 && classes.typeOf(items[0]) === classes.builtin("bytes"))
        return valueTask(items[0], site, after);
      const parts = items.map((item, index) => {
        const payload = classes.payload(item);
        if (!values.isBinary(payload) && !(values.isView(payload) && values.supportsContiguousExport(payload)))
          python("TypeError", "sequence item " + index + ": expected a bytes-like object, " + classes.typeOf(item).name.slice(0, 80) + " found");
        return values.contiguousBytes(payload);
      });
      const result = values.binaryJoin(separator, parts);
      state.temporaries.push(result);
      return valueTask(result, site, after);
    } finally { if (borrow) values.releaseView(borrow); }
  };
  const bindNumeric = (name, args, keywords, keywordValues) => {
    if (name === "range") {
      if (args.length < 1 || args.length > 3 || keywords.length) python("TypeError", "range() requires one to three positional arguments");
      return args;
    }
    if (["int","float"].includes(name)) {
      if (args.length + keywords.length > (name === "int" ? 2 : 1) ||
          keywords.some(key => name !== "int" || key !== "base") || keywords.length && args.length !== 1)
        python("TypeError", name + "() received invalid arguments");
      return [...args,...keywordValues];
    }
    const labels = name === "complex" ? ["real","imag"] : name === "pow" ? ["base","exp","mod"] :
      name === "round" ? ["number","ndigits"] : name === "divmod" ? ["x","y"] : ["value"];
    if (args.length > labels.length) python("TypeError", name + "() received too many arguments");
    const bound = new Map(labels.slice(0,args.length).map((label,index)=>[label,args[index]]));
    for (let index=0;index<keywords.length;index++) {
      const key=keywords[index];
      if (!["complex","pow","round"].includes(name) || !labels.includes(key) || bound.has(key)) python("TypeError", name + "() received an invalid keyword");
      bound.set(key,keywordValues[index]);
    }
    if (name === "complex") return bound.has('imag') ? [bound.has('real') ? bound.get('real') : 0n,bound.get('imag')] : bound.has('real') ? [bound.get('real')] : [];
    const required = name === "pow" || name === "divmod" ? 2 : 1;
    if (labels.slice(0,required).some(label=>!bound.has(label))) python("TypeError", name + "() is missing a required argument");
    return labels.map(label=>bound.has(label) ? bound.get(label) : null);
  };
  const builtin = (callable, args, keywords) => {
    count("builtin:" + callable.name);
    if (EXCEPTION_GROUP_TYPES.includes(callable.name))
      return makeExceptionGroup(callable.name, args.slice(0, args.length - keywords.length), keywords);
    if (["NameError", "UnboundLocalError", "AttributeError", "ImportError", "ModuleNotFoundError", "StopIteration"].includes(callable.name) && state.frames.at(-1).pool.code.version >= 4) {
      const positional = args.slice(0, args.length - keywords.length), keywordValues = args.slice(positional.length);
      const value = makeException(callable.name, positional); state.temporaries.push(value);
      initializeException(value, positional, keywords, keywordValues, callable.name);
      return value;
    }
    if (keywords.length) python("TypeError", callable.name + "() does not accept keywords in this profile");
    if (callable.name === "callable") {
      if (args.length !== 1) python("TypeError", "callable() requires one positional argument.");
      return classes.callable(args[0]);
    }
    if (callable instanceof AppendValue) {
      if (args.length !== 1) python("TypeError", "append() requires one argument in this profile");
      return values.binary("append", callable.receiver, args[0]);
    }
    if (moduleContext && ["bool", "iter", "next"].includes(callable.name)) {
      if (callable.name === "bool" && args.length === 0) return false;
      if (args.length !== 1) hard("UNSUPPORTED", "UnsupportedOperationError", "This builtin call form is outside the source profile.");
      return values.unary({bool: "truth", iter: "iter", next: "next"}[callable.name], args[0]);
    }
    if (Object.hasOwn(EXCEPTIONS, callable.name)) {
      if (state.frames.at(-1).pool.code.version < 4) {
        if (args.length > 1) hard("UNSUPPORTED", "UnsupportedOperationError", "Multiple exception arguments require the modern source profile under #124");
        const value = allocate(ExceptionValue, callable.name, args, args.length ? display(args[0]) : "");
        if (matchesException(callable.name, "SyntaxError")) value.legacySyntaxMessage = true;
        if (["UnicodeTranslateError", "UnicodeEncodeError", "UnicodeDecodeError"].includes(callable.name)) value.legacyUnicodeMessage = true;
        return value;
      }
      if (["UnicodeTranslateError", "SyntaxError", "IndentationError", "TabError"].includes(callable.name) && args.length > 1)
        hard("UNSUPPORTED", "UnsupportedOperationError", "Structured exception constructors remain under #124");
      // Preserve the safe scalar diagnostic without running a user protocol.
      return makeException(callable.name, args);
    }
    if (callable.name === "print") {
      const text = args.map(display).join(" ") + "\n";
      write(text); return null;
    }
    if (moduleContext && callable.name === "isinstance") {
      if (args.length !== 2) python("TypeError", "isinstance expected 2 arguments, got " + args.length);
      if (state.frames.at(-1).pool.code.version === 5) return classes.isinstance(args[0], args[1]);
      const type = args[1];
      if (type instanceof ClassValue) return classes.isinstance(args[0], type);
      if (templateType(type)) return values.typeName(args[0]) === type.name;
      if (type instanceof BuiltinValue && type.name === "memoryview") return values.isView(args[0]);
      if (type instanceof BuiltinValue && ["bytes", "bytearray"].includes(type.name))
        return values.isBinary(args[0]) && args[0].mutable === (type.name === "bytearray");
      if (type instanceof BuiltinValue && ["set", "frozenset"].includes(type.name))
        return values.isSet(args[0]) && args[0].frozen === (type.name === "frozenset");
      if (values.numeric && type instanceof BuiltinValue && ["list", "tuple", "range"].includes(type.name)) return values.isSequenceType(args[0], type.name);
      if (values.numeric && type instanceof BuiltinValue && ["int", "float", "complex", "bool"].includes(type.name)) return values.isPrimitive(args[0], type.name);
      if (type instanceof BuiltinValue && type.name === "str") return values.isString(args[0]);
      if (type instanceof BuiltinValue && Object.hasOwn(EXCEPTIONS, type.name)) return args[0] instanceof ExceptionValue && matchesException(args[0].name, type.name);
      hard("UNSUPPORTED", "UnsupportedOperationError", "isinstance requires an adopted class in core-source/1.");
    }
    if (callable.name === "issubclass") {
      if (args.length !== 2) python("TypeError", "issubclass requires two arguments.");
      return classes.subclass(args[0], args[1]);
    }
    if (callable.name === "type") {
      if (args.length !== 1) python("TypeError", "type requires one or three arguments");
      return classes.typeOf(args[0]);
    }
    if (callable.name === "str" && args.length === 0) return values.string([]);
    if (args.length !== 1) python("TypeError", callable.name + "() requires one argument in this profile");
    if (callable.name === "str" && values.text(args[0]) !== null) return args[0];
    if (callable.name === "str" && args[0] instanceof ExceptionValue && args[0].args.length === 1 && args[0].args[0] instanceof StringValue) return args[0].args[0];
    return callable.name === "len" ? values.unary("len", args[0]) : values.string(Array.from(display(args[0]), char => char.codePointAt(0)));
  };
  const lengthResult = value => {
    if (typeof value !== "bigint" && typeof value !== "boolean") python("TypeError", "__len__() must return an adopted integer");
    if (typeof value === "boolean") value = values.int(BigInt(value));
    if (value < 0n) python("ValueError", "__len__() should return >= 0");
    if (value > 9223372036854775807n) python("OverflowError", "length exceeds the signed-64-bit maximum");
    return value;
  };
  const nativeAttributeName = value => {
    const name = values.text(classes.payload(value));
    if (name === null) python("TypeError", "attribute name must be string, not '" + classes.typeOf(value).name + "'");
    if (name.length > 256) hard("BUDGET", "ExecutionLimitError", "Attribute name budget exceeded.");
    return name;
  };
  const moduleMutation = (receiver, name, key, item, remove, site, after, depth) => {
    const environment = receiver.environment;
    if (environment.dictionary !== null)
      return dictionaryTask(environment.dictionary, key, site,
        continuation("module-mutate", {receiver, name, key, remove, after}), depth, remove ? "remove-probe" : "set", item);
    if (remove) {
      const cell = environment.cells.get(name);
      if (!cell?.bound) classes.attributeMutationFailure(receiver, name, key, true, "module has no attribute " + name);
      setCell(cell, null, false); environment.order.delete(name);
    } else moduleContext.binding(environment, name, item);
    return valueTask(null, site, after);
  };
  const nativeMutationResult = (record, site, found = false, descriptor = null) => {
    return callTask(classes.builtin("native-key-mutation-result"),
      [record.receiver, record.key, record.item, record.remove, found, descriptor], [], [], site, record.after, record.depth);
  };
  const finishNativeMutation = (record, site, found, descriptor) => {
    const {receiver, key, item, remove, depth, after} = record, name = nativeAttributeName(key);
    if (receiver instanceof ModuleValue && !receiver.type &&
        !(found && ["getset_descriptor", "member_descriptor"].includes(descriptor?.nativeKind))) {
      // Subtype keys force real dictionary storage, even for a cells-backed module.
      values.environmentDictionary(receiver.environment);
      return moduleMutation(receiver, name, key, item, remove, site, after, depth);
    }
    const plan = classes.keyedMutation(receiver, name, key, item, remove, found, descriptor);
    return plan.kind === "value" ? valueTask(plan.value, site, after) : callTask(plan.callable, plan.args, [], [], site,
      plan.kind === "bind-call" ? continuation("invoke", {args: plan.invokeArgs, keywords: [], keywordValues: [], after, depth}) : after, depth);
  };
  const nativeMutationNext = (record, site) => {
    if (record.position === record.types.length) return nativeMutationResult(record, site);
    const dictionary = classes.namespaceDictionary(record.types[record.position]);
    state.temporaries.push(dictionary);
    return dictionaryTask(dictionary, record.key, site, continuation("native-mutation-lookup", record),
      record.depth, "native-probe", null, record.hash);
  };
  const bindingRecovery = (value, completion, site) => {
    while (["init", "relay"].includes(completion?.kind)) completion = completion.after;
    if (value.name !== "AttributeError" || !completion?.fallback) return null;
    const {operation, receiver, after, depth, missing} = completion.fallback;
    if (operation === "iter-indexed") return unaryTask(operation, receiver, site, after, depth);
    if (operation === "hash-unhashable") return unaryTask(operation, receiver, site, after, depth);
    if (operation === "arithmetic-next") return valueTask(moduleContext.builtin("NotImplemented", () => allocate(NotImplementedValue)), site, after);
    if (operation === "contains-search") return containsTask(receiver, completion.fallback.key, site, after, depth, true);
    if (operation === "compare-next") {
      const {left, right, comparison, position} = completion.fallback;
      return compareTask(comparison, left, right, site, after, depth, position);
    }
    if (operation === "repr-unbound") return unaryTask(operation, receiver, site, after, depth);
    // Optional lookup suppresses binding AttributeError, never a method-body error.
    return missing === "length" ? unaryTask(operation, receiver, site, after, depth, true) :
      valueTask(operation !== "not", site, after, depth);
  };
  const exhaust = iterator => mutate(iterator, () => {
    const before = [iterator.source, iterator.sentinel, iterator.exhausted];
    iterator.source = null; iterator.sentinel = null; iterator.exhausted = true;
    return () => { [iterator.source, iterator.sentinel, iterator.exhausted] = before; };
  });
  const consumeNext = (name, iterator, result, site, after, depth) => {
    const task = unaryTask("next", iterator, site, continuation("consume-next", {name, receiver: iterator, result, after, depth}), depth);
    state.temporaries = operationRoots(task); return task;
  };
  const hintCount = (value, site, after) => {
    // Bytearray extension consumes incrementally and does not reserve space for an advisory hint.
    if (after?.kind === "consume-hinted" && after.name === "bytearray") return valueTask(null, site, after);
    if (value > BigInt(VALUE_LIMITS.items)) hard("BUDGET", "ExecutionLimitError", "Iterable length hint exceeds the sequence budget.");
    if (after?.kind === "consume-hinted" && after.result.sortMutated === false)
      return valueTask(value === 0n, site, after);
    return valueTask(null, site, after);
  };
  const hintLookup = (record, site) => {
    state.temporaries.push(record.receiver);
    const plan = classes.special(record.receiver, "__length_hint__");
    if (!plan) return valueTask(null, site, record.after);
    return plan.kind === "value" ? callTask(plan.value, [], [], [], site, continuation("hint-call", record), record.depth) :
      callTask(plan.callable, plan.args, [], [], site, continuation("hint-bound", record), record.depth);
  };
  const iterableHint = (receiver, site, after, depth) => {
    const record = {receiver, after, depth};
    state.temporaries.push(receiver);
    const watchSort = after?.kind === "consume-hinted" && after.result.sortMutated === false;
    if (receiver instanceof ProtocolIteratorValue && receiver.kind === "reverse")
      return callTask(classes.builtin(receiver.nativeName + ".__length_hint__"), [receiver], [], [], site, continuation("hint-call", record), depth);
    if (receiver instanceof ProtocolIteratorValue && receiver.kind === "indexed")
      return receiver.exhausted ? valueTask(watchSort ? true : null, site, after) :
        unaryTask("len", receiver.source, site, continuation("hint-indexed", record), depth);
    if (protocolProxyOwner(receiver))
      return unaryTask("len", receiver, site, continuation("hint-length", record), depth);
    if (!userProtocol(receiver)) {
      values.checkConstructionHint(receiver, after?.kind === "consume-hinted" && after.name === "bytearray");
      return valueTask(watchSort ? values.emptyConstructionHint(receiver) : null, site, after);
    }
    return classes.hasSlot(classes.checkingType(receiver), "__len__") ?
      unaryTask("len", receiver, site, continuation("hint-length", record), depth) : hintLookup(record, site);
  };
  const nativeReverse = (receiver, site, after) => {
    const source = classes.payload(receiver);
    state.temporaries.push(receiver, source);
    if (values.isRange(source)) {
      const range = values.range([values.int(source.start + (source.length - 1n) * source.step),
        values.int(source.start - source.step), values.int(-source.step)]);
      state.temporaries.push(range);
      return valueTask(values.iterator(range), site, after);
    }
    const length = values.unary("len", source);
    return valueTask(allocate(ProtocolIteratorValue, "reverse", source, receiver,
      values.int(length - 1n), values.isList(source) ? "list_reverseiterator" : "reversed"), site, after);
  };
  const selectionNext = (record, site) => {
    const task = unaryTask("next", record.receiver, site, continuation("selection-next", record), record.depth);
    state.temporaries = operationRoots(task); return task;
  };
  const selectionFinish = (record, site) => {
    if (!record.found && !record.hasDefault) python("ValueError", record.name + "() iterable argument is empty");
    return valueTask(record.found ? record.best : record.fallback, site, record.after);
  };
  const selectionKey = (record, key, site) => {
    if (!record.found) return selectionNext({...record, found: true, best: record.candidate, bestKey: key, candidate: null, candidateKey: null}, site);
    return compareTask(record.name === "min" ? "less" : "greater", key, record.bestKey, site,
      continuation("selection-compared", {...record, candidateKey: key}), record.depth);
  };
  const smallSumInteger = value => typeof value === "bigint" && value >= -(1n << 63n) && value < 1n << 63n;
  const sumInitialize = (record, result, gate = "initial") => {
    const phase = gate === "initial" && smallSumInteger(result) ? "integer" :
      ["initial", "after-integer"].includes(gate) && values.isFloat(result) ? "float" :
        gate !== "generic" && values.isComplex(result) ? "complex" : "generic";
    return {...record, phase, result: ["float", "complex"].includes(phase) ? null : result,
      reHigh: phase === "float" ? result.value : phase === "complex" ? result.real : 0,
      reLow: 0, imHigh: phase === "complex" ? result.imag : 0, imLow: 0};
  };
  const sumMaterialize = record => record.phase === "float" ? values.float(totalCompensated(record.reHigh, record.reLow)) :
    record.phase === "complex" ? values.complex(totalCompensated(record.reHigh, record.reLow), totalCompensated(record.imHigh, record.imLow)) :
      record.phase === "integer" ? values.int(record.result) : record.result;
  const sumNext = (record, site) => {
    const task = unaryTask("next", record.receiver, site, continuation("sum-next", record), record.depth);
    state.temporaries = operationRoots(task); return task;
  };
  const sumItem = (record, item, site) => {
    charge(1);
    const payload = classes.payload(item), integer = ["bigint", "boolean"].includes(typeof payload);
    if (record.phase === "integer" && ["bigint", "boolean"].includes(typeof item)) {
      const operand = typeof item === "boolean" ? BigInt(item) : item;
      if (smallSumInteger(operand)) {
        const result = record.result + operand;
        if (smallSumInteger(result)) return sumNext({...record, result}, site);
      }
    }
    if (record.phase === "float" && (values.isFloat(item) || integer)) {
      if (integer) charge(payload.toString().length);
      const [reHigh, reLow] = addCompensated(record.reHigh, record.reLow, values.number(integer ? payload : item));
      return sumNext({...record, reHigh, reLow}, site);
    }
    if (record.phase === "complex" && (values.isComplex(item) || integer || values.isFloat(payload))) {
      if (integer) charge(payload.toString().length);
      const real = values.isComplex(item) ? item.real : values.number(payload);
      const [reHigh, reLow] = addCompensated(record.reHigh, record.reLow, real);
      const [imHigh, imLow] = values.isComplex(item) ? addCompensated(record.imHigh, record.imLow, item.imag) : [record.imHigh, record.imLow];
      return sumNext({...record, reHigh, reLow, imHigh, imLow}, site);
    }
    const result = sumMaterialize(record); state.temporaries.push(result, item, record.receiver);
    const phase = record.phase === "integer" ? "after-integer" : record.phase === "float" ? "after-float" : "generic";
    const after = continuation("sum-added", {...record, result: null, phase});
    return userProtocol(result) || userProtocol(item) ? arithmeticTask("add", [result, item], site, after, record.depth) :
      valueTask(values.binary("add", result, item), site, after);
  };
  const consumeFinish = (name, result, site, after) => {
    state.temporaries.push(result);
    const value = name === "bytes" ? values.binaryValue(result.items) : ["tuple", "syntax-details"].includes(name) ? values.tuple(result.items) :
      ["bytearray", "list", "set", "frozenset", "set-update"].includes(name) ? result : name === "all";
    state.temporaries.push(value); return valueTask(value, site, after);
  };
  const directoryNext = (record, site) => {
    state.temporaries.push(record.receiver, record.iterator);
    const result = values.list([]); state.temporaries.push(result);
    return consumeNext("list", record.iterator, result, site, record.after, record.depth);
  };
  const directoryHint = (record, site) => {
    state.temporaries.push(record.receiver, record.iterator);
    const depth = record.depth + 1;
    if (depth > maxDepth) python("RecursionError", "maximum directory hint dispatch depth exceeded");
    const plan = classes.special(record.receiver, "__length_hint__");
    if (!plan) return directoryNext(record, site);
    const next = {...record, depth};
    return plan.kind === "value" ? callTask(plan.value, [], [], [], site, continuation("dir-hint-call", next), depth) :
      callTask(plan.callable, plan.args, [], [], site, continuation("dir-hint-bound", next), depth);
  };
  const directoryCount = value => {
    const length = lengthResult(value);
    if (length > BigInt(VALUE_LIMITS.items)) hard("BUDGET", "ExecutionLimitError", "Directory length hint exceeds the sequence budget.");
  };
  const directorySort = (record, site) => {
    const {receiver, after, depth} = record;
    state.temporaries.push(receiver);
    let {index, lower, upper} = record;
    while (index < receiver.items.length) {
      if (lower < upper) return compareTask("less", receiver.items[index], receiver.items[Math.floor((lower + upper) / 2)], site,
        continuation("dir-compare", {receiver, index, lower, upper, depth, after}), depth);
      // The private copy keeps the candidate at index throughout comparison
      // callbacks. Insert after equal peers to preserve their original order.
      charge(index - lower + 1);
      if (lower !== index) mutate(receiver, () => {
        const before = receiver.items.slice(lower, index + 1), item = receiver.items[index];
        for (let position = index; position > lower; position--) receiver.items[position] = receiver.items[position - 1];
        receiver.items[lower] = item;
        return () => { for (let offset = 0; offset < before.length; offset++) receiver.items[lower + offset] = before[offset]; };
      });
      index++; lower = 0; upper = index;
    }
    return valueTask(receiver, site, after);
  };
  const nativeDirectoryNext = (record, site) => {
    state.temporaries.push(record.receiver, record.result);
    const names = classes.directoryNames(record.receiver);
    while (record.position < names.length) {
      const name = names[record.position], key = typeof name === "string" ? values.string(Array.from(name, char => char.codePointAt(0))) : name;
      state.temporaries.push(key);
      const next = {...record, position: record.position + 1};
      if (values.dictionaryNeedsProtocol(record.result, key))
        return dictionaryTask(record.result, key, site, continuation("native-dir-merge", next), record.depth, "set", null);
      values.set(record.result, key, null); record = next;
    }
    return valueTask(values.list(record.result.entries.map(entry => entry.key)), site, record.after);
  };
  const methodDirectory = (record, dictionary, site) => {
    state.temporaries.push(record.receiver, dictionary);
    const result = values.isDict(dictionary) ? values.copyDictionary(dictionary) : values.dict([]);
    state.temporaries.push(result);
    return nativeDirectoryNext({...record, result, position: 0}, site);
  };
  const classDirectoryNext = (record, site) => {
    state.temporaries.push(record.receiver, record.result, record.owner, ...record.pending, ...record.names.filter(name => typeof name !== "string"));
    while (true) {
      if (record.owner === null || record.position === record.names.length) {
        if (record.owner !== null) {
          const bases = record.owner instanceof BuiltinValue ? [] : record.owner.bases;
          charge(bases.length + 1);
          record = {...record, pending: [...bases, ...record.pending]};
        }
        if (!record.pending.length) return valueTask(values.list(record.result.entries.map(entry => entry.key)), site, record.after);
        if (record.pending.length > 1024) hard("BUDGET", "ExecutionLimitError", "Class directory traversal budget exceeded.");
        const [owner, ...pending] = record.pending;
        record = {...record, owner, pending, names: classes.ownClassDirectoryNames(owner), position: 0};
        state.temporaries.push(owner, ...pending, ...record.names.filter(name => typeof name !== "string"));
      }
      const name = record.names[record.position];
      const item = classes.classDirectoryEntry(record.owner, name);
      const stored = record.owner.namespaceEntries?.find(entry => typeof name === "string" ? values.text(entry.key) === name : entry.key === name);
      const key = stored?.key ?? (typeof name === "string" ? values.string(Array.from(name, char => char.codePointAt(0))) : name);
      state.temporaries.push(key, item);
      const next = {...record, position: record.position + 1};
      if (values.dictionaryNeedsProtocol(record.result, key))
        return dictionaryTask(record.result, key, site, continuation("class-dir-merge", next), record.depth, "set", item);
      values.set(record.result, key, item); record = next;
    }
  };
  const objectDirectoryDictionary = (record, dictionary, site) => {
    state.temporaries.push(record.receiver, dictionary);
    const result = values.isDict(dictionary) ? values.copyDictionary(dictionary) : values.dict([]);
    state.temporaries.push(result);
    return attributeTask(record.receiver, "__class__", site,
      continuation("object-dir-class", {...record, result}), record.depth);
  };
  const graphDirectoryVisit = (record, owner, site) => {
    charge(1);
    if (record.bases.length >= maxDepth) python("RecursionError", "maximum advertised directory recursion depth exceeded");
    if (record.visits >= 4096) hard("BUDGET", "ExecutionLimitError", "Advertised directory traversal budget exceeded");
    return attributeTask(owner, "__dict__", site,
      continuation("graph-dir-dict", {...record, owner, visits: record.visits + 1}), record.depth);
  };
  const graphDirectoryNext = (record, site) => {
    while (record.bases.length) {
      const source = record.bases.at(-1), [position, length] = record.positions.at(-1);
      if (position < length) {
        const positions = [...record.positions.slice(0, -1), [position + 1, length]];
        return itemTask(source, values.int(BigInt(position)), site,
          continuation("graph-dir-child", {...record, positions}), record.depth);
      }
      record = {...record, bases: record.bases.slice(0, -1), positions: record.positions.slice(0, -1)};
    }
    return valueTask(values.list(record.result.entries.map(entry => entry.key)), site, record.after);
  };
  const graphDirectoryBases = (record, site) => attributeTask(record.owner, "__bases__", site,
    continuation("graph-dir-bases", record), record.depth);
  const graphDirectoryCopy = (record, site) => {
    if (record.position === record.keys.items.length) return graphDirectoryBases(record, site);
    const key = record.keys.items[record.position];
    return itemTask(record.source, key, site, continuation("graph-dir-value", {...record, key}), record.depth);
  };
  const graphDirectory = (record, owner, site) => graphDirectoryVisit(
    {...record, owner, bases: [], positions: [], visits: 0}, owner, site);
  const basesWalk = (record, owner, site) => {
    charge(1);
    if (owner === record.type) return valueTask(true, site, record.after);
    if (record.level >= 1024) python("RecursionError", "maximum advertised base traversal depth exceeded");
    return attributeTask(owner, "__bases__", site, continuation("bases-walk", {...record, owner, level: record.level + 1}), record.depth);
  };
  const basesNext = (record, site) => record.pending.length ?
    basesWalk({...record, pending: record.pending.slice(1)}, record.pending[0], site) : valueTask(false, site, record.after);
  const argumentOwner = receiver => {
    if (!(receiver instanceof CallArguments)) hard("BYTECODE", "BytecodeError", "Call assembly requires its owned argument record.");
  };
  const appendArgument = (receiver, value) => {
    argumentOwner(receiver); charge(1);
    if (receiver.args.length >= 128) hard("BUDGET", "ExecutionLimitError", "Positional call argument budget exceeded.");
    state.temporaries.push(receiver, value);
    mutate(receiver, () => { receiver.args.push(value); return () => receiver.args.pop(); });
  };
  const appendKeyword = (receiver, key, value) => {
    argumentOwner(receiver); charge(key.length + 1);
    if (receiver.keywords.includes(key)) python("TypeError", "Call received multiple values for keyword argument '" + key + "'");
    if (receiver.keywords.length >= 128) hard("BUDGET", "ExecutionLimitError", "Keyword call argument budget exceeded.");
    state.temporaries.push(receiver, value);
    mutate(receiver, () => {
      receiver.keywords.push(key); receiver.keywordValues.push(value);
      return () => { receiver.keywords.pop(); receiver.keywordValues.pop(); };
    });
  };
  const expandArguments = (receiver, iterable, site, hinted = false) => {
    argumentOwner(receiver);
    return unaryTask("iter", iterable, site, continuation("call-star-iter", {receiver, source: iterable, hinted}));
  };
  const keywordMap = receiver => {
    argumentOwner(receiver);
    if (receiver.keywordMap !== null) return receiver.keywordMap;
    const result = values.dict([]); state.temporaries.push(receiver, result);
    for (let index = 0; index < receiver.keywords.length; index++) {
      const key = values.string(Array.from(receiver.keywords[index], char => char.codePointAt(0))); state.temporaries.push(key);
      values.set(result, key, receiver.keywordValues[index]);
    }
    mutate(receiver, () => {
      const before = [receiver.keywordMap, receiver.keywords, receiver.keywordValues];
      receiver.keywordMap = result; receiver.keywords = []; receiver.keywordValues = [];
      return () => { [receiver.keywordMap, receiver.keywords, receiver.keywordValues] = before; };
    });
    return result;
  };
  const checkMapping = record => {
    if (record.version !== null && record.mapping.version !== record.version)
      hard("UNSUPPORTED", "UnsupportedOperationError", "Structural source dictionary mutation during keyword expansion requires its restart stage.");
  };
  const copiesMappingEntries = mode => mode === "display" || mode === "pattern-rest" || mode === "dict-update";
  const mappingStorage = record => copiesMappingEntries(record.mode) ? record.receiver : record.receiver.keywordMap;
  const mappingNext = (record, site) => {
    checkMapping(record);
    for (let position = record.position; position < record.keys.items.length; position++) {
      const key = record.keys.items[position], next = {...record, position, key, hash: null, item: null};
      if (copiesMappingEntries(record.mode)) {
        if (record.version === null) return itemTask(record.mapping, key, site, continuation("call-map-value", next));
        const item = record.mapping.entries[position].value;
        if (!values.dictionaryNeedsProtocol(record.receiver, key)) { values.set(record.receiver, key, item); continue; }
        return dictionaryTask(record.receiver, key, site, continuation("call-map-stored", next), 0, "set", item,
          values.dictionaryEntryHash(record.mapping.entries[position]));
      }
      const finish = continuation("call-map-hash", next);
      return record.version === null ? unaryTask("hash", key, site, finish) :
        valueTask(values.dictionaryEntryHash(record.mapping.entries[position]), site, finish);
    }
    return valueTask(record.receiver, site, record.after);
  };
  const keywordArgument = (receiver, name, item, site) => {
    argumentOwner(receiver);
    if (receiver.keywordMap === null) { appendKeyword(receiver, name, item); return valueTask(receiver, site); }
    const key = values.namespaceName(name); state.temporaries.push(receiver, key, item);
    return unaryTask("hash", key, site, continuation("call-map-hash", {receiver, key, item, mode: "keyword"}));
  };
  const expandMapping = (receiver, mapping, site, mode = "mapping") => {
    if (mode === "display") {
      if (!values.isDict(receiver)) hard("BYTECODE", "BytecodeError", "Dictionary display requires its owned result.");
    } else keywordMap(receiver);
    state.temporaries.push(receiver, mapping);
    if (values.isDict(mapping)) {
      const keys = values.tuple(mapping.entries.map(entry => entry.key)); state.temporaries.push(keys);
      return mappingNext({receiver, mapping, keys, position: 0, version: mapping.version, mode, after: null}, site);
    }
    if (mapping instanceof FrameLocalsValue) {
      const keys = frameKeyList(mapping); state.temporaries.push(keys);
      return mappingNext({receiver, mapping, keys, position: 0, version: null, mode, after: null}, site);
    }
    if (!userProtocol(mapping)) python("TypeError", "Argument after ** must be a mapping");
    let plan;
    try { plan = classes.read(mapping, "keys"); }
    catch (error) {
      if (!(error instanceof Raised) || error.value.name !== "AttributeError") throw error;
      python("TypeError", "Argument after ** must be a mapping");
    }
    const fields = {receiver, mapping, mode};
    return plan.kind === "value" ? callTask(plan.value, [], [], [], site, continuation("call-map-keys", fields)) :
      callTask(plan.callable, plan.args, [], [], site, continuation("call-map-lookup", fields));
  };
  const finishArguments = receiver => {
    argumentOwner(receiver);
    if (receiver.keywordMap === null) return [receiver.keywords, receiver.keywordValues];
    const keywords = [], items = [];
    for (const entry of receiver.keywordMap.entries) {
      charge(1);
      const key = values.text(entry.key);
      if (key === null) python("TypeError", "Keywords must be strings");
      keywords.push(key); items.push(entry.value);
    }
    return [keywords, items];
  };
  const duplicateKeyword = (receiver, key, site, after = null) => {
    const formatted = userProtocol(key) && ["__str__", "__repr__"].some(slot => classes.hasSlot(classes.checkingType(key), slot));
    return formatted ? unaryTask("str", key, site, continuation("call-duplicate-result", {receiver, key, after})) :
      unaryTask("call-keyword-duplicate", receiver, site, after);
  };
  const expandDisplay = (receiver, iterable, site) => {
    if (!values.isList(receiver)) hard("BYTECODE", "BytecodeError", "Sequence display requires its owned result.");
    return unaryTask("iter", iterable, site, continuation("display-iter", {receiver, source: iterable}));
  };
  const expandUnpack = (receiver, before, tail, site) => {
    const result = values.list([]); state.temporaries.push(result);
    return unaryTask("iter", receiver, site, continuation("unpack-iter", {receiver, result, before, tail}));
  };
  const ownedMatchKind = receiver => {
    if (!classes.patternABCs) return undefined;
    const type = classes.isInstance(receiver) ? receiver.type : receiver instanceof ClassValue ? receiver.metaclass : null;
    return type === null ? undefined : classes.matchKind(type) ?? null;
  };
  const matchSequence = (receiver, count, star, mode, site) => {
    const kind = ownedMatchKind(receiver);
    if (kind === undefined ? !["list", "tuple", "range", "memoryview"].includes(values.typeName(classes.payload(receiver))) : kind !== "sequence")
      return valueTask(null, site);
    // A lone star requires only sequence admission.
    if (count === 1 && star === 0)
      return mode === "unpack" ? expandUnpack(receiver, 0, 0, site) : valueTask(receiver, site);
    return unaryTask("len", receiver, site, continuation("match-sequence-length", {receiver, count, star, mode}));
  };
  const matchMappingShape = (receiver, count, site) => {
    const kind = ownedMatchKind(receiver);
    if (kind === undefined ? !(receiver instanceof ClassNamespaceValue || receiver instanceof FrameLocalsValue ||
      values.isDict(classes.payload(receiver))) : kind !== "mapping") return valueTask(false, site);
    return count ? unaryTask("len", receiver, site, continuation("match-mapping-length", {count})) : valueTask(true, site);
  };
  const matchMappingNext = (record, site) => {
    if (record.position === record.keys.items.length) return valueTask(values.tuple(record.result.items), site);
    return dictionaryTask(record.seen, record.keys.items[record.position], site,
      continuation("match-mapping-lookup", {...record, phase: "seen"}), 0, "contains");
  };
  const matchMappingRemove = (record, site) => {
    if (record.position === record.keys.items.length) return valueTask(record.result, site);
    return dictionaryTask(record.result, record.keys.items[record.position], site,
      continuation("match-mapping-remove", {...record, position: record.position + 1}), 0, "delete");
  };
  const matchMapping = (receiver, keys, rest, site) => {
    const proxy = receiver instanceof ClassNamespaceValue, frame = receiver instanceof FrameLocalsValue;
    const dictionary = classes.payload(receiver), native = values.isDict(dictionary);
    // A dotted key can change the subject type's flag after the shape test.
    // Extraction continues through the already selected object's mapping protocol.
    const owned = classes.patternABCs && userProtocol(receiver);
    if (!(proxy || frame || native || owned) || !values.isSequenceType(keys, "tuple") || keys.items.length > 128)
      hard("BYTECODE", "BytecodeError", "Invalid mapping pattern extraction operands.");
    state.temporaries.push(receiver, keys);
    if (rest) {
      if (frame) {
        const snapshot = frameKeyList(receiver); state.temporaries.push(snapshot);
        const result = values.dict([]);
        return mappingNext({receiver: result, mapping: receiver, keys: snapshot, position: 0, version: null, mode: "pattern-rest",
          after: continuation("match-mapping-remove", {keys, result, position: 0})}, site);
      }
      if ((owned && !native) || protocolProxyOwner(receiver) || !nativeDictionaryIteration(receiver)) {
        const result = values.dict([]);
        const after = continuation("match-mapping-remove", {keys, result, position: 0});
        return attributeTask(receiver, "keys", site,
          continuation("call-map-lookup", {receiver: result, mapping: receiver, mode: "pattern-rest", after}));
      }
      const backing = proxy ? values.classNamespaceDictionary(receiver) : dictionary;
      // These native keys cannot run Python while the snapshot is copied.
      const nativeKeys = proxy && !backing.ownedKeys &&
        backing.entries.every(({key}) => typeof key === "bigint" || typeof key === "boolean" || values.isString(key));
      if (proxy && !nativeKeys) {
        const snapshot = values.tuple(backing.entries.map(entry => entry.key)); state.temporaries.push(snapshot);
        const result = values.dict([]);
        return mappingNext({receiver: result, mapping: receiver, keys: snapshot, position: 0, version: null, mode: "pattern-rest",
          after: continuation("match-mapping-remove", {keys, result, position: 0})}, site);
      }
      const result = values.copyDictionary(backing, {fresh: proxy});
      return matchMappingRemove({keys, result, position: 0}, site);
    }
    const seen = values.dict([]); state.temporaries.push(seen);
    const result = values.list([]); state.temporaries.push(result);
    const record = {receiver, keys, seen, result, position: 0};
    if ((proxy || frame || owned || classes.isInstance(receiver)) && keys.items.length) {
      const sentinel = classes.instance(classes.builtin("object"));
      return attributeTask(receiver, "get", site, continuation("match-mapping-lookup", {...record, sentinel, phase: "getter"}));
    }
    return matchMappingNext(record, site);
  };
  const matchClassAttribute = (record, site) => {
    const {receiver, type, positional, keywords, names, result, position, seen} = record;
    if (position === positional + keywords.length) return valueTask(values.tuple(result.items), site);
    let name;
    if (position < positional) {
      const item = names.items[position];
      if (!values.isString(item)) python("TypeError", "__match_args__ elements must be strings (got " + classes.typeOf(item).name + ")");
      name = values.text(item);
    } else name = keywords[position - positional];
    if (seen.includes(name)) {
      const key = position < positional ? names.items[position] : values.string(Array.from(name, char => char.codePointAt(0)));
      state.temporaries.push(key);
      python("TypeError", type.name + "() got multiple sub-patterns for attribute " + values.text(values.repr(key)));
    }
    return attributeTask(receiver, name, site,
      continuation("match-class", {...record, phase: "attribute", position: position + 1, seen: [...seen, name]}));
  };
  const matchClassArguments = (record, names, missing, site) => {
    const {receiver, type, positional} = record;
    if (!missing && !values.isSequenceType(names, "tuple"))
      python("TypeError", type.name + ".__match_args__ must be a tuple (got " + classes.typeOf(names).name + ")");
    const self = missing && positional > 0 && classes.mro(type).some(base => base instanceof BuiltinValue && MATCH_SELF_TYPES.has(base.name));
    const count = missing ? Number(self) : names.items.length;
    if (positional > count)
      python("TypeError", type.name + "() accepts " + count + " positional sub-pattern" + (count === 1 ? "" : "s") + " (" + positional + " given)");
    state.temporaries.push(names);
    const result = values.list(self ? [receiver] : []);
    return matchClassAttribute({...record, names, result, position: Number(self)}, site);
  };
  const matchClass = (receiver, type, positional, keywords, site) => {
    state.temporaries.push(receiver, type);
    if (!classes.isType(type)) python("TypeError", "called match pattern must be a class");
    return instanceTask(receiver, type, site, continuation("match-class", {receiver, type, positional, keywords, phase: "check"}));
  };
  const unpackFinish = (record, site) => {
    const items = record.result.items, expected = record.before + (record.tail ?? 0);
    if (items.length < expected) return valueTask(record.result, site,
      continuation("unpack-short", {expected, starred: record.tail !== null, after: record.after}));
    let result;
    if (record.tail === null) result = values.tuple(items);
    else {
      const middle = values.list(items.slice(record.before, items.length - record.tail)); state.temporaries.push(middle);
      result = values.tuple([...items.slice(0, record.before), middle, ...(record.tail ? items.slice(-record.tail) : [])]);
    }
    state.temporaries.push(result); return valueTask(result, site, record.after);
  };
  const abstractNext = (record, site) => {
    const accessors = record.receiver instanceof PropertyValue ?
      [record.receiver.fget, record.receiver.fset, record.receiver.fdel] : [record.receiver.callable];
    for (let position = record.position; position < accessors.length; position++) {
      charge(1);
      const accessor = accessors[position];
      if (accessor === null || values.typeName(accessor) !== null) continue;
      return attributeTask(accessor, "__isabstractmethod__", site,
        continuation("abstract-lookup", {...record, position}), record.depth);
    }
    return valueTask(false, site, record.after);
  };
  const requireConcreteObject = type => {
    const methods = type.namespace.get("__abstractmethods__");
    if (!values.isSet(methods) || !methods.storage.entries.length) return;
    const names = methods.storage.entries.map(entry => entry.key);
    if (!names.every(name => name instanceof StringValue)) python("TypeError", "Abstract method names must be strings");
    names.sort((left, right) => values.less(left, right) ? -1 : values.less(right, left) ? 1 : 0);
    const quoted = names.map(name => values.text(values.repr(name))).join(", ");
    python("TypeError", "Can't instantiate abstract class " + type.name +
      " without an implementation for abstract method" + (names.length === 1 ? " " : "s ") + quoted);
  };
  const frameLookup = (receiver, key, operation, item, fallback, hasFallback, site, after) => {
    const dictionary = classes.frameKeys(receiver.frame);
    return dictionaryTask(dictionary, key, site, continuation("frame-lookup", {receiver, key, item, fallback, hasFallback, operation, phase: 0, after}), 0, "probe");
  };
  const frameLookupResult = (record, found, item, site) => {
    const {receiver, key, operation, after, phase} = record, frame = receiver.frame;
    const cell = phase === 0 && found ? item : record.cell;
    if (phase === 0 && found && ["delete", "pop"].includes(operation)) python("ValueError", "cannot remove local variables from FrameLocalsProxy");
    if (operation === "set") {
      if (cell) { setCell(cell, record.item); return valueTask(null, site, after); }
      return dictionaryTask(classes.frameExtras(frame), key, site, continuation("frame-write", {receiver, after}), 0, "set", record.item);
    }
    if (phase === 0) {
      if (found && cell.bound) { found = true; item = cell.value; }
      else if (frame.extras !== null) return dictionaryTask(frame.extras, key, site, continuation("frame-lookup", {...record, cell, phase: 1}), 0, ["delete", "pop"].includes(operation) ? "pop-probe" : "probe");
      else { found = false; item = null; }
    }
    if (operation === "contains") return valueTask(found, site, after);
    if (found) return valueTask(operation === "delete" ? null : item, site, after);
    if (operation === "setdefault") {
      if (cell) { setCell(cell, record.item); return valueTask(record.item, site, after); }
      return dictionaryTask(classes.frameExtras(frame), key, site, continuation("frame-write", {receiver, after}), 0, "set-default", record.item);
    }
    if (operation === "get" || operation === "pop" && record.hasFallback) return valueTask(record.fallback, site, after);
    python("KeyError", "Frame local key not found", [key]);
  };
  const frameEntries = receiver => [
    ...classes.frameKeys(receiver.frame).entries.filter(entry => entry.value.bound).map(entry => [entry.key, entry.value.value]),
    ...(receiver.frame.extras?.entries ?? []).map(entry => [entry.key, entry.value])];
  const frameKeyList = receiver => values.list(frameEntries(receiver).map(([key]) => key));
  const frameSnapshotNext = (record, site) => record.position === record.keys.items.length ? valueTask(record.result, site, record.after) :
    frameLookup(record.receiver, record.keys.items[record.position], "read", null, null, false, site, continuation("frame-copy-value", record));
  const frameSnapshot = (receiver, site, after) => {
    const keys = frameKeyList(receiver); state.temporaries.push(receiver, keys);
    const result = values.dict([]); state.temporaries.push(result);
    return frameSnapshotNext({receiver, result, keys, position: 0, after}, site);
  };
  const frameUpdateNext = (record, site) => record.position === record.keys.items.length ? valueTask(record.self ? record.receiver : null, site, record.after) :
    itemTask(record.source, record.keys.items[record.position], site, continuation("frame-update-get", record), 0, "get");
  const frameUpdate = (record, site) => {
    if (!(values.isDict(record.source) || record.source instanceof FrameLocalsValue)) python("TypeError", "update() argument must be dict or another FrameLocalsProxy");
    const keys = values.list(record.source instanceof FrameLocalsValue ? frameEntries(record.source).map(([key]) => key) : record.source.entries.map(entry => entry.key)); state.temporaries.push(keys);
    return frameUpdateNext({...record, keys, position: 0, after: continuation("frame-update-boundary", {receiver: record.receiver, inplace: record.self, context: state.frames.at(-1)?.activeException ?? null, after: record.after})}, site);
  };
  const suspendedType = fn => {
    if (fn.asyncGenerator) return AsyncGeneratorValue;
    if (fn.coroutine) return CoroutineValue;
    if (fn.blocks.some(block => block.instructions.some(([op]) => ["yield", "yield-from"].includes(op)))) return GeneratorValue;
    return null;
  };
  const makeSuspended = (type, callable, bindings, site) => {
    const depth = moduleContext?.coroutineOriginDepth ?? 0;
    if (type !== CoroutineValue || depth === 0 || inlineComprehension(callable.pool.code.functions[callable.index]))
      return allocate(type, callable, bindings);
    const entries = [];
    let frame = state.frames.at(-1), location = site?.location;
    while (frame && entries.length < depth) {
      charge(1);
      location ??= frame.currentSite;
      // Eager comprehensions use their enclosing source frame's name and
      // the original instruction's line.
      frame = visibleFrame(frame);
      if (location) {
        const filename = values.string(Array.from(location.filename, char => char.codePointAt(0)));
        state.temporaries.push(filename);
        const line = values.int(BigInt(location.span[0]));
        const name = values.string(Array.from(frame.fn.name, char => char.codePointAt(0)));
        state.temporaries.push(name);
        const entry = values.tuple([filename, line, name]);
        state.temporaries.push(entry);
        entries.push(entry);
      }
      frame = frame.parent;
      location = null;
    }
    const origin = values.tuple(entries);
    state.temporaries.push(origin);
    return allocate(CoroutineValue, callable, bindings, origin);
  };
  const functionEnter = (record, site) => {
    const bindings = new Map(record.keys.map((key, i) => [key, record.items[i]]));
    const fn = record.receiver.pool.code.functions[record.receiver.index], missing = fn.params.kwonly.filter(name => !bindings.has(name));
    if (missing.length) {
      const quoted = missing.map(name => "'" + name + "'"), names = quoted.length === 1 ? quoted[0] : quoted.length === 2 ? quoted.join(" and ") : quoted.slice(0, -1).join(", ") + ", and " + quoted.at(-1);
      python("TypeError", fn.qualname + "() missing " + missing.length + " required keyword-only argument" + (missing.length === 1 ? "" : "s") + ": " + names);
    }
    const suspended = suspendedType(fn);
    if (suspended) return valueTask(makeSuspended(suspended, record.receiver, bindings, site), site, record.after);
    enter(record.receiver, bindings, site, record.after); return null;
  };
  const functionDefaultsNext = (record, site) => {
    if (record.position === record.names.length) return functionEnter(record, site);
    const key = values.string(Array.from(record.names[record.position], char => char.codePointAt(0))); state.temporaries.push(key);
    return dictionaryTask(record.dictionary, key, site, continuation("function-defaults", record), 0, "probe");
  };
  const wrapperKeys = ["__module__", "__name__", "__qualname__", "__doc__"];
  const wrapperNext = (record, site) => record.position === wrapperKeys.length ? valueTask(record.receiver, site, record.after) :
    attributeTask(record.receiver.callable, wrapperKeys[record.position], site, continuation("wrapper-metadata", record), record.depth);
  const propertyResult = (record, documentation, getterDoc, site) => valueTask(
    allocate(PropertyValue, ...record.accessors, record.receiver?.propertyName, documentation, getterDoc), site, record.after);
  const propertyTask = (parts, receiver, site, after, depth) => {
    const accessors = parts.slice(0, 3), document = parts[3], getter = accessors[0];
    const record = {receiver, accessors, after};
    if (document !== null) return propertyResult(record, document, false, site);
    if (getter === null) return propertyResult(record, null, false, site);
    if (getter instanceof FunctionValue) return propertyResult(record, getter.documentation, getter.documentation !== null, site);
    if (getter instanceof PropertyValue) return propertyResult(record, getter.documentation, getter.documentation === undefined ? null : getter.documentation !== null, site);
    let callable = getter;
    while (callable instanceof BoundMethodValue) { charge(1); callable = callable.callable; }
    if (getter instanceof BoundMethodValue && callable instanceof FunctionValue)
      return propertyResult(record, callable.documentation, callable.documentation !== null, site);
    if (++depth > maxDepth) python("RecursionError", "maximum property documentation lookup depth exceeded");
    return attributeTask(getter, "__doc__", site, continuation("property-documentation", record), depth);
  };
  const propertyDiagnostic = (record, site) => {
    const type = classes.typeOf(record.target);
    const qualification = type.identityQualname ?? values.string(Array.from(type.qualname ?? type.name, char => char.codePointAt(0)));
    state.temporaries.push(qualification);
    const next = {...record, qualification, phase: record.found ? "name" : "qualification"};
    return unaryTask("repr", record.found ? record.name : qualification, site, continuation("property-diagnostic", next), record.depth);
  };
  const attributeFailure = (value, receiver, key, site, after = null, trace = false) => {
    if (!isException(value, "AttributeError") || value.attributeFields !== 0) return null;
    state.temporaries.push(value, receiver);
    if (trace) addTrace(value, site);
    if (typeof key === "string") key = values.string(Array.from(key, char => char.codePointAt(0)));
    state.temporaries.push(key);
    mutate(value, () => {
      const before = value.nativeFieldBoundaries;
      value.nativeFieldBoundaries = undefined;
      return () => { value.nativeFieldBoundaries = before; };
    });
    return attributeTask(value, "name", site, continuation("attribute-context-name", {receiver, error: value, after}), 0, "set", null, null, key);
  };
  const recover = (value, completion, site, trace = false) => {
    const binding = bindingRecovery(value, completion, site);
    if (binding) return binding;
    for (let current = completion; current; current = current.after) {
      if (current.kind === "binary-replace-count") {
        for (const borrow of current.borrows) values.releaseView(borrow);
      }
      if (current.kind === "binary-hex-separator") {
        if (current.borrow) values.releaseView(current.borrow);
        if (isException(value, "TypeError") && ["Instance has no length type slot", "Value has no len() in this stage."].includes(value.message))
          return unaryTask("binary-hex-len-error", current.separator, site, current.after);
      }
      if (current.kind === "mapping-lookup-default" && isException(value, "LookupError"))
        return valueTask(current.fallback, site, current.after);
      if (current.kind === "generic-instance-metadata" && isException(value, "Exception"))
        return valueTask(current.receiver, site, current.after);
      if (current.kind === "sort-inplace") sorting.restore(current);
      if (current.kind === "dict-update-probe" && isException(value, "AttributeError"))
        return valueTask(null, site, continuation("dict-update-pairs", current));
      if (current.kind === "dict-update-pair-iter" && isException(value, "TypeError"))
        return valueTask(null, site, continuation("dict-update-pair-invalid", current));
      if (setSourceAcquisition(current) && isException(value, "TypeError") && value.message === "Value is not iterable in this stage.") {
        const source = current.kind === "consume-iter" ? current.receiver : current.source;
        const after = current.kind === "consume-iter" ? current.after.after : current.after;
        if (!userProtocol(source)) return unaryTask("set-invalid-source", source, site, after);
      }
      if (current.kind === "consume-iter" && isException(value, "TypeError")) {
        if (current.after?.kind === "bytearray-extend")
          return unaryTask("bytearray-extend-invalid", current.receiver, site, current.after.after);
        if (current.after?.kind === "bytearray-slice-source")
          return unaryTask("bytearray-slice-invalid", current.receiver, site, current.after.after);
      }
      if (current.kind === "set-key-hash" && value.name === "TypeError" && !value.type) {
        if (current.formatError) {
          state.temporaries.push(value, current.key);
          return exceptionString(value, site, continuation("set-key-error-message", {
            receiver: current.key, after: current.after,
          }), current.depth);
        }
        return valueTask(value, site, continuation("set-invalid-key", {receiver: current.key, after: current.after}));
      }
      if (["join-iter", "join-values"].includes(current.kind)) {
        if (current.borrow) values.releaseView(current.borrow);
        if (current.kind === "join-iter" && isException(value, "TypeError"))
          return valueTask(null, site, continuation("join-invalid", {after: current.after}));
      }
      if (current.kind === "match-class" && isException(value, "AttributeError")) {
        if (current.phase === "positional")
          return valueTask(null, site, continuation("match-class", {...current, phase: "missing-positional"}));
        if (current.phase === "attribute") return valueTask(null, site);
      }
      if (current.kind === "generator-throw-normalize")
        return valueTask(value, site, continuation("generator-throw-resume", current));
      if (["native-mutation-hash", "native-mutation-lookup"].includes(current.kind))
        return nativeMutationResult(current, site);
      if (current.kind === "attribute-context") {
        const enriched = attributeFailure(value, current.receiver, current.key, site, current.after, trace);
        if (enriched) return enriched;
      }
      if (current.kind === "property-diagnostic" && current.phase === "lookup" && value.name === "AttributeError")
        return propertyDiagnostic({...current, found: false, name: null}, site);
      if (current.kind === "property-diagnostic") {
        const binding = bindingRecovery(value, current.after, site);
        if (binding) return binding;
      }
      if (current.kind === "arithmetic-order" && value.name === "AttributeError" && ["right", "left"].includes(current.phase))
        return arithmeticOrder(current.task, current.phase === "left", site);
      if (current.kind === "namespace-lookup" && current.phase < 0)
        return valueTask(values.tuple([false, null]), site, current);
      if (current.kind === "namespace-build" && current.field === "protocol" &&
          !["__slots__", "__new__", "__init_subclass__", "__class_getitem__", "__eq__", "__hash__"].includes(CLASS_PROTOCOL_NAMES[current.task.protocolIndex]))
        return valueTask(values.tuple([false, null]), site, current);
      if (current.kind === "module-missing" && value.name === "AttributeError" && current.mode === "import") return moduleMissing(current, site);
      if (current.kind === "dir-length" && value.name === "TypeError") return directoryHint(current, site);
      if (current.kind === "hint-length" && isException(value, "TypeError")) return hintLookup(current, site);
      if (["hint-call", "hint-indexed"].includes(current.kind) && isException(value, "TypeError"))
        return valueTask(null, site, current.after);
      if (current.kind === "dir-hint-call" && value.name === "TypeError") return directoryNext(current, site);
      if (current.kind === "object-dir-dictionary" && value.name === "AttributeError") return objectDirectoryDictionary(current, null, site);
      if (current.kind === "object-dir-class" && value.name === "AttributeError")
        return valueTask(values.list(current.result.entries.map(entry => entry.key)), site, current.after);
      if (current.kind === "graph-dir-dict" && value.name === "AttributeError") return graphDirectoryBases(current, site);
      if (current.kind === "graph-dir-bases" && value.name === "AttributeError") return graphDirectoryNext(current, site);
      if (["bases-check", "bases-class"].includes(current.kind) && value.name === "AttributeError")
        python("TypeError", "type checking requires a class or an object with tuple __bases__");
      if (current.kind === "bases-instance" && value.name === "AttributeError") return valueTask(false, site, current.after);
      if (current.kind === "class-prepare-lookup" && value.name === "AttributeError") return valueTask(values.dict([]), site, continuation("class-prepare-result", current));
      if (current.kind === "import-fromlist-path" && value.name === "AttributeError") return importer.done(current, site);
      if (current.kind === "import-next" && isException(value, "StopIteration")) return importer.exhausted(current, site);
      if (current.kind === "import-member" && value.name === "AttributeError") return importer.missing(current, site);
      if (current.kind === "import-all-probe" && value.name === "AttributeError") return importer.next(current, site);
      if (current.kind === "setup-annotations" && !current.native && value.name === "KeyError")
        return itemTask(current.receiver, current.key, site, continuation("name-stored"), 0, "set", values.dict([]));
      if (current.kind === "class-mapping-name" && value.name === "KeyError") return valueTask(null, site, continuation("class-mapping-fallback", current));
      if (current.kind === "class-mapping-delete" && value.name === "KeyError") return unaryTask("class-delete-missing", current.receiver, site, current.after);
      if (current.kind === "class-base-lookup" && value.name === "AttributeError")
        return valueTask(null, site, continuation("class-base-missing", current));
      if (current.kind === "bases-walk" && value.name === "AttributeError") return basesNext(current, site);
      if (current.kind === "method-dir-dictionary" && value.name === "AttributeError") return methodDirectory(current, null, site);
      if (current.kind === "global-mapping-name" && value.name === "KeyError") {
        const result = builtinLookup(state.frames.at(-1), current.name, site, current.after); return result.task || valueTask(result.value, site, current.after);
      }
      if (current.kind === "builtin-mapping-name" && value.name === "KeyError") {
        if (current.name === "__import__" && current.after?.kind === "import-statement-call") python("ImportError", "name '" + current.name + "' is not defined");
        nameError("name '" + current.name + "' is not defined", current.name);
      }
      if (current.kind === "vars-result" && value.name === "AttributeError") return unaryTask("vars-missing", current.receiver, site, current.after);
      if (current.kind === "instance-entry" && current.operation !== "get" && isException(value, "KeyError"))
        return callTask(classes.builtin("instance-attribute-missing"), [current.receiver, current.key], [], [], site, current.after, current.depth);
      if (current.kind === "module-mutate" && isException(value, "KeyError"))
        return callTask(classes.builtin("module-attribute-missing"), [current.receiver, current.key], [], [], site, current.after);
      if (current.kind === "function-entry" && current.operation !== "get" && isException(value, "KeyError"))
        return callTask(classes.builtin("function-attribute-missing"), [current.receiver, current.key], [], [], site, current.after);
      if (current.kind === "property-name" && value.name === "AttributeError") return unaryTask("property-name-missing", current.receiver, site, current.after);
      if (current.kind === "frame-update-boundary" && !value.frameUpdateFailure) {
        const failure = allocate(ExceptionValue, current.inplace ? "SystemError" : "TypeError", [], current.inplace ? "Native frame locals in-place union returned a result with an exception set" : "update() argument must be dict or another FrameLocalsProxy"); state.temporaries.push(failure);
        failure.frameUpdateFailure = true; mutate(failure, () => { failure.context = current.inplace ? value : current.context; return () => { failure.context = null; }; });
        throw new Raised(failure);
      }
      if (current.kind.startsWith("hierarchy-")) { current.transaction.rollback(); hierarchyDone(current.transaction); }
      if (current.kind === "native-doc-result" && current.ignoreAttribute && value.name === "AttributeError") return valueTask(null, site, current.after);
      if (current.kind === "wrapper-metadata" && value.name === "AttributeError") return wrapperNext({...current, position: current.position + 1}, site);
      if (current.kind === "property-documentation" && value.name === "AttributeError") return propertyResult(current, null, false, site);
      if (current.kind === "abstract-lookup" && value.name === "AttributeError")
        return abstractNext({...current, position: current.position + 1}, site);
      if (current.kind === "advertised-instance" && value.name === "AttributeError") return valueTask(false, site, current.after);
      if (current.kind === "advertised-super" && value.name === "AttributeError") return unaryTask("super-invalid", current.receiver, site, current.after);
      if (current.kind === "attribute-fallback" && value.name === "AttributeError")
        return attributeTask(current.receiver, current.name, site, current.after, current.depth, "fallback", current.key, current.hook);
      if (current.kind === "attribute-result" && value.name === "AttributeError") return valueTask(current.mode === "hasattr" ? false : current.default, site, current.after);
      if (current.kind === "group-derive-notes" && isException(value, "AttributeError"))
        return valueTask(current.derived, site, current.after);
      if (current.kind === "exception-note-get" && value.name === "AttributeError") {
        const result = values.list([]); state.temporaries.push(result);
        return attributeTask(current.receiver, "__notes__", site, continuation("exception-note-store", {...current, result}), current.depth, "set", null, null, result);
      }
      if (current.kind === "delegate-await" && current.asyncForValue !== undefined)
        return asyncForAwaitFailure(current.asyncForValue, value, false, site);
      if (current.kind === "anext-await-iterator") return null;
      if (current.kind === "anext-direct" && isException(value, "StopAsyncIteration"))
        return unaryTask("anext-default-exhausted", current.fallback, site, current.after);
      if (current.kind === "delegate-bind" && value.name === "AttributeError") return unaryTask("delegate-raise", current.receiver, site, current);
      if (current.kind.startsWith("call-map-")) {
        if (current.mode === "dict-update") continue;
        if (current.mode === "pattern-rest") {
          if (isException(value, "AttributeError")) return unaryTask("match-rest-mapping-required", current.mapping, site);
        } else {
          if (value.name === "AttributeError") return unaryTask("call-mapping-required", current.receiver, site, current.after);
          if (value.name === "KeyError" && current.mode !== "display")
            return duplicateKeyword(current.receiver, value.args[0] ?? current.key, site, current.after);
        }
      }
      if (current.kind === "reverse-item") {
        exhaust(current.receiver);
        if (value.name === "IndexError" || isException(value, "StopIteration"))
          return unaryTask("iterator-stop", current.receiver, site, current.after);
      }
      if (current.kind === "indexed-result" && (value.name === "IndexError" || isException(value, "StopIteration")) ||
          current.kind === "callable-result" && isException(value, "StopIteration")) {
        exhaust(current.receiver);
        return unaryTask("iterator-stop", current.receiver, site, current.after);
      }
      if ((current.kind === "delegate-next" || current.kind === "delegate-close") && current.defaulted && isException(value, "StopAsyncIteration"))
        return valueTask(current.defaulted.fallback, site, continuation("delegate-return", {receiver: current.receiver}));
      if (!isException(value, "StopIteration")) continue;
      if (current.kind.startsWith("lazy-")) {
        const recovered = lazy.stopped(current, site);
        if (recovered) return recovered;
      }
      if (current.kind === "delegate-next" && !current.inline) return valueTask(classes.exceptionValue(value), site, continuation("delegate-return", {receiver: current.receiver}));
      if (current.kind === "next-default") return valueTask(current.default, site, current.after);
      if (current.kind === "for-next") return valueTask(null, site, continuation("for-exhausted"));
      if (current.kind === "set-scan-next") return valueTask(true, site, current.after);
      if (current.kind === "set-match-next") return setMatchFinish(current, site);
      if (current.kind === "search-next") return valueTask(false, site, current.after);
      if (current.kind === "view-set-next") return valueTask(current.result, site, current.after);
      if (current.kind === "view-intersection-next") return valueTask(current.result, site, current.after);
      if (current.kind === "view-scan-next") return valueTask(current.exhausted, site, current.after);
      if (current.kind === "display-next") return valueTask(current.receiver, site, current.after);
      if (["unpack-next", "unpack-rest-next"].includes(current.kind)) return unpackFinish(current, site);
      if (current.kind === "call-star-next") return valueTask(current.receiver, site, current.after);
      if (current.kind === "consume-next") return consumeFinish(current.name, current.result, site, current.after);
      if (current.kind === "dict-fromkeys-next") return valueTask(current.result, site, current.after);
      if (current.kind === "dict-update-pair-next") return valueTask(null, site, current.after);
      if (current.kind === "selection-next") return selectionFinish(current, site);
      if (current.kind === "sum-next") return valueTask(sumMaterialize(current), site, current.after);
    }
    return null;
  };
  const deliver = (value, completion, site) => {
    try { return deliverValue(value, completion, site); }
    catch (error) {
      // Returned protocol values can fail validation after the callback frame
      // exits. They use the same owned recovery destination as body errors.
      const recovery = error instanceof Raised && recover(error.value, completion, site);
      if (!recovery) throw error;
      return recovery;
    }
  };
  const deliverValue = (value, completion, site) => {
    if (completion?.kind === "syntax-details") {
      const items = value.items;
      if (items.length < 4 || items.length > 7) python("TypeError", "SyntaxError details require four to seven values");
      mutate(completion.receiver, () => {
        const before = new Map(completion.receiver.nativeFields);
        const boundaries = completion.receiver.nativeFieldBoundaries && new Set(completion.receiver.nativeFieldBoundaries);
        for (const [index, key] of ["filename", "lineno", "offset", "text", "end_lineno", "end_offset", "_metadata"].entries()) {
          completion.receiver.nativeFields.set(key, items[index] ?? null);
          completion.receiver.nativeFieldBoundaries?.delete(key);
        }
        return () => { completion.receiver.nativeFields = before; completion.receiver.nativeFieldBoundaries = boundaries; };
      });
      if (items.length === 5) python("TypeError", "end_offset must be provided when end_lineno is provided");
      return valueTask(completion.result, site, completion.after);
    }
    if (completion?.kind === "attribute-context-name")
      return attributeTask(completion.error, "obj", site, continuation("attribute-context-object", completion), 0, "set", null, null, completion.receiver);
    if (completion?.kind === "attribute-context-object")
      return unaryTask("attribute-error", completion.error, site, completion.after);
    while (["init", "relay", "attribute-context", "subclass-result", "vars-result", "property-name", "attribute-fallback", "protocol-result", "format-result", "ascii-result", "index-result", "item-result"].includes(completion?.kind)) {
      count("deliver:" + completion.kind);
      if (completion.kind === "init") {
        if (value !== null) python("TypeError", "__init__() should return None");
        value = completion.instance;
      } else if (completion.kind === "subclass-result") value = completion.receiver;
      else if (completion.kind === "item-result") value = null;
      else if (completion.kind === "index-result") {
        const exact = exactIndexError(completion.after) || viewSliceBound(completion.after);
        const type = exact ? classes.typeOf(value).name : null;
        value = classes.payload(value);
        if (typeof value !== "bigint" && typeof value !== "boolean")
          python("TypeError", type === null ? "__index__ returned a non-integer value" : "__index__ returned non-int (type " + type + ")");
        if (typeof value === "boolean") value = values.int(BigInt(value));
      } else if (completion.kind === "format-result") {
        if (!values.isString(classes.payload(value))) {
          const name = classes.typeOf(value).name;
          python("TypeError", completion.slot === "__format__" ? "__format__ must return a str, not " + name :
            completion.slot + " returned non-string (type " + name + ")");
        }
      } else if (completion.kind === "ascii-result") {
        value = values.asciiRepresentation(classes.payload(value), value);
      } else if (completion.kind === "protocol-result") {
        if (completion.slot === "__bool__") {
          if (typeof value !== "boolean") python("TypeError", "__bool__() should return bool");
        } else {
          if (userProtocol(value)) return unaryTask("index", value, site, completion, completion.depth);
          value = lengthResult(value);
        }
        if (completion.operation !== "len") {
          if (completion.slot === "__len__") value = value !== 0n;
          if (completion.operation === "not") value = !value;
        }
      }
      completion = completion.after;
    }
    if (["unicode-translate-index", "unicode-codec-index"].includes(completion?.kind)) {
      const offset = completion.args.length === 5 ? 1 : 0;
      if (value < -(1n << 63n) || value >= 1n << 63n) python("OverflowError", "Python int too large to convert to C ssize_t");
      if (completion.position === 1 + offset) return translateIndex({...completion, position: 2 + offset, start: value}, site);
      if (!(classes.payload(completion.args[3 + offset]) instanceof StringValue)) python("TypeError", "argument " + (4 + offset) + " must be str, not " + (offset && completion.args[3 + offset] === null ? "None" : classes.typeOf(completion.args[3 + offset]).name));
      let object = completion.args[offset];
      if (completion.receiver.name === "UnicodeDecodeError") {
        const raw = classes.payload(object);
        if (values.isBinary(raw)) {
          if (raw.mutable) object = values.binaryValue(raw.items);
        } else if (values.isView(raw)) {
          values.liveView(raw);
          if (raw.length !== 1 && raw.stride !== 1n) python("BufferError", "memoryview: underlying buffer is not C-contiguous");
          object = values.binaryValue(values.viewItems(raw));
        } else python("TypeError", "a bytes-like object is required, not '" + classes.typeOf(object).name + "'");
        state.temporaries.push(object);
      }
      mutate(completion.receiver, () => {
        const before = new Map(completion.receiver.nativeFields), present = completion.receiver.unicodeFields;
        const boundaries = completion.receiver.nativeFieldBoundaries;
        if (offset) completion.receiver.nativeFields.set("encoding", completion.args[0]);
        completion.receiver.nativeFields.set("object", object);
        completion.receiver.nativeFields.set("start", completion.start);
        completion.receiver.nativeFields.set("end", value);
        completion.receiver.nativeFields.set("reason", completion.args[3 + offset]);
        completion.receiver.unicodeFields = offset ? 7 : present | 3;
        completion.receiver.nativeFieldBoundaries = undefined;
        return () => { completion.receiver.nativeFields = before; completion.receiver.unicodeFields = present; completion.receiver.nativeFieldBoundaries = boundaries; };
      });
      return valueTask(completion.result, site, completion.after);
    }
    if (completion?.kind === "unicode-codec-reason")
      return codecFieldString(completion.receiver, "encoding", 4, site,
        continuation("unicode-codec-message", {receiver: completion.receiver, reason: value, after: completion.after}), completion.depth);
    if (completion?.kind === "unicode-translate-message" || completion?.kind === "unicode-codec-message") {
      const receiver = completion.receiver, object = classes.payload(receiver.nativeFields.get("object"));
      const codec = completion.kind === "unicode-codec-message", decoding = codec && receiver.name === "UnicodeDecodeError";
      if (!(receiver.unicodeFields & 1)) python("TypeError", "UnicodeError 'object' attribute is not set");
      if (decoding ? !values.isBinary(object) || object.mutable : !(object instanceof StringValue))
        python("TypeError", "UnicodeError 'object' attribute must be " + (decoding ? "a bytes" : "a string"));
      // Reason callbacks can replace the native object and numeric positions.
      const start = receiver.nativeFields.get("start"), end = receiver.nativeFields.get("end"), size = BigInt(decoding ? object.items.length : object.points.length);
      let prefix;
      if (start >= 0n && start < size && end >= 0n && end <= size && end === start + 1n) {
        if (decoding) prefix = "byte 0x" + object.items[Number(start)].toString(16).padStart(2, "0") + " in position " + start.toString() + ": ";
        else {
          const point = object.points[Number(start)], width = point <= 0xff ? 2 : point <= 0xffff ? 4 : 8;
          const escape = "\\" + (width === 2 ? "x" : width === 4 ? "u" : "U") + point.toString(16).padStart(width, "0");
          prefix = "character '" + escape + "' in position " + start.toString() + ": ";
        }
      } else prefix = (decoding ? "bytes" : "characters") + " in position " + start.toString() + "-" + BigInt.asIntN(64, end - 1n).toString() + ": ";
      const reason = classes.payload(codec ? completion.reason : value);
      const encoding = codec ? classes.payload(value).points : [];
      prefix = (codec ? " codec can't " + (decoding ? "decode " : "encode ") : "can't translate ") + prefix;
      charge(reason.points.length + encoding.length + prefix.length);
      return valueTask(values.string([...(codec ? [39, ...encoding, 39] : []), ...Array.from(prefix, char => char.codePointAt(0)), ...reason.points]), site, completion.after);
    }
    if (completion?.kind === "syntax-message")
      return valueTask(values.binary("add", classes.payload(value), completion.suffix), site, completion.after);
    if (completion?.kind === "proxy-repr") {
      const prefix = Array.from("mappingproxy(", char => char.codePointAt(0));
      const points = classes.payload(value).points;
      charge(prefix.length + points.length + 1);
      return valueTask(values.string([...prefix, ...points, 41]), site, completion.after);
    }
    if (completion?.kind === "proxy-get") return valueTask(value.items[0] ? value.items[1] : completion.fallback, site, completion.after);
    if (completion?.kind === "view-item") {
      const [found, item] = values.comparisonSequence(value);
      if (!found) return valueTask(false, site, completion.after);
      const needle = classes.payload(completion.key).items[1];
      return item === needle ? valueTask(true, site, completion.after) :
        compareTask("equal", item, needle, site, continuation("contains-result", completion), completion.depth);
    }
    if (completion?.kind === "dict-union") return unionNext(completion, site);
    if (completion?.kind === "dict-fromkeys-created")
      return populateDictionaryKeys(value, completion.source, completion.item, site, completion.after, completion.depth);
    if (completion?.kind === "dict-fromkeys-iter")
      return dictionaryFromKeysNext({...completion, iterator: value}, site);
    if (completion?.kind === "dict-fromkeys-next")
      return itemTask(completion.result, value, site, continuation("dict-fromkeys-stored", completion), completion.depth, "set", completion.item);
    if (completion?.kind === "dict-fromkeys-stored") return dictionaryFromKeysNext(completion, site);
    if (completion?.kind === "dict-fromkeys-cached") return dictionaryFromKeysCached(completion, site);
    if (completion?.kind === "dict-update-keywords") return updateDictionaryKeywords(completion, site);
    if (completion?.kind === "dict-update-pairs")
      return unaryTask("iter", completion.source, site, continuation("dict-update-pair-iterator", completion), completion.depth);
    if (completion?.kind === "dict-update-pair-iterator")
      return nextDictionaryUpdatePair({...completion, iterator: value, position: 0}, site);
    if (completion?.kind === "dict-update-pair-next") {
      if (values.isSequenceType(value, "list") || values.isSequenceType(value, "tuple"))
        return storeDictionaryUpdatePair(value.items, completion, site);
      return unaryTask("iter", value, site, continuation("dict-update-pair-iter", completion), completion.depth);
    }
    if (completion?.kind === "dict-update-pair-invalid")
      python("TypeError", "object is not iterable");
    if (completion?.kind === "dict-update-pair-iter")
      return consumeTask("list", value, site, continuation("dict-update-pair-values", completion), completion.depth);
    if (completion?.kind === "dict-update-pair-values") return storeDictionaryUpdatePair(value.items, completion, site);
    if (completion?.kind === "dict-update-pair-stored") return nextDictionaryUpdatePair(completion, site);
    if (completion?.kind === "dict-update-probe") {
      const {receiver, source, depth, after} = completion, payload = classes.payload(source);
      if (values.isDict(payload) && nativeDictionaryIteration(source))
        return updateNativeDictionary(receiver, payload, site, after, depth);
      return attributeTask(source, "keys", site,
        continuation("call-map-lookup", {receiver: classes.payload(receiver), mapping: source, mode: "dict-update", after}), depth);
    }
    if (completion?.kind === "namespace-build") {
      let task = completion.task;
      const field = completion.field;
      if (field === "slots") {
        const [found, item] = values.comparisonSequence(value);
        if (!found) return namespaceCreateTask({...task, slotsDone: true}, site, task.completion, task.depth);
        if (values.isString(item)) return namespaceCreateTask({...task, slotsDone: true, slotNames: [item]}, site, task.completion, task.depth);
        return unaryTask("iter", item, site, continuation("namespace-build", {task, field: "slot-iterator"}), task.depth);
      }
      if (field === "slot-iterator") {
        const result = values.list([]); state.temporaries.push(result);
        return consumeNext("list", value, result, site, continuation("namespace-build", {task, field: "slot-items"}), task.depth);
      }
      if (field === "slot-items") return namespaceCreateTask({...task, slotsDone: true, slotNames: value.items}, site, task.completion, task.depth);
      if (field === "protocol") {
        const [found, key] = values.comparisonSequence(value), name = CLASS_PROTOCOL_NAMES[task.protocolIndex];
        let protocolNames = task.protocolNames || [];
        if (found && values.needsOwnedHash(key)) {
          const metaclass = task.bases.some(base => base instanceof BuiltinValue && base.name === "type" || classes.isMetaclass(base));
          protocolNames = [...protocolNames, name];
          const position = task.dictionary.entries.findIndex(entry => entry.key === key), entry = task.dictionary.entries[position];
          if (["__new__", "__init_subclass__", "__class_getitem__"].includes(name) && entry.value instanceof FunctionValue) {
            const wrapper = allocate(MethodWrapperValue, name === "__new__" ? "staticmethod" : "classmethod", entry.value);
            state.temporaries.push(wrapper);
            values.commitDictionary(task.dictionary, key, wrapper, values.dictionaryEntryHash(entry), position);
          }
        }
        return namespaceCreateTask({...task, protocolNames, protocolIndex: task.protocolIndex + 1}, site, task.completion, task.depth);
      }
      if (["qualname", "cell", "dictcell", "module"].includes(field)) {
        const [found, item] = values.comparisonSequence(value);
        if (field === "qualname" && found) {
          const name = values.text(item); if (name === null) python("TypeError", "type __qualname__ must be a str");
          task = {...task, qualname: name};
        } else if (["cell", "dictcell"].includes(field) && found) {
          if (!(item instanceof Cell)) python("TypeError", field === "cell" ? "__classcell__ must be a cell" : "__classdictcell__ must be a cell");
          task = {...task, [field]: item};
        } else if (field === "module") {
          task = {...task, moduleFound: found, moduleObject: found ? item : task.defaultModule};
        }
      }
      return namespaceCreateTask({...task, phase: task.phase + 1}, site, task.completion, task.depth);
    }
    if (completion?.kind === "namespace-lookup") {
      const [found, key] = values.comparisonSequence(value);
      const cache = completion.cache, entry = {owner: completion.owner, name: completion.name, dictionary: completion.dictionary,
        version: completion.dictionary.version, phase: completion.phase, found, key};
      if (cache.entries.length >= 1024) hard("BUDGET", "ExecutionLimitError", "Attribute lookup phase budget exceeded");
      mutate(cache, () => { cache.entries.push(entry); return () => cache.entries.pop(); });
      return Object.freeze({...completion.task, lookupCache: cache});
    }
    if (completion?.kind === "function-capture") {
      if (value.items[0]) classes.functionMetadata(completion.receiver, "builtins", value.items[1] instanceof ModuleValue ? value.items[1].environment : value.items[1]);
      return valueTask(completion.receiver, site, completion.after);
    }
    if (completion?.kind === "annotation-forward-result") return valueTask(value, site, completion.after);
    if (completion?.kind === "generic-instance") {
      if (!(value instanceof InstanceValue)) return valueTask(value, site, completion.after);
      return attributeTask(value, "__orig_class__", site,
        continuation("generic-instance-metadata", {receiver: value, after: completion.after}),
        0, "set", null, null, completion.receiver);
    }
    if (completion?.kind === "generic-instance-metadata") return valueTask(completion.receiver, site, completion.after);
    if (completion?.kind === "function-annotation-result") {
      classes.functionMetadata(completion.receiver, "annotations", value);
      return valueTask(value, site, completion.after);
    }
    if (completion?.kind === "type-var-result") {
      const {receiver, field, after} = completion;
      mutate(receiver, () => {
        const previous = receiver.cached[field];
        receiver.cached[field] = value;
        return () => {
          if (previous === undefined) delete receiver.cached[field];
          else receiver.cached[field] = previous;
        };
      });
      return valueTask(value, site, after);
    }
    if (completion?.kind === "variadic-class-default") {
      const specialize = completion.parameter.kind === "TypeVarTuple" ? tuplePackClassSubscription : paramSpecClassSubscription;
      return specialize(completion.receiver, completion.key, completion.parameter,
        site, completion.after, completion.depth, value, completion.prefix, completion.suffix);
    }
    if (completion?.kind === "type-specialization-default") {
      const args = completion.variadic ? completion.args : [...completion.args, value];
      return specializeDefaultedType(completion.receiver, args, site, completion.after, completion.depth,
        completion.variadic ? value : undefined);
    }
    if (completion?.kind === "type-alias-result") {
      const alias = completion.receiver;
      mutate(alias, () => {
        const previous = alias.cached;
        alias.cached = value;
        return () => { alias.cached = previous; };
      });
      return valueTask(value, site, completion.after);
    }
    if (completion?.kind === "namespace-annotation-lookup") {
      const [found, annotator] = values.comparisonSequence(value);
      return annotationValue(completion.receiver, found ? annotator : null, site, completion.after, 0);
    }
    if (completion?.kind === "namespace-annotation-result") {
      if (!values.isDict(value)) python("TypeError", "__annotate__ returned a non-dict");
      return attributeTask(completion.receiver, completion.receiver instanceof ClassValue ? "__annotations_cache__" : "__annotations__", site,
        continuation("namespace-annotation-cache", {receiver: value, after: completion.after}), 0, "native-set", null, null, value);
    }
    if (completion?.kind === "namespace-annotation-cache") return valueTask(completion.receiver, site, completion.after);
    if (completion?.kind === "function-defaults") {
      const keys = [...completion.keys], items = [...completion.items];
      if (value.items[0]) { keys.push(completion.names[completion.position]); items.push(value.items[1]); }
      return functionDefaultsNext({...completion, keys, items, position: completion.position + 1}, site);
    }
    if (["global-mapping-name", "builtin-mapping-name"].includes(completion?.kind)) return valueTask(value, site, completion.after);
    if (completion?.kind === "builtin-name") {
      if (!value.items[0]) {
        if (completion.name === "__import__" && completion.after?.kind === "import-statement-call") python("ImportError", "name '" + completion.name + "' is not defined");
        nameError("name '" + completion.name + "' is not defined", completion.name);
      }
      return valueTask(value.items[1], site, completion.after);
    }
    if (completion?.kind === "name-stored") return null;
    if (completion?.kind === "setup-annotations") {
      if (!completion.native || values.comparisonSequence(value)[0]) return null;
      return dictionaryTask(completion.receiver, completion.key, site, continuation("name-stored"), 0, "set", values.dict([]));
    }
    if (completion?.kind === "class-module") return prepareClass(completion, value, site);
    if (completion?.kind === "class-qualname") return classQualification();
    if (completion?.kind === "class-firstline") return classFirstline();
    if (completion?.kind === "class-end") return classEnd({...completion});
    if (completion?.kind === "handler-type") return handlerType(completion, value, site);
    if (completion?.kind === "module-mutate") {
      if (completion.remove && !value.items[0]) classes.attributeMutationFailure(completion.receiver, completion.name, completion.key, true, "module has no attribute " + completion.name);
      return valueTask(null, site, completion.after);
    }
    if (completion?.kind === "class-name") {
      if (value.items[0]) return valueTask(value.items[1], site, completion.after);
      const frame = state.frames.at(-1);
      if (frame.closure.has(completion.name) && !frame.fn.locals.includes(completion.name) && !frame.fn.globals?.includes(completion.name)) return valueTask(load(frame, completion.name), site, completion.after);
      const dictionary = frame.callable.globals.dictionary;
      if (dictionary === null || frame.callable.globals.dictionaryIdentity) {
        const result = loadName(frame, completion.name, site, completion.after, true);
        return result.task ?? valueTask(result.value, site, completion.after);
      }
      const key = values.string(Array.from(completion.name, char => char.codePointAt(0))); state.temporaries.push(key);
      return dictionaryTask(dictionary, key, site, continuation("global-name", {receiver: dictionary, name: completion.name, after: completion.after}), 0, "probe");
    }
    if (["global-name", "global-delete"].includes(completion?.kind)) {
      const [found, item] = value.items;
      if (completion.kind === "global-delete") {
        if (!found) nameError("name '" + completion.name + "' is not defined", completion.name);
        return null;
      }
      if (found) return valueTask(item, site, completion.after);
      const result = builtinLookup(state.frames.at(-1), completion.name, site, completion.after);
      return result.task ?? valueTask(result.value, site, completion.after);
    }
    if (completion?.kind === "store-body") { block(state.frames.at(-1), completion.body); return null; }
    if (completion?.kind === "match-sequence-length") {
      const {receiver, count, star, mode} = completion;
      if (star === null ? value !== BigInt(count) : value < BigInt(count - 1)) return valueTask(null, site);
      if (mode !== "unpack") return valueTask(receiver, site);
      return expandUnpack(receiver, star ?? count, star === null ? null : count - star - 1, site);
    }
    if (completion?.kind === "match-mapping-length") return valueTask(value >= BigInt(completion.count), site);
    if (completion?.kind === "match-mapping-duplicate")
      python("ValueError", value === null ? "Mapping pattern checks a duplicate key." :
        "mapping pattern checks duplicate key (" + values.text(classes.payload(value)) + ")");
    if (completion?.kind === "match-mapping-lookup") {
      const {receiver, keys, seen, result, position, phase, getter, sentinel} = completion, key = keys.items[position];
      if (phase === "getter") return matchMappingNext({...completion, getter: value}, site);
      if (phase === "seen") {
        if (value) {
          const supportedRepr = userProtocol(key) ? classes.hasSlot(classes.checkingType(key), "__repr__") :
            key === null || ["bool", "int", "float", "str", "bytes"].includes(values.typeName(key));
          const diagnostic = continuation("match-mapping-duplicate");
          return supportedRepr ? unaryTask("repr", key, site, diagnostic) : valueTask(null, site, diagnostic);
        }
        return dictionaryTask(seen, key, site, continuation("match-mapping-lookup", {...completion, phase: "remember"}), 0, "set");
      }
      if (phase === "remember") {
        const found = continuation("match-mapping-lookup", {...completion, phase: "value"});
        return sentinel ? callTask(getter, [key, sentinel], [], [], site, found) :
          dictionaryTask(classes.payload(receiver), key, site, found, 0, "probe");
      }
      if (sentinel ? value === sentinel : !value.items[0]) return valueTask(null, site);
      const item = sentinel ? value : value.items[1];
      state.temporaries.push(item);
      values.append(result, item);
      return matchMappingNext({...completion, position: position + 1}, site);
    }
    if (completion?.kind === "match-mapping-remove") return matchMappingRemove(completion, site);
    if (completion?.kind === "match-class") {
      if (completion.phase === "check") {
        if (!value) return valueTask(null, site);
        return completion.positional ?
          attributeTask(completion.type, "__match_args__", site, continuation("match-class", {...completion, phase: "positional"})) :
          matchClassArguments(completion, null, true, site);
      }
      if (completion.phase === "positional") return matchClassArguments(completion, value, false, site);
      if (completion.phase === "missing-positional") return matchClassArguments(completion, null, true, site);
      state.temporaries.push(value);
      values.append(completion.result, value);
      return matchClassAttribute(completion, site);
    }
    if (completion?.kind.startsWith("with-")) return withResult(completion.kind, value, site);
    if (completion?.kind === "resume-control") { settle({kind: completion.signal, value: completion.value}); return null; }
    if (completion?.kind === "module-entry") return moduleEntry(completion, site, value.items[0], value.items[1]);
    if (completion?.kind === "module-hook") return moduleHook(completion, site, value.items[0], value.items[1]);
    if (completion?.kind === "module-dir") return callTask(value, [], [], [], site, continuation("dir-result", completion), completion.depth);
    if (completion?.kind === "module-native-dir") return moduleDirectory(completion, value.items[0], value.items[1], site);
    if (completion?.kind === "module-missing") return valueTask(value, site, completion.after);
    if (completion?.kind === "mro-result") return unaryTask("iter", value, site, continuation("mro-iter", completion));
    if (completion?.kind === "mro-iter") {
      const after = continuation("mro-sequence", completion);
      if (userProtocol(value)) return valueTask(value, site, continuation("dir-iter", {receiver: value, depth: 0, after}));
      const result = values.list([]); state.temporaries.push(value, result);
      return consumeNext("list", value, result, site, after, 0);
    }
    if (completion?.kind === "mro-sequence") {
      const type = completion.type;
      classes.validateMro(type, value.items);
      mutate(type, () => {
        const previous = type.mro; type.mro = Object.freeze([...value.items]); type.mroPending = false;
        return () => { type.mro = previous; type.mroPending = true; };
      });
      return finalizeType(completion, site);
    }
    if (completion?.kind === "class-prepare-lookup") return callTask(value, [completion.nameValue, completion.basesTuple], completion.keywords, completion.keywordValues, site, continuation("class-prepare-result", completion));
    if (completion?.kind === "class-prepare-result") return preparedClass(completion, value, site);
    if (completion?.kind === "class-body-module") return classModule(value);
    if (completion?.kind === "class-mapping-fallback") return classFallback(completion.name, site, completion.after);
    if (completion?.kind === "class-mapping-name") return valueTask(value, site, completion.after);
    if (completion?.kind === "class-mapping-delete") return valueTask(null, site, completion.after);
    if (completion?.kind === "class-mapping-dir-call") return callTask(value, [], [], [], site, continuation("class-mapping-dir-result", completion));
    if (completion?.kind === "class-mapping-dir-result") return consumeTask("list", value, site, continuation("dir-sort", completion));
    if (completion?.kind === "class-base-missing") return resolveClassBases({...completion, resolved: [...completion.resolved, completion.bases[completion.position]], position: completion.position + 1}, site);
    if (completion?.kind === "class-base-lookup") return callTask(value, [completion.originalBases], [], [], site, continuation("class-base-result", completion));
    if (completion?.kind === "class-base-result") {
      if (!values.isSequenceType(value, "tuple")) python("TypeError", "__mro_entries__ must return a tuple");
      return resolveClassBases({...completion, resolved: [...completion.resolved, ...value.items], position: completion.position + 1, changed: true}, site);
    }
    if (completion?.kind === "raise-value") return raiseException(value, completion.cause, completion.explicit, site, true);
    if (completion?.kind === "raise-cause") return raiseException(completion.receiver, value, true, site, true, true);
    if (completion?.kind === "generator-throw-normalize") {
      if (completion.legacy) {
        let error = value;
        if (!(error instanceof ExceptionValue)) {
          const type = completion.type;
          const qualified = type.module && type.module !== "builtins" ? type.module + "." + type.qualname : type.name;
          error = makeException("TypeError", [values.string(Array.from(
            "calling <class '" + qualified + "'> should have returned an instance of BaseException, not " + classes.typeOf(value).name,
            char => char.codePointAt(0)))]);
        }
        return legacyThrowReady(completion.receiver, error, completion.traceback, site, completion.after);
      }
      if (!(value instanceof ExceptionValue)) python("TypeError", "Exception constructor did not return a BaseException instance");
      if (!value.type?.mro.includes(completion.type)) hard("UNSUPPORTED", "UnsupportedOperationError", "Generator throw renormalization of an unrelated exception remains under #120");
      return valueTask(value, site, continuation("generator-throw-resume", completion));
    }
    if (completion?.kind === "generator-throw-resume") {
      resumeGenerator(completion.receiver, "throw", value, site, completion.after, true);
      return null;
    }
    if (completion?.kind === "star-partition-result") return starPartitioned(value.items);
    if (completion?.kind === "star-merge-result") return starMerged(value);
    if (completion?.kind === "star-merge-projection") {
      const errors = value === null ? completion.errors : [...completion.errors, value];
      return finishStarMerge(errors, site, completion.after);
    }
    if (completion?.kind === "group-candidate-result")
      return unaryTask("truth", value, site, continuation("group-candidate-truth", completion), completion.depth);
    if (completion?.kind === "group-candidate-truth") return resumeGroupCandidate(completion, value, site);
    if (completion?.kind === "group-partition-matched") return finishGroupSelected(completion, value, site);
    if (completion?.kind === "group-partition-remainder")
      return finishGroupBranch(completion, completion.selected, value, site);
    if (completion?.kind === "group-derive-method")
      return callTask(value, [completion.children], [], [], site, continuation("group-derive-result", completion), completion.depth);
    if (completion?.kind === "group-derive-result") {
      if (!(value instanceof ExceptionValue) || !EXCEPTION_GROUP_TYPES.includes(value.name))
        python("TypeError", "derive must return an instance of BaseExceptionGroup");
      copyGroupMetadata(completion.source, value);
      const next = continuation("group-derive-notes", {...completion, derived: value});
      return attributeTask(completion.source, "__notes__", site, next, completion.depth);
    }
    if (completion?.kind === "group-derive-notes") {
      const notes = copyGroupNotes(value);
      if (notes === null) return valueTask(completion.derived, site, completion.after);
      const next = continuation("group-derive-note-stored", completion);
      return attributeTask(completion.derived, "__notes__", site, next, completion.depth, "set", null, null, notes);
    }
    if (completion?.kind === "group-derive-note-stored") return valueTask(completion.derived, site, completion.after);
    if (completion?.kind === "exception-note-get" || completion?.kind === "exception-note-store") {
      const result = completion.kind === "exception-note-store" ? completion.result : classes.payload(value);
      if (!values.isList(result)) python("TypeError", "Cannot add note: __notes__ is not a list");
      values.append(result, completion.note);
      return valueTask(null, site, completion.after);
    }
    if (completion?.kind === "exception-args") {
      const receiver = completion.receiver;
      mutate(receiver, () => {
        const before = [receiver.args, receiver.argsTuple, receiver.message, receiver.stopValue, receiver.messageArgs];
        const hadValue = Object.hasOwn(receiver, "stopValue");
        if (receiver.name === "StopIteration") receiver.stopValue = classes.exceptionValue(receiver);
        receiver.args = value.items; receiver.argsTuple = value; receiver.messageArgs = false;
        const first = value.items[0];
        if (!EXCEPTION_GROUP_TYPES.includes(receiver.name))
          receiver.message = value.items.length === 1 && (first === null || ["bigint", "boolean"].includes(typeof first) || first instanceof StringValue) ? display(first) : "";
        return () => { [receiver.args, receiver.argsTuple, receiver.message, receiver.stopValue, receiver.messageArgs] = before; if (!hadValue) delete receiver.stopValue; };
      });
      return valueTask(null, site, completion.after);
    }
    if (completion?.kind === "wrapper-metadata") {
      const key = values.string(Array.from(wrapperKeys[completion.position], char => char.codePointAt(0))); state.temporaries.push(key, value);
      values.set(classes.functionDictionary(completion.receiver), key, value);
      return wrapperNext({...completion, position: completion.position + 1}, site);
    }
    if (["frame-write", "frame-update-boundary"].includes(completion?.kind)) return valueTask(value, site, completion.after);
    if (completion?.kind === "frame-update-get") return frameLookup(completion.receiver, completion.keys.items[completion.position], "set", value, null, false, site, continuation("frame-update-map", completion));
    if (completion?.kind === "frame-update-map") return frameUpdateNext({...completion, position: completion.position + 1}, site);
    if (completion?.kind === "frame-copy-value") return dictionaryTask(completion.result, completion.keys.items[completion.position], site, continuation("frame-snapshot", {...completion, position: completion.position + 1}), 0, "set", value);
    if (completion?.kind === "frame-lookup") return frameLookupResult(completion, value.items[0], value.items[1], site);
    if (completion?.kind === "frame-snapshot") return frameSnapshotNext(completion, site);
    if (completion?.kind === "frame-result") {
      const {action, task, after} = completion;
      if (action === "keys") return valueTask(values.list(value.entries.map(entry => entry.key)), site, after);
      if (action === "values") return valueTask(values.list(value.entries.map(entry => entry.value)), site, after);
      if (action === "items") {
        const items = value.entries.map(entry => { const item = values.tuple([entry.key, entry.value]); state.temporaries.push(item); return item; });
        return valueTask(values.list(items), site, after);
      }
      if (action === "local-dir") return valueTask(values.list(value.entries.map(entry => entry.key)), site, continuation("dir-sort", {receiver: value, depth: 0, after}));
      if (action === "task") {
        if (task.kind === "compare") return compareTask(task.operation, task.left instanceof FrameLocalsValue ? value : task.left, task.left instanceof FrameLocalsValue ? task.right : value, site, task.completion, task.depth);
        if (task.kind === "call") return callTask(task.callable, task.args.map(arg => arg === completion.receiver ? value : arg), task.keywords, task.keywordValues, site, task.completion, task.depth);
        if (task.kind === "arithmetic") return arithmeticTask(task.operation, task.args.map((arg, index) => index === task.args.findIndex(item => item instanceof FrameLocalsValue) ? value : arg), site, task.completion, task.depth);
        return unaryTask(task.operation, value, site, task.completion, task.depth);
      }
      if (action === "reverse") return valueTask(values.list(value.entries.map(entry => entry.key).reverse()), site, after);
      throw new TypeError("Invalid frame snapshot destination");
    }
    if (completion?.kind === "property-documentation") return propertyResult(completion, value, value !== null, site);
    if (completion?.kind === "advertised-instance")
      return valueTask(classes.isType(value) && classes.subclass(value, completion.type), site, completion.after);
    if (completion?.kind === "descriptor-qualification") {
      const name = values.text(classes.payload(value));
      if (name === null) python("TypeError", "Type __qualname__ is not a string");
      const result = values.string(Array.from(name + "." + completion.receiver.nativeKey, char => char.codePointAt(0)));
      classes.functionMetadata(completion.receiver, "qualifiedName", result);
      return valueTask(result, site, completion.after);
    }
    if (completion?.kind === "native-method-qualname") {
      const text = values.text(value);
      if (text === null) python("TypeError", "native method qualification requires a string __qualname__");
      return valueTask(values.string(Array.from(text + "." + completion.receiver.callable.name.slice(5), char => char.codePointAt(0))), site, completion.after);
    }
    if (completion?.kind === "bases-check") {
      if (!values.isSequenceType(value, "tuple")) python("TypeError", "type checking requires tuple __bases__");
      return attributeTask(completion.type, "__bases__", site, continuation("bases-class", completion), completion.depth);
    }
    if (completion?.kind === "bases-class") {
      if (!values.isSequenceType(value, "tuple")) python("TypeError", "type checking requires tuple __bases__");
      return completion.mode === "instance" ? attributeTask(completion.receiver, "__class__", site, continuation("bases-instance", completion), completion.depth) :
        basesWalk(completion, completion.receiver, site);
    }
    if (completion?.kind === "bases-instance") return basesWalk(completion, value, site);
    if (completion?.kind === "bases-walk") {
      const pending = values.isSequenceType(value, "tuple") ? [...value.items, ...completion.pending] : completion.pending;
      if (pending.length > 4096) hard("BUDGET", "ExecutionLimitError", "Advertised base traversal budget exceeded");
      return basesNext({...completion, pending}, site);
    }
    if (completion?.kind === "abstract-lookup") return unaryTask("truth", value, site,
      continuation("abstract-truth", completion), completion.depth);
    if (completion?.kind === "abstract-truth") return value ? valueTask(true, site, completion.after) :
      abstractNext({...completion, position: completion.position + 1}, site);
    if (completion?.kind === "check-result") return unaryTask("truth", value, site,
      continuation("check-truth", completion), completion.depth);
    if (completion?.kind === "check-truth") return valueTask(value, site, completion.after);
    if (completion?.kind === "advertised-super")
      return valueTask(classes.superProxy(completion.type, completion.receiver, value), site, completion.after);
    if (["instance-tuple", "subclass-tuple"].includes(completion?.kind)) {
      if (value || completion.position === completion.type.items.length) return valueTask(value, site, completion.after);
      charge(1);
      const next = completion.kind === "subclass-tuple" ? subclassTask : instanceTask;
      return next(completion.receiver, completion.type.items[completion.position], site,
        continuation(completion.kind, {...completion, position: completion.position + 1}), completion.depth, completion.nesting + 1);
    }
    if (completion?.kind === "native-repeat") {
      const payload = completion.receiver.nativePayload;
      const result = completion.inplace ? values.inplace("multiply", payload, value) : values.binary("multiply", payload, value);
      return valueTask(result === payload && completion.inplace ? completion.receiver : result, site, completion.after);
    }
    if (completion?.kind === "list-index") {
      const {receiver: original, name, item, after} = completion, receiver = classes.payload(original);
      const maximum = (1n << 63n) - 1n;
      if (value < -maximum - 1n || value > maximum)
        python("OverflowError", "Python int too large to convert to an index");
      const length = BigInt(receiver.items.length);
      let index = value < 0n ? value + length : value;
      if (name === "insert") {
        if (receiver.items.length >= VALUE_LIMITS.items) hard("BUDGET", "ExecutionLimitError", "Container length budget exceeded");
        index = index < 0n ? 0n : index > length ? length : index;
      } else if (index < 0n || index >= length) python("IndexError", "pop index out of range");
      charge(receiver.items.length + 1);
      const items = [...receiver.items], result = name === "insert" ? null : items[Number(index)];
      state.temporaries.push(result);
      if (name === "insert") items.splice(Number(index), 0, item); else items.splice(Number(index), 1);
      mutate(receiver, () => { const before = receiver.items; receiver.items = items; return () => { receiver.items = before; }; });
      if (name === "insert") values.markListGrowth(receiver);
      return valueTask(result, site, after);
    }
    if (completion?.kind === "dictionary-pop") {
      const [found, item] = values.comparisonSequence(value);
      if (!found && completion.missing) python("KeyError", "Dictionary key not found", [completion.key]);
      return valueTask(found ? item : completion.fallback, site, completion.after);
    }
    if (completion?.kind === "dict-subtype-read") {
      const [found, item] = values.comparisonSequence(value);
      const {receiver, key, after, depth} = completion;
      return found ? valueTask(item, site, after) : dictionaryMissing(receiver, key, site, after, depth);
    }
    if (completion?.kind === "sequence-bound") {
      const {receiver, key, position, depth, after} = completion, maximum = (1n << 63n) - 1n;
      const bounds = completion.bounds.map((bound, index) => index === position ? value < -maximum - 1n ? -maximum - 1n : value > maximum ? maximum : value : bound);
      if (position === 0) return unaryTask("index", bounds[1], site,
        continuation("sequence-bound", {...completion, bounds, position: 1}), depth);
      const length = BigInt(classes.payload(receiver).items.length);
      const [start, stop] = bounds.map(bound => bound < 0n ? bound + length < 0n ? 0n : bound + length : bound);
      return sequenceScan({receiver, key, name: "index", position: Number(start), stop, count: 0, candidate: null, depth, after}, site);
    }
    if (completion?.kind === "slice-method-bound") {
      const {receiver, key, start, stop, name, depth, after} = completion;
      if (start === null && stop !== null)
        return cIndexTask(stop, site, continuation("slice-method-bound", {...completion, start: value}), depth);
      return sliceMethod(receiver, key, start ?? value, start === null ? null : value, name, site, after, depth);
    }
    if (completion?.kind === "mapping-lookup-default") return valueTask(value, site, completion.after);
    if (completion?.kind === "text-translate-item") return textTranslationItem(value, completion, site);
    if (completion?.kind === "text-maketrans-next") return textTranslationDictionaryNext(completion, site);
    if (completion?.kind === "text-replace-count") {
      const {receiver, oldText, newText, after} = completion, text = classes.payload(receiver);
      const result = values.replaceText(text, classes.payload(oldText), classes.payload(newText),
        textCount(value), receiver === text, oldText === newText);
      return valueTask(result, site, after);
    }
    if (completion?.kind === "text-split-lines") {
      const {receiver, after} = completion, text = classes.payload(receiver);
      return valueTask(textParts(text, values.textLineRanges(text.points, value), text === receiver), site, after);
    }
    if (completion?.kind === "text-split-count") {
      const {receiver, reverse, after} = completion, text = classes.payload(receiver);
      const count = textCount(value), separator = classes.payload(completion.separator);
      if (separator !== null && !values.isString(separator))
        python("TypeError", "must be str or None, not " + classes.typeOf(completion.separator).name);
      const preserve = text === receiver && (separator !== null || count !== 0n);
      const ranges = values.textSplitRanges(text.points, separator, count, reverse);
      return valueTask(textParts(text, ranges, preserve, reverse), site, after);
    }
    if (completion?.kind === "join-invalid") python("TypeError", "can only join an iterable");
    if (completion?.kind === "join-iter") {
      // CPython materializes the acquired iterator before checking item types.
      return consumeTask("list", value, site, continuation("join-values", completion), completion.depth);
    }
    if (completion?.kind.startsWith("text-format-")) return textFormat.resume(value, completion, site);
    if (completion?.kind === "join-values") return finishJoin(completion.receiver, value.items, site, completion.after, completion.borrow);
    if (completion?.kind === "sequence-scan-equal") return unaryTask("truth", value, site, continuation("sequence-scan-truth", completion), completion.depth);
    if (completion?.kind === "sequence-scan-truth") {
      if (value && completion.name !== "count") return sequenceScanMatch(completion, site);
      return sequenceScan({...completion, position: completion.position + 1, count: completion.count + (value ? 1 : 0)}, site);
    }
    if (completion?.kind === "native-bytes-init") {
      const receiver = completion.receiver.nativePayload;
      values.checkBufferResize(receiver);
      mutate(receiver, () => { const items = receiver.items; receiver.items = [...value.items]; return () => { receiver.items = items; }; });
      return valueTask(null, site, completion.after);
    }
    if (completion?.kind === "hierarchy-result") return unaryTask("iter", value, site, continuation("hierarchy-iter", completion));
    if (completion?.kind === "hierarchy-iter") {
      const after = continuation("hierarchy-sequence", completion);
      if (userProtocol(value)) return valueTask(value, site, continuation("dir-iter", {receiver: value, depth: 0, after}));
      const result = values.list([]); state.temporaries.push(value, result); return consumeNext("list", value, result, site, after, 0);
    }
    if (completion?.kind === "hierarchy-sequence") {
      const {transaction, type} = completion;
      if (type.mro === completion.before) {
        classes.validateMro(type, value.items);
        const entry = transaction.snapshots.find(item => item.type === type);
        mutate(type, () => {
          const previous = [type.mro, type.storage, type.typeLayout], installed = entry.installed;
          type.mro = Object.freeze([...value.items]); type.storage = classes.derivedStorage(type, type.bases); type.typeLayout = type.storage.family === "type";
          entry.installed = type.mro;
          return () => { [type.mro, type.storage, type.typeLayout] = previous; entry.installed = installed; };
        });
      }
      if (type === transaction.type && type.bases !== transaction.bases) return hierarchyTask(transaction, [], site, completion.after);
      return hierarchyTask(transaction, [...classes.subclasses(type).filter(item => item instanceof ClassValue), ...completion.pending], site, completion.after);
    }
    if (completion?.kind === "native-doc-result") return valueTask(null, site, completion.after);
    if (completion?.kind === "native-reinit") {
      const original = completion.receiver;
      classes.functionMetadata(original, "nativePayload", value);
      if (value instanceof PropertyValue) {
        const document = value.documentation; state.temporaries.push(document);
        classes.functionMetadata(value, "documentation", null);
        return attributeTask(original, "__doc__", site, continuation("native-doc-result", {receiver: original, ignoreAttribute: !value.getterDoc, after: completion.after}), 0, "set", null, null, document);
      }
      return valueTask(null, site, completion.after);
    }
    if (completion?.kind === "native-property-copy") {
      const copy = classes.payload(value), original = classes.payload(completion.receiver);
      if (copy instanceof PropertyValue) classes.mutate(copy, "__name__", original.propertyName, original.propertyName === undefined);
      return valueTask(value, site, completion.after);
    }
    if (completion?.kind === "property-diagnostic") {
      if (completion.phase === "lookup") return propertyDiagnostic({...completion, name: value, found: true}, site);
      const rendered = classes.payload(value);
      if (completion.phase === "name") return unaryTask("repr", completion.qualification, site,
        continuation("property-diagnostic", {...completion, phase: "qualification", renderedName: rendered}), completion.depth);
      const message = "property " + (completion.found ? values.text(completion.renderedName) + " " : "") +
        "of " + values.text(rendered) + " object has no " + completion.operation;
      const owned = values.string(Array.from(message, char => char.codePointAt(0))); state.temporaries.push(owned);
      python("AttributeError", values.text(owned), null, null,
        completion.operation === "getter" ? null : {receiver: completion.target, key: "", enriched: false});
    }
    if (completion?.kind === "native-new") {
      if (!(completion.type instanceof ClassValue)) return valueTask(value, site, completion.after);
      const instance = classes.instance(completion.type, value); state.temporaries.push(instance);
      if (value instanceof ModuleValue) classes.functionMetadata(instance, "attributes", values.environmentDictionary(value.environment));
      if (value instanceof MethodWrapperValue) classes.functionMetadata(value, "attributes", classes.instanceDictionary(instance));
      return valueTask(instance, site, completion.after);
    }
    if (completion?.kind === "new-result") {
      state.temporaries.push(value, ...completionRoots(completion));
      if (!classes.subclass(classes.typeOf(value), completion.type)) return valueTask(value, site, completion.after);
      return initialize(value, completion.args, completion.keywords, completion.keywordValues, site, completion.after, completion.depth, true);
    }
    if (completion?.kind === "class-created") {
      if (value instanceof ClassValue) {
        if (!completion.cell.bound) python("RuntimeError", "__class__ cell was not propagated to type.__new__");
        if (completion.cell.value !== value) python("TypeError", "__class__ cell refers to a different class");
      }
      return valueTask(value, site, completion.after);
    }
    if (completion?.kind === "arithmetic-order") {
      const record = completion, original = record.task;
      if (record.phase === "right") return attributeTask(classes.checkingType(original.args[0]),
        "__r" + ARITHMETIC_SLOTS[original.operation] + "__", site,
        continuation("arithmetic-order", {...record, phase: "left", candidate: value}), original.depth);
      if (record.phase === "left") return compareTask("not-equal", value, record.candidate, site,
        continuation("arithmetic-order", {...record, phase: "compare"}), original.depth);
      if (record.phase === "compare") return unaryTask("truth", value, site,
        continuation("arithmetic-order", {...record, phase: "truth"}), original.depth);
      return arithmeticOrder(original, value, site);
    }
    if (completion?.kind === "native-not-equal") return value instanceof NotImplementedValue ? valueTask(value, site, completion.after) :
      unaryTask("not", value, site, completion.after);
    if (completion?.kind === "native-method-hash") return valueTask(values.hashResult(value ^ genericHash(completion.receiver.receiver)), site, completion.after);
    if (completion?.kind === "native-method-compare") return completion.truth ?
      valueTask(completion.invert !== (value && completion.receiver.receiver === completion.other.receiver), site, completion.after) :
      unaryTask("truth", value, site, continuation("native-method-compare", {...completion, truth: true}), completion.depth);
    if (completion?.kind === "arithmetic-result") {
      if (!(value instanceof NotImplementedValue)) return valueTask(value, site, completion.after);
      const inplace = completion.operation.startsWith("inplace-");
      return arithmeticTask(inplace ? completion.operation.slice(8) : completion.operation, completion.args, site, completion.after,
        completion.depth, inplace ? 0 : completion.position, inplace ? null : completion.order, inplace || completion.nativeInplace, inplace ? null : completion.active);
    }
    if (completion?.kind === "arithmetic-index") {
      const args = [...completion.args]; args[completion.position] = value;
      return valueTask(completion.operation.startsWith("inplace-") ? values.inplace(completion.operation.slice(8), ...args) : values.binary(completion.operation, ...args), site, completion.after);
    }
    if (completion?.kind === "attribute-write") return valueTask(null, site, completion.after);
    if (completion?.kind === "function-entry") {
      if (completion.operation === "set") return valueTask(null, site, completion.after);
      const result = value.items[0] ? value.items[1] : classes.functionMissing(completion.receiver, values.text(classes.payload(completion.key)), completion.operation, completion.key);
      return valueTask(result, site, completion.after);
    }
    if (completion?.kind === "instance-entry") {
      if (completion.operation === "set") return valueTask(null, site, completion.after);
      if (value.items[0]) return valueTask(value.items[1], site, completion.after);
      const fallback = completion.operation === "get" ? {found: completion.found, value: completion.fallback, skipNative: completion.skipNative} : {found: false, skipNative: true};
      const name = values.text(classes.payload(completion.key));
      if (completion.operation === "delete") classes.instanceMutationFailure(completion.receiver, name, completion.key, true);
      const plan = classes.instanceMissing(completion.receiver, name, fallback);
      return plan.kind === "value" ? valueTask(plan.value, site, completion.after) :
        callTask(plan.callable, plan.args, [], [], site, completion.after, completion.depth);
    }
    if (completion?.kind === "attribute-result") return valueTask(completion.mode === "hasattr" ? true : value, site, completion.after);
    if (completion?.kind === "delegate-bind") return callTask(value, completion.args, [], [], site, completion.after);
    if (completion?.kind === "anext-default")
      return valueTask(allocate(AnextAwaitableValue, value, completion.fallback), site, completion.after);
    if (completion?.kind === "anext-direct") return valueTask(value, site, completion.after);
    if (completion?.kind === "anext-await-iterator") {
      if (value instanceof GeneratorValue)
        hard("UNSUPPORTED", "UnsupportedOperationError", "Generator await iterators require a separate anext abandonment stage.");
      const error = awaitIteratorError(value);
      if (error !== null) python("TypeError", error);
      const {mode, argument, after, legacyArgs} = completion;
      if (value instanceof AnextAwaitableValue) return driveAnext(value, mode, argument, site, after, legacyArgs);
      if (mode === "send" && argument === null) return unaryTask("next", value, site, after);
      if (!(userProtocol(value) || value instanceof CoroutineIteratorValue || value instanceof AsyncGeneratorAwaitableValue))
        python("AttributeError", "'" + classes.typeOf(value).name + "' object has no attribute '" + mode + "'");
      const args = mode === "close" ? [] : legacyArgs ?? [argument];
      return attributeTask(value, mode, site, continuation("invoke", {args, keywords: [], keywordValues: [], depth: 0, after}));
    }
    if (completion?.kind === "delegate-await") {
      const error = awaitIteratorError(value);
      if (error !== null) {
        if (completion.asyncForValue === undefined) python("TypeError", error);
        const cause = allocate(ExceptionValue, "TypeError", null, error);
        return asyncForAwaitFailure(completion.asyncForValue, cause, true, site);
      }
      return valueTask(value, site, continuation("delegate-iter", {receiver: completion.receiver}));
    }
    if (completion?.kind.startsWith("delegate-")) return delegateResult(completion.kind, value, site);
    count("deliver:" + (completion?.kind ?? "stack"));
    if (completion?.kind === "display-insert") return valueTask(completion.receiver, site, completion.after);
    if (completion?.kind === "display-iter") return iterableHint(completion.source, site,
      continuation("display-hinted", {receiver: completion.receiver, iterator: value, after: completion.after}), 0);
    if (completion?.kind === "display-hinted") return unaryTask("next", completion.iterator, site,
      continuation("display-next", completion));
    if (completion?.kind === "display-next") {
      state.temporaries.push(value); values.append(completion.receiver, value);
      return unaryTask("next", completion.iterator, site, continuation("display-next", completion));
    }
    if (completion?.kind === "unpack-iter") {
      const fields = {...completion, iterator: value, sourceIterator: value};
      return completion.tail !== null && completion.before === 0 ? unaryTask("iter", value, site, continuation("unpack-rest-iter", fields)) :
        unaryTask("next", value, site, continuation("unpack-next", fields));
    }
    if (completion?.kind === "unpack-rest-iter") return iterableHint(completion.iterator, site,
      continuation("unpack-rest-hinted", {...completion, iterator: value}), 0);
    if (completion?.kind === "unpack-rest-hinted") return unaryTask("next", completion.iterator, site,
      continuation("unpack-rest-next", completion));
    if (completion?.kind === "unpack-short")
      python("ValueError", "not enough values to unpack (expected " + (completion.starred ? "at least " : "") +
        completion.expected + ", got " + value.items.length + ")");
    if (completion?.kind === "unpack-next") {
      if (completion.tail === null && completion.result.items.length === completion.before) {
        const source = completion.receiver, exact = values.isList(source) || values.isSequenceType(source, "tuple");
        python("ValueError", "too many values to unpack (expected " + completion.before + (exact ? ", got " + source.items.length : "") + ")");
      }
      state.temporaries.push(value); values.append(completion.result, value);
      if (completion.tail !== null && completion.result.items.length === completion.before)
        return unaryTask("iter", completion.iterator, site, continuation("unpack-rest-iter", completion));
      return unaryTask("next", completion.iterator, site, continuation("unpack-next", completion));
    }
    if (completion?.kind === "unpack-rest-next") {
      state.temporaries.push(value); values.append(completion.result, value);
      return unaryTask("next", completion.iterator, site, continuation("unpack-rest-next", completion));
    }
    if (completion?.kind === "call-duplicate-result") python("TypeError", "Call received multiple values for keyword argument '" + values.text(value) + "'");
    if (completion?.kind === "call-map-lookup") return callTask(value, [], [], [], site, continuation("call-map-keys", completion));
    if (completion?.kind === "call-map-keys") {
      if (["dict-update", "pattern-rest"].includes(completion.mode) && values.isList(value))
        return mappingNext({...completion, keys: value, position: 0}, site);
      return consumeTask("list", value, site, continuation("call-map-sequence", completion));
    }
    if (completion?.kind === "call-map-sequence") return mappingNext({...completion, keys: value, position: 0}, site);
    if (completion?.kind === "call-map-hash") {
      checkMapping(completion);
      return dictionaryTask(completion.receiver.keywordMap, completion.key, site,
        continuation("call-map-probe", {...completion, hash: value}), 0, "contains", null, value);
    }
    if (completion?.kind === "call-map-probe") {
      checkMapping(completion);
      if (value) return duplicateKeyword(completion.receiver, completion.key, site, completion.after);
      if (completion.receiver.keywordMap.entries.length >= 128) hard("BUDGET", "ExecutionLimitError", "Keyword call argument budget exceeded.");
      if (completion.mode === "keyword" || completion.version !== null) {
        const item = completion.mode === "keyword" ? completion.item : completion.mapping.entries[completion.position].value;
        return dictionaryTask(completion.receiver.keywordMap, completion.key, site,
          continuation("call-map-stored", completion), 0, "set", item, completion.hash);
      }
      return itemTask(completion.mapping, completion.key, site, continuation("call-map-value", completion));
    }
    if (completion?.kind === "call-map-value") {
      if (copiesMappingEntries(completion.mode) && !values.dictionaryNeedsProtocol(completion.receiver, completion.key)) {
        state.temporaries.push(value); values.set(completion.receiver, completion.key, value);
        return mappingNext({...completion, position: completion.position + 1}, site);
      }
      return unaryTask("hash", completion.key, site, continuation("call-map-insert", {...completion, item: value}));
    }
    if (completion?.kind === "call-map-insert") return dictionaryTask(mappingStorage(completion), completion.key, site,
      continuation("call-map-stored", completion), 0, "set", completion.item, value);
    if (completion?.kind === "call-map-stored") return completion.mode === "keyword" ? valueTask(completion.receiver, site, completion.after) :
      mappingNext({...completion, position: completion.position + 1}, site);
    if (completion?.kind === "call-star-iter") {
      const next = continuation("call-star-hinted", {receiver: completion.receiver, iterator: value, after: completion.after});
      return completion.hinted ? iterableHint(completion.source, site, next, 0) : valueTask(null, site, next);
    }
    if (completion?.kind === "call-star-hinted") return unaryTask("next", completion.iterator, site,
      continuation("call-star-next", completion));
    if (completion?.kind === "call-star-next") {
      appendArgument(completion.receiver, value);
      return unaryTask("next", completion.iterator, site, continuation("call-star-next", completion));
    }
    if (completion?.kind === "object-dir-dictionary") return objectDirectoryDictionary(completion, value, site);
    if (completion?.kind === "object-dir-class")
      return classes.isType(value) && !(value instanceof ClassValue && (value.metaclass !== null || classes.lookupMayCallback(value))) ?
        classDirectoryNext({...completion, owner: null, pending: [value], names: [], position: 0}, site) : graphDirectory(completion, value, site);
    if (completion?.kind === "graph-dir-dict") return valueTask(value, site, continuation("graph-dir-ready", completion));
    if (completion?.kind === "graph-dir-ready") {
      const source = value instanceof ClassNamespaceValue ? classes.namespaceDictionary(value.owner) : value;
      state.temporaries.push(source);
      if (values.isDict(source)) {
        const keys = values.list(source.entries.map(entry => entry.key)); state.temporaries.push(keys);
        return graphDirectoryCopy({...completion, source, keys, position: 0}, site);
      }
      if (source === null || values.typeName(source) !== null && !(source instanceof FrameLocalsValue)) python("AttributeError", "advertised class dictionary has no keys method");
      return attributeTask(source, "keys", site, continuation("graph-dir-keys", {...completion, source}), completion.depth);
    }
    if (completion?.kind === "graph-dir-keys") return callTask(value, [], [], [], site, continuation("graph-dir-call", completion), completion.depth);
    if (completion?.kind === "graph-dir-call") return consumeTask("list", value, site, continuation("graph-dir-copy", completion), completion.depth);
    if (completion?.kind === "graph-dir-copy") return graphDirectoryCopy({...completion, keys: value, position: 0}, site);
    if (completion?.kind === "graph-dir-value")
      return dictionaryTask(completion.result, completion.key, site, continuation("graph-dir-store", completion), completion.depth, "set", value);
    if (completion?.kind === "graph-dir-store") return graphDirectoryCopy({...completion, position: completion.position + 1}, site);
    if (completion?.kind === "graph-dir-bases") {
      if (values.isDict(value) || value instanceof ClassNamespaceValue || value instanceof FrameLocalsValue) python("TypeError", "advertised bases must be a sequence");
      return unaryTask("len", value, site, continuation("graph-dir-length", {...completion, source: value}), completion.depth);
    }
    if (completion?.kind === "graph-dir-length") {
      const length = lengthResult(value);
      if (length > 1024n) hard("BUDGET", "ExecutionLimitError", "Advertised directory base sequence budget exceeded");
      return graphDirectoryNext({...completion, bases: [...completion.bases, completion.source], positions: [...completion.positions, [0, Number(length)]]}, site);
    }
    if (completion?.kind === "graph-dir-child") return graphDirectoryVisit(completion, value, site);
    if (completion?.kind === "class-dir-merge") return classDirectoryNext(completion, site);
    if (completion?.kind === "method-dir-dictionary") return methodDirectory(completion, value, site);
    if (completion?.kind === "native-dir-merge") return nativeDirectoryNext(completion, site);
    if (completion?.kind === "dir-result") {
      const after = continuation("dir-sort", {receiver: value, depth: completion.depth, after: completion.after});
      return userProtocol(value) ? unaryTask("iter", value, site,
        continuation("dir-iter", {receiver: value, depth: completion.depth, after}), completion.depth) :
        consumeTask("list", value, site, after, completion.depth);
    }
    if (completion?.kind === "dir-iter") {
      state.temporaries.push(value);
      const record = {...completion, iterator: value};
      return classes.hasSlot(classes.checkingType(completion.receiver), "__len__") ? unaryTask("len", completion.receiver, site,
        continuation("dir-length", record), completion.depth) : directoryHint(record, site);
    }
    if (completion?.kind === "dir-length") {
      directoryCount(value); return directoryNext(completion, site);
    }
    if (completion?.kind === "dir-hint-bound")
      return callTask(value, [], [], [], site, continuation("dir-hint-call", completion), completion.depth);
    if (completion?.kind === "dir-hint-call")
      return valueTask(value, site, continuation("dir-hint-value", completion));
    if (completion?.kind === "dir-hint-value") {
      // __len__ rejects every negative value before its size conversion;
      // __length_hint__ performs the signed-size conversion first.
      if (typeof value === "bigint" && value < -9223372036854775808n)
        python("OverflowError", "directory length hint is below the signed-64-bit minimum");
      if (!(value instanceof NotImplementedValue)) directoryCount(value);
      return directoryNext(completion, site);
    }
    if (completion?.kind === "dir-sort") {
      if (completion.receiver instanceof FunctionValue && value.items.every(item => values.isString(item)))
        return valueTask(sortedDirectory(value), site, completion.after);
      return directorySort({receiver: value, index: 1, lower: 0, upper: 1, depth: completion.depth, after: completion.after}, site);
    }
    if (completion?.kind === "dir-compare")
      return unaryTask("truth", value, site, continuation("dir-truth", completion), completion.depth);
    if (completion?.kind === "dir-truth") {
      const middle = Math.floor((completion.lower + completion.upper) / 2);
      return directorySort({...completion, ...(value ? {upper: middle} : {lower: middle + 1})}, site);
    }
    if (completion?.kind === "hint-length") return hintCount(value, site, completion.after);
    if (completion?.kind === "hint-indexed")
      return hintCount(value > completion.receiver.index ? values.int(value - completion.receiver.index) : 0n, site, completion.after);
    if (completion?.kind === "hint-bound")
      return callTask(value, [], [], [], site, continuation("hint-call", completion), completion.depth);
    if (completion?.kind === "hint-call") return valueTask(value, site, continuation("hint-value", completion));
    if (completion?.kind === "hint-value") {
      if (value instanceof NotImplementedValue) return valueTask(null, site, completion.after);
      const count = classes.payload(value);
      if (typeof count !== "bigint" && typeof count !== "boolean")
        python("TypeError", "__length_hint__ must be an integer, not " + classes.checkingType(value).name);
      const size = typeof count === "boolean" ? BigInt(count) : count;
      if (size < -9223372036854775808n || size > 9223372036854775807n)
        python("OverflowError", "Python int too large to convert to C ssize_t");
      if (size < 0n) python("ValueError", "__length_hint__() should return >= 0");
      return hintCount(size, site, completion.after);
    }
    if (completion?.kind === "consume-iter") return completion.hinted ?
      iterableHint(completion.receiver, site, continuation("consume-hinted", {...completion, receiver: value}), completion.depth) :
      consumeNext(completion.name, value, completion.result, site, completion.after, completion.depth);
    if (completion?.kind === "consume-hinted") {
      // A positive or default hint can allocate during a sort even if the iterator yields nothing.
      if (completion.name === "list" && value !== true) values.markListGrowth(completion.result);
      return consumeNext(completion.name, completion.receiver, completion.result, site, completion.after, completion.depth);
    }
    if (completion?.kind === "set-union-result") return valueTask(completion.receiver, site, completion.after);
    if (completion?.kind === "set-update-source") return setUpdateSources(value, completion.parts, completion.position, site, completion.after, completion.depth);
    if (completion?.kind === "set-key-hash")
      return dictionaryTask(completion.receiver, completion.key, site, completion.after, completion.depth, completion.operation, null, value);
    if (completion?.kind === "set-match-iter") {
      state.temporaries.push(value);
      return setMatchNext({...completion, iterator: value, matches: values.dict([])}, site);
    }
    if (completion?.kind === "set-match-next") return unaryTask("hash", value, site,
      continuation("set-match-hash", {...completion, key: value}), completion.depth);
    if (completion?.kind === "set-match-hash")
      return dictionaryTask(completion.receiver, completion.key, site,
        continuation("set-match-probed", {...completion, hash: value}), completion.depth, "contains", null, value);
    if (completion?.kind === "set-match-probed")
      return value !== completion.exclude ? dictionaryTask(completion.matches, completion.key, site,
        continuation("set-match-stored", {...completion, key: null, hash: null}), completion.depth, "set", null, completion.hash) :
        setMatchNext(completion, site);
    if (completion?.kind === "set-match-stored")
      return !completion.exclude && completion.matches.entries.length === completion.receiver.entries.length ?
        setMatchFinish(completion, site) : setMatchNext(completion, site);
    if (completion?.kind === "set-intersection-source")
      return intersectSetSources(value, completion.parts, completion.position, site, completion.after, completion.depth);
    if (completion?.kind === "set-difference-source")
      return subtractSetSources(value, completion.parts, completion.position, site, completion.after,
        completion.depth, completion.returnResult);
    if (completion?.kind === "set-difference-filtered")
      return updateViewSet(completion.receiver, value, "discard", false, site, completion.after, completion.depth);
    if (completion?.kind === "set-symmetric-operand") {
      const {receiver, update, after, depth} = completion;
      if (update) return updateViewSet(receiver, value, "toggle", false, site,
        continuation("discard-set-result", {after}), depth);
      const result = receiver.frozen ? values.newSet(true, value.storage) : value;
      return updateViewSet(result, receiver, "toggle", false, site, after, depth);
    }
    if (completion?.kind === "discard-set-result") return valueTask(null, site, completion.after);
    if (completion?.kind === "set-intersection-commit")
      return valueTask(values.replaceSetContents(completion.receiver, value), site, completion.after);
    if (completion?.kind === "set-scan-iter") return setScanNext({...completion, iterator: value}, site);
    if (completion?.kind === "set-scan-next")
      return unaryTask("hash", value, site, continuation("set-key-hash", {
        receiver: completion.receiver, key: value, operation: "contains", depth: completion.depth,
        after: continuation("set-scan-probed", completion),
      }), completion.depth);
    if (completion?.kind === "set-scan-probed")
      return value !== completion.expected ? valueTask(false, site, completion.after) : setScanNext(completion, site);
    if (["set-invalid-key", "set-key-error-message"].includes(completion?.kind)) {
      const message = completion.kind === "set-key-error-message" ? values.text(value) : value.message;
      python("TypeError", "cannot use '" + classes.typeOf(completion.receiver).name + "' as a set element (" + message + ")");
    }
    if (completion?.kind === "consume-next") {
      const {name, receiver, result, after, depth} = completion;
      state.temporaries.push(value);
      if (["list", "tuple", "syntax-details"].includes(name)) {
        values.append(result, value); return consumeNext(name, receiver, result, site, after, depth);
      }
      if (values.isSet(result)) {
        const stored = continuation("consume-stored", completion);
        const symmetric = after?.kind === "set-symmetric-operand";
        return symmetric || after?.kind === "set-update-source" ?
          unaryTask("hash", value, site, continuation("set-key-hash", {
            receiver: result.storage, key: value, formatError: symmetric, depth, after: stored,
          }), depth) :
          dictionaryTask(result.storage, value, site, stored, depth, "set", null);
      }
      if (values.isBinary(result)) return unaryTask("index", value, site, continuation("consume-byte", completion), depth);
      return unaryTask("truth", value, site, continuation("consume-truth", {name, receiver, result, after, depth}), depth);
    }
    if (completion?.kind === "consume-stored") return consumeNext(completion.name, completion.receiver,
      completion.result, site, completion.after, completion.depth);
    if (completion?.kind === "consume-byte") {
      values.appendByte(completion.result, value);
      return consumeNext(completion.name, completion.receiver, completion.result, site, completion.after, completion.depth);
    }
    if (completion?.kind === "binary-replace-count") {
      const {receiver, sources, borrows, after} = completion;
      try { return finishBinaryReplace(receiver, sources, value, site, after); }
      finally { for (const borrow of borrows) values.releaseView(borrow); }
    }
    if (completion?.kind === "binary-search-byte") {
      if (value < 0n || value > 255n) python("ValueError", "byte must be in range(0, 256)");
      const {receiver, name, start, stop, after} = completion;
      return valueTask(values.sequenceSearch(classes.payload(receiver).items, [Number(value)], start, stop, name, "subsection not found"), site, after);
    }
    if (completion?.kind === "expand-tabs" || completion?.kind === "binary-split-lines") {
      const {receiver, kind, after} = completion;
      const payload = classes.payload(receiver), exactBytes = classes.typeOf(receiver) === classes.builtin("bytes");
      if (kind === "expand-tabs") {
        const tabsize = cIntValue(value);
        const result = values.isString(payload) ? values.textExpandTabs(payload, tabsize, payload === receiver) :
          values.binaryExpandTabs(payload, tabsize, exactBytes);
        return valueTask(result, site, after);
      }
      const ranges = values.binaryLineRanges(payload.items, value);
      return valueTask(binaryParts(payload, ranges, exactBytes), site, after);
    }
    if (completion?.kind === "padding-width") {
      const {receiver, name, fill, after} = completion;
      const width = textCount(value), payload = classes.payload(receiver);
      const text = values.isString(payload);
      let point = name === "zfill" ? 48 : 32;
      if (fill !== undefined) {
        const item = classes.payload(fill);
        if (text) {
          if (!values.isString(item))
            python("TypeError", "The fill character must be a unicode character, not " + classes.typeOf(fill).name);
          if (item.points.length !== 1) python("TypeError", "The fill character must be exactly one character long");
          point = item.points[0];
        } else {
          const expected = name + "() argument 2 must be a byte string of length 1";
          if (!values.isBinary(item))
            python("TypeError", expected + ", not " + (fill === null ? "None" : classes.typeOf(fill).name));
          if (item.items.length !== 1)
            python("TypeError", name + "(): argument 2 must be a byte string of length 1, not a " +
              values.typeName(item) + " object of length " + item.items.length);
          point = item.items[0];
        }
      }
      const exact = payload === receiver && (text || !payload.mutable);
      const result = text ? values.textPad(payload, name, width, point, exact) : values.binaryPad(payload, name, width, point, exact);
      return valueTask(result, site, after);
    }
    if (completion?.kind === "binary-split-count")
      return binarySplit(completion.receiver, completion.separator, value, completion.reverse, site, completion.after);
    if (completion?.kind === "binary-hex-group")
      return binaryHexStart(completion.receiver, completion.separator, cIntValue(value), site, completion.after, completion.depth);
    if (completion?.kind === "binary-hex-separator") {
      const {receiver, separator, group, borrow, after} = completion;
      try {
        if (value !== 1n) python("ValueError", "sep must be length 1.");
        const payload = classes.payload(separator);
        let point;
        if (values.isString(payload)) point = payload.points[0] ?? 0;
        else if (values.isBinary(payload) && !payload.mutable) point = payload.items[0] ?? 0;
        else python("TypeError", "sep must be str or bytes.");
        if (point > 127) python("ValueError", "sep must be ASCII.");
        const output = values.binaryHex(borrow ?? receiver, point, group);
        state.temporaries.push(output);
        return valueTask(output, site, after);
      } finally { if (borrow) values.releaseView(borrow); }
    }
    if (completion?.kind === "bytearray-index") {
      const receiver = classes.payload(completion.receiver);
      let result;
      if (completion.name === "resize") result = values.resizeBytes(receiver, value);
      else if (completion.name === "append") result = values.appendByte(receiver, value, true);
      else if (completion.name === "insert") result = values.insertByte(receiver, completion.index, value);
      else if (completion.name === "remove") result = values.removeByte(receiver, value);
      else result = values.popByte(receiver, value);
      return valueTask(result, site, completion.after);
    }
    if (completion?.kind === "bytearray-insert-index") {
      values.checkBytearrayIndex(value);
      return cIndexTask(completion.item, site, continuation("bytearray-index",
        {receiver: completion.receiver, name: "insert", index: value, after: completion.after}), completion.depth);
    }
    if (completion?.kind === "bytearray-repeat-count") {
      values.repeatBytesInPlace(classes.payload(completion.receiver), value, completion.keyType);
      return valueTask(completion.receiver, site, completion.after);
    }
    if (completion?.kind === "bytearray-delete-index")
      return valueTask(values.deleteByte(completion.receiver, value, completion.keyType), site, completion.after);
    if (completion?.kind === "bytearray-slice-source")
      return sliceTask(completion.receiver, completion.parts, site, completion.after, completion.depth, "set", value);
    if (completion?.kind === "bytearray-extend")
      return valueTask(values.extendBytes(classes.payload(completion.receiver), value.items), site, completion.after);
    if (completion?.kind === "binary-count") return valueTask(values.binaryCount(value, completion.mutable), site, completion.after);
    if (completion?.kind === "binary-result") {
      if (!values.isBinary(value) || value.mutable) python("TypeError", "__bytes__ returned a non-bytes value");
      return valueTask(value, site, completion.after);
    }
    if (completion?.kind === "binary-member") return valueTask(values.contains(value, completion.receiver), site, completion.after);
    if (completion?.kind === "byte-assignment") return valueTask(values.set(completion.receiver, completion.key, value), site, completion.after);
    if (completion?.kind === "consume-truth") {
      const {name, receiver, result, after, depth} = completion;
      if (value === (name === "any")) return valueTask(value, site, after);
      return consumeNext(name, receiver, result, site, after, depth);
    }
    if (completion?.kind === "float-format-result")
      return valueTask(values.formatFloat(value, completion.spec, "float"), site, completion.after);
    if (completion?.kind === "math-bound-slot")
      return mathSlotCall(value, site, completion.after, completion.depth);
    if (completion?.kind === "random-index") return valueTask(value, site, completion.after);
    if (completion?.kind === "math-real-result") {
      const {name, slot, receiverType, after} = completion;
      const payload = classes.payload(value);
      const resultType = classes.typeOf(value).name;
      if (slot === "__float__" && !values.isFloat(payload))
        python("TypeError", receiverType + ".__float__ returned non-float (type " + resultType + ")");
      if (slot === "__index__" && typeof payload !== "bigint" && typeof payload !== "boolean")
        python("TypeError", "__index__ returned non-int (type " + resultType + ")");
      return mathRealResult(name, values.number(payload), site, after);
    }
    if (["numeric-result","numeric-index"].includes(completion?.kind)) {
      const {name,args,position,slot,after,depth} = completion;
      if (completion.kind === "numeric-result") {
        if (["__abs__","__round__"].includes(slot)) return valueTask(value,site,after);
        if (["__int__","__index__"].includes(slot)) {
          if (typeof value !== "bigint" && typeof value !== "boolean") python("TypeError",slot + " returned a non-integer value");
          if (typeof value === "boolean") value = values.int(BigInt(value));
        } else if (slot === "__float__" && after?.kind === "float-format-result") {
          const payload = classes.payload(value);
          if (!values.isPrimitive(payload, "float"))
            python("TypeError", classes.typeOf(args[position]).name + ".__float__ returned non-float (type " + classes.typeOf(value).name + ")");
          value = payload;
        } else if (slot === "__float__" && !values.isPrimitive(value,"float") || slot === "__complex__" && !values.isComplex(value))
          python("TypeError",slot + " returned an invalid numeric value");
      }
      const converted = args.map((argument,index)=>index === position ? value : argument);
      return numericTask(name,converted,site,after,depth,["complex", "range"].includes(name) ? position+1 : 0);
    }
    if (completion?.kind === "hash-result") return valueTask(values.hashResult(classes.payload(value)), site, completion.after);
    if (completion?.kind === "native-mutation-hash")
      return nativeMutationNext({...completion, hash: value, types: classes.mro(completion.types[0])}, site);
    if (completion?.kind === "native-mutation-lookup") {
      const [found, descriptor] = values.comparisonSequence(value);
      return found ? nativeMutationResult(completion, site, true, descriptor) :
        nativeMutationNext({...completion, position: completion.position + 1}, site);
    }
    if (completion?.kind === "sequence-hash") return hashNext(completion.receiver, completion.position + 1,
      values.combineHash(completion.hash, value), site, completion.after, completion.depth);
    if (completion?.kind === "dict-hash") return dictionaryTask(completion.receiver, completion.key, site, completion.after,
      completion.depth, completion.operation, completion.item, value);
    if (completion?.kind === "dict-key") return unaryTask("truth", value, site, continuation("dict-truth", completion), completion.depth);
    if (completion?.kind === "dict-truth") {
      if (completion.operation === "native-probe" && !value)
        hard("UNSUPPORTED", "UnsupportedOperationError", "Rejected native attribute key comparisons require the #124 sparse-probe contract.");
      const {receiver, key, after, depth, operation, item, hash} = completion;
      const position = dictionaryCandidatePosition(completion);
      if (position < 0) return dictionaryTask(receiver, key, site, after, depth, operation, item, hash);
      return value ? finishDictionary(completion, site, position) :
        dictionaryTask(receiver, key, site, after, depth, operation, item, hash, position + 1);
    }
    if (completion?.kind === "dict-build") return dictionaryBuildTask(completion.receiver, completion.parts, site,
      completion.after, completion.depth, completion.position + 2);
    if (completion?.kind === "dict-pair") {
      checkDictionaryComparison(completion);
      const [found, other] = values.comparisonSequence(value);
      if (!found) return valueTask(completion.operation === "not-equal", site, completion.after);
      if (completion.value === other) return dictionaryNext(completion, site, completion.position + 1);
      if (completion.depth >= maxDepth) python("RecursionError", "maximum dictionary comparison depth exceeded");
      return compareTask("equal", completion.value, other, site, continuation("dict-value", completion), completion.depth + 1);
    }
    if (completion?.kind === "dict-value") return unaryTask("truth", value, site, continuation("dict-value-truth", completion), completion.depth);
    if (completion?.kind === "dict-value-truth") {
      checkDictionaryComparison(completion);
      return value ? dictionaryNext(completion, site, completion.position + 1) :
        valueTask(completion.operation === "not-equal", site, completion.after);
    }
    if (["compare-result", "ne-result"].includes(completion?.kind)) {
      const {operation, left, right, position, depth, after} = completion;
      if (value instanceof NotImplementedValue) return compareTask(operation, left, right, site, after, depth, position + 1);
      return completion.kind === "ne-result" ? unaryTask("not", value, site, after, depth) : valueTask(value, site, after);
    }
    if (completion?.kind === "sequence-item") return unaryTask("truth", value, site,
      continuation("sequence-truth", completion), completion.depth);
    if (completion?.kind === "sequence-truth") return value ? sequenceNext(completion, site, completion.position + 1) :
      sequenceDifferent(completion, site);
    if (completion?.kind === "search-equal") return unaryTask("truth", value, site, continuation("search-truth", completion), completion.depth);
    if (completion?.kind === "search-truth") return value ? valueTask(true, site, completion.after) :
      searchNext(completion.receiver, completion.key, site, completion.after, completion.depth);
    if (completion?.kind === "sentinel-equal") return unaryTask("truth", value, site, continuation("sentinel-truth", completion), completion.depth);
    if (completion?.kind === "sentinel-truth") {
      if (!value) return valueTask(completion.value, site, completion.after);
      exhaust(completion.receiver); return unaryTask("iterator-stop", completion.receiver, site, completion.after);
    }
    if (completion?.kind === "contains-result") return unaryTask("truth", value, site, completion.after, completion.depth);
    if (completion?.kind === "search-iter") return searchNext(value, completion.key, site, completion.after, completion.depth);
    if (completion?.kind === "search-next") {
      state.temporaries.push(value);
      if (value === completion.key) return valueTask(true, site, completion.after);
      return compareTask("equal", value, completion.key, site, continuation("search-equal", completion), completion.depth);
    }
    if (completion?.kind === "view-set-ready")
      return updateViewSet(value, completion.source, completion.operation, false, site, completion.after, completion.depth);
    if (completion?.kind === "view-set-cached") return viewSetCachedNext(completion, site);
    if (completion?.kind === "view-xor-ready")
      return updateViewSet(completion.result, value, "toggle", false, site, completion.after, completion.depth);
    if (completion?.kind === "view-set-toggle") {
      if (value.items[0]) return viewSetCachedNext(completion, site);
      return dictionaryTask(completion.result.storage, completion.key, site,
        continuation("view-set-cached", {...completion, key: null, hash: null}), completion.depth, "set", null, completion.hash);
    }
    if (completion?.kind === "view-items-xor-probe") {
      if (!value.items[0]) return viewItemsXorMatch(completion, false, site);
      if (value.items[1] === completion.item) return viewItemsXorMatch(completion, true, site);
      return compareTask("equal", value.items[1], completion.item, site, continuation("view-items-xor-equal", completion), completion.depth);
    }
    if (completion?.kind === "view-items-xor-equal")
      return unaryTask("truth", value, site, continuation("view-items-xor-truth", completion), completion.depth);
    if (completion?.kind === "view-items-xor-truth") return viewItemsXorMatch(completion, value, site);
    if (completion?.kind === "view-items-xor-stored") return viewItemsXorNext(completion, site);
    if (completion?.kind === "view-set-iter") return viewSetNext({...completion, iterator: value}, site);
    if (completion?.kind === "view-set-next") {
      const after = continuation("view-set-stored", completion);
      if (completion.operation === "discard" && completion.after?.kind === "set-difference-source")
        return unaryTask("hash", value, site, continuation("set-key-hash", {
          receiver: completion.result.storage, key: value, operation: "discard", formatError: true, after, depth: completion.depth,
        }), completion.depth);
      return dictionaryTask(completion.result.storage, value, site, after, completion.depth, completion.operation);
    }
    if (completion?.kind === "view-set-stored") return viewSetNext(completion, site);
    if (completion?.kind === "view-intersection-iter") return viewIntersectionNext({...completion, iterator: value}, site);
    if (completion?.kind === "view-intersection-next") {
      const record = {...completion, item: value};
      return completion.setIntersection ? unaryTask("hash", value, site, continuation("view-intersection-hash", record), completion.depth) :
        containsTask(completion.receiver, value, site, continuation("view-intersection-member", record), completion.depth);
    }
    if (completion?.kind === "view-intersection-hash")
      return dictionaryTask(completion.receiver.storage, completion.item, site,
        continuation("view-intersection-member", {...completion, hash: value}), completion.depth, "contains", null, value);
    if (completion?.kind === "view-intersection-member")
      return value ? dictionaryTask(completion.result.storage, completion.item, site,
        continuation("view-intersection-store", {...completion, item: null, hash: null}), completion.depth, "set", null, completion.hash) :
        viewIntersectionNext(completion, site);
    if (completion?.kind === "view-intersection-store")
      return completion.setIntersection && completion.result.storage.entries.length === completion.receiver.storage.entries.length ?
        valueTask(completion.result, site, completion.after) : viewIntersectionNext(completion, site);
    if (completion?.kind === "view-compare-size")
      return compareViewSizes(completion, Number(value), site);
    if (completion?.kind === "view-scan-iter") return viewScanNext({...completion, iterator: value}, site);
    if (completion?.kind === "view-scan-next")
      return containsTask(completion.receiver, value, site, continuation("view-scan-member", completion), completion.depth);
    if (completion?.kind === "view-scan-member")
      return value === completion.expectedMember ? viewScanNext(completion, site) :
        valueTask(!completion.exhausted, site, completion.after);
    if (completion?.kind === "iter-result") {
      if (!(values.isIterator(value) || userProtocol(value) && classes.hasSlot(classes.checkingType(value), "__next__"))) {
        python("TypeError", setSourceAcquisition(completion.after) ? "iter() returned non-iterator of type '" + classes.typeOf(value).name + "'" :
          "__iter__ returned a non-iterator");
      }
      return valueTask(value, site, completion.after);
    }
    if (completion?.kind === "reverse-bound") {
      if (value === null) python("TypeError", "'" + classes.checkingType(completion.receiver).name + "' object is not reversible");
      return callTask(value, [], [], [], site, completion.after, completion.depth);
    }
    if (completion?.kind === "reverse-length") {
      const iterator = allocate(ProtocolIteratorValue, "reverse", completion.receiver, null, values.int(value - 1n), "reversed");
      return valueTask(iterator, site, completion.after);
    }
    if (completion?.kind === "reverse-hint")
      return valueTask(value < completion.index + 1n ? 0n : values.int(completion.index + 1n), site, completion.after);
    if (completion?.kind === "reverse-item") {
      const iterator = completion.receiver, before = iterator.index, index = values.int(completion.index - 1n);
      state.temporaries.push(value, index);
      mutate(iterator, () => { iterator.index = index; return () => { iterator.index = before; }; });
      return valueTask(value, site, completion.after);
    }
    if (completion?.kind === "indexed-result") {
      const iterator = completion.receiver, before = iterator.index, index = values.int(before + 1n);
      state.temporaries.push(value);
      mutate(iterator, () => { iterator.index = index; return () => { iterator.index = before; }; });
      return valueTask(value, site, completion.after);
    }
    if (completion?.kind === "callable-result") {
      const iterator = completion.receiver;
      if (iterator.exhausted || value === iterator.sentinel) {
        exhaust(iterator); return unaryTask("iterator-stop", iterator, site, completion.after);
      }
      return compareTask("equal", iterator.sentinel, value, site,
        continuation("sentinel-equal", {receiver: iterator, value, after: completion.after, depth: 0}));
    }
    if (completion?.kind === "next-default") return valueTask(value, site, completion.after);
    if (completion?.kind === "aiter-result") {
      requireAsyncIterator(value, completion.forLoop);
      return valueTask(value, site, completion.after);
    }
    if (completion?.kind === "async-for-await") { awaitForItem(value, site); return null; }
    if (["for-iter", "for-next", "for-exhausted", "async-for-iter", "async-for-item"].includes(completion?.kind)) {
      const frame = state.frames.at(-1), task = frame.tasks.at(-1);
      if (completion.kind === "for-iter") {
        task.iterator = value; task.phase = "body";
        return unaryTask("next", value, task.site, continuation("for-next"));
      }
      if (completion.kind === "async-for-iter") {
        requireAsyncIterator(value, true);
        task.iterator = value; task.phase = "async-next";
        return unaryTask("async-next", value, task.site, continuation("async-for-await"));
      }
      if (completion.kind === "for-exhausted") { frame.tasks.pop(); block(frame, task.otherwise); }
      else {
        if (completion.kind === "async-for-item") task.phase = "body";
        const writing = store(frame, task.target, value, true, continuation("store-body", {body: task.body}));
        if (writing) return writing;
        block(frame, task.body);
      }
      return null;
    }
    if (completion?.kind === "coroutine-origin-depth") {
      const depth = cIntValue(value);
      if (depth < 0) python("ValueError", "depth must be >= 0");
      moduleContext.coroutineOriginDepth = depth;
      return valueTask(null, site, completion.after);
    }
    if (completion?.kind === "traceback-constructor") {
      const {next, frame, lasti, line, depth, after} = completion, field = cIntValue(value);
      if (lasti === null)
        return cIndexTask(line, site, continuation("traceback-constructor", {...completion, lasti: field}), depth);
      if (next !== null && !(next instanceof TracebackValue))
        python("TypeError", "expected traceback object or None, got '" + classes.typeOf(next).name + "'");
      const fn = frame.pool.code.functions[frame.index];
      const filename = fn.blocks[fn.body]?.source?.filename ?? "<source>";
      const lineNumber = field === -1 && lasti < 0 ? fn.firstLine ?? 1 : field;
      const location = lineNumber < 1 ? null : {filename, span: [lineNumber, 1, lineNumber, 1],
        ...(frame.pool.source ? {dynamic_source: true} : {})};
      const traceSite = {function: fn.name, location, frame, lasti, line: lineNumber};
      return valueTask(allocate(TracebackValue, traceSite, next), site, after);
    }
    if (completion?.kind === "index-key") return itemTask(completion.receiver, value, site, completion.after, completion.depth, completion.operation, completion.item);
    if (completion?.kind === "slice-index") {
      const parts = [...completion.parts]; parts[[2, 0, 1][completion.position]] = value;
      return sliceNext(completion.receiver, parts, completion.position, site, completion.after, completion.depth, completion.operation, completion.item, completion.originalParts);
    }
    if (completion?.kind?.startsWith("import-")) return importer.resume(completion, value, site);
    if (completion?.kind === "exec-return" || completion?.kind === "print-complete") return valueTask(null, site, completion.after);
    if (["eval-locals", "eval-builtins-probe", "eval-builtins-default", "eval-builtins-stored"].includes(completion?.kind)) return evaluator.resume(completion, value, site);
    if (completion?.kind === "single-display") { write(values.text(value) + "\n"); return valueTask(null, site, completion.after); }
    if (completion?.kind === "compile-argument") return compiler.converted(completion, value, site);
    if (completion?.kind === "print-argument") return printNext(completion.args, completion.index + 1,
      site, completion.after, completion.depth, values.text(value), completion.sep, completion.end);
    if (completion?.kind === "print-options") return printWithOptions(completion, value, site);
    if (completion?.kind === "print-file-writer")
      return unaryTask("str", completion.parts[completion.position], site,
        continuation("print-file-value", {...completion, writer: value}), completion.depth);
    if (completion?.kind === "print-file-value")
      return callTask(completion.writer, [value], [], [], site,
        continuation("print-file-written", {...completion, writer: null}), completion.depth);
    if (completion?.kind === "print-file-written")
      return printFileNext({...completion, position: completion.position + 1}, site);
    if (completion?.kind === "print-file-flush")
      return callTask(value, [], [], [], site, continuation("print-complete", {after: completion.after}), completion.depth);
    if (completion?.kind === "exception-repr")
      return finishExceptionRepr(completion.name, value, completion.single, site, completion.after);
    if (completion?.kind === "template-repr") {
      const {receiver, first, depth, after} = completion;
      if (values.isTemplate(receiver) && first === null)
        return unaryTask("repr", receiver.interpolations, site,
          continuation("template-repr", {...completion, first: value}), depth);
      const text = first === null ? "Interpolation" + values.text(value) :
        "Template(strings=" + values.text(first) + ", interpolations=" + values.text(value) + ")";
      return valueTask(values.string(Array.from(text, char => char.codePointAt(0))), site, after);
    }
    if (completion?.kind === "container-repr") {
      const rendered = classes.payload(value);
      state.temporaries.push(rendered, completion.parts, completion.item, completion.keyText);
      if (completion.phase === "key") return unaryTask("repr", completion.item, site,
        continuation("container-repr", {...completion, phase: "value", keyText: rendered}), completion.depth);
      let part = rendered;
      if (completion.phase === "value") {
        if (completion.keyText.points.length + rendered.points.length + 2 > VALUE_LIMITS.text)
          hard("BUDGET", "ExecutionLimitError", "Container representation length budget exceeded.");
        part = values.string([...completion.keyText.points, 58, 32, ...rendered.points]); state.temporaries.push(part);
      }
      const size = completion.size + part.points.length + (completion.parts.items.length ? 2 : 0);
      if (size > VALUE_LIMITS.text) hard("BUDGET", "ExecutionLimitError", "Container representation length budget exceeded.");
      values.append(completion.parts, part);
      return representationNext({...completion, item: null, keyText: null, size}, site);
    }
    if (completion?.kind.startsWith("sort-")) return sorting.resume(completion, value, site);
    if (completion?.kind.startsWith("lazy-")) return lazy.resume(completion, value, site);
    if (completion?.kind === "selection-iter") return selectionNext({...completion, receiver: value}, site);
    if (completion?.kind === "selection-next") {
      const record = {...completion, candidate: value};
      return record.key === null ? selectionKey(record, value, site) :
        callTask(record.key, [value], [], [], site, continuation("selection-key", record), record.depth);
    }
    if (completion?.kind === "selection-key") return selectionKey(completion, value, site);
    if (completion?.kind === "selection-compared") return unaryTask("truth", value, site,
      continuation("selection-truth", completion), completion.depth);
    if (completion?.kind === "selection-truth") return selectionNext({...completion,
      best: value ? completion.candidate : completion.best, bestKey: value ? completion.candidateKey : completion.bestKey,
      candidate: null, candidateKey: null}, site);
    if (completion?.kind === "sum-iter") {
      const start = classes.payload(completion.result);
      if (values.isString(start)) python("TypeError", "sum() can't sum strings [use ''.join(seq) instead]");
      if (values.isBinary(start)) python("TypeError", start.mutable ? "sum() can't sum bytearray [use b''.join(seq) instead]" : "sum() can't sum bytes [use b''.join(seq) instead]");
      return sumNext(sumInitialize({...completion, receiver: value}, completion.result), site);
    }
    if (completion?.kind === "sum-next") return sumItem(completion, value, site);
    if (completion?.kind === "sum-added") return sumNext(sumInitialize(completion, value, completion.phase), site);
    if (completion?.kind === "optional-truth") return unaryTask(completion.operation, value, site,
      completion.after, completion.depth);
    if (completion?.kind === "invoke") return callTask(value, completion.args, completion.keywords,
      completion.keywordValues, site, completion.after, completion.depth);
    if (completion?.kind === "notify") return notifyNext(completion.type, completion.entries, completion.index, site, completion.after, completion.keywords, completion.keywordValues);
    if (completion?.kind === "condition") {
      const frame = state.frames.at(-1), task = frame.tasks.at(-1);
      if (completion.control === "if") block(frame, value ? completion.body : completion.otherwise);
      else if (completion.control === "jump") { if (!value) task.pc = completion.target; }
      else if (completion.control === "while") {
        if (!value) { frame.tasks.pop(); block(frame, task.otherwise); }
        else { task.phase = "body"; block(frame, task.body); }
      }
      return null;
    }
    state.frames.at(-1).tasks.at(-1).stack.push(completion?.kind === "discard" ? null : value);
    return null;
  };
  const hashNext = (receiver, position, hash, site, after, depth) => {
    const parts = values.hashParts(receiver);
    if (position === parts.length) return valueTask(values.hashResult(BigInt.asIntN(64, hash ^ BigInt(parts.length))), site, after);
    charge(1);
    return unaryTask("hash", parts[position], site, continuation("sequence-hash", {receiver, position, hash, depth, after}), depth + 1);
  };
  const finalizeType = (record, site) => {
    const {type, entries, cell, dictcell, keywords, keywordValues, after} = record;
    if (cell) setCell(cell, type);
    if (dictcell) setCell(dictcell, classes.namespaceDictionary(type));
    return notifyNext(type, entries, 0, site, after, keywords, keywordValues);
  };
  const finishType = (type, entries, site, after, keywords, keywordValues, cell = null, dictcell = null) => {
    const record = {type, entries, cell, dictcell, keywords, keywordValues, after};
    if (!type.mroPending) return finalizeType(record, site);
    const item = classes.lookup(type.metaclass, "mro");
    if (!item.found) python("AttributeError", "mro");
    const plan = classes.bindAttribute(item.value, type, type.metaclass);
    const target = continuation("mro-result", record);
    return plan.kind === "value" ? callTask(plan.value, [], [], [], site, target) :
      callTask(plan.callable, plan.args, [], [], site, continuation("invoke", {args: [], keywords: [], keywordValues: [], after: target, depth: 0}));
  };
  const notifyNext = (type, entries, index, site, after = null, keywords = [], keywordValues = []) => Object.freeze({
    kind: "notify", type, entries, index, site, completion: after, keywords, keywordValues, depth: 0});
  const notifyPlan = (type, entries, index, site, after = null, keywords = [], keywordValues = []) => {
    state.temporaries.push(type, ...entries.flatMap(entry => typeof entry[0] === "string" ? [entry[1]] : entry), ...keywordValues);
    while (index < entries.length) {
      charge(1);
      count("notify-entry");
      const [name, value] = entries[index++];
      // Keep the name rooted while planning a bound callback can allocate.
      const stored = typeof name === "string" ? (type.namespaceDictionary?.entries.find(entry => values.text(entry.key) === name)?.key ?? type.namespaceEntries?.find(entry => values.text(entry.key) === name)?.key) : name;
      const nameValue = stored ?? values.string(Array.from(name, char => char.codePointAt(0))); state.temporaries.push(nameValue);
      if (typeof name === "string" && (userProtocol(value) || value instanceof PropertyValue)) classes.rememberNamespaceKey(type, name, nameValue);
      const plan = classes.notification(value, type, nameValue);
      if (!plan) continue;
      return callTask(plan.callable, plan.args, [], [], site,
        plan.kind === "bind-call" ? continuation("invoke", {args: plan.invokeArgs, keywords: [], keywordValues: [], depth: 0,
          after: continuation("notify", {type, entries, index, keywords, keywordValues, after})}) :
          continuation("notify", {type, entries, index, keywords, keywordValues, after}));
    }
    const plan = classes.subclassNotification(type, keywords.length > 0);
    if (plan) {
      const finish = continuation("subclass-result", {receiver: type, after});
      return plan.kind === "value" ? callTask(plan.value, [], keywords, keywordValues, site, finish) :
        callTask(plan.callable, plan.args, [], [], site,
          continuation("invoke", {args: [], keywords, keywordValues, depth: 0, after: finish}));
    }
    return deliver(type, after, site);
  };
  const initialize = (instance, args, keywords, keywordValues, site, after, depth, customNew = false) => {
    if (classes.lookupMayCallback(instance)) return Object.freeze({...callTask(instance, args, keywords, keywordValues, site, after, depth), kind: "initialize", customNew});
    return initializePlan(instance, args, keywords, keywordValues, site, after, depth, customNew);
  };
  const initializePlan = (instance, args, keywords, keywordValues, site, after, depth, customNew = false) => {
    const type = instance instanceof InstanceValue ? instance.type : classes.typeOf(instance);
    let initializer = classes.lookup(type, "__init__", instance instanceof ExceptionValue || instance instanceof ClassValue || instance.nativePayload !== undefined && ["list", "dict", "set", "bytearray", "property", "staticmethod", "classmethod", "module", "super"].includes(type.storage.family));
    if (instance instanceof ClassValue && classes.isMetaclass(type) && !classes.hasSlot(type, "__init__") && initializer.value instanceof BuiltinValue && initializer.value.name === "object.__init__")
      initializer = {found: true, value: classes.builtin("type.__init__")};
    if (!initializer.found) {
      if (!customNew && (args.length || keywords.length)) python("TypeError", instance.type.name + "() takes no arguments");
      return valueTask(instance, site, after);
    }
    // The native type-call slot invokes its initializer directly, even when
    // a custom MRO hides the type required by the public wrapper descriptor.
    if (instance instanceof ClassValue && initializer.value instanceof BuiltinValue && initializer.value.name === "type.__init__")
      return callTask(classes.builtin("native-type-init"), [instance, ...args], keywords, keywordValues, site,
        continuation("init", {instance, after}), depth);
    const plan = customNew ? classes.bindAttribute(initializer.value, instance, type) : classes.read(instance, "__init__");
    const target = continuation("init", {instance, after});
    return plan.kind === "value" ? callTask(plan.value, args, keywords, keywordValues, site, target, depth) :
      callTask(plan.callable, plan.args, [], [], site, continuation("invoke", {args, keywords, keywordValues, after: target, depth}), depth);
  };
  const printNext = (args, index, site, after, depth, prefix = "", sep = " ", end = "\n") => {
    state.temporaries.push(...args);
    let text = prefix;
    for (; index < args.length; index++) {
      if (index) text += sep;
      if (requiresDisplay(args[index])) {
        if (text) write(text);
        return unaryTask("str", args[index], site, continuation("print-argument", {args, index, sep, end, depth, after}), depth);
      }
      const part = display(args[index]);
      if (text.length + part.length > 65536) hard("BUDGET", "ExecutionLimitError", "Output budget exceeded.");
      text += part;
    }
    write(text + end); return deliver(null, after, site);
  };
  const printFileNext = (options, site) => {
    const {parts, file, flush, position, depth, after} = options;
    if (position < parts.length)
      return attributeTask(file, "write", site, continuation("print-file-writer", options), depth);
    return flush ? attributeTask(file, "flush", site, continuation("print-file-flush", {depth, after}), depth) :
      valueTask(null, site, after, depth);
  };
  const printWithOptions = ({args, sep, end, file, depth, after}, flush, site) => {
    const text = (value, name, fallback) => {
      if (value === null) return fallback;
      const raw = values.text(classes.payload(value));
      if (raw === null)
        python("TypeError", name + " must be None or a string, not " + classes.typeOf(value).name);
      return raw;
    };
    const separator = text(sep, "sep", " "), ending = text(end, "end", "\n");
    if (file === null) return printNext(args, 0, site, after, depth, "", separator, ending);
    const string = value => {
      const item = values.string(Array.from(value, character => character.codePointAt(0)));
      state.temporaries.push(item); return item;
    };
    const gap = sep ?? string(separator), parts = [];
    for (const arg of args) {
      if (parts.length) parts.push(gap);
      parts.push(arg);
    }
    parts.push(end ?? string(ending));
    return printFileNext({parts, position: 0, file, flush, depth, after}, site);
  };
  const viewContext = (name, receiver, args, keywords, site, after) => {
    if (name === "__exit__") {
      if (keywords.length) python("TypeError", "__exit__() takes no keyword arguments");
      return valueTask(values.releaseView(receiver), site, after);
    }
    if (keywords.length) python("TypeError", "memoryview.__enter__() takes no keyword arguments");
    if (args.length) python("TypeError", "memoryview.__enter__() takes no arguments (" + args.length + " given)");
    values.liveView(receiver);
    return valueTask(receiver, site, after);
  };
  const sliceNext = (receiver, parts, position, site, after, depth, operation = "get", item = null, originalParts = parts) => {
    const viewMutation = operation === "set" && values.isView(receiver);
    const byteMutation = operation !== "get" && values.isBinary(receiver);
    if (byteMutation && !receiver.mutable)
      python("TypeError", operation === "delete" ? "'bytes' object doesn't support item deletion" :
        "bytes object does not support item assignment");
    state.temporaries.push(receiver, ...parts, ...(operation === "set" ? [item] : []));
    if (byteMutation && operation === "set") state.temporaries.push(...originalParts);
    if (!values.isSequence(receiver)) python("TypeError", "Slicing requires an adopted sequence");
    if (operation !== "get" && !byteMutation && !viewMutation && !values.isList(receiver)) python("TypeError", "Slice mutation requires a list");
    for (; position < 3; position++) {
      charge(1);
      const index = [2, 0, 1][position], value = parts[index];
      if (userProtocol(value)) return unaryTask("index", value, site,
        continuation("slice-index", {receiver, parts, position, after, depth, operation, item,
          originalParts: byteMutation && operation === "set" ? originalParts : []}), depth);
      if (value !== null && typeof value !== "bigint" && typeof value !== "boolean")
        python("TypeError", viewMutation ? SLICE_INDEX_ERROR : "slice indices must be integers or None");
      if (index === 2 && (value === 0n || value === false)) python("ValueError", "slice step cannot be zero");
    }
    if (viewMutation) return valueTask(values.mutateViewSlice(receiver, parts, item), site, after);
    if (byteMutation) {
      if (operation === "delete") return valueTask(values.mutateByteSlice(receiver, parts, null), site, after);
      const source = classes.payload(item);
      if (values.isBinary(source) && source.mutable && source !== receiver)
        return valueTask(values.mutateByteSlice(receiver, parts, source.items), site, after);
      // CPython unpacks the original key again after converting a non-bytearray source or a self-assignment.
      const key = originalParts;
      if (values.isBinary(source) || values.isView(source)) {
        const copy = values.binaryValue(values.isView(source) ? values.viewItems(source) : source.items, true);
        return sliceTask(receiver, key, site, after, depth, "set", copy);
      }
      if (["str", "int", "bool", "float", "complex"].includes(values.typeName(source)) || userProtocol(item) &&
          ["__int__", "__float__", "__index__"].some(name => classes.hasSlot(classes.checkingType(item), name)))
        python("TypeError", "can assign only bytes, buffers, or iterables of ints in range(0, 256)");
      return consumeTask("bytearray", item, site,
        continuation("bytearray-slice-source", {receiver, parts: key, depth, after}), depth);
    }
    return valueTask(operation === "get" ? values.slice(receiver, ...parts) :
      values.mutateSlice(receiver, ...parts, item, operation === "delete"), site, after, depth);
  };
  const searchNext = (receiver, key, site, after, depth) => {
    const task = unaryTask("next", receiver, site, continuation("search-next", {receiver, key, after, depth}), depth);
    // Transfer to the next closed owner before discarding previous search items.
    // A long native-iterator search must not retain every compared value.
    state.temporaries = operationRoots(task);
    return task;
  };
  const isSetView = value => value instanceof DictionaryViewValue && value.kind !== 1;
  const exactSetView = value => isSetView(value) && !(value.owner instanceof InstanceValue);
  const matchingExactViews = (left, right) => exactSetView(left) && exactSetView(right) && left.kind === right.kind;
  const setLikeSize = value => {
    if (isSetView(value)) return value.dictionary.entries.length;
    const payload = classes.payload(value);
    return values.isSet(payload) ? payload.storage.entries.length : null;
  };
  const viewScan = (receiver, source, expectedMember, exhausted, site, after, depth) => {
    if (matchingExactViews(receiver, source)) {
      state.temporaries.push(receiver, source);
      const answer = values.scanExactViews(receiver.dictionary, source.dictionary, receiver.kind === 2, expectedMember, exhausted);
      if (answer !== null) return valueTask(answer, site, after);
    }
    return unaryTask("iter", source, site, continuation("view-scan-iter", {receiver, source, expectedMember, exhausted, after, depth}), depth);
  };
  const viewComparison = (operation, receiver, other, site, after, depth) => {
    const size = setLikeSize(other);
    if (size === null) return null;
    const record = {receiver, other, operation, count: receiver.dictionary.entries.length, after, depth};
    if (userProtocol(other) && classes.hasSlot(classes.checkingType(other), "__len__"))
      return unaryTask("len", other, site, continuation("view-compare-size", record), depth);
    return compareViewSizes(record, size, site);
  };
  const compareViewSizes = ({receiver, other, operation, count, after, depth}, size, site) => {
    if (operation === "equal" || operation === "not-equal") {
      const inverted = operation === "not-equal";
      if (count !== size) return valueTask(inverted, site, after);
      return viewScan(other, receiver, true, !inverted, site, after, depth);
    }
    const subset = operation.startsWith("less"), strict = !operation.endsWith("-equal");
    const [source, target] = subset ? [receiver, other] : [other, receiver];
    const [smaller, larger] = subset ? [count, size] : [size, count];
    if (smaller > larger || strict && smaller === larger) return valueTask(false, site, after);
    return viewScan(target, source, true, true, site, after, depth);
  };
  const viewScanNext = (record, site) => {
    const task = unaryTask("next", record.iterator, site, continuation("view-scan-next", record), record.depth);
    state.temporaries = operationRoots(task);
    return task;
  };
  const updateViewSet = (result, source, operation, initial, site, after, depth) => {
    const payload = classes.payload(source);
    if (initial && values.isSet(payload)) return valueTask(values.copySet(payload, false), site, after);
    const nativeKeys = initial && exactSetView(source) && source.kind === 0 ? source.dictionary : null;
    if (nativeKeys !== null) {
      const copied = values.copyNativeViewKeys(nativeKeys);
      if (copied !== null) return valueTask(copied, site, after);
    }
    const storage = values.isSet(payload) ? payload.storage : operation !== "discard" && values.isDict(source) ? source :
      nativeKeys;
    state.temporaries.push(result, source);
    if (storage === null) {
      if (operation === "set") return consumeTask("set", source, site, after, depth, result);
      if (operation === "toggle") return consumeTask("set", source, site,
        continuation("view-xor-ready", {result, after, depth}), depth);
      return unaryTask("iter", source, site, continuation("view-set-iter", {result, source, operation, after, depth}), depth);
    }
    return viewSetCachedNext({result, source, storage, position: 0, size: storage.entries.length, operation, after, depth}, site);
  };
  const setUpdateSources = (result, parts, position, site, after, depth) => {
    state.temporaries.push(result, ...parts);
    for (; position < parts.length; position++) {
      charge(1);
      const source = parts[position], payload = classes.payload(source);
      if (payload === result) continue;
      const next = continuation("set-update-source", {parts, position: position + 1, depth, after});
      if (values.isSet(payload) || values.isDict(source))
        return updateViewSet(result, source, "set", false, site, next, depth);
      return consumeTask("set-update", source, site, next, depth, result);
    }
    return valueTask(null, site, after);
  };
  const namedSetMerge = (name, receiver, sources, keywords, site, after, depth) => {
    if (keywords.length) python("TypeError", values.typeName(receiver) + "." + name + "() takes no keyword arguments");
    if (name === "update") return setUpdateSources(receiver, sources, 0, site, after, depth);
    const copy = values.copySet(receiver, false);
    const result = receiver.frozen ? values.newSet(true, copy.storage) : copy;
    return setUpdateSources(result, sources, 0, site, continuation("set-union-result", {receiver: result, after}), depth);
  };
  const namedSetPop = (receiver, args, keywords, site, after) => {
    if (keywords.length) python("TypeError", "set.pop() takes no keyword arguments");
    if (args.length) python("TypeError", "set.pop() takes no arguments (" + args.length + " given)");
    const key = values.popSet(receiver);
    if (key === undefined) {
      const message = "pop from an empty set";
      python("KeyError", message, [values.string(Array.from(message, char => char.codePointAt(0)))]);
    }
    return valueTask(key, site, after);
  };
  const namedSetScan = (name, original, args, keywords, site, after, depth) => {
    const receiver = classes.payload(original), label = values.typeName(receiver) + "." + name + "() ";
    if (keywords.length) python("TypeError", label + "takes no keyword arguments");
    if (args.length !== 1) python("TypeError", label + "takes exactly one argument (" + args.length + " given)");
    const other = args[0], subset = name === "issubset", containment = name !== "isdisjoint";
    if (original === other) return valueTask(containment || receiver.storage.entries.length === 0, site, after);
    const native = containment ? classes.payload(other) : other;
    if (!values.isSet(native)) {
      const record = {receiver: receiver.storage, source: other, expected: containment, depth, after};
      return unaryTask("iter", other, site, continuation(subset ? "set-match-iter" : "set-scan-iter", record), depth);
    }
    const left = receiver.storage, right = native.storage;
    const scanLeft = subset || !containment && left.entries.length < right.entries.length;
    const [storage, target] = scanLeft ? [left, right] : [right, left];
    if (containment && storage.entries.length > target.entries.length) return valueTask(false, site, after);
    const fast = values.scanExactViews(target, storage, false, containment, true);
    if (fast !== null) return valueTask(fast, site, after);
    return setScanNext({receiver: target, storage, position: 0, size: storage.entries.length, expected: containment, depth, after}, site);
  };
  const namedSetIntersection = (name, receiver, sources, keywords, site, after, depth) => {
    const update = name === "intersection_update";
    if (keywords.length) python("TypeError", values.typeName(receiver) + "." + name + "() takes no keyword arguments");
    if (!sources.length) {
      if (update) return valueTask(null, site, after);
      const copy = values.copySet(receiver, false);
      return valueTask(receiver.frozen ? values.newSet(true, copy.storage) : copy, site, after);
    }
    const finish = update ? continuation("set-intersection-commit", {receiver, after}) : after;
    return intersectSetSources(receiver, sources, 0, site, finish, depth);
  };
  const intersectSetSources = (receiver, parts, position, site, after, depth) => {
    if (position === parts.length) return valueTask(receiver, site, after);
    state.temporaries.push(receiver, ...parts);
    const source = parts[position], native = classes.payload(source);
    const next = continuation("set-intersection-source", {parts, position: position + 1, depth, after});
    if (!values.isSet(native)) return unaryTask("iter", source, site, continuation("set-match-iter",
      {receiver: receiver.storage, source, frozen: receiver.frozen, depth, after: next}), depth);
    if (receiver === native) {
      const copy = values.copySet(receiver, false);
      return valueTask(receiver.frozen ? values.newSet(true, copy.storage) : copy, site, next);
    }
    const left = receiver.storage, right = native.storage;
    const fast = values.combineExactViews(left, right, false, "bit-and");
    if (fast !== null) return valueTask(receiver.frozen ? values.newSet(true, fast.storage) : fast, site, next);
    const [storage, target] = left.entries.length < right.entries.length ? [left, right] : [right, left];
    return setMatchNext({receiver: target, storage, position: 0, size: storage.entries.length, matches: values.dict([]),
      frozen: receiver.frozen, depth, after: next}, site);
  };
  const namedSetDifference = (name, receiver, sources, keywords, site, after, depth) => {
    if (keywords.length) python("TypeError", values.typeName(receiver) + "." + name + "() takes no keyword arguments");
    if (name === "difference_update") return subtractSetSources(receiver, sources, 0, site, after, depth);
    if (!sources.length) {
      const copy = values.copySet(receiver, false);
      return valueTask(receiver.frozen ? values.newSet(true, copy.storage) : copy, site, after);
    }

    const source = sources[0], payload = classes.payload(source);
    const left = receiver.storage, right = values.isSet(payload) ? payload.storage : values.isDict(source) ? source : null;
    if (right !== null && Math.floor(left.entries.length / 4) <= right.entries.length) {
      const next = continuation("set-difference-source", {parts: sources, position: 1,
        after, depth, returnResult: true});
      const fast = values.combineExactViews(left, right, false, "subtract");
      if (fast !== null) return valueTask(receiver.frozen ? values.newSet(true, fast.storage) : fast, site, next);
      return setMatchNext({receiver: right, storage: left, position: 0, size: left.entries.length, matches: values.dict([]),
        frozen: receiver.frozen, exclude: true, depth, after: next}, site);
    }
    const copy = values.copySet(receiver, false);
    const result = receiver.frozen ? values.newSet(true, copy.storage) : copy;
    return subtractSetSources(result, sources, 0, site, after, depth, true);
  };
  const subtractSetSources = (receiver, parts, position, site, after, depth, returnResult = false) => {
    state.temporaries.push(receiver, ...parts);
    for (; position < parts.length; position++) {
      charge(1);
      const source = parts[position], payload = classes.payload(source);
      if (receiver === payload) {
        values.clearSet(receiver);
        continue;
      }
      const next = continuation("set-difference-source", {parts, position: position + 1, after, depth, returnResult});
      // For a much larger native operand, CPython finds the common keys before mutating the receiver.
      if (values.isSet(payload) && Math.floor(payload.storage.entries.length / 8) > receiver.storage.entries.length)
        return intersectSetSources(receiver, [source], 0, site,
          continuation("set-difference-filtered", {receiver, after: next, depth}), depth);
      return updateViewSet(receiver, source, "discard", false, site, next, depth);
    }
    return valueTask(returnResult ? receiver : null, site, after);
  };
  const namedSetSymmetricDifference = (name, receiver, args, keywords, site, after, depth) => {
    const label = values.typeName(receiver) + "." + name + "() ";
    if (keywords.length) python("TypeError", label + "takes no keyword arguments");
    if (args.length !== 1) python("TypeError", label + "takes exactly one argument (" + args.length + " given)");
    const source = args[0], payload = classes.payload(source), update = name === "symmetric_difference_update";
    const native = values.isSet(payload), dictionary = values.isDict(source);
    if (update && receiver === payload) return valueTask(values.clearSet(receiver), site, after);
    if (update && (native || dictionary)) return updateViewSet(receiver, source, "toggle", false, site,
      continuation("discard-set-result", {after}), depth);

    // Deduplicate an iterable before toggling. A generator can mutate the original receiver while it runs.
    const finish = continuation("set-symmetric-operand", {receiver, update, after, depth});
    if (native) return valueTask(values.copySet(payload, false), site, finish);
    const result = values.newSet(false);
    return dictionary ? updateViewSet(result, source, "set", false, site, finish, depth) :
      consumeTask("set-update", source, site, finish, depth, result);
  };
  const setMatchFinish = (record, site) => {
    const {receiver, matches, frozen, after} = record;
    const value = frozen === null ? matches.entries.length === receiver.entries.length : values.newSet(frozen, matches);
    return valueTask(value, site, after);
  };
  const setMatchNext = (record, site) => {
    const {receiver, storage, position, size, depth, after} = record;
    if (storage) {
      if (storage.entries.length !== size) python("RuntimeError", "Set changed size during iteration");
      const entry = storage.entries[values.dictionaryPosition(storage, position)];
      if (!entry) return setMatchFinish(record, site);
      const hash = values.dictionaryEntryHash(entry);
      const next = continuation("set-match-probed", {...record, position: entry.position + 1, key: entry.key, hash});
      return dictionaryTask(receiver, entry.key, site, next, depth, "contains", null, hash);
    }
    const task = unaryTask("next", record.iterator, site,
      continuation("set-match-next", {...record, key: null, hash: null}), record.depth);
    state.temporaries = operationRoots(task);
    return task;
  };
  const setScanNext = (record, site) => {
    const {receiver, storage, position, size, depth, after} = record;
    if (storage) {
      if (storage.entries.length !== size) python("RuntimeError", "Set changed size during iteration");
      const entry = storage.entries[values.dictionaryPosition(storage, position)];
      if (!entry) return valueTask(true, site, after);
      const next = continuation("set-scan-probed", {...record, position: entry.position + 1});
      return dictionaryTask(receiver, entry.key, site, next, depth, "contains", null, values.dictionaryEntryHash(entry));
    }
    const task = unaryTask("next", record.iterator, site, continuation("set-scan-next", record), depth);
    state.temporaries = operationRoots(task);
    return task;
  };
  const viewSetCachedNext = (record, site) => {
    const {result, storage, position, size, depth, after} = record;
    if (storage.entries.length !== size) python("RuntimeError", "Container changed size during iteration");
    const index = values.dictionaryPosition(storage, position), entry = storage.entries[index];
    if (!entry) return valueTask(result, site, after);
    const next = {...record, position: entry.position + 1, key: null, hash: null};
    const hash = values.dictionaryEntryHash(entry);
    if (record.operation === "toggle") return dictionaryTask(result.storage, entry.key, site,
      continuation("view-set-toggle", {...next, key: entry.key, hash}), depth, "remove-probe", null, hash);
    return dictionaryTask(result.storage, entry.key, site, continuation("view-set-cached", next), depth, record.operation, null, hash);
  };
  const viewSetNext = (record, site) => {
    const task = unaryTask("next", record.iterator, site, continuation("view-set-next", record), record.depth);
    state.temporaries = operationRoots(task);
    return task;
  };
  const viewItemsXorMatch = (record, equal, site) => {
    const {storage, result, key, item, hash, depth} = record;
    const next = continuation("view-items-xor-stored", {...record, key: null, item: null, hash: null});
    if (equal) return dictionaryTask(storage, key, site, next, depth, "delete", null, hash);
    const pair = values.tuple([key, item]);
    return dictionaryTask(result.storage, pair, site, next, depth, "set", null);
  };
  const viewItemsXorNext = (record, site) => {
    const {source, storage, result, position, depth, after} = record;
    const index = values.dictionaryPosition(source.dictionary, position), entry = source.dictionary.entries[index];
    if (!entry) return updateViewSet(result, values.dictionaryView(storage, 2), "set", false, site, after, depth);
    const hash = values.dictionaryEntryHash(entry);
    return dictionaryTask(storage, entry.key, site, continuation("view-items-xor-probe",
      {...record, position: entry.position + 1, key: entry.key, item: entry.value, hash}), depth, "probe", null, hash);
  };
  const viewSetBinary = (operation, left, right, site, after, depth) => {
    if (matchingExactViews(left, right)) {
      state.temporaries.push(left, right);
      const result = values.combineExactViews(left.dictionary, right.dictionary, left.kind === 2, operation);
      if (result !== null) return valueTask(result, site, after);
    }
    if (operation === "bit-xor" && left instanceof DictionaryViewValue && left.kind === 2 &&
        right instanceof DictionaryViewValue && right.kind === 2) {
      const storage = values.copyDictionary(left.dictionary); state.temporaries.push(storage);
      return viewItemsXorNext({source: right, storage, result: values.newSet(), position: 0, after, depth}, site);
    }
    const update = {subtract: "discard", "bit-or": "set", "bit-xor": "toggle"}[operation];
    return updateViewSet(values.newSet(), left, "set", true, site,
      continuation("view-set-ready", {source: right, operation: update, after, depth}), depth);
  };
  const viewIntersection = (view, other, site, after, depth) => {
    if (matchingExactViews(view, other)) {
      state.temporaries.push(view, other);
      const combined = values.combineExactViews(view.dictionary, other.dictionary, view.kind === 2, "bit-and");
      if (combined !== null) return valueTask(combined, site, after);
    }
    const size = view.dictionary.entries.length;
    const setIntersection = values.isSet(other) && !other.frozen && size <= other.storage.entries.length;
    const swap = isSetView(other) && size < other.dictionary.entries.length || setIntersection;
    const [receiver, source] = swap ? [other, view] : [view, other];
    const result = values.newSet();
    return unaryTask("iter", source, site, continuation("view-intersection-iter", {receiver, source, result, setIntersection, after, depth}), depth);
  };
  const viewIntersectionNext = (record, site) => {
    const task = unaryTask("next", record.iterator, site, continuation("view-intersection-next", {...record, item: null}), record.depth);
    state.temporaries = operationRoots(task);
    return task;
  };
  const sequenceNext = (record, site, position = 0) => {
    const {left, right, operation, after, depth} = record;
    const a = values.comparisonSequence(left), b = values.comparisonSequence(right);
    while (position < a.length && position < b.length) {
      charge(1);
      if (a[position] === b[position]) { position++; continue; }
      if (depth >= maxDepth) python("RecursionError", "maximum comparison depth exceeded");
      return compareTask("equal", a[position], b[position], site,
        continuation("sequence-item", {left, right, operation, position, after, depth}), depth + 1);
    }
    return sequenceLength(record, site);
  };
  const sequenceLength = (record, site) => {
    const {left, right, operation, after} = record;
    const a = values.comparisonSequence(left), b = values.comparisonSequence(right), equal = a.length === b.length;
    return valueTask(operation === "equal" ? equal : operation === "not-equal" ? !equal :
      values.binary(operation, BigInt(a.length), BigInt(b.length)), site, after);
  };
  const sequenceDifferent = (record, site) => {
    const {left, right, operation, position, depth, after} = record;
    if (["equal", "not-equal"].includes(operation)) return valueTask(operation === "not-equal", site, after);
    const a = values.comparisonSequence(left), b = values.comparisonSequence(right);
    // Equality and its truth callback may have changed either list. Select the
    // current unequal pair only after those callbacks, as the native list does.
    if (position >= a.length || position >= b.length) return sequenceLength(record, site);
    return compareTask(operation, a[position], b[position], site, after, depth + 1);
  };
  const dictionaryCandidatePosition = record => {
    const {receiver, version, layoutVersion, slot, candidate, position} = record;
    if (receiver.version === version) return position;
    if (receiver.namespace || receiver.layoutVersion !== layoutVersion) return -1;
    // Deleting an earlier entry can move the array index without changing
    // this probe slot. A new occupant in a different slot requires a restart.
    const current = values.dictionaryPosition(receiver, slot);
    const entry = receiver.entries[current];
    return entry?.position === slot && entry.key === candidate ? current : -1;
  };
  const finishDictionary = (record, site, position) => {
    const {receiver, key, item, hash, operation, completion: destination} = record, after = record.after ?? destination ?? null;
    const found = position >= 0;
    if (operation === "contains") return valueTask(found, site, after);
    if (["remove-probe", "pop-probe"].includes(operation)) {
      const value = found && operation === "pop-probe" ? receiver.entries[position].value : null;
      state.temporaries.push(value);
      if (found) values.commitDictionary(receiver, key, null, hash, position, true);
      return valueTask(values.tuple([found, value]), site, after);
    }
    if (operation === "probe-entry") return valueTask(values.tuple([found, found ? receiver.entries[position].key : null]), site, after);
    if (operation === "set-default") return valueTask(found ? receiver.entries[position].value : (values.commitDictionary(receiver, key, item, hash, position), item), site, after);
    if (["probe", "native-probe"].includes(operation)) return valueTask(values.tuple([found, found ? receiver.entries[position].value : null]), site, after);
    if (operation === "set") return valueTask(values.commitDictionary(receiver, key, item, hash, position), site, after);
    if (operation === "discard" && !found) return valueTask(null, site, after);
    if (!found) python("KeyError", "Dictionary key not found", [key]);
    return valueTask(operation === "get" ? receiver.entries[position].value :
      values.commitDictionary(receiver, key, null, hash, position, true), site, after);
  };
  const checkDictionaryComparison = record => {
    if (!(record.left.namespace && record.right.namespace) && (record.left.version !== record.version || record.right.version !== record.otherVersion))
      hard("UNSUPPORTED", "UnsupportedOperationError", "Structural mutation during dictionary equality requires its restart stage.");
  };
  const dictionaryNext = (record, site, position = 0) => {
    const {left, right, operation, after, depth, version, otherVersion} = record;
    checkDictionaryComparison(record);
    if (left.namespace && record.serial !== undefined && record.serial !== null) position = values.dictionaryPosition(left, record.serial + 1);
    if (position < 0 || position >= left.entries.length) return valueTask(operation === "equal", site, after);
    const entry = left.entries[position];
    return dictionaryTask(right, entry.key, site,
      continuation("dict-pair", {left, right, value: entry.value, operation, after, depth, version, otherVersion, position,
        serial: left.namespace ? entry.position : null}), depth,
      "probe", null, values.dictionaryEntryHash(entry));
  };
  const isNativeIndexedProxyOwner = value => value instanceof FrameLocalsValue || value instanceof StringValue ||
    values.isBinary(value) || values.isRange(value) || values.isView(value);
  const protocolProxyOwner = value => {
    if (!(value instanceof ClassNamespaceValue)) return null;
    const owner = values.classNamespaceOwner(value);
    return owner instanceof InstanceValue || isNativeIndexedProxyOwner(owner) ? value.owner : null;
  };
  const proxyOperand = value => value instanceof ClassNamespaceValue ?
    protocolProxyOwner(value) ?? values.classNamespaceDictionary(value) : value;
  const proxyRelay = (left, right, after) => continuation("relay", {receiver: left, after: continuation("relay", {receiver: right, after})});
  const nativeDictionaryIteration = receiver => {
    if (!(receiver instanceof InstanceValue) || !classes.hasSlot(receiver.type, "__iter__")) return true;
    const entry = classes.lookup(receiver.type, "__iter__").value;
    return entry instanceof BuiltinValue && entry.name === "dict.__iter__";
  };
  const dictionaryMissing = (receiver, key, site, after, depth) => {
    const type = receiver.type, hook = classes.lookup(type, "__missing__");
    if (!hook.found) python("KeyError", "Dictionary key not found", [key]);
    if (++depth > maxDepth) python("RecursionError", "maximum dictionary missing-key dispatch depth exceeded");
    const plan = classes.bindAttribute(hook.value, receiver, type);
    const finish = continuation("relay", {receiver, after});
    return plan.kind === "value" ? callTask(plan.value, [key], [], [], site, finish, depth) :
      callTask(plan.callable, plan.args, [], [], site,
        continuation("invoke", {args: [key], keywords: [], keywordValues: [], after: finish, depth}), depth);
  };
  const unionNext = (record, site) => {
    const {left, right, result, size, depth, after} = record;
    state.temporaries.push(left, right, result);
    if (right.entries.length !== size) python("RuntimeError", "dict mutated during update");
    const position = values.dictionaryPosition(right, record.serial + 1), entry = position < 0 ? null : right.entries[position];
    if (!entry) return valueTask(result, site, after);
    return dictionaryTask(result, entry.key, site, continuation("dict-union", {...record, serial: entry.position}), depth,
      "set", entry.value, values.dictionaryEntryHash(entry));
  };
  const updateNativeDictionary = (original, source, site, after, depth) => {
    const receiver = classes.payload(original), size = source.entries.length;
    if (receiver === source || !size) return valueTask(null, site, after);
    if (!receiver.entries.length && size === source.slots && (source.capacity === 8 || size > Math.floor(source.capacity / 3))) {
      values.cloneDictionaryEntries(receiver, source);
      return valueTask(null, site, after);
    }
    return unionNext({left: original, right: source, result: receiver, serial: -1, size, after, depth}, site);
  };
  const dictionaryFromKeysNext = (record, site) =>
    unaryTask("next", record.iterator, site, continuation("dict-fromkeys-next", record), record.depth);
  const dictionaryFromKeysCached = (record, site) => {
    const {result, source, item, position, after, depth} = record;
    state.temporaries.push(result, source, item);
    const index = values.dictionaryPosition(source, position);
    if (index < 0) return valueTask(result, site, after);
    const entry = source.entries[index];
    return dictionaryTask(result, entry.key, site,
      continuation("dict-fromkeys-cached", {...record, position: entry.position + 1}),
      depth, "set", item, values.dictionaryEntryHash(entry));
  };
  const populateDictionaryKeys = (result, iterable, item, site, after, depth) => {
    const record = {result, item, after, depth};
    const source = values.isDict(iterable) ? iterable : values.isSet(iterable) ? iterable.storage : null;
    if (values.isDict(result) && source)
      return dictionaryFromKeysCached({...record, source, position: 0}, site);
    return unaryTask("iter", iterable, site, continuation("dict-fromkeys-iter", record), depth);
  };
  const updateDictionaryKeywords = (record, site) => {
    const {receiver, keywords, items, position, after, depth} = record;
    const dictionary = classes.payload(receiver);
    for (let index = position; index < keywords.length; index++) {
      const key = values.string(Array.from(keywords[index], char => char.codePointAt(0)));
      state.temporaries.push(key);
      if (values.dictionaryNeedsProtocol(dictionary, key))
        return dictionaryTask(dictionary, key, site, continuation("dict-update-keywords", {...record, position: index + 1}),
          depth, "set", items[index]);
      values.set(dictionary, key, items[index]);
    }
    return valueTask(null, site, after);
  };
  const populateDictionary = (receiver, args, keywords, items, site, after, depth) => {
    const finish = continuation("dict-update-keywords", {receiver, keywords, items, depth, after});
    if (!args.length) return updateDictionaryKeywords(finish, site);
    const [source] = args;
    if (values.isDict(source)) return updateNativeDictionary(receiver, source, site, finish, depth);
    return attributeTask(source, "keys", site,
      continuation("dict-update-probe", {receiver, source, depth, after: finish}), depth);
  };
  const nextDictionaryUpdatePair = (record, site) =>
    unaryTask("next", record.iterator, site, continuation("dict-update-pair-next", record), record.depth);
  const storeDictionaryUpdatePair = (items, record, site) => {
    const {receiver, position, depth} = record;
    if (items.length !== 2)
      python("ValueError", "dictionary update sequence element #" + position + " has length " + items.length + "; 2 is required");
    const [key, value] = items, dictionary = classes.payload(receiver);
    const next = {...record, position: position + 1};
    if (values.dictionaryNeedsProtocol(dictionary, key))
      return dictionaryTask(dictionary, key, site, continuation("dict-update-pair-stored", next), depth, "set", value);
    state.temporaries.push(key, value);
    values.set(dictionary, key, value);
    return nextDictionaryUpdatePair(next, site);
  };
  const hierarchyDone = transaction => {
    transaction.active = false;
    const index = state.transactions.indexOf(transaction); if (index >= 0) state.transactions.splice(index, 1);
  };
  const hierarchyNext = (transaction, pending, site, after) => {
    if (!pending.length || !transaction.active) { hierarchyDone(transaction); return valueTask(null, site, after); }
    const [type, ...tail] = pending;
    let entry = transaction.snapshots.find(item => item.type === type);
    if (!entry) {
      entry = {type, bases: type.bases, mro: type.mro, storage: type.storage, typeLayout: type.typeLayout, installed: null};
      mutate(transaction, () => { transaction.snapshots.push(entry); return () => transaction.snapshots.pop(); });
    }
    const storage = classes.derivedStorage(type, type.bases);
    mutate(type, () => { const previous = type.storage; type.storage = storage; return () => { type.storage = previous; }; });
    const record = {transaction, type, before: type.mro, pending: tail, after};
    const item = type.metaclass ? classes.lookup(type.metaclass, "mro") : {found: false};
    if (item.found && !(item.value instanceof BuiltinValue && item.value.name === "type.mro")) {
      const plan = classes.bindAttribute(item.value, type, type.metaclass);
      return plan.kind === "value" ? callTask(plan.value, [], [], [], site, continuation("hierarchy-result", record)) :
        callTask(plan.callable, plan.args, [], [], site, continuation("invoke", {args: [], keywords: [], keywordValues: [], depth: 0, after: continuation("hierarchy-result", record)}));
    }
    const result = values.list(classes.defaultMro(type)); state.temporaries.push(result);
    return valueTask(result, site, continuation("hierarchy-sequence", record));
  };
  const dispatch = task => {
    while (task) {
      classes.lookupCache = task.lookupCache || null;
      count("dispatch:" + task.kind);
      let {callable, args, keywords, keywordValues, site, completion, depth} = task;
      try {
        if (task.kind === "hierarchy-next") {
          state.temporaries = operationRoots(task);
          try { task = hierarchyNext(task.transaction, task.pending, site, completion); }
          catch (error) { if (!(error instanceof NamespaceLookupRequest)) { task.transaction.rollback(); hierarchyDone(task.transaction); } throw error; }
          continue;
        }
        if (task.kind === "namespace-create") {
          state.temporaries = operationRoots(task);
          const {phase, dictionary} = task;
          const probe = (name, field, operation = "pop-probe", item = null) => {
            const key = values.string(Array.from(name, char => char.codePointAt(0))); state.temporaries.push(key, item);
            const after = continuation("namespace-build", {task, field});
            if (!dictionary.ownedKeys) {
              const index = values.find(dictionary, key), found = index >= 0, value = found ? dictionary.entries[index].value : null;
              state.temporaries.push(value);
              if (operation === "pop-probe") { if (found) values.remove(dictionary, key); return valueTask(values.tuple([found, value]), site, after); }
              if (operation === "probe") return valueTask(values.tuple([found, value]), site, after);
              if (!found) values.set(dictionary, key, item);
              return valueTask(found ? value : item, site, after);
            }
            return dictionaryTask(dictionary, key, site, after, depth, operation, item);
          };
          if (phase === 0) { task = probe("__qualname__", "qualname"); continue; }
          if (phase === 1) { task = probe("__module__", "module", "probe"); continue; }
          if (phase === 2) { task = task.moduleFound ? namespaceCreateTask({...task, phase: 3}, site, completion, depth) : probe("__module__", "stored", "set-default", task.moduleObject); continue; }
          if (phase === 3) { task = probe("__classcell__", "cell"); continue; }
          if (phase === 4) { task = probe("__classdictcell__", "dictcell"); continue; }
          if (phase === 5) {
            let protocolIndex = task.protocolIndex ?? 0;
            while (protocolIndex < CLASS_PROTOCOL_NAMES.length && !values.callbackKeyMayMatch(dictionary, CLASS_PROTOCOL_NAMES[protocolIndex])) protocolIndex++;
            if (protocolIndex < CLASS_PROTOCOL_NAMES.length) {
              const name = CLASS_PROTOCOL_NAMES[protocolIndex], key = values.string(Array.from(name, char => char.codePointAt(0)));
              state.temporaries.push(key);
              task = dictionaryTask(dictionary, key, site, continuation("namespace-build", {task: {...task, protocolIndex}, field: "protocol"}), depth, "probe-entry"); continue;
            }
            const namespace = new Map(dictionary.entries.map(entry => [values.text(entry.key) ?? entry.key, entry.value]));
            if (!task.slotsDone && (namespace.has("__slots__") || task.protocolNames?.includes("__slots__"))) { task = probe("__slots__", "slots", "probe"); continue; }
            const annotationGlobals = !task.dynamic && namespace.has("__annotations__") ? state.frames.at(-1).callable.globals : null;
            const type = classes.create(task.name, task.qualname ?? task.name, values.text(task.moduleObject) ?? task.module, task.bases, namespace, classes.builtin("object"),
              {dynamic: task.dynamic, metaclass: task.metaclass ?? null, firstLine: task.firstLine ?? null,
                staticAttributes: task.staticAttributes ?? null, namespaceEntries: dictionary.entries, protocolNames: task.protocolNames,
                slotNames: task.slotNames ?? null, annotationGlobals});
            state.temporaries.push(type);
            // Wrap source __new__/__init_subclass__ once, preserving their stored keys.
            for (const entry of dictionary.entries) {
              const key = values.text(entry.key); if (["__new__", "__init_subclass__"].includes(key) && type.namespace.has(key)) entry.value = type.namespace.get(key);
            }
            classes.installNamespaceDictionary(type, dictionary);
            classes.installStorage(type);
            task = namespaceCreateTask({...task, type, phase: 6}, site, completion, depth); continue;
          }
          if (phase === 6 || phase === 7) {
            const name = phase === 6 ? "__dict__" : "__weakref__";
            const ownStorage = phase === 6 ? task.type.storage.ownDict : task.type.storage.ownWeak;
            task = ownStorage ? probe(name, "stored", "set-default", classes.namespaceDescriptor(task.type, name, "getset_descriptor")) :
              namespaceCreateTask({...task, phase: phase + 1}, site, completion, depth); continue;
          }
          if (phase === 8) { task = probe("__doc__", "stored", "set-default", null); continue; }
          if (phase === 9 && task.type.automaticHash) { task = probe("__hash__", "stored", "set-default", null); continue; }
          task = finishType(task.type, dictionary.entries.map(entry => [entry.key, entry.value]), site, completion, keywords, keywordValues, task.cell, task.dictcell); continue;
        }
        if (task.kind === "notify") {
          task = notifyPlan(task.type, task.entries, task.index, site, completion, keywords, keywordValues); continue;
        }
        if (task.kind === "initialize") {
          state.temporaries = operationRoots(task);
          task = initializePlan(task.callable, args, keywords, keywordValues, site, completion, depth, task.customNew); continue;
        }
        if (task.kind === "unary" && task.operation === "super-invalid") {
          state.temporaries = operationRoots(task);
          python("TypeError", "super receiver must be an instance or subtype of its first argument");
        }
        if (["instance", "subclass"].includes(task.kind)) {
          state.temporaries = operationRoots(task);
          const {receiver, nesting} = task;
          const type = task.type instanceof UnionValue ? task.type.args : task.type;
          const subclass = task.kind === "subclass", next = subclass ? subclassTask : instanceTask;
          const slot = subclass ? "__subclasscheck__" : "__instancecheck__", tuple = subclass ? "subclass-tuple" : "instance-tuple";
          if (type instanceof GenericAliasValue)
            python("TypeError", type.origin instanceof ClassValue ? "Subscripted generics cannot be used with class and instance checks" :
              (subclass ? "issubclass" : "isinstance") + "() argument 2 cannot be a parameterized generic");
          if (subclass && receiver instanceof GenericAliasValue) python("TypeError", "issubclass() arg 1 must be a class");
          if (values.isSequenceType(type, "tuple")) {
            if (nesting >= 32) hard("BUDGET", "ExecutionLimitError", "Class-info tuple nesting budget exceeded");
            if (!type.items.length) { task = valueTask(false, site, completion); continue; }
            charge(1);
            task = next(receiver, type.items[0], site,
              continuation(tuple, {receiver, type, position: 1, nesting, depth, after: completion}), depth, nesting + 1);
            continue;
          }
          if (!task.native && classes.customCheck(type, slot)) {
            if (!subclass && classes.typeOf(receiver) === type) { task = valueTask(true, site, completion); continue; }
            if (++depth > maxDepth) python("RecursionError", "maximum type-check dispatch depth exceeded");
            const plan = classes.bindCheck(type, slot);
            const target = continuation("check-result", {receiver, type, depth, after: completion});
            task = plan.kind === "value" ? callTask(plan.value, [receiver], [], [], site, target, depth) :
              callTask(plan.callable, plan.args, [], [], site, continuation("invoke", {args: [receiver], keywords: [], keywordValues: [], after: target, depth}), depth);
            continue;
          }
          if (subclass && classes.isType(receiver) && classes.isType(type)) { task = valueTask(classes.subclass(receiver, type), site, completion); continue; }
          if (subclass || !classes.isType(type)) {
            task = attributeTask(subclass ? receiver : type, "__bases__", site,
              continuation(subclass ? "bases-check" : "bases-class", {receiver, type, mode: subclass ? "subclass" : "instance", depth, after: completion}), depth); continue;
          }
          if (classes.subclass(classes.typeOf(receiver), type)) { task = valueTask(true, site, completion); continue; }
          if (!classes.needsAdvertised(receiver)) { task = valueTask(false, site, completion); continue; }
          task = attributeTask(receiver, "__class__", site, continuation("advertised-instance", {receiver, type, after: completion}), depth);
          continue;
        }
        if (task.kind === "attribute") {
          if (task.receiver instanceof ModuleValue && task.receiver.type && task.operation === "import") {
            task = attributeTask(task.receiver, task.name, site, continuation("module-missing", {receiver: task.receiver, name: task.name, mode: "import", skipNamespace: true, after: completion}), depth);
            continue;
          }
          if (task.receiver instanceof ModuleValue && !task.receiver.type) {
            state.temporaries = operationRoots(task);
            const {receiver, name, operation} = task, environment = receiver.environment;
            const writing = ["set", "delete", "native-set", "native-delete"].includes(operation);
            if (writing && classes.mutationKeyNeedsLookup(receiver, task.key)) {
              task = callTask(classes.builtin("native-key-mutation"), [receiver, task.key, task.item, operation.endsWith("delete")], [], [], site, completion, depth); continue;
            }
            if (name === "__dict__") {
              if (writing) classes.attributeMutationFailure(receiver, name, task.key, false, "readonly attribute");
              task = valueTask(values.environmentDictionary(environment), site, completion); continue;
            }
            if (name === "__class__") {
              if (writing) { task = valueTask(classes.reassignClass(receiver, task.item, operation.includes("delete")), site, completion); continue; }
              task = valueTask(classes.classAttribute(receiver), site, completion); continue;
            }
            const key = task.key || values.namespaceName(name); state.temporaries.push(key);
            if (writing) {
              task = moduleMutation(receiver, name, key, task.item, operation.endsWith("delete"), site, completion, depth); continue;
            }
            const record = {receiver, key, name, mode: operation === "import" ? "import" : operation === "native-get" ? "native-get" : "get", depth, after: completion};
            if (environment.dictionary !== null) { task = dictionaryTask(environment.dictionary, key, site, continuation("module-entry", record), depth, "probe"); continue; }
            const cell = environment.cells.get(name);
            task = moduleEntry(record, site, !!cell?.bound, cell?.value); continue;
          }
          state.temporaries = operationRoots(task);
          const {receiver, name, operation} = task;
          const writing = ["set", "delete", "native-set", "native-delete"].includes(operation), removing = operation.endsWith("delete");
          const advertisedWrite = writing && name === "__class__" && userProtocol(receiver) && classes.hasSlot(classes.checkingType(receiver), "__class__");
          const identityWrite = writing && classes.isPythonMethod(receiver) && ["__name__", "__qualname__", "__module__"].includes(name);
          const aliasAttribute = receiver instanceof TypeAliasValue || receiver instanceof ParamSpecPartValue || !writing && (receiver instanceof TypeVarValue ||
            receiver instanceof GenericAliasValue && receiver.origin instanceof TypeAliasValue);
          if (!(aliasAttribute || receiver instanceof ModuleValue && name === "__path__" || receiver instanceof FrameValue || receiver instanceof FrameLocalsValue || receiver instanceof SuspendedFunctionValue || receiver instanceof FunctionValue || classes.isPythonMethod(receiver) || receiver instanceof ClassValue && writing && name === "__mro__" || (receiver instanceof InstanceValue || receiver instanceof ClassValue) && name === "__dict__" || (writing ? classes.isReflectiveValue(receiver) || advertisedWrite || identityWrite || allowsClassSpecial(name, "mutate") : allowsClassSpecial(name, "attribute") || ["__class__", "__name__", "__qualname__", "__module__", "__bases__", "__mro__"].includes(name))))
            hard("UNSUPPORTED", "UnsupportedOperationError", "This special attribute is outside classes-source/1.");
          const key = task.key ?? values.namespaceName(name);
          state.temporaries.push(key);
          if (writing) completion = continuation("attribute-write", {receiver, after: completion});
          if (operation === "get" && classes.hasAttributeHook(receiver, "__getattr__")) {
            const hook = classes.lookup(classes.checkingType(receiver), "__getattr__");
            if (hook.found) completion = continuation("attribute-fallback", {receiver, name, key, hook: hook.value, depth, after: completion});
          }
          state.temporaries.push(...completionRoots(completion));
          let plan;
          if (["set", "delete"].includes(operation) && classes.hasAttributeHook(receiver, removing ? "__delattr__" : "__setattr__"))
            plan = classes.special(receiver, removing ? "__delattr__" : "__setattr__");
          else if (operation === "fallback") plan = classes.bindAttribute(task.hook, receiver, classes.checkingType(receiver));
          else if (operation === "get" && classes.hasAttributeHook(receiver, "__getattribute__"))
            plan = classes.special(receiver, "__getattribute__");
          else {
            plan = writing ? classes.write(receiver, name, task.item, removing, key) : classes.read(receiver, name, operation === "native-get", key);
            task = plan.kind === "value" ? valueTask(plan.value, site, completion) : callTask(plan.callable, plan.args, [], [], site,
              plan.kind === "bind-call" ? continuation("invoke", {args: plan.invokeArgs, keywords: [], keywordValues: [], after: completion, depth}) : completion, depth);
            continue;
          }
          if (++depth > maxDepth) python("RecursionError", "maximum attribute dispatch depth exceeded");
          const target = continuation("relay", {receiver, after: completion});
          const hookArgs = writing && !removing ? [key, task.item] : [key];
          task = plan.kind === "value" ? callTask(plan.value, hookArgs, [], [], site, target, depth) :
            callTask(plan.callable, plan.args, [], [], site, continuation("invoke", {args: hookArgs, keywords: [], keywordValues: [], after: target, depth}), depth);
          continue;
        }
        if (task.kind === "unary" && ["with-exit", "with-enter", "async-with-exit", "async-with-enter"].includes(task.operation)) {
          state.temporaries = operationRoots(task);
          const asynchronous = task.operation.startsWith("async-");
          const type = classes.typeOf(task.value), method = task.operation.endsWith("exit") ? "exit" : "enter";
          const name = "__" + (asynchronous ? "a" : "") + method + "__";
          if (!asynchronous && values.isView(task.value)) {
            task = valueTask(allocate(ValueMethod, task.value, name), site, completion); continue;
          }
          const entry = classes.lookup(type, name);
          if (!entry.found) python("TypeError", "'" + type.name + "' object does not support the " + (asynchronous ? "asynchronous " : "") + "context manager protocol (missed " + name + " method)");
          const plan = classes.bindAttribute(entry.value, task.value, type);
          task = plan.kind === "value" ? valueTask(plan.value, site, completion) : callTask(plan.callable, plan.args, [], [], site, completion);
          continue;
        }
        if (task.kind === "unary" && ["async-iter", "async-next", "aiter", "anext"].includes(task.operation)) {
          state.temporaries = operationRoots(task);
          const receiver = task.value, acquisition = task.operation === "async-iter" || task.operation === "aiter";
          if (receiver instanceof AsyncGeneratorValue) {
            task = deliver(acquisition ? receiver : allocate(AsyncGeneratorAwaitableValue, receiver, "send"), completion, site);
            continue;
          }
          const name = acquisition ? "__aiter__" : "__anext__";
          const plan = userProtocol(receiver) ? classes.special(receiver, name) : null;
          if (!plan) {
            const type = classes.typeOf(receiver).name;
            if (!task.operation.startsWith("async-"))
              python("TypeError", "'" + type + "' object is not an async " + (acquisition ? "iterable" : "iterator"));
            if (acquisition) python("TypeError", "'async for' requires an object with __aiter__ method, got " + type);
            python("TypeError", "'async for' requires an iterator with __anext__ method, got " + type);
          }
          task = plan.kind === "value" ? callTask(plan.value, [], [], [], site, completion, depth) :
            callTask(plan.callable, plan.args, [], [], site,
              continuation("invoke", {args: [], keywords: [], keywordValues: [], after: completion, depth}), depth);
          continue;
        }
        if (task.kind === "unary" && task.value instanceof AsyncGeneratorAwaitableValue && ["iter", "next"].includes(task.operation)) {
          state.temporaries = operationRoots(task);
          task = task.operation === "iter" ? valueTask(task.value, site, completion) :
            driveAsyncGenerator(task.value, "send", null, site, completion);
          continue;
        }
        if (task.kind === "unary" && task.operation === "async-generator-item") {
          state.temporaries = operationRoots(task);
          python("StopIteration", "", [task.value]);
        }
        if (task.kind === "unary" && task.operation === "async-generator-closed") python("StopIteration", "", []);
        if (task.kind === "unary" && task.operation === "async-generator-ignored-close") python("RuntimeError", "async generator ignored GeneratorExit");
        if (task.kind === "unary" && task.value instanceof AnextAwaitableValue && ["iter", "next"].includes(task.operation)) {
          state.temporaries = operationRoots(task);
          task = task.operation === "iter" ? valueTask(task.value, site, completion) :
            driveAnext(task.value, "send", null, site, completion);
          continue;
        }
        if (task.kind === "unary" && task.operation === "anext-default-exhausted") {
          state.temporaries = operationRoots(task);
          const fallback = task.value;
          const scalar = fallback === null || typeof fallback === "boolean" || typeof fallback === "bigint" || fallback instanceof StringValue;
          python("StopIteration", scalar ? display(fallback) : "", [fallback]);
        }
        if (task.kind === "unary" && task.operation === "async-for-await-failure") {
          state.temporaries = operationRoots(task);
          raiseInvalidAsyncForAwait(completion.awaitable, task.value, completion.synthetic);
        }
        if (task.kind === "unary" && task.operation === "delegate-raise") {
          injectDelegateThrow(task.value, task.completion.legacyArgs); return;
        }
        if (task.kind === "unary" && task.operation === "attribute-error") throw new Raised(task.value);
        if (task.kind === "unary" && task.operation === "list-sort-mutated") python("ValueError", "list modified during sort");
        if (task.kind === "unary" && task.operation === "class-delete-missing") python("NameError", "name is not defined in class namespace");
        if (task.kind === "unary" && task.operation === "match-rest-mapping-required")
          python("TypeError", "'" + classes.typeOf(task.value).name + "' object is not a mapping");
        if (task.kind === "unary" && ["call-keyword-duplicate", "call-mapping-required"].includes(task.operation)) {
          state.temporaries = operationRoots(task);
          python("TypeError", task.operation === "call-keyword-duplicate" ? "Call received multiple values for a keyword argument" : "Argument after ** must be a mapping");
        }
        if (task.kind === "arithmetic") {
          state.temporaries = operationRoots(task);
          const [left, right, modulus = null] = args, inplace = task.operation.startsWith("inplace-"), operation = inplace ? task.operation.slice(8) : task.operation;
          if (operation === "bit-or" && (left instanceof FrameLocalsValue || right instanceof FrameLocalsValue)) {
            if (inplace && left instanceof FrameLocalsValue) {
              if (values.isDict(right) || right instanceof FrameLocalsValue) { task = frameUpdate({receiver: left, source: right, self: true, after: completion}, site); continue; }
              task = arithmeticTask("bit-or", args, site, completion, depth, 0, null, true); continue;
            }
            if (inplace && values.isDict(left)) {
              task = callTask(classes.builtin("dict.__ior__"), [left, right], [], [], site, completion, depth); continue;
            }
            if (left instanceof FrameLocalsValue && (values.isDict(right) || right instanceof FrameLocalsValue) || right instanceof FrameLocalsValue && values.isDict(left)) {
              const receiver = left instanceof FrameLocalsValue ? left : right;
              task = frameSnapshot(receiver, site, continuation("frame-result", {action: "task", task, receiver})); continue;
            }
          }

          if (operation === "bit-or" && !isSetView(left) && (left instanceof ClassNamespaceValue || right instanceof ClassNamespaceValue)) {
            if (inplace && left instanceof ClassNamespaceValue) python("TypeError", "mappingproxy does not support in-place union");
            if (left instanceof ClassNamespaceValue || !userProtocol(left) || task.position > 0) {
              const a = proxyOperand(left), b = proxyOperand(right);
              task = arithmeticTask("bit-or", [a, b], site, proxyRelay(left, right, completion), depth); continue;
            }
          }
          const stem = ARITHMETIC_SLOTS[operation], ordinary = "__" + stem + "__", reflected = "__r" + stem + "__";
          const active = task.active ?? [left, right].reduce((mask, receiver, index) => mask | (userProtocol(receiver) &&
            [ordinary, reflected].some(slot => classes.lookup(classes.checkingType(receiver), slot).found) ? 1 << index : 0), 0);
          if (!inplace && task.order === null && userProtocol(left) && userProtocol(right) &&
              classes.checkingType(left) !== classes.checkingType(right) && classes.checkingType(right).mro.includes(classes.checkingType(left)) &&
              [left, right].every(receiver => [ordinary, reflected].some(slot => classes.hasSlot(classes.checkingType(receiver), slot)))) {
            if (++depth > maxDepth) python("RecursionError", "maximum arithmetic priority depth exceeded");
            const original = arithmeticTask(task.operation, args, site, completion, depth, task.position, null, task.nativeInplace, active);
            task = attributeTask(classes.checkingType(right), reflected, site,
              continuation("arithmetic-order", {task: original, phase: "right", after: completion}), depth); continue;
          }
          const rightFirst = task.order ?? (userProtocol(left) && userProtocol(right) && classes.checkingType(left) !== classes.checkingType(right) &&
            classes.checkingType(right).mro.includes(classes.checkingType(left)) && classes.lookup(classes.checkingType(right), reflected).found &&
            (!classes.lookup(classes.checkingType(left), reflected).found || classes.lookup(classes.checkingType(right), reflected).value !== classes.lookup(classes.checkingType(left), reflected).value));
          const candidates = inplace ? [[left, "__i" + stem + "__", right]] : rightFirst ?
            [[right, reflected, left], [left, ordinary, right]] : [[left, ordinary, right], [right, reflected, left]];
          let position = task.position, plan = null;
          for (; position < candidates.length; position++) {
            charge(1);
            const [receiver, slot] = candidates[position];
            if (!inplace && isSetView(receiver)) {
              if (operation === "bit-and") {
                task = viewIntersection(receiver, candidates[position][2], site, completion, depth);
                break;
              }
              if (["bit-or", "subtract", "bit-xor"].includes(operation)) {
                task = viewSetBinary(operation, left, right, site, completion, depth);
                break;
              }
            }
            if (!userProtocol(receiver) || !inplace && !(active & (receiver === left && slot === ordinary ? 1 : 2)) ||
                !inplace && slot === reflected && userProtocol(left) && userProtocol(right) && classes.checkingType(left) === classes.checkingType(right)) continue;
            plan = classes.special(receiver, slot); if (plan) break;
          }
          if (task.kind !== "arithmetic") continue;
          if (plan) {
            if (++depth > maxDepth) python("RecursionError", "maximum implicit arithmetic dispatch depth exceeded");
            const hookArgs = [candidates[position][2], ...(operation === "power" && modulus !== null ? [modulus] : [])];
            const finish = continuation("arithmetic-result", {operation: task.operation, args, position: position + 1, order: rightFirst, active, nativeInplace: task.nativeInplace, depth, after: completion});
            task = plan.kind === "value" ? callTask(plan.value, hookArgs, [], [], site, finish, depth) :
              callTask(plan.callable, plan.args, [], [], site, continuation("invoke", {args: hookArgs, keywords: [], keywordValues: [], after: finish, depth,
                fallback: inplace ? null : {operation: "arithmetic-next", after: finish, depth}}), depth);
            continue;
          }
          if (inplace) { task = arithmeticTask(operation, args, site, completion, depth, 0, null, true); continue; }
          if (operation === "bit-or" && sourceDisplay() && (left !== null || right !== null) &&
              unionOperand(left) && unionOperand(right)) {
            if (userProtocol(left) || userProtocol(right))
              hard("UNSUPPORTED", "UnsupportedOperationError", "Type unions with custom metaclass equality are outside the adopted profile.");
            task = valueTask(values.typeUnion(left, right, classes.builtin("NoneType")), site, completion); continue;
          }
          if (operation === "add" && (values.isTemplate(left) || values.isTemplate(right))) {
            task = valueTask(values.templateAdd(left, right, item => classes.typeOf(item).name,
              item => classes.payload(item)), site, completion); continue;
          }
          // A native number slot can also be selected through the modulus. A
          // source type with either power override uses the shared Python slot.
          if (operation === "power" && modulus !== null) {
            if (!args.some(value => ["int", "bool", "float", "complex"].includes(values.typeName(classes.payload(value))) &&
                (!userProtocol(value) || ![ordinary, reflected].some(slot => classes.hasSlot(classes.checkingType(value), slot)))))
              python("TypeError", "unsupported operands for ternary power");
            task = valueTask(values.numericCall("pow", args.map(value => classes.payload(value))), site, completion); continue;
          }
          if (task.nativeInplace && operation === "add" && values.isBinary(left) && left.mutable) {
            const source = classes.payload(right);
            task = valueTask(values.concatBytesInPlace(left, source, "bytearray", classes.typeOf(right).name), site, completion);
            continue;
          }
          if (task.nativeInplace && operation === "add" && values.isList(left) && userProtocol(right)) {
            const iterator = classes.lookup(classes.checkingType(right), "__iter__");
            if (iterator.found ? iterator.value !== null : classes.lookup(classes.checkingType(right), "__getitem__").found)
              hard("UNSUPPORTED", "UnsupportedOperationError", "List += with a user iterable requires its own sequence stage.");
          }
          if (task.nativeInplace && operation === "multiply" && values.isBinary(left) && left.mutable) {
            task = bytearrayRepeatTask(left, right, site, completion, depth); continue;
          }
          if (operation === "multiply") {
            const repeatable = value => values.isString(value) || values.isBinary(value) || values.isList(value) || values.isSequenceType(value, "tuple");
            const count = repeatable(left) && userProtocol(right) ? 1 : repeatable(right) && userProtocol(left) ? 0 : -1;
            if (count >= 0 && classes.lookup(classes.checkingType(args[count]), "__index__").found) {
              task = unaryTask("index", args[count], site, continuation("arithmetic-index", {operation: task.nativeInplace ? "inplace-" + operation : operation, args, position: count, order: rightFirst, nativeInplace: task.nativeInplace, depth, after: completion}), depth); continue;
            }
          }
          if (operation === "bit-or" && values.isDict(left) && values.isDict(right)) {
            values.enableNamespace(left); values.enableNamespace(right);
            const result = values.copyDictionary(left); state.temporaries.push(result);
            task = unionNext({left, right, result, size: right.entries.length, serial: -1, after: completion, depth}, site); continue;
          }
          if (classes.payload(left) !== left || classes.payload(right) !== right) {
            task = valueTask(values.binary(operation, classes.payload(left), classes.payload(right)), site, proxyRelay(left, right, completion)); continue;
          }
          python("TypeError", "unsupported operands for " + operation);
        }
        if (task.kind === "consume") {
          state.temporaries = operationRoots(task);
          const {name, receiver} = task, building = ["list", "tuple", "syntax-details"].includes(name);
          const hintOwner = receiver instanceof ProtocolIteratorValue && receiver.kind === "indexed" ? receiver.source : receiver;
          if (name !== "syntax-details" && name === "bytes" && userProtocol(hintOwner) &&
              ["__len__", "__length_hint__"].some(slot => (hintOwner.nativePayload === undefined ? classes.lookup(classes.checkingType(hintOwner), slot).found : classes.hasSlot(classes.checkingType(hintOwner), slot))))
            hard("UNSUPPORTED", "UnsupportedOperationError", "User length hints require a separate construction stage.");
          const result = task.result ?? (building ? values.list([]) : ["bytes", "bytearray"].includes(name) ? values.binaryValue([], true) :
            ["set", "frozenset"].includes(name) ? values.newSet(name === "frozenset") : null);
          state.temporaries.push(result);
          task = unaryTask("iter", receiver, site, continuation("consume-iter", {name, receiver, result,
            hinted: name === "list" || completion?.kind === "bytearray-extend", after: completion, depth}), depth);
          continue;
        }
        if (task.kind === "numeric") {
          state.temporaries = operationRoots(task);
          const name = task.name;
          if (["pow", "divmod"].includes(name) && args.some(userProtocol)) {
            task = arithmeticTask(name === "pow" ? "power" : "divmod", args.slice(0, name === "pow" && args[2] !== null ? 3 : 2), site, completion, depth); continue;
          }
          let position = task.position;
          if (name === "range") {
            while (position < args.length && !userProtocol(args[position])) {
              if (!["bigint", "boolean"].includes(typeof args[position])) python("TypeError", "range() argument cannot be interpreted as an integer");
              position++;
            }
            task = position === args.length ? valueTask(values.range(args), site, completion) :
              unaryTask("index", args[position], site, continuation("numeric-index", {name, args, position, depth, after: completion}), depth);
            continue;
          }
          if (name === "complex" && args.length === 2 && values.isString(args[0])) python("TypeError", "complex() first argument cannot be a string with two arguments");
          if (name === "round" && !userProtocol(args[0]) && !values.isPrimitive(args[0],"int") && !values.isPrimitive(args[0],"float"))
            python("TypeError", "round() argument has no numeric type slot");
          if (name === "int" && args.length === 2) {
            if (userProtocol(args[1])) {
              task = unaryTask("index",args[1],site,continuation("numeric-index",{name,args,position:1,depth,after:completion}),depth); continue;
            }
            task = deliver(values.realConstructor(name,args,true),completion,site); continue;
          }
          if (["bin","oct","hex","chr"].includes(name) && userProtocol(args[0]) ||
              name === "round" && !userProtocol(args[0]) && userProtocol(args[1])) {
            position = name === "round" ? 1 : 0;
            task = unaryTask("index",args[position],site,continuation("numeric-index",{name,args,position,depth,after:completion}),depth); continue;
          }
          if (name === "complex") while (position < args.length && !userProtocol(args[position])) position++;
          const receiver = args[position];
          if (userProtocol(receiver) && ["int","float","complex","abs","round"].includes(name)) {
            charge(1);
            if (++depth > maxDepth) python("RecursionError","maximum implicit numeric dispatch depth exceeded");
            const slots = name === "int" ? ["__int__","__index__"] : name === "float" ? ["__float__","__index__"] :
              name === "complex" ? (position === 0 ? ["__complex__","__float__","__index__"] : ["__float__","__index__"]) : [name === "abs" ? "__abs__" : "__round__"];
            let plan,slot;
            for (slot of slots) { plan = classes.special(receiver,slot); if (plan) break; }
            if (!plan) python("TypeError",name + "() argument has no adopted numeric type slot");
            const hookArgs = name === "round" && args[1] !== null ? [args[1]] : [];
            const finish = continuation("numeric-result",{name,args,position,slot,depth,after:completion});
            task = plan.kind === "value" ? callTask(plan.value,hookArgs,[],[],site,finish,depth) :
              callTask(plan.callable,plan.args,[],[],site,continuation("invoke",{args:hookArgs,keywords:[],keywordValues:[],after:finish,depth}),depth);
            continue;
          }
          let result;
          if (["int","float"].includes(name)) result = values.realConstructor(name,args);
          else if (name === "complex") result = values.complexConstructor(args);
          else if (name === "divmod") {
            const quotient = values.binary("floor-divide",args[0],args[1]);state.temporaries.push(quotient);
            const remainder = values.binary("modulo",args[0],args[1]);state.temporaries.push(remainder);
            result = values.tuple([quotient,remainder]);
          } else result = values.numericCall(name,args);
          task = deliver(result,completion,site); continue;
        }
        if (task.kind === "dict-build") {
          state.temporaries = operationRoots(task);
          task = task.position >= task.parts.length ? valueTask(task.receiver, site, completion) :
            dictionaryTask(task.receiver, task.parts[task.position], site, continuation("dict-build", {receiver: task.receiver,
              parts: task.parts, position: task.position, depth, after: completion}), depth, "set", task.parts[task.position + 1]);
          continue;
        }
        if (task.kind === "dict") {
          state.temporaries = operationRoots(task);
          if (task.hash === null) { task = unaryTask("hash", task.key, site, continuation("dict-hash", {...task, after: completion}), depth); continue; }
          let position = task.position;
          for (; position < task.receiver.entries.length; position++) {
            charge(1);
            const entry = task.receiver.entries[position];
            if (values.dictionaryEntryHash(entry) !== task.hash) continue;
            if (entry.key === task.key) break;
            if (depth >= maxDepth) python("RecursionError", "maximum dictionary key comparison depth exceeded");
            const finish = continuation("dict-key", {...task, position, version: task.receiver.version,
              layoutVersion: task.receiver.layoutVersion, slot: entry.position, candidate: entry.key, after: completion});
            task = compareTask("equal", entry.key, task.key, site, finish, depth + 1); break;
          }
          if (task.kind === "compare") continue;
          task = finishDictionary(task, site, position < task.receiver.entries.length ? position : -1); continue;
        }
        if (task.kind === "compare") {
          state.temporaries.push(...operationRoots(task));
          let {left, right} = task;
          const {operation, position} = task;
          if (classes.isPythonMethod(left) && classes.isPythonMethod(right) && ["equal", "not-equal"].includes(operation)) {
            task = methodCompare(left, right, operation === "not-equal", site, completion, depth); continue;
          }
          if (left instanceof FrameLocalsValue && right instanceof FrameLocalsValue && ["equal", "not-equal"].includes(operation)) {
            task = valueTask(operation === "equal" ? left.frame === right.frame : left.frame !== right.frame, site, completion); continue;
          }
          if (left instanceof FrameLocalsValue && values.isDict(right) || right instanceof FrameLocalsValue && values.isDict(left)) {
            const receiver = left instanceof FrameLocalsValue ? left : right;
            task = frameSnapshot(receiver, site, continuation("frame-result", {action: "task", task, receiver})); continue;
          }
          const ordering = Object.hasOwn(ORDERING_SLOTS, operation);
          if (left instanceof ClassNamespaceValue || right instanceof ClassNamespaceValue) {
            if (left instanceof ClassNamespaceValue || !userProtocol(left) || position > 0) {
              const a = proxyOperand(left), b = proxyOperand(right);
              if (values.isDict(a)) values.enableNamespace(a);
              if (values.isDict(b)) values.enableNamespace(b);
              task = compareTask(operation, a, b, site, proxyRelay(left, right, completion), depth); continue;
            }
          }
          if (isSetView(left) || isSetView(right)) {
            const receiver = isSetView(left) ? left : right, other = receiver === left ? right : left;
            if (!userProtocol(other) || receiver === left || position > 0) {
              const slot = ordering && receiver !== left ? NATIVE_COMPARISONS[ORDERING_SLOTS[operation][1]] : operation;
              const comparison = viewComparison(slot, receiver, other, site, completion, depth);
              if (comparison !== null) { task = comparison; continue; }
              if (!userProtocol(other) && !ordering) { task = valueTask(operation === "not-equal", site, completion); continue; }
              if (!userProtocol(other) || position >= 2) {
                if (!ordering) { task = valueTask(operation === "not-equal", site, completion); continue; }
                const symbol = {less: "<", "less-equal": "<=", greater: ">", "greater-equal": ">="}[operation];
                python("TypeError", "'" + symbol + "' not supported between instances of '" +
                  classes.typeOf(left).name + "' and '" + classes.typeOf(right).name + "'");
              }
            }
          }
          if (!ordering && values.isSet(left) && values.isSet(right)) { left = left.storage; right = right.storage; }
          if (!(userProtocol(left) || userProtocol(right))) {
            if (values.sameSequenceKind(left, right)) {
              const a = values.comparisonSequence(left), b = values.comparisonSequence(right);
              task = !ordering && a.length !== b.length ? valueTask(operation === "not-equal", site, completion) :
                sequenceNext({left, right, operation, after: completion, depth}, site); continue;
            }
            if (values.isSlice(left) || values.isSlice(right)) {
              if (ordering) python("TypeError", "Ordering is not supported between these values");
              task = deliver(operation === "not-equal", completion, site); continue;
            }
            if (!ordering && values.isDict(left) && values.isDict(right)) {
              task = left.entries.length !== right.entries.length ? valueTask(operation === "not-equal", site, completion) :
                dictionaryNext({left, right, operation, after: completion, depth, version: left.version, otherVersion: right.version}, site); continue;
            }
            task = deliver(values.binary(operation, left, right), completion, site); continue;
          }
          const reflected = userProtocol(left) && userProtocol(right) && classes.checkingType(left) !== classes.checkingType(right) && classes.checkingType(right).mro.includes(classes.checkingType(left));
          const candidates = reflected ? [[right, left, 1], [left, right, 0]] : [[left, right, 0], [right, left, 1]];
          if (position >= candidates.length) {
            if (ordering) python("TypeError", "Ordering is not supported between these values");
            if (left instanceof StringValue && classes.payload(right) instanceof StringValue ||
                right instanceof StringValue && classes.payload(left) instanceof StringValue) {
              const equal = values.equal(classes.payload(left), classes.payload(right));
              task = deliver(operation === "equal" ? equal : !equal, completion, site); continue;
            }
            task = deliver(operation === "equal" ? left === right : left !== right, completion, site); continue;
          }
          const [receiver, other, direction] = candidates[position];
          if (!userProtocol(receiver)) { task = compareTask(operation, left, right, site, completion, depth, position + 1); continue; }
          if (depth >= maxDepth) python("RecursionError", "maximum implicit comparison dispatch depth exceeded");
          const fallback = {operation: "compare-next", comparison: operation, left, right, position: position + 1, after: completion, depth};
          let plan, invert = false;
          try {
            plan = classes.special(receiver, ordering ? ORDERING_SLOTS[operation][direction] : operation === "equal" ? "__eq__" : "__ne__");
            if (!plan && operation === "not-equal") { invert = true; plan = classes.special(receiver, "__eq__"); }
          } catch (error) {
            const recovery = error instanceof Raised && bindingRecovery(error.value, {fallback}, site);
            if (!recovery) throw error;
            task = recovery; continue;
          }
          if (!plan) {
            task = !ordering && receiver === other ? valueTask(operation === "equal", site, completion) :
              compareTask(operation, left, right, site, completion, depth, position + 1); continue;
          }
          const finish = continuation(invert ? "ne-result" : "compare-result", {operation, left, right, position, depth, after: completion});
          task = plan.kind === "value" ? callTask(plan.value, [other], [], [], site, finish, depth + 1) :
            callTask(plan.callable, plan.args, [], [], site, continuation("invoke", {args: [other], keywords: [], keywordValues: [], after: finish, depth: depth + 1, fallback}), depth + 1);
          continue;
        }
        if (task.kind === "contains") {
          if (task.receiver instanceof FrameLocalsValue) { task = frameLookup(task.receiver, task.key, "contains", null, null, false, site, completion); continue; }

          state.temporaries.push(...operationRoots(task));
          let {receiver, key} = task;
          if (receiver instanceof DictionaryViewValue) {
            if (receiver.kind === 0) { task = dictionaryTask(receiver.dictionary, key, site, continuation("relay", {receiver, after: completion}), depth, "contains"); continue; }
            if (receiver.kind === 2) {
              const pair = classes.payload(key);
              if (!values.isSequenceType(pair, "tuple") || pair.items.length !== 2) { task = valueTask(false, site, completion); continue; }
              task = dictionaryTask(receiver.dictionary, pair.items[0], site, continuation("view-item", {receiver, key, depth, after: completion}), depth, "probe"); continue;
            }
            task = unaryTask("iter", receiver, site, continuation("search-iter", {receiver, key, after: completion, depth}), depth); continue;
          }
          if (receiver instanceof ClassNamespaceValue) {
            const owner = protocolProxyOwner(receiver), after = continuation("relay", {receiver, after: completion});
            task = owner ? containsTask(owner, key, site, after, depth) :
              dictionaryTask(values.classNamespaceDictionary(receiver), key, site, after, depth, "contains");
            continue;
          }
          if (values.isBinary(receiver) && userProtocol(key)) {
            task = unaryTask("index", key, site, continuation("binary-member", {receiver, after: completion}), depth); continue;
          }
          if (values.isSet(receiver)) {
            key = values.setLookupKey(key); state.temporaries.push(key);
            task = dictionaryTask(receiver.storage, key, site, completion, depth, "contains"); continue;
          }
          if (values.dictionaryNeedsProtocol(receiver, key)) { task = dictionaryTask(receiver, key, site, completion, depth, "contains"); continue; }
          if (task.search || values.isIterator(receiver) || values.isView(receiver) || values.isRange(receiver) && userProtocol(key)) {
            task = unaryTask("iter", receiver, site, continuation("search-iter", {receiver, key, after: completion, depth}), depth); continue;
          }
          if (!userProtocol(receiver)) {
            if (values.comparisonSequence(receiver) !== null) { task = containsTask(receiver, key, site, completion, depth, true); continue; }
            task = deliver(values.contains(key, receiver), completion, site); continue;
          }
          charge(1);
          if (++depth > maxDepth) python("RecursionError", "maximum implicit membership dispatch depth exceeded");
          const fallback = {operation: "contains-search", receiver, key, after: completion, depth};
          let plan;
          try { plan = classes.special(receiver, "__contains__"); }
          catch (error) {
            const recovery = error instanceof Raised && bindingRecovery(error.value, {fallback}, site);
            if (!recovery) throw error;
            task = recovery; continue;
          }
          if (!plan) { task = containsTask(receiver, key, site, completion, depth, true); continue; }
          const finish = continuation("contains-result", {receiver, key, after: completion, depth});
          task = plan.kind === "value" ? callTask(plan.value, [key], [], [], site, finish, depth) :
            callTask(plan.callable, plan.args, [], [], site, continuation("invoke", {args: [key], keywords: [], keywordValues: [], after: finish, depth, fallback}), depth);
          continue;
        }
        if (task.kind === "item" || task.kind === "slice") {
          state.temporaries.push(...operationRoots(task));
          const {receiver, operation, item} = task;
          if (receiver instanceof FrameLocalsValue) {
            const key = task.kind === "slice" ? values.sliceKey(...task.parts) : task.key; state.temporaries.push(key);
            task = frameLookup(receiver, key, operation === "get" ? "read" : operation, item, null, false, site, completion); continue;
          }
          if (receiver instanceof ClassNamespaceValue) {
            if (operation !== "get") python("TypeError", "Class namespace views do not support item mutation");
            const owner = protocolProxyOwner(receiver);
            if (owner) {
              const key = task.kind === "slice" ? values.sliceKey(...task.parts) : task.key;
              task = itemTask(owner, key, site, continuation("relay", {receiver, after: completion}), depth);
              continue;
            }
            if (task.kind === "slice") hard("UNSUPPORTED", "UnsupportedOperationError", "Slice namespace keys require their own stage.");
            task = dictionaryTask(values.classNamespaceDictionary(receiver), task.key, site, continuation("relay", {receiver, after: completion}), depth); continue;
          }
          if (values.isView(receiver)) {
            values.liveView(receiver);
            if (operation !== "get" && receiver.readonly) python("TypeError", "cannot modify read-only memory");
            if (operation === "delete") python("TypeError", "cannot delete memory");
          }
          if (task.kind === "slice") {
            if (userProtocol(receiver)) {
              const key = values.sliceKey(...task.parts); state.temporaries.push(key);
              task = itemTask(receiver, key, site, completion, depth, operation, item);
            } else if (operation === "set" && values.isView(receiver)) {
              const source = classes.payload(item);
              if (!values.isBinary(source) && !values.isView(source))
                python("TypeError", "a bytes-like object is required, not '" + classes.typeOf(item).name + "'");
              const borrow = values.borrowView(source);
              task = sliceNext(receiver, task.parts, 0, site, completion, depth, operation, borrow);
            } else task = sliceNext(receiver, task.parts, 0, site, completion, depth, operation, item);
            continue;
          }
          const {key} = task;
          if (values.dictionaryNeedsProtocol(receiver, key)) { task = dictionaryTask(receiver, key, site, completion, depth, operation, item); continue; }
          if (operation === "get" && receiver instanceof ClassValue &&
              (!receiver.metaclass || !classes.hasSlot(receiver.metaclass, "__getitem__"))) {
            const collectionABCs = ["pattern-abcs/1", "spatial-ui-renderer/1"].includes(moduleContext?.libraryProfile) &&
              moduleContext.module("collections.abc");
            if (collectionABCs && receiver === environmentCell(collectionABCs.environment, "Mapping")?.value) {
              const alias = values.genericAlias(receiver, key, value => classes.isType(value));
              task = valueTask(alias, site, completion); continue;
            }
            if (collectionABCs && receiver === environmentCell(collectionABCs.environment, "Callable")?.value) {
              task = callTask(classes.builtin("_abc_callable_alias"), [receiver, key], [], [], site, completion, depth);
              continue;
            }
            const subscription = genericClassSubscription(receiver, key, site, completion, depth);
            if (subscription) { task = subscription; continue; }
          }
          if (userProtocol(receiver)) {
            charge(1);
            if (++depth > maxDepth) python("RecursionError", "maximum implicit item dispatch depth exceeded");
            const slot = {get: "__getitem__", set: "__setitem__", delete: "__delitem__"}[operation];
            const plan = classes.special(receiver, slot);
            if (!plan) {
              if (operation === "get" && !classes.isType(receiver)) nonSubscriptable(receiver);
              python("TypeError", "Instance has no " + slot + " type slot");
            }
            const finish = continuation(operation === "get" ? "relay" : "item-result", {receiver, after: completion});
            const args = operation === "set" ? [key, item] : [key];
            if (plan.kind === "value") task = callTask(plan.value, args, [], [], site, finish, depth);
            else task = callTask(plan.callable, plan.args, [], [], site,
              continuation("invoke", {args, keywords: [], keywordValues: [], after: finish, depth}), depth);
          } else if (values.isSlice(key) && (operation === "get" ? values.isSequence(receiver) : values.isList(receiver) || values.isView(receiver) || values.isBinary(receiver))) {
            task = sliceTask(receiver, [key.start, key.stop, key.step], site, completion, depth, operation, item);
          } else if (operation === "delete" && values.isBinary(receiver) && userProtocol(key)) {
            if (!receiver.mutable) python("TypeError", "'bytes' object doesn't support item deletion");
            const type = classes.typeOf(key);
            if (typeof classes.payload(key) !== "bigint" && !classes.hasSlot(type, "__index__"))
              python("TypeError", "bytearray indices must be integers or slices, not " + type.name);
            task = unaryTask("index", key, site,
              continuation("bytearray-delete-index", {receiver, keyType: type.name, after: completion}), depth);
          } else if (userProtocol(key) && values.isSequence(receiver)) {
            task = unaryTask("index", key, site, continuation("index-key", {receiver, key, after: completion, depth, operation, item}), depth);
          } else if (operation === "set" && (values.isBinary(receiver) && receiver.mutable || values.isView(receiver) && !receiver.readonly) && userProtocol(item)) {
            task = unaryTask("index", item, site, continuation("byte-assignment", {receiver, key, after: completion}), depth);
          } else if (operation === "get" && !values.isSequence(receiver) && !values.isDict(receiver) && !classes.isType(receiver)) {
            nonSubscriptable(receiver);
          } else task = deliver(operation === "get" ? values.binary("getitem", receiver, key) :
            operation === "set" ? values.set(receiver, key, item) : values.binary("dict-delete", receiver, key), completion, site);
          continue;
        }
        if (task.kind === "value") { task = deliver(task.value, completion, site); continue; }
        if (task.kind === "unary") {
          if (task.value instanceof FrameLocalsValue && ["len", "truth", "not", "iter"].includes(task.operation)) {
            const entries = frameEntries(task.value); state.temporaries.push(...entries.flat());
            if (task.operation === "iter") { const keys = values.list(entries.map(([key]) => key)); state.temporaries.push(keys); task = valueTask(values.iterator(keys), site, completion); }
            else task = valueTask(task.operation === "len" ? values.int(BigInt(entries.length)) : task.operation === "not" ? entries.length === 0 : entries.length !== 0, site, completion);
            continue;
          }

          const {operation, value, optionalLength} = task;
          if (operation === "index" && typeof value?.nativePayload === "bigint") { task = valueTask(value.nativePayload, site, continuation("relay", {receiver: value, after: completion})); continue; }
          state.temporaries.push(...operationRoots(task));
          if (value instanceof ClassNamespaceValue && ["len", "iter", "hash", "truth", "not", "repr", "str"].includes(operation)) {
            const owner = protocolProxyOwner(value);
            if (owner) {
              if (++depth > maxDepth) python("RecursionError", "maximum mapping proxy dispatch depth exceeded");
              const fields = {receiver: value, after: completion};
              if (operation === "truth" || operation === "not")
                task = unaryTask("len", owner, site, continuation("protocol-result", {...fields, operation, slot: "__len__", depth}), depth);
              else
                task = unaryTask(operation, owner, site, continuation(operation === "repr" ? "proxy-repr" : "relay", fields), depth);
              continue;
            }
          }
          if (operation === "binary-hex-len-error")
            python("TypeError", "object of type '" + classes.typeOf(value).name + "' has no len()");
          if (operation === "set-invalid-source")
            python("TypeError", "'" + classes.typeOf(value).name + "' object is not iterable");
          if (operation === "bytearray-extend-invalid")
            python("TypeError", "can't extend bytearray with " + classes.typeOf(value).name);
          if (operation === "bytearray-slice-invalid")
            python("TypeError", "cannot convert '" + classes.typeOf(value).name + "' object to bytearray");
          if (operation === "vars-missing") python("TypeError", "vars() argument must have a __dict__ attribute");
          if (operation === "property-name-missing") python("AttributeError", "'property' object has no attribute '__name__'");
          if (["hash", "hash-unhashable"].includes(operation)) {
            if (operation === "hash-unhashable") python("TypeError", "unhashable type");
            if (classes.isPythonMethod(value)) {
              if (depth >= maxDepth) python("RecursionError", "maximum method hash depth exceeded");
              task = unaryTask("hash", value.callable, site, continuation("native-method-hash", {receiver: value, after: completion}), depth + 1); continue;
            }
            if (values.hashParts(value) !== null && values.needsOwnedHash(value)) {
              if (depth >= maxDepth) python("RecursionError", "maximum sequence hash depth exceeded");
              task = hashNext(value, 0, 14695981039346656037n, site, completion, depth); continue;
            }
            if (!userProtocol(value)) { task = deliver(values.pythonHash(value), completion, site); continue; }
            if (++depth > maxDepth) python("RecursionError", "maximum implicit hash dispatch depth exceeded");
            const fallback = {operation: "hash-unhashable", receiver: value, after: completion, depth};
            let plan;
            try { plan = classes.special(value, "__hash__"); }
            catch (error) {
              const recovery = error instanceof Raised && bindingRecovery(error.value, {fallback}, site);
              if (!recovery) throw error;
              task = recovery; continue;
            }
            if (!plan || plan.kind === "value" && plan.value === null) python("TypeError", "unhashable type");
            const finish = continuation("hash-result", {receiver: value, after: completion});
            task = plan.kind === "value" ? callTask(plan.value, [], [], [], site, finish, depth) :
              callTask(plan.callable, plan.args, [], [], site, continuation("invoke", {args: [], keywords: [], keywordValues: [], after: finish, depth, fallback}), depth);
            continue;
          }
          if (["iter", "iter-indexed", "next", "iterator-stop"].includes(operation)) {
            if (operation === "iterator-stop") python("StopIteration", "");
            if (value instanceof CoroutineIteratorValue) {
              task = operation === "iter" ? deliver(value, completion, site) : resumeGenerator(value.coroutine, "send", null, site, completion);
              continue;
            }
            if (value instanceof CoroutineValue) python("TypeError", operation === "next" ?
              "'coroutine' object is not an iterator" : "'coroutine' object is not iterable");
            if (value instanceof GeneratorValue) {
              if (operation === "iter") { task = deliver(value, completion, site); continue; }
              resumeGenerator(value, "send", null, site, completion); return;
            }
            if (value instanceof LazyIteratorValue) {
              if (operation === "iter") { task = deliver(value, completion, site); continue; }
              if (++depth > maxDepth) python("RecursionError", "maximum implicit iteration dispatch depth exceeded");
              task = lazy.next(value, site, completion, depth); continue;
            }
            if (value instanceof ProtocolIteratorValue) {
              if (operation === "iter") { task = deliver(value, completion, site); continue; }
              if (value.exhausted) python("StopIteration", "");
              if (value.kind === "reverse") {
                if (value.index < 0n) { exhaust(value); python("StopIteration", ""); }
                task = itemTask(value.source, value.index, site, continuation("reverse-item", {receiver: value, index: value.index, after: completion}), depth);
                continue;
              }
              const finish = continuation(value.kind === "indexed" ? "indexed-result" : "callable-result", {receiver: value, after: completion});
              task = value.kind === "indexed" ? itemTask(value.source, value.index, site, finish, depth) :
                callTask(value.source, [], [], [], site, finish, depth);
              continue;
            }
            if (!userProtocol(value)) { task = deliver(values.unary(operation, value), completion, site); continue; }
            charge(1);
            if (++depth > maxDepth) python("RecursionError", "maximum implicit iteration dispatch depth exceeded");
            if (operation === "iter-indexed") {
              if (!classes.lookup(classes.checkingType(value), "__getitem__").found) {
                if (setSourceAcquisition(completion))
                  python("TypeError", "'" + classes.typeOf(value).name + "' object is not iterable");
                python("TypeError", "Instance is not iterable");
              }
              task = deliver(allocate(ProtocolIteratorValue, "indexed", value), completion, site); continue;
            }
            const slot = operation === "iter" ? "__iter__" : "__next__";
            const fallback = operation === "iter" ? {operation: "iter-indexed", receiver: value, after: completion, depth} : null;
            let plan;
            try { plan = classes.special(value, slot); }
            catch (error) {
              const recovery = error instanceof Raised && bindingRecovery(error.value, {fallback}, site);
              if (!recovery) throw error;
              task = recovery; continue;
            }
            if (!plan) {
              if (operation === "next") python("TypeError", "Instance is not an iterator");
              task = unaryTask("iter-indexed", value, site, completion, depth); continue;
            }
            if (operation === "iter" && plan.kind === "value" && plan.value === null && setSourceAcquisition(completion))
              python("TypeError", "'" + classes.typeOf(value).name + "' object is not iterable");
            const finish = continuation(operation === "iter" ? "iter-result" : "relay", {receiver: value, after: completion});
            task = plan.kind === "value" ? callTask(plan.value, [], [], [], site, finish, depth) :
              callTask(plan.callable, plan.args, [], [], site, continuation("invoke", {args: [], keywords: [], keywordValues: [], after: finish, depth, fallback}), depth);
            continue;
          }
          if (operation === "index") {
            const indexError = completion?.kind === "slice-method-bound" || viewSliceBound(completion) ? SLICE_INDEX_ERROR :
              exactIndexError(completion) ?
                "'" + classes.typeOf(value).name + "' object cannot be interpreted as an integer" : null;
            if (!userProtocol(value)) {
              if (typeof value !== "bigint" && typeof value !== "boolean") python("TypeError", indexError ?? "An integer index is required");
              task = deliver(typeof value === "boolean" ? values.int(BigInt(value)) : value, completion, site); continue;
            }
            charge(1);
            if (++depth > maxDepth) python("RecursionError", "maximum implicit index dispatch depth exceeded");
            const plan = classes.special(value, "__index__");
            if (!plan) python("TypeError", indexError ?? "Instance has no integer-index type slot");
            if (indexError && plan.kind === "value" && plan.value === null)
              python("TypeError", "'NoneType' object is not callable");
            const finish = continuation("index-result", {receiver: value, after: completion});
            if (plan.kind === "value") task = callTask(plan.value, [], [], [], site, finish, depth);
            else task = callTask(plan.callable, plan.args, [], [], site,
              continuation("invoke", {args: [], keywords: [], keywordValues: [], after: finish, depth}), depth);
            continue;
          }
          if (["repr", "str", "repr-raw", "repr-default", "repr-unbound"].includes(operation)) {
            if (operation === "repr-default" || operation === "repr-unbound") {
              if (completion?.kind === "match-mapping-duplicate") {
                task = valueTask(null, site, completion); continue;
              }
              if (!sourceDisplay() || !(value instanceof InstanceValue || value instanceof ExceptionValue))
                hard("UNSUPPORTED", "UnsupportedOperationError", "This default representation is outside the adopted source instance profile.");
              task = objectRepr(value, site, completion, operation === "repr-default"); continue;
            }
            if (operation !== "str" && sourceDisplay() && value instanceof ExceptionValue && !value.type) {
              task = exceptionRepr(value, site, completion, depth); continue;
            }
            if (operation === "str" && value instanceof ExceptionValue && !value.type) {
              if (matchesException(value.name, "SyntaxError")) { task = syntaxMessage(value, site, completion, depth); continue; }
              if (value.name === "UnicodeTranslateError") { task = translateMessage(value, site, completion, depth); continue; }
              if (["UnicodeEncodeError", "UnicodeDecodeError"].includes(value.name)) { task = codecMessage(value, site, completion, depth); continue; }
              task = exceptionString(value, site, completion, depth, matchesException(value.name, "ImportError") ? "ImportError" : value.name); continue;
            }
            if (nativeClassDisplay(value) || typeExpressionType(value) || templateType(value)) {
              const module = TYPE_EXPRESSION_MODULES[value.name] ?? (templateType(value) ? "string.templatelib" : "builtins");
              const name = module === "builtins" ? value.name : module + "." + value.name;
              task = valueTask(values.string(Array.from("<class '" + name + "'>",
                char => char.codePointAt(0))), site, completion); continue;
            }
            if (value instanceof GenericAliasValue || value instanceof UnionValue || value instanceof TypeAliasValue || value instanceof TypeVarValue || value instanceof ParamSpecPartValue || value instanceof NoDefaultValue) {
              task = valueTask(values.repr(value), site, completion); continue;
            }
            if (values.isTemplateValue(value)) {
              if (++depth > maxDepth) python("RecursionError", "maximum template representation depth exceeded");
              const items = values.isTemplate(value) ? value.strings :
                values.tuple([value.value, value.expression, value.conversion, value.format_spec]);
              task = unaryTask("repr", items, site, continuation("template-repr", {receiver: value, depth, after: completion}), depth);
              continue;
            }
            if (!userProtocol(value)) {
              if (containerDisplay(value)) { task = representContainer(value, site, completion, depth); continue; }
              if ((values.isFloat(value) || values.isComplex(value)) && !sourceDisplay()) display(value);
              const result = operation !== "str" ? values.repr(value) :
                values.text(value) !== null ? value : values.string(Array.from(display(value), char => char.codePointAt(0)));
              task = deliver(result, completion, site); continue;
            }
            charge(1);
            if (++depth > maxDepth) python("RecursionError", "maximum implicit formatting dispatch depth exceeded");
            let slot = operation === "str" ? "__str__" : "__repr__", plan;
            try {
              plan = classes.special(value, slot);
              if (!plan && slot === "__str__") { slot = "__repr__"; plan = classes.special(value, slot); }
            } catch (error) {
              if (!(error instanceof Raised) || slot !== "__repr__" || error.value.name !== "AttributeError") throw error;
              task = unaryTask("repr-unbound", value, site, completion, depth); continue;
            }
            if (!plan) { task = unaryTask("repr-default", value, site, completion, depth); continue; }
            const finish = operation === "repr-raw" ? completion :
              continuation("format-result", {receiver: value, slot: operation === "str" ? "__str__" : slot, after: completion});
            if (plan.kind === "value") task = callTask(plan.value, [], [], [], site, finish, depth);
            else task = callTask(plan.callable, plan.args, [], [], site, continuation("invoke", {args: [], keywords: [],
              keywordValues: [], after: finish, depth, fallback: slot === "__repr__" ?
                {operation: "repr-unbound", receiver: value, after: completion, depth} : null}), depth);
            continue;
          }
          if (userProtocol(value) && ["negative", "positive", "invert"].includes(operation)) {
            const slot = {negative: "__neg__", positive: "__pos__", invert: "__invert__"}[operation], plan = classes.special(value, slot);
            if (!plan) python("TypeError", "bad operand type for unary " + operation);
            if (++depth > maxDepth) python("RecursionError", "maximum implicit arithmetic dispatch depth exceeded");
            const finish = continuation("relay", {receiver: value, after: completion});
            task = plan.kind === "value" ? callTask(plan.value, [], [], [], site, finish, depth) :
              callTask(plan.callable, plan.args, [], [], site, continuation("invoke", {args: [], keywords: [], keywordValues: [], after: finish, depth}), depth); continue;
          }
          if (!userProtocol(value) || !["len", "truth", "not"].includes(operation)) {
            task = deliver(values.unary(operation, value), completion, site); continue;
          }
          charge(1);
          if (!optionalLength && ++depth > maxDepth) python("RecursionError", "maximum implicit protocol dispatch depth exceeded");
          let slot = operation === "len" || optionalLength ? "__len__" : "__bool__";
          const fallback = operation === "len" ? null : {operation, receiver: value, after: completion, depth,
            missing: optionalLength ? "true" : "length"};
          let plan;
          try { plan = classes.special(value, slot); }
          catch (error) {
            const recovery = error instanceof Raised && bindingRecovery(error.value, {fallback}, site);
            if (!recovery) throw error;
            task = recovery; continue;
          }
          if (!plan && slot === "__bool__") { slot = "__len__"; plan = classes.special(value, slot); }
          if (!plan) {
            if (operation === "len") python("TypeError", "Instance has no length type slot");
            task = deliver(operation !== "not", completion, site); continue;
          }
          const finish = optionalLength ? continuation("optional-truth", {operation, receiver: value, after: completion, depth}) :
            continuation("protocol-result", {operation, slot, receiver: value, after: completion, depth});
          if (plan.kind === "value") task = callTask(plan.value, [], [], [], site, finish, depth);
          else task = callTask(plan.callable, plan.args, [], [], site, continuation("invoke", {args: [], keywords: [],
            keywordValues: [], after: finish, depth, fallback: slot === "__bool__" || optionalLength ? fallback : null}), depth);
          continue;
        }
        state.temporaries.push(...operationRoots(task));
        const inPlaceSortKey = completion?.kind === "sort-key" && completion.after?.kind === "sort-inplace";
        if (callable instanceof BoundMethodValue || callable instanceof MethodWrapperValue && callable.kind === "staticmethod" || classes.isInstance(callable)) {
          charge(1);
          if (classes.isInstance(callable)) {
            if (++depth > maxDepth) python("RecursionError", "maximum implicit call dispatch depth exceeded");
            const plan = classes.special(callable, "__call__");
            if (!plan) {
              if (inPlaceSortKey) python("TypeError", "'" + classes.typeOf(callable).name + "' object is not callable");
              python("TypeError", "Instance has no callable type slot");
            }
            completion = continuation("relay", {after: completion, receiver: callable});
            if (plan.kind === "value") task = callTask(plan.value, args, keywords, keywordValues, site, completion, depth);
            else task = callTask(plan.callable, plan.args, [], [], site, continuation("invoke", {args, keywords, keywordValues, after: completion, depth}), depth);
          } else {
            if (callable instanceof BoundMethodValue) args = [callable.receiver, ...args];
            task = callTask(callable.callable, args, keywords, keywordValues, site, completion, depth);
          }
          continue;
        }
        if (callable instanceof PropertyAccessorValue) {
          if (args.length !== 1 || keywords.length) python("TypeError", "Property accessor copy requires one positional value.");
          task = propertyTask(classes.propertyCopyArguments(callable.property, callable.name, args[0]), callable.property, site, completion, depth); continue;
        }
        if (callable instanceof GenericAliasValue && callable.origin instanceof ClassValue) {
          task = callTask(callable.origin, args, keywords, keywordValues, site,
            continuation("generic-instance", {receiver: callable, after: completion}), depth);
          continue;
        }
        if (callable instanceof ClassValue) {
          if (task.kind !== "construct" && callable.metaclass && classes.hasSlot(callable.metaclass, "__call__")) {
            if (++depth > maxDepth) python("RecursionError", "maximum metaclass call dispatch depth exceeded");
            const item = classes.lookup(callable.metaclass, "__call__"), plan = classes.bindAttribute(item.value, callable, callable.metaclass);
            const target = continuation("relay", {receiver: callable, after: completion});
            task = plan.kind === "value" ? callTask(plan.value, args, keywords, keywordValues, site, target, depth) :
              callTask(plan.callable, plan.args, [], [], site, continuation("invoke", {args, keywords, keywordValues, after: target, depth}), depth);
            continue;
          }
          const customNew = classes.hasSlot(callable, "__new__");
          if (customNew || classes.isMetaclass(callable) || NATIVE_SUBCLASS_BASES.includes(classes.layoutFamily(callable))) {
            if (++depth > maxDepth) python("RecursionError", "maximum constructor dispatch depth exceeded");
            let item = classes.lookup(callable, "__new__");
            if (!customNew && classes.isMetaclass(callable) && item.value instanceof BuiltinValue && item.value.name === "object.__new__")
              item = {found: true, value: classes.builtin("type.__new__")};
            if (!customNew && callable.mro.some(base => base instanceof BuiltinValue && base.name === "BaseExceptionGroup"))
              item = {found: true, value: classes.builtin("BaseExceptionGroup.__new__")};
            const plan = classes.bindAttribute(item.value, null, callable);
            const target = continuation("new-result", {type: callable, args, keywords, keywordValues, after: completion, depth});
            const positional = [callable, ...args];
            task = plan.kind === "value" ? callTask(plan.value, positional, keywords, keywordValues, site, target, depth) :
              callTask(plan.callable, plan.args, [], [], site, continuation("invoke", {args: positional, keywords, keywordValues, after: target, depth}), depth);
            continue;
          }
          requireConcreteObject(callable);
          const instance = classes.instance(callable); state.temporaries.push(instance);
          task = initialize(instance, args, keywords, keywordValues, site, completion, depth); continue;
        }
        if (callable instanceof FunctionValue) {
          const bindings = bind(callable, args, keywords, keywordValues);
          if (bindings.pendingDefaults) {
            task = functionDefaultsNext({receiver: callable, dictionary: callable.keywordDefaults, names: bindings.pendingDefaults,
              keys: [...bindings.keys()], items: [...bindings.values()], position: 0, after: completion}, site);
            if (task === null) return;
            continue;
          }
          const suspended = suspendedType(callable.pool.code.functions[callable.index]);
          if (suspended) {
            task = deliver(makeSuspended(suspended, callable, bindings, site), completion, site); continue;
          }
          enter(callable, bindings, site, completion); return;
        }
        if (callable instanceof BuiltinValue) {
          if (callable.name === "Template") {
            if (keywords.length) python("TypeError", "Template.__new__ only accepts *args arguments");
            task = valueTask(values.template(args, value => classes.payload(value),
              value => classes.typeOf(value).name), site, completion); continue;
          }
          if (callable.name === "Interpolation") {
            task = valueTask(interpolationConstructor(args, keywords, keywordValues), site, completion); continue;
          }
          if (callable.name === "TemplateIter") python("TypeError", "cannot create 'string.templatelib.TemplateIter' instances");
          if (callable.name === "_spatial_utf8_length") {
            if (args.length !== 1 || keywords.length || !(args[0] instanceof StringValue))
              python("TypeError", "expected text for the UTF-8 length");
            const text = args[0];
            task = valueTask(values.encodeText(text, undefined, undefined, false, text, true), site, completion); continue;
          }
          if (callable.name === "_json_quote") {
            if (args.length !== 1 || keywords.length || !(args[0] instanceof StringValue))
              python("TypeError", "expected text to quote");
            task = valueTask(values.jsonQuote(args[0]), site, completion); continue;
          }
          if (callable.name === "_json_basic_quote") {
            if (args.length !== 2 || keywords.length || !(args[0] instanceof StringValue) || typeof args[1] !== "boolean")
              python("TypeError", "JSON quoting requires text and an ASCII flag");
            task = valueTask(values.jsonQuote(args[0], args[1]), site, completion); continue;
          }
          if (callable.name === "_random_seed_state") {
            const seed = classes.payload(args[0]);
            if (args.length !== 1 || keywords.length || typeof seed !== "bigint" && typeof seed !== "boolean")
              python("NotImplementedError", "The selected random profile requires an explicit integer seed");
            const generator = SeededRandomState.create(BigInt(seed), memory, charge);
            task = valueTask(generator, site, completion); continue;
          }
          if (callable.name === "_random_index") {
            if (args.length !== 1 || keywords.length) python("TypeError", "An integer argument is required");
            task = cIndexTask(args[0], site, continuation("random-index", {after: completion}), depth); continue;
          }
          if (["_random_real_draw", "_random_bit_draw"].includes(callable.name)) {
            const generator = args[0];
            const bits = callable.name === "_random_bit_draw";
            if (args.length !== (bits ? 2 : 1) || keywords.length || !(generator instanceof SeededRandomState))
              python("TypeError", "A seeded random state is required");
            let result;
            if (bits) {
              const size = args[1];
              if (typeof size !== "bigint") python("TypeError", "An integer bit count is required");
              if (size < 0n) python("ValueError", "Cannot convert negative int");
              if (size > 4096n) python("OverflowError", "The selected random profile supports at most 4096 bits");
              if (size === 0n) { task = valueTask(values.int(0n), site, completion); continue; }
              const words = Math.ceil(Number(size) / 32);
              charge(words * words);
              result = generator.draw(words, memory, charge, output => {
                const excess = BigInt(32 * words) - size;
                let integer = BigInt(output[words - 1]) >> excess;
                for (let index = words - 2; index >= 0; index--)
                  integer = (integer << 32n) | BigInt(output[index]);
                return values.int(integer);
              });
            } else {
              result = generator.draw(2, memory, charge, ([high, low]) =>
                values.float(((high >>> 5) * 67108864 + (low >>> 6)) / 9007199254740992));
            }
            task = valueTask(result, site, completion); continue;
          }
          if (["_renderer_re_validate", "_renderer_re_match"].includes(callable.name)) {
            const match = callable.name === "_renderer_re_match";
            const pattern = values.text(classes.payload(args[0]));
            if (args.length !== (match ? 4 : 1) || keywords.length || pattern === null)
              python("TypeError", "expected a string pattern");
            if (rendererPattern(pattern) === null) python("NotImplementedError", "pattern is outside the renderer text profile");
            let result = null;
            if (match) {
              const text = values.text(classes.payload(args[1]));
              const start = args[2];
              const mode = values.text(args[3]);
              if (text === null || typeof start !== "bigint" || start < 0n || !["match", "fullmatch", "search"].includes(mode))
                python("TypeError", "expected a string match subject and nonnegative position");
              if (mode === "search" && !allowsRendererSearch(pattern))
                python("NotImplementedError", "unanchored search is outside the selected pattern profile");
              charge(4 * text.length + 1);
              const hit = rendererMatch(pattern, text, Number(start), mode);
              if (hit) {
                const groups = [];
                for (const group of hit[2]) {
                  const value = values.string(Array.from(group, character => character.codePointAt(0)));
                  state.temporaries.push(value); groups.push(value);
                }
                const groupTuple = values.tuple(groups);
                state.temporaries.push(groupTuple);
                result = values.tuple([values.int(BigInt(hit[0])), values.int(BigInt(hit[1])), groupTuple]);
              }
            }
            task = valueTask(result, site, completion); continue;
          }
          if (callable.name === "_write_stdout") {
            const text = values.text(classes.payload(args[0]));
            if (args.length !== 1 || keywords.length || text === null)
              python("TypeError", "stdout.write() requires a string");
            const length = Array.from(text).length;
            charge(length);
            write(text);
            task = valueTask(values.int(BigInt(length)), site, completion); continue;
          }
          if (callable.name === "_renderer_html_unescape") {
            const text = values.text(classes.payload(args[0]));
            if (args.length !== 1 || keywords.length || text === null)
              python("TypeError", "the renderer text profile requires a string");
            charge(4 * text.length + 1);
            const result = rendererHtmlUnescape(text);
            task = valueTask(values.string(Array.from(result, character => character.codePointAt(0))), site, completion);
            continue;
          }
          if (callable.name === "_renderer_html_token") {
            const text = values.text(classes.payload(args[0]));
            const rawTag = values.text(args[3]);
            if (args.length !== 4 || keywords.length || text === null || typeof args[1] !== "boolean" ||
                typeof args[2] !== "boolean" || rawTag === null)
              python("TypeError", "expected HTML parser text, mode flags and raw-text element");
            charge(4 * text.length + 1);
            const [count, kind, data, attrs] = rendererHtmlToken(text, args[1], args[2], rawTag);
            const own = value => { state.temporaries.push(value); return value; };
            const string = value => own(values.string(Array.from(value, character => character.codePointAt(0))));
            const attributes = own(values.list(attrs.map(([key, value]) =>
              own(values.tuple([string(key), value === null ? null : string(value)])))));
            const consumed = values.int(BigInt(Array.from(text.slice(0, count)).length));
            task = valueTask(values.tuple([consumed, string(kind), string(data), attributes]), site, completion); continue;
          }
          if (["_renderer_urlsplit", "_renderer_url_hostinfo"].includes(callable.name)) {
            const split = callable.name === "_renderer_urlsplit";
            const text = values.text(classes.payload(args[0]));
            const scheme = split ? values.text(classes.payload(args[1])) : '';
            if (args.length !== (split ? 3 : 1) || keywords.length || text === null || scheme === null)
              python("TypeError", "the renderer text profile requires string URL and scheme values");
            charge(8 * (text.length + scheme.length) + 1);
            const parts = split ? rendererUrlSplit(text, scheme, args[2], message => python("ValueError", message)) : rendererUrlHostInfo(text);
            const items = parts.map(part => {
              const value = part === null ? null : values.string(Array.from(part, character => character.codePointAt(0)));
              state.temporaries.push(value); return value;
            });
            task = valueTask(values.tuple(items), site, completion); continue;
          }
          if (callable.name === "_abc_callable_alias") {
            const [origin, index] = args;
            if (args.length !== 2 || keywords.length || !(origin instanceof ClassValue) ||
                !values.isTuple(index) || index.items.length !== 2)
              python("TypeError", "Callable must be used as Callable[[arg, ...], result].");
            const [parameters, result] = index.items;
            if (!(parameters instanceof EllipsisValue || values.isList(parameters) || values.isTuple(parameters))) {
              if (!(classes.isType(parameters) || parameters === null))
                python("NotImplementedError", "Callable parameter packs are outside the selected profile");
              const representation = parameters === null ? "None" : "<class '" + values.typeExpressionText(parameters) + "'>";
              python("TypeError", "Expected a list of types, an ellipsis, ParamSpec, or Concatenate. Got " + representation);
            }
            const items = [...(parameters instanceof EllipsisValue ? [parameters] : parameters.items), result];
            const isTypeExpression = item => item === null || item instanceof EllipsisValue ||
              classes.isType(item) || item instanceof GenericAliasValue || item instanceof UnionValue;
            if (!items.every(isTypeExpression))
              python("NotImplementedError", "Callable arguments are outside the selected type-expression profile");
            const flattened = values.tuple(items); state.temporaries.push(flattened);
            task = valueTask(values.makeCallableAlias(origin, flattened), site, completion); continue;
          }
          if (callable.name === "_abc_pattern_base") {
            const [type, label] = args, kind = values.text(label);
            if (args.length !== 2 || keywords.length || !(type instanceof ClassValue) || !["sequence", "mapping"].includes(kind))
              python("TypeError", "Pattern base requires a class and a supported kind");
            type.abcPatternBase = kind;
            type.abcMatchKind = kind;
            task = valueTask(null, site, completion); continue;
          }
          if (callable.name === "_abc_register" || callable.name === "_abc_subclass") {
            const [parent, type] = args;
            if (args.length !== 2 || keywords.length || !(parent instanceof ClassValue) || parent.root)
              python("TypeError", "ABC operations require a class and one argument");
            task = valueTask(callable.name === "_abc_register" ? classes.registerABC(parent, type) :
              classes.abcSubclass(type, parent), site, completion); continue;
          }
          if (["eval", "exec"].includes(callable.name)) { task = evaluator.start(callable.name, args, keywords, keywordValues, site, completion); continue; }
          if (callable.name === "__import__") { task = importer.start(args, keywords, keywordValues, site, completion); continue; }
          if (callable.name === "compile") { task = compiler.start(args, keywords, keywordValues, site, completion); continue; }
          if ((matchesException(callable.name, "SyntaxError") || ["UnicodeTranslateError", "UnicodeEncodeError", "UnicodeDecodeError"].includes(callable.name)) && state.frames.at(-1).pool.code.version >= 4) {
            count("builtin:" + callable.name);
            const receiver = makeException(callable.name, args); state.temporaries.push(receiver);
            initializeException(receiver, args, keywords, keywordValues, callable.name);
            if (callable.name === "UnicodeTranslateError") { task = translateInitialize(receiver, args, site, completion, depth, receiver); continue; }
            if (["UnicodeEncodeError", "UnicodeDecodeError"].includes(callable.name)) { task = codecInitialize(receiver, args, site, completion, depth, receiver); continue; }
            task = syntaxDetails(receiver, args, site, completion, depth, receiver); continue;
          }
          if (["getset_descriptor", "member_descriptor"].includes(callable.nativeKind)) python("TypeError", "Storage descriptor objects are not callable");
          const nativeKind = callable.nativeKind ?? classes.nativeDescriptorKind(callable);
          const descriptor = callable.nativeOwner ? callable : nativeKind === null ? null :
            {nativeOwner: classes.builtin(callable.name.split(".")[0]), nativeKey: callable.name.slice(callable.name.indexOf(".") + 1), nativeKind};
          if (["method_descriptor", "wrapper_descriptor", "classmethod_descriptor"].includes(nativeKind)) {
            if (!args.length) {
              const owner = descriptor.nativeOwner.root ? "object" : descriptor.nativeOwner.name;
              python("TypeError", nativeKind === "wrapper_descriptor" ? "descriptor '" + descriptor.nativeKey + "' of '" + owner + "' object needs an argument" :
                "unbound method " + owner + "." + descriptor.nativeKey + "() needs an argument");
            }
            classes.namespaceDescriptorValid(descriptor, args[0], nativeKind === "classmethod_descriptor");
          }
          const nativeOwner = callable.nativeOwner instanceof BuiltinValue ? callable.nativeOwner.name : callable.name.split(".")[0];
          const nativeName = callable.nativeKey ?? callable.name.slice(callable.name.indexOf(".") + 1);
          if (nativeOwner === "set" && nativeName === "pop") {
            task = namedSetPop(classes.payload(args[0]), args.slice(1), keywords, site, completion); continue;
          }
          if (["set", "frozenset"].includes(nativeOwner) && ["isdisjoint", "issuperset", "issubset"].includes(nativeName)) {
            task = namedSetScan(nativeName, args[0], args.slice(1), keywords, site, completion, depth); continue;
          }
          if (["set", "frozenset"].includes(nativeOwner) && nativeName === "intersection" ||
              nativeOwner === "set" && nativeName === "intersection_update") {
            task = namedSetIntersection(nativeName, classes.payload(args[0]), args.slice(1), keywords, site, completion, depth); continue;
          }
          if (["set", "frozenset"].includes(nativeOwner) && nativeName === "difference" ||
              nativeOwner === "set" && nativeName === "difference_update") {
            task = namedSetDifference(nativeName, classes.payload(args[0]), args.slice(1), keywords, site, completion, depth); continue;
          }
          if (["set", "frozenset"].includes(nativeOwner) && nativeName === "symmetric_difference" ||
              nativeOwner === "set" && nativeName === "symmetric_difference_update") {
            task = namedSetSymmetricDifference(nativeName, classes.payload(args[0]), args.slice(1), keywords, site, completion, depth); continue;
          }
          if (nativeOwner === "set" && ["update", "union"].includes(nativeName) || nativeOwner === "frozenset" && nativeName === "union") {
            task = namedSetMerge(nativeName, classes.payload(args[0]), args.slice(1), keywords, site, completion, depth); continue;
          }
          if (nativeName === "maketrans") {
            if (nativeOwner === "str" || callable instanceof ValueMethod && values.isString(callable.receiver)) {
              task = textMakeTranslation(args, keywords, site, completion, depth); continue;
            }
            if (callable instanceof ValueMethod && values.isBinary(callable.receiver)) {
              task = binaryMakeTranslation(values.typeName(callable.receiver), args, keywords, site, completion); continue;
            }
            if (["bytes", "bytearray"].includes(nativeOwner)) {
              task = binaryMakeTranslation(nativeOwner, args, keywords, site, completion); continue;
            }
          }
          if (BINARY_ASCII_METHODS.has(nativeName) && (["bytes", "bytearray"].includes(nativeOwner) ||
              callable instanceof ValueMethod && values.isBinary(callable.receiver))) {
            const bound = callable instanceof ValueMethod;
            const original = bound ? callable.receiver : args[0];
            const owner = bound ? values.typeName(original) : nativeOwner;
            task = binaryAsciiMethod(owner, nativeName, original, args.length - (bound ? 0 : 1), keywords, site, completion);
            continue;
          }
          if (["expandtabs", "splitlines"].includes(nativeName) && (["bytes", "bytearray"].includes(nativeOwner) ||
              callable instanceof ValueMethod && values.isBinary(callable.receiver))) {
            const bound = callable instanceof ValueMethod;
            const receiver = bound ? callable.receiver : args[0];
            const operands = bound ? args : args.slice(1);
            const expand = nativeName === "expandtabs";
            const [option = expand ? 8n : false] = bindClinicOptions(nativeName,
              [expand ? "tabsize" : "keepends"], operands, keywords, keywordValues);
            task = expand ? cIndexTask(option, site, continuation("expand-tabs", {receiver, after: completion}), depth) :
              unaryTask("truth", option, site, continuation("binary-split-lines", {receiver, after: completion}), depth);
            continue;
          }
          if (SEQUENCE_PADDING_METHODS.has(nativeName) && (["bytes", "bytearray"].includes(nativeOwner) ||
              callable instanceof ValueMethod && values.isBinary(callable.receiver))) {
            const bound = callable instanceof ValueMethod;
            const original = bound ? callable.receiver : args[0];
            const owner = bound ? values.typeName(original) : nativeOwner;
            task = paddingTask(owner, nativeName, original, bound ? args : args.slice(1), keywords, site, completion, depth);
            continue;
          }
          if (["split", "rsplit"].includes(nativeName) && (["bytes", "bytearray"].includes(nativeOwner) ||
              callable instanceof ValueMethod && values.isBinary(callable.receiver))) {
            const original = callable instanceof ValueMethod ? callable.receiver : args[0];
            const operands = callable instanceof ValueMethod ? args : args.slice(1);
            const [separator = null, count] = bindClinicOptions(nativeName, ["sep", "maxsplit"], operands, keywords, keywordValues);
            const reverse = nativeName === "rsplit";
            task = count === undefined ? binarySplit(original, separator, -1n, reverse, site, completion) :
              cIndexTask(count, site, continuation("binary-split-count", {receiver: original, separator, reverse, after: completion}), depth);
            continue;
          }
          if (["partition", "rpartition"].includes(nativeName) && (["bytes", "bytearray"].includes(nativeOwner) ||
              callable instanceof ValueMethod && values.isBinary(callable.receiver))) {
            const original = callable instanceof ValueMethod ? callable.receiver : args[0];
            const operands = callable instanceof ValueMethod ? args : args.slice(1);
            task = binaryPartition(nativeName, original, operands, keywords, site, completion); continue;
          }
          if (["strip", "lstrip", "rstrip"].includes(nativeName) && (["bytes", "bytearray"].includes(nativeOwner) ||
              callable instanceof ValueMethod && values.isBinary(callable.receiver))) {
            const original = callable instanceof ValueMethod ? callable.receiver : args[0];
            const receiver = classes.payload(original), operands = callable instanceof ValueMethod ? args : args.slice(1);
            if (keywords.length) python("TypeError", values.typeName(receiver) + "." + nativeName + "() takes no keyword arguments");
            if (operands.length > 1) python("TypeError", nativeName + " expected at most 1 argument, got " + operands.length);
            const chars = operands[0] == null ? null : binaryBufferOperand(operands[0]);
            const preserveIdentity = classes.typeOf(original) === classes.builtin("bytes");
            task = valueTask(values.binaryTrim(receiver, chars, nativeName, preserveIdentity), site, completion); continue;
          }
          if (["removeprefix", "removesuffix"].includes(nativeName) && (["bytes", "bytearray"].includes(nativeOwner) ||
              callable instanceof ValueMethod && values.isBinary(callable.receiver))) {
            const original = callable instanceof ValueMethod ? callable.receiver : args[0];
            const receiver = classes.payload(original), operands = callable instanceof ValueMethod ? args : args.slice(1);
            const label = values.typeName(receiver) + "." + nativeName + "() ";
            if (keywords.length) python("TypeError", label + "takes no keyword arguments");
            if (operands.length !== 1) python("TypeError", label + "takes exactly one argument (" + operands.length + " given)");
            const affix = binaryBufferOperand(operands[0]);
            const preserveIdentity = classes.typeOf(original) === classes.builtin("bytes");
            const result = values.binaryRemoveAffix(receiver, affix, nativeName === "removesuffix", preserveIdentity);
            task = valueTask(result, site, completion); continue;
          }
          if (nativeName === "replace" && (["bytes", "bytearray"].includes(nativeOwner) ||
              callable instanceof ValueMethod && values.isBinary(callable.receiver))) {
            const bound = callable instanceof ValueMethod;
            const original = bound ? callable.receiver : args[0];
            const owner = bound ? values.typeName(original) : nativeOwner;
            task = binaryReplaceTask(owner, original, bound ? args : args.slice(1), keywords, site, completion, depth);
            continue;
          }
          if ((SEQUENCE_SEARCH_METHODS.has(nativeName) || ["startswith", "endswith"].includes(nativeName)) &&
              (["bytes", "bytearray"].includes(nativeOwner) ||
              callable instanceof ValueMethod && values.isBinary(callable.receiver))) {
            const original = callable instanceof ValueMethod ? callable.receiver : args[0];
            const operands = callable instanceof ValueMethod ? args : args.slice(1);
            task = sliceMethodTask(nativeName, original, operands, keywords, site, completion, depth); continue;
          }
          if (nativeName === "join" && (["bytes", "bytearray"].includes(nativeOwner) ||
              callable instanceof ValueMethod && values.isBinary(callable.receiver))) {
            const original = callable instanceof ValueMethod ? callable.receiver : args[0];
            const operands = callable instanceof ValueMethod ? args : args.slice(1);
            const label = values.typeName(classes.payload(original)) + ".join() ";
            if (keywords.length) python("TypeError", label + "takes no keyword arguments");
            if (operands.length !== 1) python("TypeError", label + "takes exactly one argument (" + operands.length + " given)");
            task = beginJoin(original, operands[0], site, completion, depth); continue;
          }
          if (nativeName === "translate" && (["bytes", "bytearray"].includes(nativeOwner) ||
              callable instanceof ValueMethod && values.isBinary(callable.receiver))) {
            const original = callable instanceof ValueMethod ? callable.receiver : args[0];
            const operands = callable instanceof ValueMethod ? args : args.slice(1);
            task = binaryTranslateTask(original, operands, keywords, keywordValues, site, completion); continue;
          }
          if (nativeName === "fromhex") {
            if (callable instanceof ValueMethod && values.isBinary(callable.receiver)) {
              const owner = values.typeName(callable.receiver);
              task = binaryFromHexTask(owner, classes.builtin(owner), args, keywords, site, completion, depth); continue;
            }
            if (["bytes", "bytearray"].includes(nativeOwner)) {
              task = binaryFromHexTask(nativeOwner, args[0], args.slice(1), keywords, site, completion, depth); continue;
            }
          }
          if (nativeName === "hex" && (["bytes", "bytearray", "memoryview"].includes(nativeOwner) ||
              callable instanceof ValueMethod && (values.isBinary(callable.receiver) || values.isView(callable.receiver)))) {
            const original = callable instanceof ValueMethod ? callable.receiver : args[0];
            const operands = callable instanceof ValueMethod ? args : args.slice(1);
            task = binaryHexTask(classes.payload(original), operands, keywords, keywordValues, site, completion, depth); continue;
          }
          if (nativeOwner === "memoryview" && ["__enter__", "__exit__"].includes(nativeName)) {
            task = viewContext(nativeName, args[0], args.slice(1), keywords, site, completion); continue;
          }
          if (nativeOwner === "math" && ["sqrt", "isfinite", "isinf", "isnan", "fabs", "floor", "ceil", "trunc"].includes(nativeName)) {
            const label = callable.name + "() ";
            if (keywords.length) python("TypeError", label + "takes no keyword arguments");
            if (args.length !== 1) python("TypeError", label + "takes exactly one argument (" + args.length + " given)");
            task = ["floor", "ceil", "trunc"].includes(nativeName) ?
              mathRoundCall(nativeName, args[0], site, completion, depth) :
              mathRealCall(nativeName, args[0], site, completion, depth);
            continue;
          }
          if (["int", "float"].includes(nativeOwner) && ["__floor__", "__ceil__", "__trunc__"].includes(nativeName)) {
            const label = callable.name + "() ";
            if (keywords.length) python("TypeError", label + "takes no keyword arguments");
            if (args.length !== 1) python("TypeError", label + "takes no arguments (" + (args.length - 1) + " given)");
            const payload = classes.payload(args[0]);
            task = nativeOwner === "int" ? valueTask(typeof payload === "boolean" ? values.int(BigInt(payload)) : payload, site, completion) :
              mathRoundResult(nativeName.slice(2, -2), values.number(payload), site, completion);
            continue;
          }
          if (Object.hasOwn(ASYNC_FUNCTION_METHODS, nativeOwner) && ASYNC_FUNCTION_METHODS[nativeOwner].includes(nativeName)) {
            if (nativeKind === "wrapper_descriptor" && keywords.length)
              python("TypeError", "wrapper " + nativeName + "() takes no keyword arguments");
            task = callTask(allocate(ValueMethod, args[0], nativeName), args.slice(1), keywords, keywordValues, site, completion, depth);
            continue;
          }
          if (callable.name === "traceback") {
            task = tracebackConstructor(args, keywords, keywordValues, site, completion, depth); continue;
          }
          if (nativeOwner === "traceback" && nativeName === "__new__") {
            if (!args.length) python("TypeError", "traceback.__new__(): not enough arguments");
            const owner = args[0];
            if (!classes.isType(owner))
              python("TypeError", "traceback.__new__(X): X is not a type object (" + classes.typeOf(owner).name + ")");
            if (owner !== classes.builtin("traceback"))
              python("TypeError", "traceback.__new__(" + owner.name + "): " + owner.name + " is not a subtype of traceback");
            task = tracebackConstructor(args.slice(1), keywords, keywordValues, site, completion, depth); continue;
          }
          if (EXCEPTION_BASES.includes(nativeOwner)) {
            if (nativeOwner === "BaseExceptionGroup" && ["derive", "subgroup", "split"].includes(nativeName)) {
              task = groupMethod(args[0], nativeName, args.slice(1), keywords, site, completion, depth); continue;
            }
            if (nativeName === "with_traceback") {
              if (keywords.length) python("TypeError", "BaseException.with_traceback() takes no keyword arguments");
              if (args.length !== 2)
                python("TypeError", "BaseException.with_traceback() takes exactly one argument (" + (args.length - 1) + " given)");
              setTraceback(args[0], args[1]);
              task = valueTask(args[0], site, completion); continue;
            }
            if (nativeName === "add_note") {
              if (args.length !== 2 || keywords.length || !(args[0] instanceof ExceptionValue)) python("TypeError", "add_note() takes one positional note argument");
              if (!(classes.payload(args[1]) instanceof StringValue)) python("TypeError", "note must be a str");
              task = attributeTask(args[0], "__notes__", site, continuation("exception-note-get", {receiver: args[0], note: args[1], depth, after: completion}), depth); continue;
            }
            if (nativeName === "__new__") {
              const type = args[0];
              if (!classes.isType(type) || !classes.subclass(type, classes.builtin(nativeOwner))) python("TypeError", nativeOwner + ".__new__ requires a subtype receiver");
              const bases = classes.mro(type).filter(base => base instanceof BuiltinValue && EXCEPTION_BASES.includes(base.name));
              const group = bases.find(base => EXCEPTION_GROUP_TYPES.includes(base.name));
              if (group) {
                if (nativeOwner !== "BaseExceptionGroup")
                  python("TypeError", nativeOwner + ".__new__(" + type.name + ") is not safe, use " + type.name + ".__new__()");
                task = valueTask(makeExceptionGroup(group.name, args.slice(1), [], type instanceof ClassValue ? type : null), site, completion);
                continue;
              }
              let solid = type instanceof ClassValue ? type.storage.solid : type;
              while (solid instanceof ClassValue && !solid.root) { charge(1); solid = solid.storage.baseSolid; }
              const base = bases.find(base => EXCEPTION_LAYOUTS[base.name] === solid?.name) ?? (solid instanceof BuiltinValue && EXCEPTION_BASES.includes(solid.name) ? solid : bases[0]);
              task = valueTask(makeException(base.name, args.slice(1), type instanceof ClassValue ? type : null, true), site, completion); continue;
            }
            if (nativeName === "__init__") {
              if (!(args[0] instanceof ExceptionValue)) python("TypeError", "Exception initialization requires an exception receiver");
              initializeException(args[0], args.slice(1), keywords, keywordValues, nativeOwner);
              if (nativeOwner === "UnicodeTranslateError") { task = translateInitialize(args[0], args.slice(1), site, completion, depth, null); continue; }
              if (["UnicodeEncodeError", "UnicodeDecodeError"].includes(nativeOwner)) { task = codecInitialize(args[0], args.slice(1), site, completion, depth, null); continue; }
              if (matchesException(nativeOwner, "SyntaxError")) { task = syntaxDetails(args[0], args.slice(1), site, completion, depth, null); continue; }
              task = valueTask(null, site, completion); continue;
            }
            if (nativeName === "__str__") {
              if (keywords.length) python("TypeError", "wrapper __str__() takes no keyword arguments");
              if (args.length !== 1) python("TypeError", "expected 0 arguments, got " + (args.length - 1));
              task = nativeOwner === "UnicodeTranslateError" ? translateMessage(args[0], site, completion, depth) :
                ["UnicodeEncodeError", "UnicodeDecodeError"].includes(nativeOwner) ? codecMessage(args[0], site, completion, depth) :
                matchesException(nativeOwner, "SyntaxError") ? syntaxMessage(args[0], site, completion, depth) :
                exceptionString(args[0], site, completion, depth, nativeOwner); continue;
            }
            if (nativeName === "__repr__") {
              if (keywords.length) python("TypeError", "wrapper __repr__() takes no keyword arguments");
              if (args.length !== 1) python("TypeError", "expected 0 arguments, got " + (args.length - 1));
              task = exceptionRepr(args[0], site, completion, depth, nativeOwner); continue;
            }
          }
          const boundContainer = callable instanceof ValueMethod && (BYTEARRAY_LOOKUP_METHODS.has(nativeName) ?
            values.isBinary(callable.receiver) : CONTAINER_METHOD_NAMES.has(nativeName));
          const containerOwner = boundContainer ? values.typeName(classes.payload(callable.receiver)) : nativeOwner;
          if (CONTAINER_METHODS[containerOwner]?.includes(nativeName)) {
            const original = callable instanceof ValueMethod ? callable.receiver : args[0];
            const receiver = classes.payload(original), rest = callable instanceof ValueMethod ? args : args.slice(1);
            if (containerOwner === "range") {
              const label = "range." + nativeName + "() ";
              if (keywords.length) python("TypeError", label + "takes no keyword arguments");
              if (rest.length !== 1) python("TypeError", label + "takes exactly one argument (" + rest.length + " given)");
              const key = rest[0];
              if (typeof key === "bigint" || typeof key === "boolean") {
                const index = values.rangeSearchIndex(receiver, key);
                if (index < 0n && nativeName === "index") python("ValueError", "range.index(x): x not in range");
                task = valueTask(values.int(nativeName === "index" ? index : index < 0n ? 0n : 1n), site, completion);
              } else {
                task = sequenceScan({receiver, key, name: nativeName, position: 0, stop: receiver.length,
                  count: 0, candidate: null, depth, after: completion}, site);
              }
              continue;
            }
            if (containerOwner === "bytearray") {
              const label = "bytearray." + nativeName + "() ";
              if (keywords.length) python("TypeError", label + "takes no keyword arguments");
              if (["clear", "reverse", "copy"].includes(nativeName)) {
                if (rest.length) python("TypeError", label + "takes no arguments (" + rest.length + " given)");
                let result;
                if (nativeName === "copy") result = values.binaryValue(receiver.items, true);
                else if (nativeName === "clear") result = values.clearBytes(receiver);
                else result = values.reverseBytes(receiver);
                task = valueTask(result, site, completion); continue;
              }
              if (nativeName === "insert") {
                if (rest.length !== 2) python("TypeError", "insert expected 2 arguments, got " + rest.length);
                task = cIndexTask(rest[0], site,
                  continuation("bytearray-insert-index", {receiver: original, item: rest[1], after: completion, depth}), depth);
                continue;
              }
              if (nativeName !== "pop" && rest.length !== 1)
                python("TypeError", label + "takes exactly one argument (" + rest.length + " given)");
              if (nativeName === "extend") {
                const extension = classes.payload(rest[0]);
                if (values.isBinary(extension)) task = valueTask(values.extendBytes(receiver, extension.items), site, completion);
                else if (values.isView(extension)) {
                  if (!values.supportsContiguousExport(extension))
                    python("TypeError", "can't set bytearray slice from memoryview");
                  task = valueTask(values.extendBytes(receiver, extension.owner.items, Number(extension.offset), extension.length), site, completion);
                } else if (values.isString(rest[0])) {
                  python("TypeError", "expected iterable of integers; got: 'str'");
                } else {
                  task = consumeTask("bytearray", rest[0], site,
                    continuation("bytearray-extend", {receiver: original, after: completion}), depth);
                }
                continue;
              }
              if (nativeName === "pop" && rest.length > 1)
                python("TypeError", "pop expected at most 1 argument, got " + rest.length);
              task = cIndexTask(rest.length ? rest[0] : -1n, site,
                continuation("bytearray-index", {receiver: original, name: nativeName, after: completion}), depth);
              continue;
            }
            if (containerOwner === "str") {
              if (TEXT_PREDICATE_METHODS.has(nativeName) || TEXT_CASE_MAPPING_METHODS.has(nativeName)) {
                const label = "str." + nativeName + "() ";
                if (keywords.length) python("TypeError", label + "takes no keyword arguments");
                if (rest.length) python("TypeError", label + "takes no arguments (" + rest.length + " given)");
                const result = TEXT_CASE_MAPPING_METHODS.has(nativeName) ?
                  values.textCaseMapping(receiver, nativeName, receiver === original) : values.textPredicate(receiver, nativeName);
                task = valueTask(result, site, completion);
                continue;
              }
              if (nativeName === "format") {
                task = textFormat.start(original, rest, keywords, keywordValues, site, completion, depth); continue;
              }
              if (nativeName === "format_map") {
                if (keywords.length) python("TypeError", "str.format_map() takes no keyword arguments");
                if (rest.length !== 1) python("TypeError", "str.format_map() takes exactly one argument (" + rest.length + " given)");
                task = textFormat.start(original, [], [], [], site, completion, depth, rest[0]); continue;
              }
              if (SEQUENCE_SEARCH_METHODS.has(nativeName) || nativeName === "startswith" || nativeName === "endswith") {
                task = sliceMethodTask(nativeName, original, rest, keywords, site, completion, depth); continue;
              }
              if (nativeName === "translate") {
                task = textTranslate(original, rest, keywords, site, completion, depth); continue;
              }
              if (nativeName === "replace") {
                if (rest.length < 2) python("TypeError", "replace() takes at least two positional arguments");
                const bound = bindNamed(["count"], rest.slice(2), keywords, keywordValues);
                const [oldText, newText] = rest;
                if (!values.isString(classes.payload(oldText))) python("TypeError", "replace() argument 1 must be str");
                if (!values.isString(classes.payload(newText))) python("TypeError", "replace() argument 2 must be str");
                task = textIndex(bound.has("count") ? bound.get("count") : -1n, site,
                  continuation("text-replace-count", {receiver: original, oldText, newText, after: completion}), depth);
                continue;
              }
              if (nativeName === "removeprefix" || nativeName === "removesuffix") {
                const label = "str." + nativeName + "() ";
                if (keywords.length) python("TypeError", label + "takes no keyword arguments");
                if (rest.length !== 1) python("TypeError", label + "takes exactly one argument (" + rest.length + " given)");
                const affix = classes.payload(rest[0]);
                if (!values.isString(affix))
                  python("TypeError", nativeName + "() argument must be str, not " + (rest[0] === null ? "None" : classes.typeOf(rest[0]).name));
                const points = receiver.points, suffix = nativeName === "removesuffix";
                const needle = {items: affix.points, start: 0, length: affix.points.length};
                const removed = needle.length && values.hasAffix(points, needle, 0n, null, suffix) ? needle.length : 0;
                const start = suffix ? 0 : removed, stop = suffix ? points.length - removed : points.length;
                task = valueTask(!removed && receiver === original ? original : values.string(points.slice(start, stop)), site, completion);
                continue;
              }
              if (nativeName === "partition" || nativeName === "rpartition") {
                task = textPartition(nativeName, original, rest, keywords, site, completion); continue;
              }
              if (SEQUENCE_PADDING_METHODS.has(nativeName)) {
                task = paddingTask("str", nativeName, original, rest, keywords, site, completion, depth);
                continue;
              }
              if (nativeName === "expandtabs") {
                const [tabsize = 8n] = bindClinicOptions(nativeName, ["tabsize"], rest, keywords, keywordValues);
                task = cIndexTask(tabsize, site, continuation("expand-tabs", {receiver: original, after: completion}), depth);
                continue;
              }
              if (nativeName === "splitlines") {
                const [keepends = false] = bindClinicOptions(nativeName, ["keepends"], rest, keywords, keywordValues);
                task = unaryTask("truth", keepends, site,
                  continuation("text-split-lines", {receiver: original, after: completion}), depth);
                continue;
              }
              if (nativeName === "split" || nativeName === "rsplit") {
                const [separator = null, count = -1n] = bindClinicOptions(nativeName, ["sep", "maxsplit"], rest, keywords, keywordValues);
                task = cIndexTask(count, site, continuation("text-split-count", {
                  receiver: original, separator, reverse: nativeName === "rsplit", after: completion,
                }), depth);
                continue;
              }
              if (nativeName === "join") {
                if (keywords.length || rest.length !== 1) python("TypeError", "join() takes one positional iterable");
                task = beginJoin(original, rest[0], site, completion, depth);
                continue;
              }
              if (keywords.length || rest.length > 1) python("TypeError", nativeName + "() takes at most one positional argument");
              const chars = classes.payload(rest.length ? rest[0] : null);
              if (chars !== null && !values.isString(chars)) python("TypeError", nativeName + " arg must be None or str");
              task = valueTask(values.stripText(receiver, chars, receiver === original, nativeName), site, completion); continue;
            }
            if (containerOwner === "dict") {
              if (nativeName === "update") {
                if (rest.length > 1) python("TypeError", "dict.update() takes at most one positional argument");
                task = populateDictionary(original, rest, keywords, keywordValues, site, completion, depth);
                continue;
              }
              if (nativeName === "popitem") {
                if (keywords.length || rest.length) python("TypeError", "dict.popitem() takes no arguments");
                task = valueTask(values.popDictionaryItem(receiver), site, completion); continue;
              }
              if (nativeName === "clear") {
                if (keywords.length || rest.length) python("TypeError", "dict.clear() takes no arguments");
                values.clearDictionary(receiver);
                task = valueTask(null, site, completion); continue;
              }
              if (nativeName === "copy") {
                if (keywords.length || rest.length) python("TypeError", "dict.copy() takes no arguments");
                if (!nativeDictionaryIteration(original)) {
                  const result = values.dict([]);
                  task = attributeTask(original, "keys", site,
                    continuation("call-map-lookup", {receiver: result, mapping: original, mode: "display", after: completion}), depth);
                } else if (receiver.ownedKeys && receiver.entries.length < Math.floor(receiver.slots * 2 / 3)) {
                  const result = values.dict([]);
                  task = unionNext({left: original, right: receiver, result, serial: -1, size: receiver.entries.length, depth, after: completion}, site);
                } else task = valueTask(values.copyDictionary(receiver, {fresh: true}), site, completion);
                continue;
              }
              if (["keys", "values", "items"].includes(nativeName)) {
                if (keywords.length || rest.length) python("TypeError", nativeName + "() takes no arguments");
                values.enableNamespace(receiver);
                task = valueTask(values.dictionaryView(receiver, ["keys", "values", "items"].indexOf(nativeName), original), site, completion); continue;
              }
              if (keywords.length || rest.length < 1 || rest.length > 2) python("TypeError", "Invalid " + nativeName + " arguments");
              const fallback = rest.length === 2 ? rest[1] : null;
              if (nativeName === "pop" && !receiver.entries.length) {
                if (rest.length === 1) python("KeyError", "Dictionary key not found", [rest[0]]);
                task = valueTask(fallback, site, completion); continue;
              }
              values.enableNamespace(receiver);
              task = nativeName === "setdefault" ? dictionaryTask(receiver, rest[0], site,
                continuation("relay", {receiver: original, after: completion}), depth, "set-default", fallback) :
                dictionaryTask(receiver, rest[0], site, nativeName === "get" ?
                  continuation("proxy-get", {receiver: original, fallback, after: completion}) :
                  continuation("dictionary-pop", {receiver: original, key: rest[0], fallback, missing: rest.length === 1, after: completion}),
                depth, nativeName === "get" ? "probe" : "pop-probe");
              continue;
            }
            if (nativeName === "extend") {
              if (keywords.length || rest.length !== 1) python("TypeError", "extend() takes one positional iterable");
              const source = classes.payload(rest[0]) === receiver ? values.list(receiver.items) : rest[0];
              state.temporaries.push(source);
              values.checkConstructionHint(source);
              task = consumeTask("list", source, site,
                continuation("item-result", {receiver: original, after: completion}), depth, receiver); continue;
            }
            if (nativeName === "sort") {
              task = sorting.startInPlace(original, receiver, rest, keywords, keywordValues, site, completion, depth);
              continue;
            }
            if (["count", "index", "remove"].includes(nativeName)) {
              if (nativeName === "remove") {
                if (keywords.length) python("TypeError", "list.remove() takes no keyword arguments");
                if (rest.length !== 1) python("TypeError", "list.remove() takes exactly one argument (" + rest.length + " given)");
              } else if (keywords.length || rest.length < 1 || rest.length > (nativeName === "index" ? 3 : 1))
                python("TypeError", "Invalid " + nativeName + " arguments");
              task = nativeName !== "index" ? sequenceScan({receiver: original, key: rest[0], name: nativeName,
                position: 0, stop: (1n << 63n) - 1n, count: 0, candidate: null, depth, after: completion}, site) :
                unaryTask("index", rest.length > 1 ? rest[1] : 0n, site,
                  continuation("sequence-bound", {receiver: original, key: rest[0], bounds: [0n, rest.length > 2 ? rest[2] : (1n << 63n) - 1n], position: 0, depth, after: completion}), depth);
              continue;
            }
            if (["insert", "pop"].includes(nativeName)) {
              if (keywords.length || (nativeName === "insert" ? rest.length !== 2 : rest.length > 1))
                python("TypeError", "Invalid " + nativeName + " arguments");
              task = unaryTask("index", rest.length ? rest[0] : -1n, site,
                continuation("list-index", {receiver: original, name: nativeName, item: rest[1] ?? null, after: completion}), depth); continue;
            }
            if (keywords.length || rest.length) python("TypeError", nativeName + "() takes no arguments");
            const finish = continuation("relay", {receiver: original, after: completion});
            charge(receiver.items.length);
            if (nativeName === "copy") task = valueTask(values.list(receiver.items), site, finish);
            else {
              const items = nativeName === "clear" ? [] : [...receiver.items].reverse();
              mutate(receiver, () => { const before = receiver.items; receiver.items = items; return () => { receiver.items = before; }; });
              task = valueTask(null, site, finish);
            }
            continue;
          }
          if (["property-no-getter", "property-no-setter", "property-no-deleter"].includes(callable.name)) {
            if (++depth > maxDepth) python("RecursionError", "maximum property diagnostic depth exceeded");
            const receiver = args[0], record = {receiver, target: args[1], operation: callable.name.slice("property-no-".length), phase: "lookup", depth, after: completion};
            if (receiver.propertyName !== undefined || receiver.fget === null) {
              task = propertyDiagnostic({...record, found: receiver.propertyName !== undefined, name: receiver.propertyName ?? null}, site); continue;
            }
            task = attributeTask(receiver.fget, "__name__", site, continuation("property-diagnostic", record), depth); continue;
          }
          if (callable.name === "method" && !callable.nativeKind || nativeOwner === "method" && nativeName === "__new__") {
            const operands = nativeName === "__new__" ? args.slice(1) : args;
            if (nativeName === "__new__" && args[0] !== classes.builtin("method")) python("TypeError", "method.__new__ requires the method type");
            if (keywords.length) python("TypeError", "method() takes no keyword arguments");
            if (operands.length !== 2) python("TypeError", "method expected 2 arguments, got " + operands.length);
            if (!classes.callable(operands[0])) python("TypeError", "first argument must be callable");
            if (operands[1] === null) python("TypeError", "instance must not be None");
            task = valueTask(allocate(BoundMethodValue, operands[0], operands[1], true), site, completion); continue;
          }
          if (nativeKind === "wrapper_descriptor" && ["__get__", "__set__", "__delete__"].includes(nativeName))
            checkTracebackDescriptorArguments(args[0], nativeName, args.length - 1, keywords);
          if (nativeKind === "wrapper_descriptor" && NATIVE_ARITIES[nativeName]) {
            const [minimum, maximum] = NATIVE_ARITIES[nativeName], count = args.length - 1;
            if (keywords.length) python("TypeError", "wrapper " + nativeName + "() takes no keyword arguments");
            if (count < minimum || count > maximum) {
              const bound = minimum === maximum ? "" : count < minimum ? "at least " : "at most ";
              const expected = count < minimum ? minimum : maximum;
              python("TypeError", (minimum === maximum ? "expected " : nativeName + " expected ") + bound + expected +
                " argument" + (expected === 1 ? "" : "s") + ", got " + count);
            }
          }
          if (nativeKind === "method_descriptor" && (["__getitem__", "__round__", "__dir__", "__set_name__"].includes(nativeName) || nativeOwner === "property" && ["getter", "setter", "deleter"].includes(nativeName))) {
            const count = args.length - 1;
            if (keywords.length) python("TypeError", (nativeName === "__set_name__" ? nativeName : nativeOwner + "." + nativeName) + "() takes no keyword arguments");
            if (nativeName === "__getitem__" && count !== 1) python("TypeError", nativeOwner + ".__getitem__() takes exactly one argument (" + count + " given)");
            if (nativeOwner === "property" && ["getter", "setter", "deleter"].includes(nativeName) && count !== 1)
              python("TypeError", "property." + nativeName + "() takes exactly one argument (" + count + " given)");
            if (nativeName === "__dir__" && count !== 0) python("TypeError", nativeOwner + ".__dir__() takes no arguments (" + count + " given)");
            if (nativeName === "__round__" && count > 1) python("TypeError", "__round__ expected at most 1 argument, got " + count);
            if (nativeName === "__set_name__" && count !== 2) python("TypeError", "__set_name__() takes 2 positional arguments but " + count + " were given");
          }
          if (sourceDisplay() && nativeOwner === "object" && nativeName === "__repr__") {
            task = objectRepr(args[0], site, completion); continue;
          }
          if (nativeOwner === "object" && nativeName === "__str__") {
            task = unaryTask(sourceDisplay() ? "repr-raw" : "repr", args[0], site, completion, depth); continue;
          }
          if (nativeName === "__format__" && ["object", "str", "int", "float", "complex"].includes(nativeOwner)) {
            if (keywords.length) python("TypeError", callable.name + "() takes no keyword arguments");
            if (args.length !== 2) python("TypeError", callable.name + "() takes exactly one argument (" + (args.length - 1) + " given)");
            const spec = classes.payload(args[1]);
            if (!values.isString(spec)) python("TypeError", "__format__() argument must be str, not " + (args[1] === null ? "None" : classes.typeOf(args[1]).name));
            task = nativeFormat(args[0], spec, nativeOwner, site, completion, depth); continue;
          }
          if (nativeOwner === "cell" && nativeName === "__new__") {
            if (args[0] !== classes.builtin("cell")) python("TypeError", "cell.__new__ requires the cell type");
            task = callTask(classes.builtin("cell"), args.slice(1), keywords, keywordValues, site, completion, depth); continue;
          }
          if (callable.name === "function" && !callable.nativeKind)
            hard("UNSUPPORTED", "UnsupportedOperationError", "Backend function construction is outside the finite verified source-code interface.");
          if (nativeName === "__call__" && ["function", "method", "builtin_function_or_method", "method-wrapper", "method_descriptor", "wrapper_descriptor", "classmethod_descriptor"].includes(nativeOwner)) {
            if (!args.length) python("TypeError", "Native call wrapper requires a receiver");
            task = callTask(args[0], args.slice(1), keywords, keywordValues, site, completion, depth); continue;
          }
          if (nativeOwner === "method" && nativeName === "__get__") {
            if (keywords.length || args.length < 2 || args.length > 3) python("TypeError", "__get__ received invalid arguments");
            if (args[1] === null && (args[2] ?? null) === null) python("TypeError", "__get__(None, None) is invalid");
            task = valueTask(args[0], site, completion); continue;
          }
          const nativeComparison = NATIVE_COMPARISONS[nativeName];
          if (nativeComparison && ["object", "method", "builtin_function_or_method", "method-wrapper", "cell", "code"].includes(nativeOwner)) {
            if (keywords.length || args.length !== 2) python("TypeError", nativeName + " takes one argument");
            const [receiver, other] = args, equality = ["equal", "not-equal"].includes(nativeComparison);
            const notImplemented = () => valueTask(moduleContext.builtin("NotImplemented", () => allocate(NotImplementedValue)), site, completion);
            if (nativeOwner === "object") {
              if (nativeName === "__eq__") task = receiver === other ? valueTask(true, site, completion) : notImplemented();
              else if (nativeName === "__ne__") {
                if (userProtocol(receiver)) {
                  const plan = classes.special(receiver, "__eq__");
                  const after = continuation("native-not-equal", {receiver, after: completion});
                  task = !plan ? receiver === other ? valueTask(false, site, completion) : notImplemented() : plan.kind === "value" ?
                    callTask(plan.value, [other], [], [], site, after, depth) : callTask(plan.callable, plan.args, [], [], site,
                      continuation("invoke", {args: [other], keywords: [], keywordValues: [], after, depth}), depth);
                } else {
                  const entry = classes.nativeEntry(classes.typeOf(receiver), "__eq__");
                  task = entry.found && entry.value.name !== "object.__eq__" ? callTask(entry.value, args, [], [], site,
                    continuation("native-not-equal", {receiver, after: completion}), depth) : receiver === other ? valueTask(false, site, completion) : notImplemented();
                }
              } else task = notImplemented();
            } else if (!equality || classes.typeOf(receiver) !== classes.typeOf(other)) task = notImplemented();
            else if (nativeOwner === "method") task = methodCompare(receiver, other, nativeComparison === "not-equal", site, completion, depth);
            else if (nativeOwner === "cell") {
              task = receiver.bound && other.bound ? compareTask(nativeComparison, receiver.value, other.value, site, completion, depth) :
                valueTask(nativeComparison === "equal" ? receiver.bound === other.bound : receiver.bound !== other.bound, site, completion);
            } else task = valueTask(nativeComparison === "equal" ? values.equal(receiver, other) : !values.equal(receiver, other), site, completion);
            continue;
          }
          if (nativeName === "__hash__" && ["method", "builtin_function_or_method", "method-wrapper", "code", "NoneType", "range"].includes(nativeOwner)) {
            if (keywords.length || args.length !== 1) python("TypeError", "__hash__ takes no arguments");
            task = nativeOwner === "method" ? unaryTask("hash", args[0].callable, site,
              continuation("native-method-hash", {receiver: args[0], after: completion}), depth) : valueTask(values.pythonHash(args[0]), site, completion); continue;
          }
          if (nativeName === "__reversed__" && ["list", "range", "dict"].includes(nativeOwner)) {
            if (keywords.length || args.length !== 1) python("TypeError", "__reversed__() takes no arguments");
            if (nativeOwner === "dict") {
              task = valueTask(values.dictionaryIterator(classes.payload(args[0]), 0, true, args[0]), site, completion); continue;
            }
            task = nativeReverse(args[0], site, completion); continue;
          }
          if (nativeName === "__length_hint__" && ["reversed", "list_reverseiterator"].includes(nativeOwner)) {
            if (keywords.length || args.length !== 1) python("TypeError", "__length_hint__() takes no arguments");
            const receiver = args[0];
            task = receiver.exhausted || receiver.index < 0n ? valueTask(0n, site, completion) :
              unaryTask("len", receiver.source, site, continuation("reverse-hint", {receiver, index: receiver.index, after: completion}), depth);
            continue;
          }
          if (["__iter__", "__next__"].includes(nativeName) && (["reversed", "map", "filter", "enumerate", "zip"].includes(nativeOwner) || nativeOwner === "generator" || nativeOwner.endsWith("iterator"))) {
            if (keywords.length || args.length !== 1) python("TypeError", nativeName + " takes no arguments");
            task = unaryTask(nativeName === "__iter__" ? "iter" : "next", args[0], site, completion, depth); continue;
          }
          if (nativeOwner === "method" && nativeName === "__getattribute__") {
            const name = nativeAttributeName(args[1]);
            const plan = classes.read(args[0], name, false, args[1]);
            task = plan.kind === "value" ? valueTask(plan.value, site, completion) : callTask(plan.callable, plan.args, [], [], site,
              plan.kind === "bind-call" ? continuation("invoke", {args: plan.invokeArgs, keywords: [], keywordValues: [], after: completion, depth}) : completion, depth); continue;
          }
          if (nativeOwner === "super" && nativeName === "__getattribute__") {
            const name = nativeAttributeName(args[1]);
            const plan = classes.superAttribute(args[0], name);
            task = plan.kind === "value" ? valueTask(plan.value, site, completion) : callTask(plan.callable, plan.args, [], [], site,
              plan.kind === "bind-call" ? continuation("invoke", {args: plan.invokeArgs, keywords: [], keywordValues: [], after: completion, depth}) : completion, depth); continue;
          }
          if (nativeOwner === "super" && nativeName === "__get__") {
            const receiver = classes.payload(args[0]);
            task = args[1] === null || receiver.self !== null ? valueTask(args[0], site, completion) :
              callTask(classes.typeOf(args[0]), [receiver.thisclass, args[1]], [], [], site, completion, depth); continue;
          }
          if (nativeOwner === "module" && ["__getattribute__", "__setattr__", "__delattr__"].includes(nativeName) && classes.nativeModule(args[0])) {
            const name = nativeAttributeName(args[1]);
            if (classes.isInstance(args[0])) {
              const plan = nativeName === "__getattribute__" ? classes.read(args[0], name, false, args[1]) : classes.write(args[0], name, args[2] ?? null, nativeName === "__delattr__", args[1]);
              task = plan.kind === "value" ? valueTask(plan.value, site, completion) : callTask(plan.callable, plan.args, [], [], site,
                plan.kind === "bind-call" ? continuation("invoke", {args: plan.invokeArgs, keywords: [], keywordValues: [], after: completion, depth}) : completion, depth); continue;
            }
            task = attributeTask(args[0], name, site, completion, depth, nativeName === "__getattribute__" ? "get" : nativeName === "__setattr__" ? "native-set" : "native-delete", args[1], null, args[2] ?? null); continue;
          }
          if (["property", "staticmethod", "classmethod", "module", "super"].includes(nativeOwner) && callable.name.includes(".")) {
            const original = args[0], raw = classes.payload(original), rest = args.slice(1);
            if (nativeName === "__new__") {
              if (!classes.isType(original) || !classes.subclass(original, classes.builtin(nativeOwner))) python("TypeError", "Native __new__ requires a matching subtype");
              const payload = nativeOwner === "property" ? allocate(PropertyValue) : ["staticmethod", "classmethod"].includes(nativeOwner) ?
                allocate(MethodWrapperValue, nativeOwner, null) : nativeOwner === "module" ? allocate(ModuleValue, "", false, allocate(Environment)) : allocate(SuperValue, null, null, null);
              state.temporaries.push(payload);
              task = valueTask(payload, site, continuation("native-new", {type: original, after: completion})); continue;
            }
            if (classes.isInstance(original) && (original.nativePayload !== undefined || original instanceof ModuleValue)) {
              const finish = continuation("relay", {receiver: original, after: completion});
              if (nativeName === "__init__") {
                if (nativeOwner === "property") {
                  const parts = classes.propertyArguments(rest, keywords, keywordValues);
                  const payload = allocate(PropertyValue, ...parts.slice(0, 3), undefined, parts[3]); state.temporaries.push(payload);
                  classes.functionMetadata(original, "nativePayload", payload);
                  task = propertyTask(parts, null, site, continuation("native-reinit", {receiver: original, after: completion}), depth); continue;
                }
                if (["staticmethod", "classmethod"].includes(nativeOwner)) {
                  if (rest.length !== 1 || keywords.length) python("TypeError", nativeOwner + " requires one callable");
                  const payload = allocate(MethodWrapperValue, nativeOwner, rest[0]); state.temporaries.push(payload);
                  classes.functionMetadata(payload, "attributes", classes.instanceDictionary(original));
                  classes.functionMetadata(original, "nativePayload", payload);
                  task = wrapperNext({receiver: payload, position: 0, depth, after: continuation("item-result", {receiver: original, after: completion})}, site); continue;
                }
                if (nativeOwner === "module") {
                  const bound = bindNamed(["name", "doc"], rest, keywords, keywordValues), name = values.text(bound.get("name"));
                  if (name === null) python("TypeError", "module name must be a string");
                  const dictionary = classes.instanceDictionary(original);
                  const pairs = [["__name__", bound.get("name")], ["__doc__", bound.get("doc") ?? null], ["__package__", null], ["__loader__", null], ["__spec__", null]];
                  for (const [key, item] of pairs) { const label = values.string(Array.from(key, char => char.codePointAt(0))); state.temporaries.push(label); values.set(dictionary, label, item); }
                  task = valueTask(null, site, finish); continue;
                }
                task = callTask(classes.builtin("super"), rest, keywords, keywordValues, site, continuation("native-reinit", {receiver: original, after: completion}), depth); continue;
              }
              if (nativeOwner === "property" && nativeName === "__get__" && rest[0] === null) {
                if (keywords.length || rest.length < 1 || rest.length > 2) python("TypeError", "property.__get__ received invalid arguments");
                task = valueTask(original, site, finish); continue;
              }
              if (nativeOwner === "property" && ["getter", "setter", "deleter"].includes(nativeName)) {
                if (keywords.length || rest.length !== 1) python("TypeError", "property copy takes one argument");
                task = callTask(original.type, classes.propertyCopyArguments(raw, nativeName, rest[0]), [], [], site, continuation("native-property-copy", {receiver: original, after: completion}), depth); continue;
              }
              if (nativeOwner === "staticmethod" && nativeName === "__call__") {
                task = callTask(raw.callable, rest, keywords, keywordValues, site, finish, depth); continue;
              }
              if (nativeOwner === "super" && nativeName === "__get__") {
                if (keywords.length || rest.length < 1 || rest.length > 2) python("TypeError", "super.__get__ received invalid arguments");
                task = raw.self !== null || rest[0] === null ? valueTask(original, site, finish) : callTask(original.type, [raw.thisclass, rest[0]], [], [], site, finish, depth); continue;
              }
              if (["__get__", "__set__", "__delete__", "__set_name__"].includes(nativeName)) {
                task = callTask(callable, [raw, ...rest], keywords, keywordValues, site, finish, depth); continue;
              }
              if (["__getattribute__", "__setattr__", "__delattr__"].includes(nativeName)) {
                const writing = nativeName !== "__getattribute__", remove = nativeName === "__delattr__";
                if (keywords.length || rest.length !== (writing && !remove ? 2 : 1)) python("TypeError", "Invalid native attribute arguments");
                const name = values.text(rest[0]); if (name === null) python("TypeError", "Attribute name must be a string");
                task = !writing && name === "__class__" ? valueTask(original.type, site, finish) : attributeTask(raw, name, site, finish, depth, writing ? remove ? "native-delete" : "native-set" : "native-get", null, null, rest[1]); continue;
              }
              if (nativeOwner === "module" && nativeName === "__dir__") { if (rest.length || keywords.length) python("TypeError", "__dir__ takes no arguments"); task = nativeModuleDirectory(raw, site, finish, depth); continue; }
            }
          }
          if (callable.name === "native-module-missing") {
            const receiver = classes.nativeModule(args[0]);
            task = moduleEntry({receiver, key: args[1], name: values.text(args[1]), mode: "get", depth, after: continuation("relay", {receiver: args[0], after: completion})}, site, false, null); continue;
          }
          if (nativeOwner === "str" && nativeName === "encode" || ["bytes", "bytearray"].includes(nativeOwner) && nativeName === "decode") {
            const encoding = nativeName === "encode", receiver = classes.payload(args[0]);
            if (!args.length || (encoding ? !values.isString(receiver) : !values.isBinary(receiver) || receiver.mutable !== (nativeOwner === "bytearray")))
              python("TypeError", nativeOwner + "." + nativeName + " requires a compatible receiver");
            const bound = bindNamed(["encoding", "errors"], args.slice(1), keywords, keywordValues);
            const codec = classes.payload(bound.get("encoding")), errors = classes.payload(bound.get("errors"));
            task = valueTask(encoding ? values.encodeText(receiver, codec, errors, false, args[0]) : values.decodeBinary(receiver, codec, errors), site, completion); continue;
          }
          if (nativeOwner === "dict" && nativeName === "fromkeys") {
            if (keywords.length) python("TypeError", "dict.fromkeys() takes no keyword arguments");
            const count = args.length - 1;
            if (count < 1) python("TypeError", "fromkeys expected at least 1 argument, got " + count);
            if (count > 2) python("TypeError", "fromkeys expected at most 2 arguments, got " + count);
            const [type, source, item = null] = args;
            task = callTask(type, [], [], [], site,
              continuation("dict-fromkeys-created", {source, item, after: completion, depth}), depth);
            continue;
          }
          if (nativeOwner === "dict" && nativeName === "__init__") {
            const [receiver, ...rest] = args;
            if (rest.length > 1) python("TypeError", "dict expected at most 1 argument, got " + rest.length);
            task = populateDictionary(receiver, rest, keywords, keywordValues, site, completion, depth); continue;
          }
          if ((NATIVE_SUBCLASS_BASES.includes(nativeOwner) || ["bool", "range", "slice", "memoryview", "NoneType", "NotImplementedType", "ellipsis"].includes(nativeOwner)) && callable.name.includes(".") &&
              (nativeName === "__new__" || args[0] instanceof InstanceValue && args[0].nativePayload !== undefined || NATIVE_PROTOCOL_KEYS.includes(nativeName) || nativeOwner === "list" && nativeName === "append")) {
            if (nativeName === "__new__") {
              if (!args.length || !classes.isType(args[0]) || !classes.subclass(args[0], classes.builtin(nativeOwner))) python("TypeError", nativeOwner + ".__new__ requires a subtype receiver");
              task = callTask(classes.builtin(nativeOwner), ["list", "dict", "set", "bytearray"].includes(nativeOwner) ? [] : args.slice(1), ["list", "dict", "set", "bytearray"].includes(nativeOwner) ? [] : keywords, ["list", "dict", "set", "bytearray"].includes(nativeOwner) ? [] : keywordValues, site,
                continuation("native-new", {type: args[0], after: completion}), depth); continue;
            }
            const original = args[0], receiver = classes.payload(original), rest = args.slice(1), operands = rest.map(item => classes.payload(item));
            const finish = continuation("relay", {receiver: original, after: completion});
            if (values.isSet(receiver) && isSetView(rest[0]) &&
                /^__(?:r|i)?(?:and|or|sub|xor)__$/.test(nativeName)) {
              task = valueTask(moduleContext.builtin("NotImplemented", () => allocate(NotImplementedValue)), site, finish); continue;
            }
            if (nativeName === "__init__" && ["list", "set", "bytearray"].includes(nativeOwner)) {
              if (nativeOwner === "bytearray" && rest.length && (rest.length > 1 || keywords.length || typeof classes.payload(rest[0]) === "bigint" || values.isBinary(classes.payload(rest[0])))) {
                task = callTask(classes.builtin("bytearray"), rest, keywords, keywordValues, site,
                  continuation("native-bytes-init", {receiver: original, after: completion}), depth); continue;
              }
              if (keywords.length || rest.length > 1) python("TypeError", nativeOwner + ".__init__ takes at most one iterable");
              if (nativeOwner === "set") values.clearSet(receiver);
              else {
                if (nativeOwner === "bytearray") values.checkBufferResize(receiver);
                mutate(receiver, () => { const items = receiver.items; receiver.items = []; return () => { receiver.items = items; }; });
              }
              task = rest.length ? consumeTask(nativeOwner === "set" ? "set-update" : nativeOwner, rest[0], site,
                continuation("item-result", {receiver: original, after: completion}), depth, receiver) : valueTask(null, site, finish); continue;
            }
            if (["__setitem__", "__delitem__"].includes(nativeName)) {
              if (keywords.length || rest.length !== (nativeName === "__setitem__" ? 2 : 1)) python("TypeError", nativeName + " received invalid arguments");
              task = itemTask(receiver, rest[0], site, finish, depth, nativeName === "__setitem__" ? "set" : "delete", rest[1] ?? null); continue;
            }
            if (["__iadd__", "__imul__", "__isub__", "__iand__", "__ior__", "__ixor__"].includes(nativeName)) {
              if (keywords.length || rest.length !== 1) python("TypeError", nativeName + " takes one argument");
              if (nativeOwner === "bytearray" && nativeName === "__imul__") {
                task = bytearrayRepeatTask(original, rest[0], site, finish, depth); continue;
              }
              if (nativeOwner === "bytearray" && nativeName === "__iadd__") {
                values.concatBytesInPlace(receiver, operands[0], classes.typeOf(original).name, classes.typeOf(rest[0]).name);
                task = valueTask(original, site, finish); continue;
              }
              if (nativeOwner === "dict" && nativeName === "__ior__" && rest[0] instanceof FrameLocalsValue) {
                task = populateDictionary(original, rest, [], [], site, continuation("init", {instance: original, after: completion}), depth);
                continue;
              }
              const op = {__iadd__: "add", __imul__: "multiply", __isub__: "subtract", __iand__: "bit-and", __ior__: "bit-or", __ixor__: "bit-xor"}[nativeName];
              if (op === "multiply" && userProtocol(operands[0])) { task = unaryTask("index", operands[0], site, continuation("native-repeat", {receiver: original, inplace: true, after: completion}), depth); continue; }
              const result = values.inplace(op, receiver, operands[0]);
              task = valueTask(result === receiver ? original : result, site, finish); continue;
            }
            if (nativeName === "append" && nativeOwner === "list") {
              if (keywords.length || rest.length !== 1) python("TypeError", "append takes one argument");
              task = valueTask(values.append(receiver, rest[0]), site, finish); continue;
            }
            if (nativeOwner === "bytearray" && original instanceof InstanceValue &&
                (nativeName === "__repr__" || nativeName === "__str__")) {
              const name = original.type.name;
              task = valueTask(values.binaryRepr(receiver, name.slice(name.lastIndexOf(".") + 1)), site, finish); continue;
            }
            const notImplemented = () => valueTask(moduleContext.builtin("NotImplemented", () => allocate(NotImplementedValue)), site, finish);
            const unary = {__len__: "len", __bool__: "truth", __iter__: "iter", __hash__: "hash", __neg__: "negative", __pos__: "positive", __invert__: "invert", __index__: "index", __repr__: "repr", __str__: "str"}[nativeName];
            if (unary) {
              if (keywords.length || rest.length) python("TypeError", nativeName + " takes no arguments");
              task = unaryTask(unary, receiver, site, finish, depth); continue;
            }
            const numeric = {__int__: "int", __float__: "float", __complex__: "complex", __abs__: "abs", __round__: "round"}[nativeName];
            if (numeric) {
              if (keywords.length || rest.length > (numeric === "round" ? 1 : 0)) python("TypeError", nativeName + " received invalid arguments");
              task = callTask(classes.builtin(numeric), [receiver, ...rest], [], [], site, finish, depth); continue;
            }
            if (nativeName === "__bytes__") {
              if (keywords.length || rest.length) python("TypeError", "__bytes__ takes no arguments");
              task = valueTask(receiver, site, finish); continue;
            }
            if (nativeName === "__getitem__") {
              if (keywords.length || rest.length !== 1) python("TypeError", "__getitem__ takes one argument");
              const key = rest[0];
              if (nativeOwner === "dict" && original instanceof InstanceValue) {
                if (values.dictionaryNeedsProtocol(receiver, key)) {
                  task = dictionaryTask(receiver, key, site, continuation("dict-subtype-read", {receiver: original, key, after: completion, depth}),
                    depth, "probe");
                } else {
                  const index = values.find(receiver, key);
                  task = index >= 0 ? valueTask(receiver.entries[index].value, site, finish) :
                    dictionaryMissing(original, key, site, finish, depth);
                }
              } else task = itemTask(receiver, key, site, finish, depth);
              continue;
            }
            if (nativeName === "__contains__") {
              if (keywords.length || rest.length !== 1) python("TypeError", "__contains__ takes one argument");
              task = containsTask(receiver, rest[0], site, finish, depth); continue;
            }
            const comparison = {__eq__: "equal", __ne__: "not-equal", __lt__: "less", __le__: "less-equal", __gt__: "greater", __ge__: "greater-equal"}[nativeName];
            if (comparison) {
              if (keywords.length || rest.length !== 1) python("TypeError", nativeName + " takes one argument");
              const leftType = values.typeName(receiver), rightType = values.typeName(operands[0]);
              const compatible = ["int", "bool"].includes(leftType) ? ["bool", "int"].includes(rightType) : leftType === "float" ? ["bool", "int", "float"].includes(rightType) : leftType === "complex" ? ["bool", "int", "float", "complex"].includes(rightType) :
                leftType === rightType || ["set", "frozenset"].includes(leftType) && ["set", "frozenset"].includes(rightType) || ["bytes", "bytearray", "memoryview"].includes(leftType) && ["bytes", "bytearray", "memoryview"].includes(rightType);
              if (!compatible) { task = notImplemented(); continue; }
              task = compareTask(comparison, receiver, operands[0], site, finish, depth); continue;
            }
            let arithmetic = null, reflected = false;
            for (const [operation, stem] of Object.entries(ARITHMETIC_SLOTS)) {
              if (nativeName === "__" + stem + "__" || nativeName === "__r" + stem + "__") { arithmetic = operation; reflected = nativeName === "__r" + stem + "__"; break; }
            }
            if (arithmetic) {
              if (keywords.length || rest.length < 1 || rest.length > (arithmetic === "power" ? 2 : 1)) python("TypeError", nativeName + " received invalid arguments");
              if (arithmetic === "multiply" && !["int", "float", "complex"].includes(nativeOwner) && userProtocol(operands[0])) { task = unaryTask("index", operands[0], site, continuation("native-repeat", {receiver: original, inplace: false, after: completion}), depth); continue; }
              const otherType = values.typeName(operands[0]);
              if (arithmetic === "power" && operands.length === 2 && operands[1] !== null) {
                if (nativeOwner === "int" && !["int", "bool"].includes(values.typeName(operands[1]))) { task = notImplemented(); continue; }
                if (nativeOwner === "float") python("TypeError", "pow() 3rd argument not allowed unless all arguments are integers");
                if (nativeOwner === "complex") python("ValueError", "complex modulo");
              }
              if (["int", "float", "complex"].includes(nativeOwner) && !(nativeOwner === "int" ? ["int", "bool"] : nativeOwner === "float" ? ["int", "bool", "float"] : ["int", "bool", "float", "complex"]).includes(otherType)) { task = notImplemented(); continue; }
              const inputs = reflected ? [operands[0], receiver, ...operands.slice(1)] : [receiver, ...operands];
              task = arithmetic === "divmod" || arithmetic === "power" && inputs.length === 3 ? numericTask(arithmetic === "power" ? "pow" : "divmod", inputs, site, finish, depth) : valueTask(values.binary(arithmetic, inputs[0], inputs[1]), site, finish); continue;
            }
            if (!nativeName.startsWith("__") && (values.isSet(receiver) || values.isString(receiver) && nativeName === "encode" || values.isBinary(receiver) && nativeName === "decode")) {
              if (values.isSet(receiver)) values.setMethod(receiver, nativeName);
              task = callTask(allocate(ValueMethod, receiver, nativeName), rest, keywords, keywordValues, site, finish, depth); continue;
            }
          }
          if (callable.name === "type.__subclasses__") {
            if (keywords.length || args.length !== 1 || !classes.isType(args[0])) python("TypeError", "__subclasses__ requires one type receiver");
            const roots = classes.subclasses(args[0]); state.temporaries.push(...roots);
            task = valueTask(values.list(roots), site, completion); continue;
          }
          if (callable.name === "assign-bases") {
            const {transaction, storage} = classes.beginBases(args[0], args[1], args[2]); state.temporaries.push(transaction);
            state.transactions.push(transaction);
            try {
              mutate(args[0], () => { const before = [args[0].bases, args[0].storage]; args[0].bases = transaction.bases; args[0].storage = storage; return () => { [args[0].bases, args[0].storage] = before; }; });
              task = hierarchyTask(transaction, [args[0]], site, completion);
            } catch (error) { transaction.rollback(); hierarchyDone(transaction); throw error; }
            continue;
          }
          if (callable.name === "module.__dir__") {
            const bound = callable instanceof ValueMethod, receiver = bound ? callable.receiver : args[0];
            if (!(receiver instanceof ModuleValue) || args.length !== (bound ? 0 : 1) || keywords.length) python("TypeError", "module.__dir__ requires one module receiver");
            const environment = receiver.environment;
            const record = {receiver, depth, after: completion};
            if (environment.dictionary !== null) {
              const key = values.string(Array.from("__dir__", char => char.codePointAt(0))); state.temporaries.push(key);
              task = dictionaryTask(environment.dictionary, key, site, continuation("module-native-dir", record), depth, "probe"); continue;
            }
            const hook = environmentCell(environment, "__dir__");
            task = moduleDirectory(record, !!hook?.bound, hook?.value, site); continue;
          }
          if (callable.name === "object.__init_subclass__") {
            if (args.length !== 1 || keywords.length || !classes.isType(args[0])) python("TypeError", "__init_subclass__ takes no arguments");
            task = valueTask(null, site, completion); continue;
          }
          if (callable.name === "Generic.__init_subclass__") {
            const [receiver] = args;
            if (!(receiver instanceof ClassValue) || args.length !== 1 || keywords.length)
              python("TypeError", receiver?.name + ".__init_subclass__() takes no keyword arguments");
            const original = receiver.namespace.get("__orig_bases__"), own = receiver.namespace.get("__type_params__");
            const parameters = values.isTuple(own) ? values.tuple(own.items) :
              values.isTuple(original) ? values.typeParameters(original) : values.tuple([]);
            task = attributeTask(receiver, "__parameters__", site, continuation("relay", {receiver: null, after: completion}),
              depth, "set", null, null, parameters);
            continue;
          }
          if (callable.name === "isinstance" && (args.length === 2 && !classes.isType(args[1]) || classes.needsAdvertised(args[0]) || classes.customCheck(args[1], "__instancecheck__") ||
              state.frames.at(-1).pool.code.version === 5 && values.isSequenceType(args[1], "tuple"))) {
            if (keywords.length || args.length !== 2) python("TypeError", "isinstance requires two positional arguments");
            task = instanceTask(args[0], args[1], site, completion, depth); continue;
          }
          if (callable.name === "type.__instancecheck__") {
            if (keywords.length || args.length !== 2 || !classes.isType(args[0])) python("TypeError", "type.__instancecheck__ requires a type and instance");
            task = instanceTask(args[1], args[0], site, completion, depth, 0, true); continue;
          }
          if (callable.name === "issubclass") {
            if (keywords.length || args.length !== 2) python("TypeError", "issubclass requires two positional arguments");
            task = subclassTask(args[0], args[1], site, completion, depth); continue;
          }
          if (callable.name === "type.__subclasscheck__") {
            if (keywords.length || args.length !== 2 || !classes.isType(args[0])) python("TypeError", "type.__subclasscheck__ requires a type and subclass");
            task = subclassTask(args[1], args[0], site, completion, depth, 0, true); continue;
          }
          if (callable.name === "dict") {
            if (args.length > 1) python("TypeError", "dict expected at most 1 argument, got " + args.length);
            const instance = values.dict([]);
            state.temporaries.push(instance);
            task = populateDictionary(instance, args, keywords, keywordValues, site, continuation("init", {instance, after: completion}), depth);
            continue;
          }
          if (callable.name === "type.__call__") {
            if (!args.length || !classes.isType(args[0])) python("TypeError", "type.__call__ requires a type");
            task = constructTask(args[0], args.slice(1), keywords, keywordValues, site, completion, depth); continue;
          }
          if (callable.name === "type.__init__" || callable.name === "native-type-init") {
            if (!args.length || !classes.isType(args[0]) || args.length === 2 && keywords.length || ![2, 4].includes(args.length))
              python("TypeError", "type.__init__ requires one or three arguments after its receiver");
            task = valueTask(null, site, completion); continue;
          }
          if (callable.name === "type" && args.length === 3) {
            const target = continuation("new-result", {type: callable, args, keywords, keywordValues, after: completion, depth});
            task = callTask(classes.builtin("type.__new__"), [callable, ...args], keywords, keywordValues, site, target, depth); continue;
          }
          if (callable.name === "type.__new__") {
            if (args.length !== 4) python("TypeError", "type.__new__ requires a metaclass, name, bases and namespace");
            let [metaclass, nameValue, basesValue, namespaceValue] = args;
            if (!(metaclass instanceof BuiltinValue && metaclass.name === "type") && !classes.isMetaclass(metaclass)) python("TypeError", "type.__new__ requires a subtype of type");
            const name = values.text(nameValue);
            if (name === null || !values.isSequenceType(basesValue, "tuple") || !values.isDict(namespaceValue)) python("TypeError", "type requires a string name, tuple bases and dictionary namespace");
            if (name.length > 256 || basesValue.items.length > 16) hard("BUDGET", "ExecutionLimitError", "Class identity/base budget exceeded.");
            if (name.includes("\0")) python("ValueError", "type name must not contain null characters");
            const bases = basesValue.items, namespace = new Map();
            if (bases.some(base => !classes.isType(base))) python("TypeError", "type() doesn't support MRO entry resolution; use a class statement");
            for (const entry of namespaceValue.entries) {
              charge(1); const key = values.text(entry.key);
              if (key !== null && key.length > 256) hard("BUDGET", "ExecutionLimitError", "Class attribute name budget exceeded.");
              if (key !== null) classes.key(key); namespace.set(key ?? entry.key, entry.value);
            }
            const frame = state.frames.at(-1), currentModule = values.text(environmentCell(frame.callable.globals, "__name__")?.value) || "builtins";
            const module = namespace.has("__module__") ? values.text(namespace.get("__module__")) ?? currentModule : currentModule;
            const qualname = namespace.has("__qualname__") ? values.text(namespace.get("__qualname__")) : name;
            if (module === null || qualname === null) python("TypeError", "Class metadata requires strings");
            const cell = namespace.get("__classcell__"), dictcell = namespace.get("__classdictcell__"); namespace.delete("__classcell__"); namespace.delete("__classdictcell__");
            if (dictcell !== undefined && !(dictcell instanceof Cell)) python("TypeError", "__classdictcell__ must be a cell");
            if (cell !== undefined && !(cell instanceof Cell)) python("TypeError", "__classcell__ must be a cell");
            const selected = classes.selectMetaclass(bases, metaclass);
            if (selected !== metaclass && selected instanceof ClassValue && classes.hasSlot(selected, "__new__")) {
              if (++depth > maxDepth) python("RecursionError", "maximum metaclass construction depth exceeded");
              const item = classes.lookup(selected, "__new__"), plan = classes.bindAttribute(item.value, null, selected);
              const positional = [selected, nameValue, basesValue, namespaceValue];
              task = plan.kind === "value" ? callTask(plan.value, positional, keywords, keywordValues, site, completion, depth) :
                callTask(plan.callable, plan.args, [], [], site, continuation("invoke", {args: positional, keywords, keywordValues, after: completion, depth}), depth);
              continue;
            }
            metaclass = selected;
            if (namespace.has("__slots__") || namespaceValue.entries.some(entry => values.needsOwnedHash(entry.key))) {
              const dictionary = values.copyDictionary(namespaceValue); state.temporaries.push(dictionary);
              const defaultModule = environmentCell(frame.callable.globals, "__name__")?.value ?? values.string(Array.from("builtins", char => char.codePointAt(0)));
              state.temporaries.push(defaultModule);
              task = namespaceCreateTask({name, qualname: name, module: currentModule, dictionary, defaultModule, bases,
                dynamic: true, metaclass: metaclass instanceof ClassValue ? metaclass : null, keywords, keywordValues}, site, completion, depth); continue;
            }
            const type = classes.create(name, qualname, module, bases, namespace, classes.builtin("object"),
              {dynamic: true, metaclass: metaclass instanceof ClassValue ? metaclass : null, namespaceEntries: namespaceValue.entries});
            state.temporaries.push(type);
            task = finishType(type, [...namespace], site, completion, keywords, keywordValues, cell, dictcell); continue;
          }
          if (classes.isType(callable) && !["reversed", "map", "filter", "enumerate", "zip", "FrameLocalsProxy", "cell", "code", "mappingproxy", "type", "super", "property", "staticmethod", "classmethod", "slice", "dict", "bool", "int", "float", "complex", "str", "list", "tuple", "range", "set", "frozenset", "bytes", "bytearray", "memoryview", ...Object.keys(EXCEPTIONS)].includes(callable.name)) {
            if (/^dict_(keys|values|items|(?:reverse)?(?:key|value|item)iterator)$/.test(callable.name)) python("TypeError", "cannot create dictionary view or iterator instances");
            if (["method_descriptor", "wrapper_descriptor", "getset_descriptor", "member_descriptor", "classmethod_descriptor"].includes(callable.name)) python("TypeError", "cannot create '" + callable.name + "' instances");
            if (callable.name === "ellipsis") {
              if (args.length || keywords.length) python("TypeError", "EllipsisType takes no arguments");
              task = valueTask(classes.builtin("Ellipsis"), site, completion); continue;
            }
            if (["NoneType", "NotImplementedType"].includes(callable.name)) {
              if (args.length || keywords.length) python("TypeError", callable.name + " takes no arguments");
              task = valueTask(callable.name === "NoneType" ? null : moduleContext.builtin("NotImplemented", () => allocate(NotImplementedValue)), site, completion); continue;
            }
            if (callable.name === "NoDefaultType") {
              if (args.length || keywords.length) python("TypeError", "NoDefaultType takes no arguments");
              task = valueTask(classes.builtin("NoDefault"), site, completion); continue;
            }
            hard("UNSUPPORTED", "UnsupportedOperationError", "Construction of reflected implementation types requires a separate stage.");
          }
          if (callable.name === "type.__prepare__") { task = valueTask(values.dict([]), site, completion); continue; }
          if (callable.name === "type.mro") {
            if (keywords.length || args.length !== 1 || !classes.isType(args[0]) || !classes.hasTypeNamespace(args[0]))
              python("TypeError", "type.mro requires one positional actual type");
            task = valueTask(values.list(classes.defaultMro(args[0])), site, completion); continue;
          }
          if (callable.name === "super") {
            if (keywords.length || args.length > 2) python("TypeError", "super received invalid arguments");
            let type = args[0], receiver = args[1] ?? null;
            if (!args.length) {
              const frame = state.frames.at(-1), first = [...frame.fn.params.posonly, ...frame.fn.params.positional][0];
              if (first === undefined) python("RuntimeError", "super(): no arguments");
              const parameter = frame.locals.get(first), cell = frame.closure.get("__class__");
              if (!parameter?.bound) python("RuntimeError", "super(): first argument was deleted");
              if (!cell?.bound || !classes.isType(cell.value)) python("RuntimeError", "super(): missing or invalid __class__ cell");
              type = cell.value; receiver = parameter.value;
            }
            if (!classes.isType(type)) python("TypeError", "super requires an adopted type");
            if (classes.needsAdvertised(receiver) && !(receiver instanceof ClassValue && classes.subclass(receiver, type)) && !classes.subclass(classes.typeOf(receiver), type)) {
              task = attributeTask(receiver, "__class__", site, continuation("advertised-super", {receiver, type, after: completion}), depth); continue;
            }
            task = valueTask(classes.superProxy(type, receiver), site, completion); continue;
          }
          if (callable.name === "object.__new__") {
            if (!args.length || !(args[0] instanceof ClassValue)) python("TypeError", "object.__new__ requires a type");
            const type = args[0];
            if (classes.layoutFamily(type) !== "object") python("TypeError", "object.__new__ cannot allocate a native layout");
            if ((args.length > 1 || keywords.length) && (classes.hasSlot(type, "__new__") || !classes.hasSlot(type, "__init__")))
              python("TypeError", "object.__new__ received extra arguments");
            requireConcreteObject(type);
            task = valueTask(classes.instance(type), site, completion); continue;
          }
          if (callable.name === "object.__init__") {
            if (!args.length) python("TypeError", "object.__init__ requires an instance");
            const value = args[0];
            if ((args.length > 1 || keywords.length) && (!(value instanceof InstanceValue) ||
                classes.hasSlot(value.type, "__init__") || !classes.hasSlot(value.type, "__new__")))
              python("TypeError", "object.__init__ received extra arguments");
            task = valueTask(null, site, completion); continue;
          }
          if (["getset_descriptor.__set__", "getset_descriptor.__delete__", "member_descriptor.__set__", "member_descriptor.__delete__"].includes(callable.name)) {
            const setting = callable.name.endsWith(".__set__"), descriptor = args[0];
            if (keywords.length || args.length !== (setting ? 3 : 2) || !(descriptor instanceof BuiltinValue) || descriptor.nativeKind !== callable.name.split(".")[0]) python("TypeError", "Invalid native storage descriptor operation");
            const plan = classes.namespaceGetset(descriptor, args[1], setting ? "set" : "delete", args[2] ?? null);
            task = plan.kind === "value" ? valueTask(plan.value, site, completion) : callTask(plan.callable, plan.args, [], [], site, completion, depth); continue;
          }
          if (callable.name === "exception-set-args") {
            if (keywords.length || args.length !== 2 || !(args[0] instanceof ExceptionValue)) python("TypeError", "Invalid exception argument assignment");
            task = callTask(classes.builtin("tuple"), [args[1]], [], [], site, continuation("exception-args", {receiver: args[0], after: completion}), depth); continue;
          }
          if (callable.name === "namespace-getset") {
            if (keywords.length || args.length !== 2) python("TypeError", "Invalid native storage getter");
            const plan = classes.namespaceGetset(args[0], args[1]);
            task = plan.kind === "value" ? valueTask(plan.value, site, completion) : callTask(plan.callable, plan.args, [], [], site, completion, depth); continue;
          }
          if (["method_descriptor.__get__", "wrapper_descriptor.__get__", "getset_descriptor.__get__", "member_descriptor.__get__", "classmethod_descriptor.__get__"].includes(callable.name)) {
            if (keywords.length || args.length < 2 || args.length > 3) python("TypeError", "Native descriptor binding received invalid arguments");
            if (args[1] === null && (args[2] ?? null) === null) python("TypeError", "__get__(None, None) is invalid");
            if (args[0]?.nativeKind) {
              if (args[0].nativeKind !== callable.name.split(".")[0]) python("TypeError", "Descriptor binding requires the matching descriptor layout");
              const plan = classes.bindNamespaceDescriptor(args[0], args[1], args[2] ?? null);
              task = plan.kind === "value" ? valueTask(plan.value, site, completion) : callTask(plan.callable, plan.args, [], [], site, completion, depth); continue;
            }
            task = valueTask(classes.bindNativeDescriptor(callable.name.slice(0, callable.name.indexOf(".")), args[0], args[1]), site, completion); continue;
          }
          if (callable.name === "reversed" && args[0] instanceof FrameLocalsValue) {
            if (keywords.length || args.length !== 1) python("TypeError", "reversed() takes one positional argument");
            task = valueTask(values.list(frameEntries(args[0]).map(([key]) => key).reverse()), site, completion); continue;
          }
          if (callable.name === "FrameLocalsProxy" && !callable.nativeKind) {
            if (args.length !== 1 || keywords.length || !(args[0] instanceof FrameValue)) python("TypeError", "FrameLocalsProxy requires one frame argument");
            task = valueTask(allocate(FrameLocalsValue, args[0]), site, completion); continue;
          }
          if (callable.name === "generator-frame") { task = valueTask(generatorFrame(args[0]), site, completion); continue; }
          if (callable.name === "exception-traceback") { task = valueTask(exceptionTraceback(args[0]), site, completion); continue; }
          if (callable.name === "exception-set-traceback") {
            setTraceback(args[0], args[1]);
            task = valueTask(null, site, completion); continue;
          }
          if (callable.name === "traceback-set-next") {
            const [receiver, link, remove] = args;
            if (remove) python("TypeError", "can't delete tb_next attribute");
            if (link !== null && !(link instanceof TracebackValue))
              python("TypeError", "expected traceback object, got '" + classes.typeOf(link).name + "'");
            for (let cursor = link; cursor !== null; cursor = cursor.next) {
              charge(1);
              if (cursor === receiver) python("ValueError", "traceback loop detected");
            }
            mutate(receiver, () => {
              const before = receiver.next;
              receiver.next = link;
              return () => { receiver.next = before; };
            });
            task = valueTask(null, site, completion); continue;
          }
          if (callable.name === "frame-locals") {
            const frame = args[0];
            task = valueTask(frame.raw.inlineFrames?.length ? allocate(FrameLocalsValue, frame) : frame.raw.dynamicNamespace ? classNamespace(frame.raw) : frame.raw.fn.kind === "module" ? values.environmentDictionary(frame.callable.globals) : frame.raw.fn.kind === "class" ? classNamespace(frame.raw) : allocate(FrameLocalsValue, frame), site, completion); continue;
          }
          if (callable.name.startsWith("FrameLocalsProxy.")) {
            const receiver = args[0], name = callable.name.slice("FrameLocalsProxy.".length);
            if (!(receiver instanceof FrameLocalsValue)) python("TypeError", "Frame locals operation requires its actual native receiver");
            if (["__or__", "__ror__", "__ior__"].includes(name)) {
              if (keywords.length || args.length !== 2) python("TypeError", name + " takes one positional argument");
              if (!(values.isDict(args[1]) || args[1] instanceof FrameLocalsValue)) { task = valueTask(moduleContext.builtin("NotImplemented", () => allocate(NotImplementedValue)), site, completion); continue; }
              if (name === "__ior__") task = frameUpdate({receiver, source: args[1], keywords: [], keywordValues: [], self: true, after: completion}, site);
              else task = arithmeticTask("bit-or", name === "__ror__" ? [args[1], receiver] : [receiver, args[1]], site, completion, depth);
              continue;
            }
            if (name === "update") {
              if (args.length !== 2 || keywords.length) python("TypeError", "update takes one positional argument");
              task = frameUpdate({receiver, source: args[1], keywords: [], keywordValues: [], self: false, after: completion}, site); continue;
            }
            if (["copy", "keys", "values", "items", "__iter__", "__reversed__", "__len__"].includes(name)) {
              if (args.length !== 1 || keywords.length) python("TypeError", name + " takes no arguments");
              if (name === "copy") { task = frameSnapshot(receiver, site, completion); continue; }
              const entries = frameEntries(receiver); state.temporaries.push(...entries.flat());
              if (name === "__len__") task = valueTask(values.int(BigInt(entries.length)), site, completion);
              else if (name === "values") task = valueTask(values.list(entries.map(([,value]) => value)), site, completion);
              else if (name === "items") {
                const items = entries.map(pair => { const item = values.tuple(pair); state.temporaries.push(item); return item; }); task = valueTask(values.list(items), site, completion);
              } else {
                const keys = values.list(entries.map(([key]) => key)); state.temporaries.push(keys);
                task = valueTask(name === "__iter__" ? values.iterator(keys) : name === "__reversed__" ? values.list([...keys.items].reverse()) : keys, site, completion);
              }
              continue;
            }
            if (["get", "pop", "setdefault", "__getitem__", "__setitem__", "__delitem__", "__contains__"].includes(name)) {
              const max = ["get", "pop", "setdefault", "__setitem__"].includes(name) ? 3 : 2;
              if (keywords.length || args.length < (name === "__setitem__" ? 3 : 2) || args.length > max) python("TypeError", name + " received invalid arguments");
              const operation = {__getitem__: "read", __setitem__: "set", __delitem__: "delete", __contains__: "contains"}[name] ?? name;
              task = frameLookup(receiver, args[1], operation, args[2] ?? null, args[2] ?? null, args.length === 3, site, completion); continue;
            }
            hard("UNSUPPORTED", "UnsupportedOperationError", "Frame locals native invocation " + name + " retains its finite namespace operation contract");
          }
          if (callable.name === "code" && !callable.nativeKind) hard("UNSUPPORTED", "UnsupportedOperationError", "Code creation requires independent verified source; CPython bytecode and raw code layouts are outside this interface");
          if (callable.name === "cell" && !callable.nativeKind) {
            if (keywords.length || args.length > 1) python("TypeError", "cell() accepts at most one positional argument");
            const cell = allocate(Cell); state.temporaries.push(cell);
            if (args.length) setCell(cell, args[0]);
            task = valueTask(cell, site, completion); continue;
          }
          if (callable.name === "function-builtins") {
            const namespace = args[0].builtins === undefined ? moduleContext.sourceBuiltins() : args[0].builtins;
            if (namespace instanceof Environment) {
              if (namespace === moduleContext.defaultBuiltins && namespace.dictionary === null) {
                for (const name of SOURCE_BUILTINS) {
                  charge(1);
                  const item = name === "__name__" ? values.string(Array.from("builtins", char => char.codePointAt(0))) : name === "object" ? moduleContext.builtin(name, () => classes.root()) :
                    name === "NotImplemented" ? moduleContext.builtin(name, () => allocate(NotImplementedValue)) : classes.builtin(name);
                  state.temporaries.push(item); moduleContext.binding(namespace, name, item);
                }
              }
              task = valueTask(values.environmentDictionary(namespace), site, completion);
            } else task = valueTask(namespace, site, completion);
            continue;
          }
          if (callable.name === "function.__get__") {
            if (!(args[0] instanceof FunctionValue)) python("TypeError", "Native function binding requires a Python function receiver");
            if (keywords.length || args.length < 2 || args.length > 3) python("TypeError", "Native function binding received invalid arguments");
            if (args[1] === null && (args[2] ?? null) === null) python("TypeError", "__get__(None, None) is invalid");
            task = valueTask(args[1] === null ? args[0] : allocate(BoundMethodValue, args[0], args[1], true), site, completion); continue;
          }
          if (callable.name === "property.__set_name__") {
            if (!(args[0] instanceof PropertyValue)) python("TypeError", "Native property notification requires a property receiver");
            if (keywords.length || args.length !== 3) python("TypeError", "Native property notification requires two positional arguments");
            task = valueTask(classes.mutate(args[0], "__name__", args[2]), site, completion); continue;
          }
          if (callable.name === "native-key-mutation") {
            const [receiver, key, item, remove] = args;
            task = unaryTask("hash", key, site,
              continuation("native-mutation-hash", {receiver, key, item, remove, types: [classes.typeOf(receiver)], depth, after: completion}), depth); continue;
          }
          if (callable.name === "native-key-mutation-result") {
            const [receiver, key, item, remove, found, descriptor] = args;
            task = finishNativeMutation({receiver, key, item, remove, depth, after: completion}, site, found, descriptor); continue;
          }
          if (callable.name.startsWith("function-dictionary-")) {
            const [receiver, dictionary, key, item] = args, operation = callable.name.slice("function-dictionary-".length);
            if (!(receiver instanceof FunctionValue || receiver instanceof MethodWrapperValue || receiver instanceof ExceptionValue) || !values.isDict(dictionary) || !values.isString(classes.payload(key)) || args.length !== 4 || keywords.length)
              throw new TypeError("Invalid function dictionary operation.");
            const after = continuation("function-entry", {receiver, key, operation, after: completion});
            task = dictionaryTask(dictionary, key, site, after,
              depth, operation === "get" ? "probe" : operation === "delete" ? "remove-probe" : "set", item); continue;
          }
          if (callable.name.startsWith("instance-dictionary-")) {
            const [receiver, dictionary, key, item, found, fallback, skipNative = false] = args, operation = callable.name.slice("instance-dictionary-".length);
            if (!classes.isInstance(receiver) || !values.isDict(dictionary) || !values.isString(classes.payload(key)) || typeof found !== "boolean" || typeof skipNative !== "boolean" || ![6, 7].includes(args.length) || keywords.length)
              throw new TypeError("Invalid instance dictionary operation.");
            const after = continuation("instance-entry", {receiver, key, operation, found, fallback, skipNative, depth, after: completion});
            task = dictionaryTask(dictionary, key, site, after,
              depth, operation === "get" ? "probe" : operation === "delete" ? "remove-probe" : "set", item); continue;
          }
          if (callable.name === "instance-attribute-missing") {
            if (!classes.isInstance(args[0]) || !values.isString(classes.payload(args[1])) || args.length !== 2 || keywords.length)
              throw new TypeError("Invalid instance attribute failure.");
            classes.instanceMutationFailure(args[0], values.text(classes.payload(args[1])), args[1], true, true);
          }
          if (callable.name === "module-attribute-missing") {
            const name = values.text(classes.payload(args[1]));
            if (!(args[0] instanceof ModuleValue) || name === null || args.length !== 2 || keywords.length)
              throw new TypeError("Invalid module attribute failure.");
            classes.attributeMutationFailure(args[0], name, args[1], true, "module has no attribute " + name);
          }
          if (callable.name === "function-attribute-missing") {
            const name = values.text(classes.payload(args[1]));
            if (!(args[0] instanceof FunctionValue || args[0] instanceof MethodWrapperValue || args[0] instanceof ExceptionValue) || name === null || args.length !== 2 || keywords.length)
              throw new TypeError("Invalid function attribute failure.");
            classes.functionMissing(args[0], name, "delete", args[1]);
          }
          if (callable.name === "function-annotations") {
            const receiver = args[0];
            task = callTask(receiver.annotator, [], [], [], site,
              continuation("function-annotation-result", {receiver, after: completion}), depth);
            continue;
          }
          if (callable.name === "get_coroutine_origin_tracking_depth") {
            if (keywords.length) python("TypeError", "sys.get_coroutine_origin_tracking_depth() takes no keyword arguments");
            if (args.length) python("TypeError", "sys.get_coroutine_origin_tracking_depth() takes no arguments (" + args.length + " given)");
            task = valueTask(values.int(BigInt(moduleContext.coroutineOriginDepth)), site, completion); continue;
          }
          if (callable.name === "set_coroutine_origin_tracking_depth") {
            const count = args.length + keywords.length;
            const label = "set_coroutine_origin_tracking_depth() ";
            if (keywords.length > 1) python("TypeError", label + "takes at most 1 keyword argument (" + keywords.length + " given)");
            if (count > 1) python("TypeError", label + "takes at most 1 argument (" + count + " given)");
            if (!args.length && keywords[0] !== "depth")
              python("TypeError", label + "missing required argument 'depth' (pos 1)");
            const item = args.length ? args[0] : keywordValues[0];
            task = cIndexTask(item, site, continuation("coroutine-origin-depth", {after: completion}), depth); continue;
          }
          if (callable.name === "_typing_globals") {
            const owner = args[0] instanceof BoundMethodValue ? args[0].callable : args[0];
            const environment = owner instanceof FunctionValue ? owner.globals :
              owner instanceof ModuleValue ? owner.environment :
              owner instanceof ClassValue ? owner.annotationGlobals ?? classes.ownNamespaceEntry(owner, "__annotate_func__").value?.globals : null;
            task = valueTask(environment ? values.environmentDictionary(environment) : values.dict([]), site, completion);
            continue;
          }
          if (callable.name === "_annotationlib_globals") {
            const [argument, owner, moduleName, globals] = args;
            const name = values.text(argument);
            if (!isPythonIdentifier(name))
              python("NotImplementedError", "ForwardRef evaluation requires an ordinary identifier");
            const named = moduleName === null ? null : values.text(moduleName);
            if (moduleName !== null && named === null) python("TypeError", "ForwardRef module must be a string");
            if (globals !== null && !values.isDict(globals)) python("TypeError", "ForwardRef globals must be a dictionary");
            const environment = named === null ? null : moduleContext.module(named)?.environment;
            const defining = environment ?? (owner instanceof FunctionValue ? owner.globals :
              owner instanceof ModuleValue ? owner.environment :
                owner instanceof ClassValue ? moduleContext.module(owner.module)?.environment : null);
            task = valueTask(globals ?? (defining ? values.environmentDictionary(defining) : values.dict([])), site, completion);
            continue;
          }
          if (callable.name === "_annotationlib_builtin") {
            const name = values.text(args[0]);
            if (!SOURCE_BUILTINS.includes(name)) nameError("name '" + name + "' is not defined", name);
            const value = name === "__name__" ? values.string(Array.from("builtins", char => char.codePointAt(0))) :
              classes.builtin(name);
            task = valueTask(value, site, completion);
            continue;
          }
          if (callable.name === "_annotationlib_get") {
            const [receiver, format] = args;
            if (args.length !== 2 || keywords.length ||
                !(receiver instanceof FunctionValue || receiver instanceof ClassValue || receiver instanceof ModuleValue))
              python("TypeError", "Expected an annotated function, class or module");
            if (format === 1n) {
              task = attributeTask(receiver, "__annotations__", site, completion, depth);
              continue;
            }
            if (format !== 3n && format !== 4n) python("ValueError", "Unsupported annotation format");
            const annotator = receiver instanceof FunctionValue ? receiver.annotator :
              receiver instanceof ClassValue ? classes.ownNamespaceEntry(receiver, "__annotate_func__").value :
                environmentCell(receiver.environment, "__annotate__")?.value;
            if (annotator == null) {
              const annotations = receiver instanceof FunctionValue ? receiver.annotations :
                receiver instanceof ClassValue ? classes.ownNamespaceEntry(receiver, "__annotations__").value :
                  environmentCell(receiver.environment, "__annotations__")?.value;
              task = valueTask(annotations ?? values.dict([]), site, completion);
              continue;
            }
            const code = annotator instanceof FunctionValue ? annotator.pool.code.functions[annotator.index] : null;
            if (format === 3n) {
              if (!code?.blocks[code.body].instructions.some(([op]) => op === "annotation-forward-mode"))
                python("NotImplementedError", "FORWARDREF annotations are outside the selected expression forms");
              task = callTask(annotator, code.params.posonly.length ? [1n] : [], [], [], site,
                continuation("annotation-forward-result", {receiver, after: completion}), depth);
              continue;
            }
            const table = code?.annotationStrings;
            if (!table) python("NotImplementedError", "STRING annotations are outside the selected expression forms");
            const constants = annotator.pool.code.constants;
            task = valueTask(values.dict(table.map(([key, value]) => [constants[key], constants[value]])), site, completion);
            continue;
          }
          if (callable.name === "type-alias-value") {
            const receiver = args[0];
            task = callTask(receiver.evaluator, [1n], [], [], site,
              continuation("type-alias-result", {receiver, after: completion}), depth);
            continue;
          }
          if (["TypeVar.has_default", "TypeVarTuple.has_default", "ParamSpec.has_default"].includes(callable.name)) {
            if (keywords.length) python("TypeError", callable.name + "() takes no keyword arguments");
            if (args.length !== 1) python("TypeError", callable.name + "() takes no arguments (" + (args.length - 1) + " given)");
            task = valueTask(args[0].evaluators.default !== null, site, completion); continue;
          }
          if (callable.name === "specialize-defaulted-type") {
            task = specializeDefaultedType(args[0], args.slice(1), site, completion, depth); continue;
          }
          if (["type-var-bound", "type-var-constraints", "type-var-default"].includes(callable.name)) {
            const receiver = args[0], field = callable.name.slice("type-var-".length);
            task = callTask(receiver.evaluators[field], [1n], [], [], site,
              continuation("type-var-result", {receiver, field, after: completion}), depth);
            continue;
          }
          if (callable.name === "namespace-annotations") {
            task = annotationValue(args[0], args[1], site, completion, depth);
            continue;
          }
          if (callable.name === "method-attribute") {
            const [receiver, key] = args;
            if (!classes.isPythonMethod(receiver) || !values.isString(classes.payload(key)) || args.length !== 2 || keywords.length)
              throw new TypeError("Invalid method attribute lookup.");
            if (++depth > maxDepth) python("RecursionError", "maximum method attribute lookup depth exceeded");
            task = attributeTask(receiver.callable, values.text(classes.payload(key)), site,
              continuation("relay", {receiver, after: completion}), depth, "get", key); continue;
          }
          if (["method-abstract-marker", "method-documentation", "method-name", "method-qualname", "method-module"].includes(callable.name)) {
            const receiver = args[0];
            if (!(receiver instanceof BoundMethodValue) || keywords.length || args.length !== 1) throw new TypeError("Invalid method marker lookup.");
            if (++depth > maxDepth) python("RecursionError", "maximum method marker lookup depth exceeded");
            const attribute = callable.name === "method-documentation" ? "__doc__" : callable.name === "method-abstract-marker" ? "__isabstractmethod__" : "__" + callable.name.slice(7) + "__";
            task = attributeTask(receiver.callable, attribute, site,
              continuation("relay", {receiver, after: completion}), depth); continue;
          }
          if (callable.name === "descriptor-abstract") {
            const receiver = args[0];
            if (!(receiver instanceof PropertyValue || receiver instanceof MethodWrapperValue) || keywords.length || args.length !== 1) throw new TypeError("Invalid abstract-method flag lookup.");
            if (++depth > maxDepth) python("RecursionError", "maximum abstract-method flag lookup depth exceeded");
            task = abstractNext({receiver, position: 0, depth, after: completion}, site); continue;
          }
          if (callable.name === "property-name") {
            const receiver = args[0];
            if (!(receiver instanceof PropertyValue) || keywords.length || args.length !== 1) throw new TypeError("Invalid property name lookup.");
            if (receiver.fget === null || values.typeName(receiver.fget) !== null)
              python("AttributeError", "'property' object has no attribute '__name__'");
            if (++depth > maxDepth) python("RecursionError", "maximum property name lookup depth exceeded");
            task = attributeTask(receiver.fget, "__name__", site, continuation("property-name", {receiver, after: completion}), depth); continue;
          }
          if (["property.getter", "property.setter", "property.deleter"].includes(callable.name)) {
            const receiver = args[0];
            if (!(receiver instanceof PropertyValue)) python("TypeError", "Native property copy requires a property receiver");
            if (keywords.length || args.length !== 2) python("TypeError", "Native property copy requires one positional replacement");
            task = propertyTask(classes.propertyCopyArguments(receiver, callable.name.slice("property.".length), args[1]), receiver, site, completion, depth); continue;
          }
          if (["staticmethod.__get__", "classmethod.__get__"].includes(callable.name)) {
            const kind = callable.name.slice(0, callable.name.indexOf(".")), receiver = args[0];
            if (!(receiver instanceof MethodWrapperValue) || receiver.kind !== kind)
              python("TypeError", "Native method binding requires a matching wrapper receiver");
            if (keywords.length || args.length < 2 || args.length > 3)
              python("TypeError", "Native method binding received invalid arguments");
            if (args[1] === null && (args[2] ?? null) === null) python("TypeError", "__get__(None, None) is invalid");
            task = valueTask(kind === "staticmethod" ? receiver.callable :
              allocate(BoundMethodValue, receiver.callable, args[2] ?? classes.typeOf(args[1]), true), site, completion); continue;
          }
          if (["property.__get__", "property.__set__", "property.__delete__"].includes(callable.name)) {
            const reading = callable.name === "property.__get__", setting = callable.name === "property.__set__";
            if (!(args[0] instanceof PropertyValue)) python("TypeError", "Native property operation requires a property receiver");
            if (keywords.length || (reading ? args.length < 2 || args.length > 3 : args.length !== (setting ? 3 : 2)))
              python("TypeError", "Native property operation received invalid arguments");
            const receiver = args[0], target = args[1];
            if (reading && target === null) {
              if ((args[2] ?? null) === null) python("TypeError", "__get__(None, None) is invalid");
              task = valueTask(receiver, site, completion); continue;
            }
            const accessor = receiver[reading ? "fget" : setting ? "fset" : "fdel"];
            if (accessor === null) {
              task = callTask(classes.builtin("property-no-" + (reading ? "getter" : setting ? "setter" : "deleter")), [receiver, target], [], [], site, completion, depth); continue;
            }
            const after = reading ? continuation("relay", {receiver, after: completion}) :
              continuation("attribute-write", {receiver, after: completion});
            task = callTask(accessor, setting ? [target, args[2]] : [target], [], [], site, after, depth); continue;
          }
          if (["type.__getattribute__", "type.__setattr__", "type.__delattr__"].includes(callable.name)) {
            const writing = callable.name !== "type.__getattribute__", setting = callable.name === "type.__setattr__";
            if (keywords.length || args.length !== (setting ? 3 : 2)) python("TypeError", "Native type attribute operation received invalid arguments");
            if (!classes.isType(args[0])) python("TypeError", "Native type attribute operation requires a type receiver");
            const name = nativeAttributeName(args[1]);
            if (writing && args[0] instanceof BuiltinValue) python("TypeError", "Cannot mutate an immutable native type");
            task = attributeTask(args[0], name, site, completion, depth, setting ? "native-set" : writing ? "native-delete" : "native-get", args[1], null, args[2] ?? null); continue;
          }
          if (["object.__getattribute__", "object.__setattr__", "object.__delattr__"].includes(callable.name)) {
            const writing = callable.name !== "object.__getattribute__", setting = callable.name === "object.__setattr__";
            if (keywords.length || args.length !== (setting ? 3 : 2)) python("TypeError", "Native attribute operation received invalid arguments");
            const name = nativeAttributeName(args[1]);
            if (writing && args[0] instanceof ClassValue) python("TypeError", "object attribute mutation requires an ordinary instance");
            const identityLayout = ["__name__", "__qualname__", "__module__"].includes(name) && (args[0] instanceof FunctionValue || classes.isPythonMethod(args[0]));
            if (identityLayout && !writing && classes.isPythonMethod(args[0])) python("AttributeError", "Method identity metadata requires ordinary callable fallback.");
            task = attributeTask(args[0], name, site, completion, depth, setting ? "native-set" : writing ? "native-delete" : "native-get", args[1], null, args[2] ?? null); continue;
          }
          if (["getattr", "setattr", "delattr", "hasattr"].includes(callable.name)) {
            const name = callable.name, writing = name === "setattr" || name === "delattr";
            if (keywords.length || args.length < 2 || args.length > (name === "getattr" || name === "setattr" ? 3 : 2) || name === "setattr" && args.length !== 3)
              python("TypeError", name + "() received invalid arguments");
            const attribute = values.text(classes.payload(args[1]));
            if (attribute === null) python("TypeError", "attribute name must be string");
            if (attribute.length > 256) hard("BUDGET", "ExecutionLimitError", "Attribute name budget exceeded.");
            const receiver = args[0], optional = name === "hasattr" || name === "getattr" && args.length === 3;
            const target = writing ? continuation("attribute-write", {receiver, after: completion}) : optional ?
              continuation("attribute-result", {receiver, default: args[2] ?? null, mode: name, after: completion}) : completion;
            if (!writing) {
              const after = optional ? target : continuation("attribute-context", {receiver, key: args[1], after: target});
              task = attributeTask(receiver, attribute, site, after, depth, "get", args[1]); continue;
            }
            if (receiver instanceof ModuleValue) {
              task = attributeTask(receiver, attribute, site, target, depth, writing ? name === "setattr" ? "set" : "delete" : "get", args[1], null, args[2] ?? null); continue;
            }
            if (writing && (classes.lookupMayCallback(receiver) || classes.hasAttributeHook(receiver, name === "setattr" ? "__setattr__" : "__delattr__"))) {
              task = attributeTask(receiver, attribute, site, completion, depth, name === "setattr" ? "set" : "delete", args[1], null, args[2] ?? null); continue;
            }
            if (!writing &&
                (classes.lookupMayCallback(receiver) || classes.hasAttributeHook(receiver, "__getattribute__") || classes.hasAttributeHook(receiver, "__getattr__") || userProtocol(receiver) && attribute === "__class__" && classes.hasSlot(classes.checkingType(receiver), "__class__"))) {
              task = attributeTask(receiver, attribute, site, target, depth, "get", args[1]); continue;
            }
            let plan;
            try { plan = writing ? classes.write(receiver, attribute, args[2] ?? null, name === "delattr", args[1]) : classes.read(receiver, attribute, false, args[1]); }
            catch (error) {
              const recovery = error instanceof Raised && recover(error.value, target, site);
              if (!recovery) throw error;
              task = recovery; continue;
            }
            task = plan.kind === "value" ? valueTask(writing ? null : name === "hasattr" ? true : plan.value, site, completion) :
              callTask(plan.callable, plan.args, [], [], site,
                plan.kind === "bind-call" ? continuation("invoke", {args: plan.invokeArgs, keywords: [], keywordValues: [], after: target, depth}) : target, depth);
            continue;
          }
          if (callable instanceof ValueMethod && callable.receiver instanceof AnextAwaitableValue) {
            const {name, receiver} = callable;
            if (keywords.length) python("TypeError", "anext_awaitable." + name + "() takes no keyword arguments");
            if (name === "send" && args.length !== 1)
              python("TypeError", "anext_awaitable.send() takes exactly one argument (" + args.length + " given)");
            if (name === "close" && args.length)
              python("TypeError", "anext_awaitable.close() takes no arguments (" + args.length + " given)");
            if (["__iter__", "__await__", "__next__"].includes(name) && args.length)
              python("TypeError", "expected 0 arguments, got " + args.length);
            const throwArgs = name === "throw" && args.length !== 1 ? args : null;
            task = name === "__iter__" || name === "__await__" ? valueTask(receiver, site, completion) :
              driveAnext(receiver, name === "__next__" ? "send" : name, args[0] ?? null, site, completion, throwArgs);
            continue;
          }
          if (callable instanceof ValueMethod && callable.receiver instanceof AsyncGeneratorValue) {
            const {name, receiver} = callable;
            if (keywords.length) python("TypeError", "async_generator." + name + "() takes no keyword arguments");
            if (name === "asend" && args.length !== 1)
              python("TypeError", "async_generator.asend() takes exactly one argument (" + args.length + " given)");
            if (!["asend", "athrow"].includes(name) && args.length)
              python("TypeError", name === "aclose" ? "async_generator.aclose() takes no arguments (" + args.length + " given)" : "expected 0 arguments, got " + args.length);
            const operation = name === "aclose" ? "close" : name === "athrow" ? "throw" : "send";
            const throwArgs = name === "athrow" && args.length !== 1 ? Object.freeze([...args]) : null;
            task = deliver(name === "__aiter__" ? receiver :
              allocate(AsyncGeneratorAwaitableValue, receiver, operation, throwArgs === null ? args[0] ?? null : null, throwArgs), completion, site);
            continue;
          }
          if (callable instanceof ValueMethod && callable.receiver instanceof AsyncGeneratorAwaitableValue) {
            const {name, receiver} = callable;
            if (name === "throw" && keywords.length)
              python("TypeError", classes.typeOf(receiver).name + ".throw() takes no keyword arguments");
            if (keywords.length || name !== "throw" && args.length !== Number(name === "send"))
              python("TypeError", "Invalid async generator awaitable method arguments");
            const throwArgs = name === "throw" && args.length !== 1 ? args : null;
            task = name === "__iter__" || name === "__await__" ? valueTask(receiver, site, completion) :
              driveAsyncGenerator(receiver, name === "__next__" ? "send" : name, args[0] ?? null, site, completion, throwArgs);
            continue;
          }
          if (callable instanceof ValueMethod && callable.receiver instanceof CoroutineValue) {
            const {name, receiver} = callable;
            if (keywords.length) python("TypeError", "coroutine." + name + "() takes no keyword arguments");
            if (name === "__await__") {
              if (args.length) python("TypeError", "expected 0 arguments, got " + args.length);
              task = deliver(allocate(CoroutineIteratorValue, receiver), completion, site);
              continue;
            }
            if (name === "throw" && args.length > 1) {
              task = legacyThrow(receiver, args, site, completion, depth); continue;
            }
            if (name === "throw" && !args.length) python("TypeError", "throw expected at least 1 argument, got 0");
            if (name === "send" && args.length !== 1)
              python("TypeError", "coroutine.send() takes exactly one argument (" + args.length + " given)");
            if (name === "close" && args.length)
              python("TypeError", "coroutine.close() takes no arguments (" + args.length + " given)");
            task = resumeGenerator(receiver, name, args[0] ?? null, site, completion);
            continue;
          }
          if (callable instanceof ValueMethod && callable.receiver instanceof CoroutineIteratorValue) {
            const {name, receiver} = callable;
            if (keywords.length) python("TypeError", "coroutine_wrapper." + name + "() takes no keyword arguments");
            if (name === "throw" && args.length > 1) {
              task = legacyThrow(receiver.coroutine, args, site, completion, depth); continue;
            }
            if (name === "throw" && !args.length) python("TypeError", "throw expected at least 1 argument, got 0");
            if (name === "send" && args.length !== 1) python("TypeError", "coroutine_wrapper.send() takes exactly one argument (" + args.length + " given)");
            if (name === "close" && args.length) python("TypeError", "coroutine_wrapper.close() takes no arguments (" + args.length + " given)");
            if (["__iter__", "__next__"].includes(name) && args.length) python("TypeError", "expected 0 arguments, got " + args.length);
            task = name === "__iter__" ? deliver(receiver, completion, site) :
              resumeGenerator(receiver.coroutine, name === "__next__" ? "send" : name, args[0] ?? null, site, completion);
            continue;
          }
          if (callable instanceof ValueMethod && callable.receiver instanceof GeneratorValue) {
            if (callable.name === "throw") {
              if (keywords.length) python("TypeError", "generator.throw() takes no keyword arguments");
              if (!args.length) python("TypeError", "throw expected at least 1 argument, got 0");
              if (args.length > 1) { task = legacyThrow(callable.receiver, args, site, completion, depth); continue; }
            }
            if (keywords.length || args.length !== (callable.name === "close" || callable.name === "__iter__" || callable.name === "__next__" ? 0 : 1))
              python("TypeError", "Invalid generator method arguments");
            if (callable.name === "__iter__") { task = deliver(callable.receiver, completion, site); continue; }
            task = resumeGenerator(callable.receiver, callable.name === "__next__" ? "send" : callable.name, args[0] ?? null, site, completion);
            continue;
          }
          if (callable instanceof ValueMethod && values.isView(callable.receiver)) {
            if (["__enter__", "__exit__"].includes(callable.name)) {
              task = viewContext(callable.name, callable.receiver, args, keywords, site, completion); continue;
            }
            if (args.length || keywords.length) {
              if (callable.name === "tobytes" && args.length <= 1 && keywords.every(name => name === "order"))
                hard("UNSUPPORTED", "UnsupportedOperationError", "Buffer byte-order options require a later value stage.");
              python("TypeError", callable.name + "() requires no arguments");
            }
            const receiver = callable.receiver;
            if (callable.name === "release") { task = valueTask(values.releaseView(receiver), site, completion); continue; }
            values.liveView(receiver);
            const result = callable.name === "toreadonly" ? values.view(receiver, true) : callable.name === "tobytes" ?
              values.binaryValue(values.viewItems(receiver)) : values.list(values.viewItems(receiver).map(byte => values.int(BigInt(byte))));
            task = valueTask(result, site, completion); continue;
          }
          if (callable.name === "memoryview") {
            count("builtin:memoryview");
            const bound = bindNamed(["object"], args, keywords, keywordValues);
            if (!bound.has("object")) python("TypeError", "memoryview() requires an object argument");
            task = valueTask(values.view(bound.get("object")), site, completion); continue;
          }
          if (callable instanceof ValueMethod && ["encode", "decode"].includes(callable.name) &&
              (values.isString(callable.receiver) || values.isBinary(callable.receiver))) {
            const bound = bindNamed(["encoding", "errors"], args, keywords, keywordValues);
            task = valueTask(callable.name === "encode" ? values.encodeText(callable.receiver, classes.payload(bound.get("encoding")), classes.payload(bound.get("errors"))) :
              values.decodeBinary(callable.receiver, classes.payload(bound.get("encoding")), classes.payload(bound.get("errors"))), site, completion); continue;
          }
          if (["bytes", "bytearray"].includes(callable.name)) {
            count("builtin:" + callable.name);
            const bound = bindNamed(["source", "encoding", "errors"], args, keywords, keywordValues), source = bound.get("source"), mutable = callable.name === "bytearray";
            if (bound.has("encoding") || bound.has("errors")) {
              if (!values.isString(classes.payload(source)) || !bound.has("encoding")) python("TypeError", "encoding/errors require a string source and encoding");
              task = valueTask(values.encodeText(classes.payload(source), classes.payload(bound.get("encoding")), classes.payload(bound.get("errors")), mutable, source), site, completion); continue;
            }
            if (!bound.has("source")) { task = valueTask(values.binaryValue([], mutable), site, completion); continue; }
            if (values.isString(source)) python("TypeError", "string argument without an encoding");
            if (values.isView(source)) { task = valueTask(values.binaryValue(values.viewItems(source), mutable), site, completion); continue; }
            if (values.isBinary(source)) { task = valueTask(!mutable && !source.mutable ? source : values.binaryValue(source.items, mutable), site, completion); continue; }
            if (userProtocol(source)) {
              const plan = !mutable ? classes.special(source, "__bytes__") : null;
              if (plan) {
                const finish = continuation("binary-result", {receiver: source, after: completion});
                task = plan.kind === "value" ? callTask(plan.value, [], [], [], site, finish, depth) :
                  callTask(plan.callable, plan.args, [], [], site, continuation("invoke", {args: [], keywords: [], keywordValues: [], after: finish, depth}), depth);
                continue;
              }
              if (classes.lookup(classes.checkingType(source), "__index__").found) {
                task = unaryTask("index", source, site, continuation("binary-count", {receiver: source, mutable, after: completion}), depth); continue;
              }
            }
            task = ["bigint", "boolean"].includes(typeof source) ? valueTask(values.binaryCount(source, mutable), site, completion) :
              consumeTask(callable.name, source, site, completion, depth); continue;
          }
          if (callable instanceof ValueMethod && values.isSet(callable.receiver)) {
            const receiver = callable.receiver, name = callable.name;
            if (["isdisjoint", "issuperset", "issubset"].includes(name)) {
              task = namedSetScan(name, receiver, args, keywords, site, completion, depth); continue;
            }
            if (["intersection", "intersection_update"].includes(name)) {
              task = namedSetIntersection(name, receiver, args, keywords, site, completion, depth); continue;
            }
            if (["difference", "difference_update"].includes(name)) {
              task = namedSetDifference(name, receiver, args, keywords, site, completion, depth); continue;
            }
            if (["symmetric_difference", "symmetric_difference_update"].includes(name)) {
              task = namedSetSymmetricDifference(name, receiver, args, keywords, site, completion, depth); continue;
            }
            if (["update", "union"].includes(name)) {
              task = namedSetMerge(name, receiver, args, keywords, site, completion, depth); continue;
            }
            if (name === "pop") {
              task = namedSetPop(receiver, args, keywords, site, completion); continue;
            }
            if (keywords.length || args.length !== (["add", "discard", "remove"].includes(name) ? 1 : 0))
              python("TypeError", name + "() received invalid arguments");
            if (name === "copy" || name === "clear") {
              task = valueTask(name === "copy" ? values.copySet(receiver) : values.clearSet(receiver), site, completion); continue;
            }
            const key = name === "add" ? args[0] : values.setLookupKey(args[0]); state.temporaries.push(key);
            task = dictionaryTask(receiver.storage, key, site, completion, depth,
              {add: "set", discard: "discard", remove: "delete"}[name], null); continue;
          }
          if (["set", "frozenset"].includes(callable.name)) {
            count("builtin:" + callable.name);
            if (args.length > 1 || keywords.length) python("TypeError", callable.name + "() accepts at most one positional iterable");
            if (values.isSet(args[0])) {
              task = valueTask(values.copySet(args[0], callable.name === "frozenset"), site, completion); continue;
            }
            task = args.length ? consumeTask(callable.name, args[0], site, completion, depth) :
              valueTask(values.newSet(callable.name === "frozenset"), site, completion); continue;
          }
          if (["list", "tuple"].includes(callable.name)) {
            count("builtin:" + callable.name);
            if (args.length > 1 || keywords.length) python("TypeError", callable.name + "() accepts at most one positional argument");
            const source = args[0];
            if (args.length && (source instanceof FrameLocalsValue || source instanceof GeneratorValue || source instanceof AnextAwaitableValue ||
                userProtocol(source) || source instanceof ProtocolIteratorValue || protocolProxyOwner(source))) {
              task = consumeTask(callable.name, source, site, completion, depth); continue;
            }
            if (callable.name === "tuple" && values.isSequenceType(source, "tuple")) { task = valueTask(source, site, completion); continue; }
            if (args.length && callable.name === "list") values.checkConstructionHint(source);
            const result = values.list([]); state.temporaries.push(result);
            if (args.length) {
              const iterator = values.iterator(source); state.temporaries.push(iterator);
              while (true) {
                let item;
                try { item = values.next(iterator); }
                catch (error) { if (error instanceof Raised && isException(error.value, "StopIteration")) break; throw error; }
                state.temporaries.push(item); values.append(result, item); state.temporaries.pop();
              }
            }
            task = valueTask(callable.name === "tuple" ? values.tuple(result.items) : result, site, completion); continue;
          }
          if (["all", "any"].includes(callable.name)) {
            count("builtin:" + callable.name);
            if (args.length !== 1 || keywords.length) python("TypeError", callable.name + "() requires one positional iterable");
            task = consumeTask(callable.name, args[0], site, completion, depth); continue;
          }
          if (["map", "filter", "enumerate", "zip"].includes(callable.name)) {
            count("builtin:" + callable.name);
            task = lazy.start(callable.name, args, keywords, keywordValues, site, completion, depth); continue;
          }
          if (callable.name === "sorted") {
            count("builtin:sorted");
            task = sorting.start(args, keywords, keywordValues, site, completion, depth); continue;
          }
          if (callable.name === "sum") {
            count("builtin:sum");
            if (!args.length) python("TypeError", "sum() takes at least 1 positional argument (0 given)");
            if (args.length + keywords.length > 2) python("TypeError", "sum() takes at most 2 arguments (" + (args.length + keywords.length) + " given)");
            const invalid = keywords.find(name => name !== "start");
            if (invalid !== undefined) python("TypeError", "sum() got an unexpected keyword argument '" + invalid + "'");
            const result = args.length > 1 ? args[1] : keywords.length ? keywordValues[0] : 0n;
            task = unaryTask("iter", args[0], site, continuation("sum-iter", {result, phase: "initial", depth, after: completion}), depth); continue;
          }
          if (["min", "max"].includes(callable.name)) {
            count("builtin:" + callable.name);
            if (!args.length) python("TypeError", callable.name + " expected at least 1 argument, got 0");
            const invalid = keywords.find(name => !["key", "default"].includes(name));
            if (invalid !== undefined) python("TypeError", callable.name + "() got an unexpected keyword argument '" + invalid + "'");
            const hasDefault = keywords.includes("default");
            if (hasDefault && args.length > 1) python("TypeError", "Cannot specify a default for " + callable.name + "() with multiple positional arguments");
            const record = {name: callable.name, key: keywords.includes("key") ? keywordValues[keywords.indexOf("key")] : null,
              fallback: hasDefault ? keywordValues[keywords.indexOf("default")] : null, hasDefault,
              found: false, depth, after: completion};
            const source = args.length === 1 ? args[0] : values.tuple(args);
            task = unaryTask("iter", source, site, continuation("selection-iter", record), depth); continue;
          }
          if (values.numeric && numericNames.has(callable.name)) {
            count("builtin:"+callable.name);
            task = numericTask(callable.name,bindNumeric(callable.name,args,keywords,keywordValues),site,completion,depth); continue;
          }
          if (callable.name === "id") {
            count("builtin:id");
            if (args.length !== 1 || keywords.length) python("TypeError", "id() requires one positional value");
            task = valueTask(values.objectId(args[0]), site, completion); continue;
          }
          if (callable.name === "type.__dir__") {
            if (args.length !== 1 || keywords.length || !classes.isType(args[0]))
              python("TypeError", "type.__dir__ requires one positional actual type");
            const receiver = args[0], result = values.dict([]); state.temporaries.push(receiver, result);
            if (receiver instanceof ClassValue && (receiver.metaclass !== null || classes.lookupMayCallback(receiver))) {
              task = graphDirectory({receiver, result, depth, after: completion}, receiver, site); continue;
            }
            task = classDirectoryNext({receiver, result, pending: [receiver], owner: null, names: [], position: 0, depth, after: completion}, site); continue;
          }
          if (callable.name === "object.__dir__") {
            if (args.length !== 1 || keywords.length) python("TypeError", "object.__dir__ requires one positional receiver");
            const receiver = args[0];
            if (receiver instanceof InstanceValue || classes.isType(receiver)) {
              task = attributeTask(receiver, "__dict__", site,
                continuation("object-dir-dictionary", {receiver, depth, after: completion}), depth); continue;
            }
            if (classes.isPythonMethod(receiver) || receiver instanceof SuperValue || receiver instanceof MethodWrapperValue || receiver instanceof ModuleValue) {
              task = attributeTask(receiver, "__dict__", site,
                continuation("method-dir-dictionary", {receiver, depth, after: completion}), depth); continue;
            }
            if (classes.hasFixedDirectory(receiver)) {
              const result = values.dict([]); state.temporaries.push(result);
              task = nativeDirectoryNext({receiver, result, position: 0, depth, after: completion}, site); continue;
            }
            if (!(receiver instanceof FunctionValue)) hard("UNSUPPORTED", "UnsupportedOperationError", "Default directories for this layout require their own stage.");
            const dictionary = classes.functionDictionary(receiver); state.temporaries.push(dictionary);
            const result = values.copyDictionary(dictionary); state.temporaries.push(result);
            task = nativeDirectoryNext({receiver, result, position: 0, depth, after: completion}, site); continue;
          }
          if (callable.name === "descriptor-qualification") {
            task = attributeTask(args[0].nativeOwner, "__qualname__", site, continuation("descriptor-qualification", {receiver: args[0], after: completion}), depth); continue;
          }
          if (callable.name === "native-method-qualname") {
            task = attributeTask(args[0].receiver, "__qualname__", site, continuation("native-method-qualname", {receiver: args[0], after: completion}), depth); continue;
          }
          if (["mappingproxy", "mappingproxy.__new__"].includes(callable.name)) {
            let operands = callable.name.endsWith(".__new__") ? args.slice(1) : args;
            if (!operands.length && keywords.length === 1 && keywords[0] === "mapping") operands = keywordValues;
            else if (keywords.length) python("TypeError", "mappingproxy received invalid arguments");
            if (operands.length !== 1 || callable.name.endsWith(".__new__") && args[0] !== classes.builtin("mappingproxy")) python("TypeError", "mappingproxy requires one mapping");
            const owner = operands[0], payload = classes.payload(owner), kind = values.typeName(payload);
            const ownedMapping = owner instanceof InstanceValue && !["list", "tuple"].includes(kind) &&
              (values.isDict(payload) || isNativeIndexedProxyOwner(payload) || classes.hasSlot(owner.type, "__getitem__"));
            if (!(values.isDict(owner) || owner instanceof ClassNamespaceValue || isNativeIndexedProxyOwner(owner) || ownedMapping))
              python("TypeError", "mappingproxy() argument must be a mapping, not " + classes.typeOf(owner).name);
            if (values.isDict(owner)) values.enableNamespace(owner);
            task = valueTask(allocate(ClassNamespaceValue, owner), site, completion); continue;
          }
          if (callable.name.startsWith("mappingproxy.") || /^dict_(keys|values|items)\./.test(callable.name)) {
            const [receiver, other] = args, name = callable.name.slice(callable.name.indexOf(".") + 1);
            const proxy = receiver instanceof ClassNamespaceValue, view = receiver instanceof DictionaryViewValue;
            if (!(proxy || view)) python("TypeError", "Native mapping operation requires a matching receiver");
            if (isSetView(receiver) && ["__or__", "__ror__", "__sub__", "__rsub__", "__xor__", "__rxor__"].includes(name)) {
              if (keywords.length) python("TypeError", "wrapper " + name + "() takes no keyword arguments");
              if (args.length !== 2) python("TypeError", "expected 1 argument, got " + (args.length - 1));
              const [left, right] = name.startsWith("__r") ? [other, receiver] : [receiver, other];
              const operation = name.endsWith("sub__") ? "subtract" : name.endsWith("xor__") ? "bit-xor" : "bit-or";
              task = viewSetBinary(operation, left, right, site, completion, depth);
              continue;
            }
            if (isSetView(receiver) && ["__and__", "__rand__"].includes(name)) {
              if (keywords.length) python("TypeError", "wrapper " + name + "() takes no keyword arguments");
              if (args.length !== 2) python("TypeError", "expected 1 argument, got " + (args.length - 1));
              task = name === "__rand__" && isSetView(other) ? viewIntersection(other, receiver, site, completion, depth) :
                viewIntersection(receiver, other, site, completion, depth);
              continue;
            }
            if (isSetView(receiver) && Object.hasOwn(NATIVE_COMPARISONS, name)) {
              if (keywords.length) python("TypeError", "wrapper " + name + "() takes no keyword arguments");
              if (args.length !== 2) python("TypeError", "expected 1 argument, got " + (args.length - 1));
              task = viewComparison(NATIVE_COMPARISONS[name], receiver, other, site, completion, depth) ??
                valueTask(moduleContext.builtin("NotImplemented", () => allocate(NotImplementedValue)), site, completion);
              continue;
            }
            if (view && name === "isdisjoint") {
              if (keywords.length) python("TypeError", callable.name + "() takes no keyword arguments");
              if (args.length !== 2) python("TypeError", callable.name + "() takes exactly one argument (" + (args.length - 1) + " given)");
              const size = receiver.dictionary.entries.length;
              if (receiver === other) { task = valueTask(size === 0, site, completion); continue; }
              const otherSize = other instanceof DictionaryViewValue && other.kind !== 1 ? other.dictionary.entries.length :
                values.isSet(other) ? other.storage.entries.length : size;
              const [target, source] = size < otherSize ? [other, receiver] : [receiver, other];
              task = viewScan(target, source, false, true, site, completion, depth); continue;
            }
            const owner = proxy ? protocolProxyOwner(receiver) : null;
            if (owner && ["keys", "values", "items", "copy", "get"].includes(name)) {
              if (name === "get") {
                if (keywords.length) python("TypeError", "mappingproxy.get() takes no keyword arguments");
                if (args.length < 2) python("TypeError", "get expected at least 1 argument, got 0");
                if (args.length > 3) python("TypeError", "get expected at most 2 arguments, got " + (args.length - 1));
              } else {
                if (keywords.length) python("TypeError", "mappingproxy." + name + "() takes no keyword arguments");
                if (args.length !== 1) python("TypeError", "mappingproxy." + name + "() takes no arguments (" + (args.length - 1) + " given)");
              }
              const operands = name === "get" ? [other, args[2] ?? null] : [];
              const after = continuation("relay", {receiver, after: completion});
              task = attributeTask(owner, name, site, continuation("invoke", {args: operands, keywords: [], keywordValues: [], after, depth}), depth);
              continue;
            }
            const unary = {__len__: "len", __iter__: "iter", __hash__: "hash", __repr__: "repr", __str__: "str"}[name];
            if (owner && unary) {
              if (args.length !== 1 || keywords.length) python("TypeError", "Native mapping operation takes no arguments");
              task = unaryTask(unary, receiver, site, completion, depth); continue;
            }
            if (owner && name === "__reversed__") {
              if (args.length !== 1 || keywords.length) python("TypeError", "Native mapping operation takes no arguments");
              task = callTask(classes.builtin("reversed"), [receiver], [], [], site, completion, depth); continue;
            }
            const dictionary = proxy ? values.classNamespaceDictionary(receiver) : receiver.dictionary;
            if (["get", "__contains__", "__getitem__", "__eq__", "__ne__", "__lt__", "__le__", "__gt__", "__ge__", "__or__", "__ror__", "__ior__"].includes(name)) {
              if (name !== "get" && (args.length !== 2 || keywords.length)) python("TypeError", "Native mapping operation requires one argument");
              if (name === "__contains__") { task = containsTask(receiver, other, site, completion, depth); continue; }
              if (name === "__getitem__") { task = itemTask(receiver, other, site, completion, depth); continue; }
              if (name === "__ior__") python("TypeError", "mappingproxy does not support in-place union");
              const comparisons = {__eq__: "equal", __ne__: "not-equal", __lt__: "less", __le__: "less-equal", __gt__: "greater", __ge__: "greater-equal"};
              if (proxy && comparisons[name]) {
                if (values.isDict(other)) values.enableNamespace(other);
                task = compareTask(comparisons[name], owner ?? dictionary, proxyOperand(other), site, proxyRelay(receiver, other, completion), depth); continue;
              }
              if (proxy && ["__or__", "__ror__"].includes(name)) {
                const a = owner ?? dictionary, b = proxyOperand(other);
                task = arithmeticTask("bit-or", name === "__or__" ? [a, b] : [b, a], site, proxyRelay(receiver, other, completion), depth); continue;
              }
            } else if (["keys", "values", "items", "copy", "__len__", "__iter__", "__reversed__", "__hash__"].includes(name)) {
              if (args.length !== 1 || keywords.length) python("TypeError", "Native mapping operation takes no arguments");
              if (name === "__hash__") python("TypeError", "unhashable type: 'dict'");
              const value = name === "copy" ? values.copyDictionary(dictionary) : name === "__len__" ? values.int(BigInt(dictionary.entries.length)) :
                ["keys", "values", "items"].includes(name) ? values.dictionaryView(dictionary, ["keys", "values", "items"].indexOf(name)) :
                values.dictionaryIterator(dictionary, proxy ? 0 : receiver.kind, name === "__reversed__", view ? receiver.owner ?? dictionary : dictionary);
              task = valueTask(value, site, completion); continue;
            }
            if (name !== "get") hard("UNSUPPORTED", "UnsupportedOperationError", "Native dictionary view API " + callable.name + " is owned by #116/#117.");
          }
          if (callable.name === "reversed") {
            if (keywords.length) python("TypeError", "reversed() takes no keyword arguments");
            if (args.length !== 1) python("TypeError", "reversed expected 1 argument, got " + args.length);
            const receiver = args[0];
            const owner = protocolProxyOwner(receiver);
            if (owner) {
              task = callTask(callable, [owner], [], [], site, continuation("relay", {receiver, after: completion}), depth);
              continue;
            }
            if (userProtocol(receiver)) {
              const plan = classes.special(receiver, "__reversed__");
              if (plan) {
                task = plan.kind === "value" ? valueTask(plan.value, site, continuation("reverse-bound", {receiver, after: completion, depth})) :
                  callTask(plan.callable, plan.args, [], [], site, continuation("reverse-bound", {receiver, after: completion, depth}), depth);
                continue;
              }
              if (!classes.lookup(classes.checkingType(receiver), "__getitem__").found)
                python("TypeError", "'" + classes.checkingType(receiver).name + "' object is not reversible");
              task = unaryTask("len", receiver, site, continuation("reverse-length", {receiver, after: completion, depth}), depth); continue;
            }
            const dictionary = receiver instanceof ClassNamespaceValue ? values.classNamespaceDictionary(receiver) : receiver instanceof DictionaryViewValue ? receiver.dictionary : values.isDict(receiver) ? receiver : null;
            if (dictionary === null) {
              if (!["str", "list", "tuple", "bytes", "bytearray", "memoryview", "range"].includes(values.typeName(receiver)))
                python("TypeError", "'" + classes.checkingType(receiver).name + "' object is not reversible");
              task = nativeReverse(receiver, site, completion); continue;
            }
            task = valueTask(values.dictionaryIterator(dictionary, receiver instanceof DictionaryViewValue ? receiver.kind : 0, true,
              receiver instanceof DictionaryViewValue ? receiver.owner ?? dictionary : dictionary), site, completion); continue;
          }
          if (callable.name === "mappingproxy.get") {
            const [receiver, key, fallback = null] = args;
            if (!(receiver instanceof ClassNamespaceValue) || args.length < 2 || args.length > 3 || keywords.length)
              python("TypeError", "get() requires one or two positional arguments");
            task = dictionaryTask(values.classNamespaceDictionary(receiver), key, site, continuation("proxy-get", {receiver, fallback, after: completion}), depth, "probe"); continue;
          }
          if (["locals", "vars", "dir"].includes(callable.name)) {
            count("builtin:" + callable.name);
            if (keywords.length || args.length > (callable.name === "locals" ? 0 : 1)) python("TypeError", callable.name + "() received invalid arguments");
            if (args.length) {
              const receiver = args[0];
              if (callable.name === "dir" && receiver?.nativePayload instanceof ModuleValue && !classes.hasSlot(receiver.type, "__dir__")) {
                task = callTask(classes.builtin("module.__dir__"), [receiver], [], [], site, continuation("dir-sort", {receiver, depth, after: completion}), depth); continue;
              }
              if (callable.name === "dir" && receiver instanceof ModuleValue) {
                task = attributeTask(receiver, "__dir__", site, continuation("module-dir", {receiver, depth, after: completion}), depth); continue;
              }
              if (callable.name === "vars") {
                if (!(receiver instanceof ExceptionValue || receiver instanceof ModuleValue || receiver instanceof InstanceValue || classes.isType(receiver) || receiver instanceof FunctionValue || receiver instanceof MethodWrapperValue || receiver instanceof SuperValue || classes.isPythonMethod(receiver))) {
                  if (values.typeName(receiver) !== null || receiver instanceof FrameValue || receiver instanceof GeneratorValue || receiver instanceof ProtocolIteratorValue ||
                      receiver instanceof BuiltinValue && !classes.isType(receiver)) python("TypeError", "vars() argument must have a __dict__ attribute");
                  hard("UNSUPPORTED", "UnsupportedOperationError", "This object's namespace requires a separate dictionary contract.");
                }
                task = attributeTask(receiver, "__dict__", site, continuation("vars-result", {receiver, after: completion}), depth); continue;
              }
              if (receiver instanceof FunctionValue || classes.hasFixedDirectory(receiver) || classes.isPythonMethod(receiver)) {
                const after = continuation("dir-sort", {receiver, depth, after: continuation("relay", {receiver, after: completion})});
                task = callTask(classes.builtin("object.__dir__"), [receiver], [], [], site, after, depth); continue;
              }
              const type = classes.checkingType(receiver);
              if (classes.isType(receiver) && (type === null || !classes.hasSlot(type, "__dir__"))) {
                const after = continuation("dir-sort", {receiver, depth, after: continuation("relay", {receiver, after: completion})});
                task = callTask(classes.builtin("type.__dir__"), [receiver], [], [], site, after, depth); continue;
              }
              if (receiver instanceof InstanceValue && !classes.hasSlot(type, "__dir__")) {
                const after = continuation("dir-sort", {receiver, depth, after: continuation("relay", {receiver, after: completion})});
                task = callTask(classes.builtin("object.__dir__"), [receiver], [], [], site, after, depth); continue;
              }
              if (type === null || !classes.hasSlot(type, "__dir__"))
                hard("UNSUPPORTED", "UnsupportedOperationError", "Default directories require their own namespace contract.");
              if (++depth > maxDepth) python("RecursionError", "maximum implicit directory dispatch depth exceeded");
              const plan = classes.bindAttribute(classes.lookup(type, "__dir__").value, receiver, type);
              const target = continuation("dir-result", {receiver, depth, after: completion});
              task = plan.kind === "value" ? callTask(plan.value, [], [], [], site, target, depth) :
                callTask(plan.callable, plan.args, [], [], site, continuation("invoke", {args: [], keywords: [], keywordValues: [], after: target, depth}), depth);
              continue;
            }
            const frame = state.frames.at(-1);
            if (frame.dynamicNamespace || frame.index === 0 || frame.fn.kind === "class") {
              const dictionary = frame.fn.kind === "class" || frame.dynamicNamespace ? classNamespace(frame) : values.environmentDictionary(frame.callable.globals);
              if (callable.name === "dir" && !values.isDict(dictionary)) {
                task = attributeTask(dictionary, "keys", site, continuation("class-mapping-dir-call", {receiver: dictionary, depth, after: completion})); continue;
              }
              task = callable.name === "dir" ? valueTask(values.list(dictionary.entries.map(entry => entry.key)), site, continuation("dir-sort", {receiver: dictionary, depth, after: completion})) :
                valueTask(dictionary, site, completion); continue;
            }
            const activeFrame = visibleFrame(state.frames.at(-1));
            if (activeFrame.reflector?.extras !== null && activeFrame.reflector?.extras !== undefined) {
              const proxy = allocate(FrameLocalsValue, activeFrame.reflector); state.temporaries.push(proxy);
              task = frameSnapshot(proxy, site, callable.name === "dir" ? continuation("frame-result", {action: "local-dir", receiver: proxy, after: completion}) : completion); continue;
            }
            const bindings = optimizedBindings();
            if (callable.name === "dir") {
              const names = [];
              for (const [name] of bindings) {
                const key = values.string(Array.from(name, char => char.codePointAt(0))); state.temporaries.push(key); names.push(key);
              }
              task = valueTask(sortedDirectory(values.list(names)), site, completion);
            } else task = valueTask(namespaceSnapshot(bindings), site, completion);
            continue;
          }
          if (callable.name === "globals") {
            if (args.length || keywords.length) python("TypeError", "globals() takes no arguments");
            task = valueTask(values.environmentDictionary(state.frames.at(-1).callable.globals), site, completion); continue;
          }
          if (["hash", "object.__hash__"].includes(callable.name)) {
            count("builtin:" + callable.name);
            if (args.length !== 1 || keywords.length) python("TypeError", "hash requires one positional value");
            if (callable.name === "object.__hash__") {
              task = deliver(genericHash(args[0]), completion, site);
            } else task = unaryTask("hash", args[0], site, completion, depth);
            continue;
          }
          if (["iter", "next"].includes(callable.name) && state.frames.at(-1).pool.code.version >= 4) {
            count("builtin:" + callable.name);
            if (state.frames.at(-1).pool.code.version === 4 && args.length === 2 && !(callable.name === "next" && (args[0] instanceof GeneratorValue || args[0] instanceof LazyIteratorValue || args[0] instanceof ProtocolIteratorValue && args[0].kind === "reverse")))
              hard("UNSUPPORTED", "UnsupportedOperationError", "This two-argument primitive iteration form requires classes-source/1.");
            if (args.length < 1 || args.length > 2 || keywords.length) python("TypeError", callable.name + "() requires one or two positional arguments");
            if (callable.name === "iter" && args.length === 2) {
              if (!classes.callable(args[0])) python("TypeError", "iter() first argument must be callable");
              task = deliver(allocate(ProtocolIteratorValue, "callable", args[0], args[1]), completion, site); continue;
            }
            const finish = callable.name === "next" && args.length === 2 ?
              continuation("next-default", {receiver: args[0], default: args[1], after: completion}) : completion;
            task = unaryTask(callable.name, args[0], site, finish, depth); continue;
          }
          if (callable.name === "aiter" || callable.name === "anext") {
            const acquire = callable.name === "aiter";
            if (keywords.length) python("TypeError", callable.name + "() takes no keyword arguments");
            if (acquire && args.length !== 1) python("TypeError", "aiter() takes exactly one argument (" + args.length + " given)");
            if (!acquire) {
              if (args.length === 0) python("TypeError", "anext expected at least 1 argument, got 0");
              if (args.length > 2) python("TypeError", "anext expected at most 2 arguments, got " + args.length);
            }
            count("builtin:" + callable.name);
            const finish = acquire ? continuation("aiter-result", {after: completion}) : args.length === 2 ?
              continuation("anext-default", {fallback: args[1], after: completion}) : completion;
            task = unaryTask(callable.name, args[0], site, finish, depth); continue;
          }
          if (callable.name === "slice") {
            if (args.length < 1 || args.length > 3 || keywords.length) python("TypeError", "slice() requires one to three positional arguments");
            task = deliver(args.length === 1 ? values.sliceKey(null, args[0], null) : values.sliceKey(args[0], args[1], args[2] ?? null), completion, site); continue;
          }
          if (callable.name === "repr") {
            count("builtin:repr");
            if (args.length !== 1 || keywords.length) python("TypeError", "repr() requires one positional argument");
            task = unaryTask("repr", args[0], site, completion, depth); continue;
          }
          if (callable.name === "ascii") {
            count("builtin:ascii");
            if (keywords.length) python("TypeError", "ascii() takes no keyword arguments");
            if (args.length !== 1) python("TypeError", "ascii() takes exactly one argument (" + args.length + " given)");
            task = unaryTask("repr", args[0], site, continuation("ascii-result", {after: completion}), depth); continue;
          }
          if (callable.name === "format") {
            count("builtin:format");
            if (keywords.length) python("TypeError", "format() takes no keyword arguments");
            if (!args.length) python("TypeError", "format expected at least 1 argument, got 0");
            if (args.length > 2) python("TypeError", "format expected at most 2 arguments, got " + args.length);
            const receiver = args[0], originalSpec = args.length === 2 ? args[1] : values.string([]);
            const spec = classes.payload(originalSpec);
            if (!values.isString(spec)) python("TypeError", "format() argument 2 must be str, not " + (originalSpec === null ? "None" : classes.typeOf(originalSpec).name));
            state.temporaries.push(originalSpec);
            if (!userProtocol(receiver)) {
              const name = classes.typeOf(receiver).name;
              const owner = ["str", "int", "bool", "float", "complex"].includes(name) ? name : "object";
              task = nativeFormat(receiver, spec, owner, site, completion, depth); continue;
            }
            if (++depth > maxDepth) python("RecursionError", "maximum implicit formatting dispatch depth exceeded");
            const plan = classes.special(receiver, "__format__");
            if (!plan) python("TypeError", "Type " + classes.typeOf(receiver).name + " doesn't define __format__");
            const finish = continuation("format-result", {receiver, slot: "__format__", after: completion});
            task = plan.kind === "value" ? callTask(plan.value, [originalSpec], [], [], site, finish, depth) :
              callTask(plan.callable, plan.args, [], [], site,
                continuation("invoke", {args: [originalSpec], keywords: [], keywordValues: [], after: finish, depth}), depth);
            continue;
          }
          if (callable.name === "str" && (args.length > 1 || keywords.length)) {
            const [original, encoding, errors] = bindClinicOptions("str", ["object", "encoding", "errors"], args, keywords, keywordValues);
            if (encoding === undefined && errors === undefined) {
              task = callTask(callable, original === undefined ? [] : [original], [], [], site, completion, depth);
              continue;
            }
            const codec = classes.payload(encoding), policy = classes.payload(errors);
            for (const [name, original, value] of [["encoding", encoding, codec], ["errors", errors, policy]]) {
              if (value === undefined) continue;
              if (!values.isString(value)) {
                const type = keywords.length && value === null ? "None" : classes.typeOf(original).name;
                python("TypeError", "str() argument '" + name + "' must be str, not " + type);
              }
              charge(value.points.length);
              if (value.points.includes(0)) python("ValueError", "embedded null character");
            }
            if (original === undefined) { task = valueTask(values.string([]), site, completion); continue; }
            let source = classes.payload(original);
            if (values.isString(source)) python("TypeError", "decoding str is not supported");
            if (values.isView(source) && values.supportsContiguousExport(source)) {
              source = values.binaryValue(values.viewItems(source));
              state.temporaries.push(source);
            }
            if (!values.isBinary(source))
              python("TypeError", "decoding to str: need a bytes-like object, " + classes.typeOf(original).name + " found");
            task = valueTask(values.decodeBinary(source, codec, policy), site, completion);
            continue;
          }
          if (callable.name === "str" && args.length === 1 && !keywords.length && requiresDisplay(args[0])) {
            count("builtin:str"); task = unaryTask("str", args[0], site, completion, depth); continue;
          }
          if (callable.name === "print" && keywords.length) {
            const options = {args, sep: null, end: null, file: null, depth, after: completion};
            let flush = false;
            for (let index = 0; index < keywords.length; index++) {
              const key = keywords[index];
              if (key === "flush") flush = keywordValues[index];
              else if (["sep", "end", "file"].includes(key)) options[key] = keywordValues[index];
              else python("TypeError", "print() got an unexpected keyword argument '" + key + "'");
            }
            count("builtin:print");
            task = unaryTask("truth", flush, site, continuation("print-options", options), depth); continue;
          }
          if (callable.name === "print" && args.some(requiresDisplay)) {
            count("builtin:print"); task = printNext(args, 0, site, completion, depth); continue;
          }
          if (["len", "bool"].includes(callable.name) && args.length === 1 && !keywords.length) {
            task = unaryTask(callable.name === "bool" ? "truth" : "len", args[0], site, completion, depth); continue;
          }
          if (callable.name === "bool" && state.frames.at(-1).pool.code.version === 5 &&
              (args.length > 1 || keywords.length)) python("TypeError", "bool() accepts at most one positional argument");
          let value;
          if (callable.name === "property") {
            task = propertyTask(classes.propertyArguments(args, keywords, keywordValues), null, site, completion, depth); continue;
          }
          else if (["staticmethod", "classmethod"].includes(callable.name)) {
            if (args.length !== 1 || keywords.length) python("TypeError", callable.name + " requires one positional value.");
            if (++depth > maxDepth) python("RecursionError", "maximum wrapper metadata lookup depth exceeded");
            const receiver = allocate(MethodWrapperValue, callable.name, args[0]); state.temporaries.push(receiver);
            task = wrapperNext({receiver, position: 0, depth, after: completion}, site); continue;
          } else {
            if (callable.nativeKind) hard("UNSUPPORTED", "UnsupportedOperationError", "Native invocation " + callable.name + " is owned by " + classes.nativeInvocationOwner(callable) + ".");
            value = builtin(callable, [...args, ...keywordValues], keywords);
          }
          task = deliver(value, completion, site); continue;
        }
        if (inPlaceSortKey) python("TypeError", "'" + classes.typeOf(callable).name + "' object is not callable");
        python("TypeError", "Value is not callable in this profile");
      } catch (error) {
        if (error instanceof NamespaceLookupRequest) {
          state.temporaries.push(...operationRoots(task), error.owner, error.dictionary);
          const cache = task.lookupCache || allocate(NamespaceLookupCache); state.temporaries.push(cache);
          const key = values.string(Array.from(error.name, char => char.codePointAt(0))); state.temporaries.push(key);
          task = dictionaryTask(error.dictionary, key, site,
            continuation("namespace-lookup", {cache, task, owner: error.owner, name: error.name, dictionary: error.dictionary, phase: error.phase}), depth, "probe-entry");
          continue;
        }
        if (error instanceof RegistryError && error.code === "IMPORT") error = new Raised(registryException(error));
        const nativeFailure = error instanceof Raised && task.kind === "attribute" && task.operation === "native-get" &&
          attributeFailure(error.value, task.receiver, task.key ?? task.name, site, completion);
        const recovery = nativeFailure || error instanceof Raised && recover(error.value, completion, site);
        if (!recovery) throw error;
        task = recovery;
      }
    }
  };
  const call = (callable, args, keywords, keywordValues, site, completion = null) =>
    dispatch(callTask(callable, args, keywords, keywordValues, site, completion));
  return Object.freeze({dispatch, call, deliver, notifyNext, recover, attributeFailure, argumentOwner, appendArgument, appendKeyword, expandArguments, keywordArgument, expandMapping, finishArguments, expandDisplay, expandUnpack, matchSequence, matchMappingShape, matchMapping, matchClass, resolveClassBases, prepareClass, splitStar, mergeStar, anextAwaitStep, innermostAnext, normalizeLegacyThrow, importStatement: importer.statement});
}
