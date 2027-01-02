import {parseSource, freezeSourceTree} from "./source-parser.mjs";
import {SourceError, SOURCE_LIMITS, syntaxDiagnostic} from "./source-tokens.mjs";
import {verifyFunctions, FUNCTION_LIMITS, MAX_MODULE_INSTRUCTIONS} from "./function-bytecode.mjs";
import {allowsClassSpecial} from "./class-policy.mjs";
import {isPythonIdentifier} from "./source-identifiers.mjs";
import {GENERIC_ALIAS_ORIGINS, ValueRuntime, diagnosticStringRepr} from "./values.mjs";

const MODULE_NAME = /^[A-Za-z_][A-Za-z_0-9]*(\.[A-Za-z_][A-Za-z_0-9]*)*$/;
const futureImport = node => node.kind === "Import" && node.specifier === "__future__" && node.level === 0;
const stringLiteral = node => node?.kind === "Expr" && node.value.kind === "Literal" && node.value.literal.type === "str";
const NONE = Object.freeze({type: "none"});
const docstring = node => ["Function", "Class"].includes(node.kind) && node.body[0]?.kind === "Expr" &&
  node.body[0].value.kind === "Literal" && node.body[0].value.literal.type === "str" ? node.body[0] : null;
const nameOrder = (left, right) => {
  const a = Array.from(left, char => char.codePointAt(0)), b = Array.from(right, char => char.codePointAt(0));
  for (let index = 0; index < Math.min(a.length, b.length); index++) if (a[index] !== b[index]) return a[index] - b[index];
  return a.length - b.length;
};

class Compiler {
  constructor(parsed, options) {
    this.parsed = parsed; this.options = options; this.work = parsed.stats.work;
    this.classes = parsed.languageProfile === "classes-source/1";
    this.program = {format: "pocket-python-bytecode", version: this.classes ? 5 : 4, constants: [], functions: [], ...(options.mode ? {mode: options.mode} : {})};
    this.maxInstructions = options.maxInstructions ?? FUNCTION_LIMITS.instructions;
    if (!Number.isSafeInteger(this.maxInstructions) || this.maxInstructions < 1 || this.maxInstructions > MAX_MODULE_INSTRUCTIONS ||
        this.maxInstructions > FUNCTION_LIMITS.instructions && (!this.classes || options.mode))
      throw new TypeError("Invalid module instruction allowance.");
    if (this.maxInstructions > FUNCTION_LIMITS.instructions) this.program.maxInstructions = this.maxInstructions;
    this.constants = new Map(); this.scopes = []; this.scopeOf = new WeakMap(); this.annotatorOf = new WeakMap();
    this.declarationFactories = new WeakMap(); this.imports = [];
    this.instructions = 0; this.blocks = 0; this.tempSerial = 0;
    this.namespaceEvents = new Map();
    this.futureDirectives = new Set();
    this.futureAnnotations = options.futureAnnotations === true;
  }
  fail(message, node, code = "UNSUPPORTED", phase = "compile", syntax) {
    throw new SourceError(code, message, {filename: this.parsed.filename, span: node.span, phase, syntax});
  }
  bindingError(message, node, nativeMessage, site = node) {
    const syntax = {...syntaxDiagnostic(this.parsed.source, this.parsed.filename, nativeMessage, site.span, {text: false}),
      offset: site.span[1], end_offset: site.span[3], argumentLocation: false};
    this.fail(message, node, "SYNTAX", "bind", syntax);
  }
  charge(node, amount = 1) {
    this.options.onWork?.(amount);
    if ((this.work += amount) > (this.options.maxWork ?? SOURCE_LIMITS.work)) this.fail("Source work budget exceeded.", node, "COMPILE_BUDGET");
    if (this.options.shouldCancel?.()) this.fail("Compilation cancelled.", node, "CANCELLED");
  }
  children(value, visit) {
    if (!value || typeof value !== "object" || value.type) return;
    if (value.kind) { visit(value); return; }
    if (Array.isArray(value)) value.forEach(item => this.children(item, visit));
    else Object.values(value).forEach(item => this.children(item, visit));
  }
  privateNames(root) {
    const name = (value, owner, site) => {
      if (!owner || !value.startsWith("__") || value.endsWith("__") || value.includes(".")) return value;
      this.charge(site, owner.length + value.length);
      const prefix = owner.replace(/^_+/, "");
      if (!prefix) return value;
      const result = "_" + prefix + value;
      if (!isPythonIdentifier(result)) this.fail("Mangled identifier exceeds the name budget.", site, "COMPILE_BUDGET", "bind");
      return result;
    };
    const rewrite = (value, owner = null) => {
      if (!value || typeof value !== "object") return value;
      if (Array.isArray(value)) return value.map(item => rewrite(item, owner));
      if (!value.kind) return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, rewrite(child, owner)]));
      this.charge(value);
      if (value.kind === "Class") return {...value, bindingName: name(value.name, owner, value),
        bases: rewrite(value.bases, owner), body: rewrite(value.body, value.name),
        ...(value.typeParameters ? {typeParameters: rewrite(value.typeParameters, owner)} : {}),
        ...(value.keywords ? {keywords: value.keywords.map(item => ({name: item.name, value: rewrite(item.value, owner)}))} : {}),
        ...(value.metaclass ? {metaclass: rewrite(value.metaclass, owner)} : {}),
        ...(value.decorators ? {decorators: rewrite(value.decorators, owner)} : {})};
      if (["Function", "Lambda"].includes(value.kind)) {
        const params = Object.fromEntries(Object.entries(value.params).map(([key, group]) => [key,
          group.map(param => ({...param, originalName: param.name, name: name(param.name, owner, param), value: rewrite(param.value, owner),
            ...(param.annotation ? {annotation: rewrite(param.annotation, owner)} : {})}))]));
        if (value.walrusTargets) value = {...value, walrusTargets: value.walrusTargets.map(key => name(key, owner, value)),
          comprehensionTargets: value.comprehensionTargets.map(key => name(key, owner, value))};
        return {...value, bindingName: name(value.name, owner, value), params, body: rewrite(value.body, owner),
          ...(value.typeParameters ? {typeParameters: rewrite(value.typeParameters, owner)} : {}),
          ...(value.returns ? {returns: rewrite(value.returns, owner)} : {}),
          ...(value.decorators ? {decorators: rewrite(value.decorators, owner)} : {})};
      }
      if (value.kind === "Import") return {...value, specifier: value.specifier === null ? null : name(value.specifier, owner, value),
        aliases: value.aliases.map(alias => ({...alias, name: name(alias.name, owner, value),
          bindingName: name(alias.asname || (value.specifier === null ? alias.name.split(".")[0] : alias.name), owner, value)}))};
      const result = Object.fromEntries(Object.entries(value).map(([key, child]) => [key, key === "span" ? child : rewrite(child, owner)]));
      if (["Name", "Attribute", "NamedExpression"].includes(value.kind)) {
        result.name = name(value.name, owner, value);
        if (result.name !== value.name) result.sourceName = value.name;
      }
      if (["TypeAlias", "TypeParameter"].includes(value.kind)) result.bindingName = name(value.name, owner, value);
      if (value.kind === "Attribute") result.staticAttributeName = value.name;
      if (value.kind === "Handler" && value.alias) result.alias = name(value.alias, owner, value);
      if (value.kind === "MatchCapture" && value.name !== null) result.name = name(value.name, owner, value);
      if (["MatchCase", "MatchOr"].includes(value.kind)) result.names = value.names.map(key => name(key, owner, value));
      if (value.kind === "Declaration") result.names = value.names.map(key => name(key, owner, value));
      return result;
    };
    return rewrite(root);
  }
  bind(node, parent = null) {
    this.charge(node);
    if (this.scopes.length >= FUNCTION_LIMITS.functions) this.fail("Function budget exceeded.", node, "COMPILE_BUDGET", "bind");
    const lexicalParent = parent?.node.declarationScope ? parent.parent : parent;
    const scope = {node, parent, locals: new Set(), uses: new Set(), free: new Set(), globals: new Set(), nonlocals: new Set(), assigned: new Set(), declarations: new Map(), index: this.scopes.length,
      qualname: lexicalParent === null ? "<module>" : !lexicalParent.parent ? node.name :
        lexicalParent.qualname + (lexicalParent.node.kind === "Class" ? "." : ".<locals>.") + node.name};
    this.scopes.push(scope); this.scopeOf.set(node, scope);
    if (node.walrusTargets?.length) {
      let owner = parent;
      while (owner && ["<listcomp>", "<dictcomp>", "<setcomp>", "<genexpr>"].includes(owner.node.name)) owner = owner.parent;
      if (owner?.node.kind === "Class") this.fail("Assignment expressions in comprehensions cannot bind a class namespace.", node, "SYNTAX", "bind");
      for (const key of node.walrusTargets) {
        for (let outer = scope; outer && outer !== owner; outer = outer.parent)
          if (outer.node.comprehensionTargets?.includes(key)) this.fail("Assignment expression rebinds a comprehension iteration variable.", node, "SYNTAX", "bind");
        if (!owner?.parent || owner.globals.has(key)) scope.globals.add(key);
        else scope.nonlocals.add(key);
        if (!owner.globals.has(key) && !owner.nonlocals.has(key)) owner.locals.add(key);
        owner.assigned.add(key);
      }
    }
    scope.classContext = node.kind === "Class" || !!parent?.classContext;
    if (scope.qualname.length > 256) this.fail("Qualified function name budget exceeded.", node, "COMPILE_BUDGET", "bind");
    if (["Function", "Lambda"].includes(node.kind)) for (const group of Object.values(node.params)) for (const param of group) {
      if (scope.locals.has(param.name)) this.bindingError("Duplicate function parameter.", param,
        "duplicate argument '" + (param.originalName ?? param.name) + "' in function definition");
      scope.locals.add(param.name);
    }
    if (node.kind === "Class") {
      scope.locals.add("__module__");
      scope.locals.add("__qualname__");
      if (node.genericParameters) scope.locals.add("__type_params__");
    }
    if (this.classes && node.kind === "Class" && docstring(node)) scope.locals.add("__doc__");
    const binding = (name, site) => {
      scope.assigned.add(name);
      if (!scope.globals.has(name) && !scope.nonlocals.has(name)) scope.locals.add(name);
    };
    const storedNames = new WeakSet(), annotatedNames = new Map();
    const namespaceFields = !parent || node.kind === "Class" ? new Set(node.body) : null;
    const annotations = [];
    const target = value => {
      if (value.kind === "Name") { binding(value.name, value); storedNames.add(value); }
      else if (["List", "Tuple"].includes(value.kind)) value.items.forEach(target);
      else if (value.kind === "Starred") target(value.value);
    };
    const bindDeclaration = value => {
      if (value.kind === "Class") {
        value.bases.forEach(visit);
        if (value.metaclass) visit(value.metaclass);
        value.keywords?.forEach(item => visit(item.value));
      } else for (const group of Object.values(value.params)) for (const param of group) if (param.value) visit(param.value);
      this.bind(value, scope);
      if (value.kind !== "Function") return;
      const annotator = this.signatureAnnotator(value);
      if (!annotator) return;
      this.annotatorOf.set(value, annotator);
      if (this.futureAnnotations) return;
      if (node.kind === "Class") scope.locals.add("@source:class");
      this.bind(annotator, scope);
    };
    const visit = value => {
      this.charge(value);
      if (futureImport(value) && !this.futureDirectives.has(value))
        this.bindingError("Misplaced future statement.", value, "from __future__ imports must occur at the beginning of the file");
      if (node.coroutine && value.kind === "Yield") {
        if (value.delegate) this.bindingError("Delegated yield in an async function.", value, "'yield from' inside async function");
        scope.asyncGenerator = true;
      }
      if (value.kind === "Declaration") {
        for (const key of value.names) {
          const global = value.declaration === "global";
          if (["Function", "Lambda"].includes(node.kind) && Object.values(node.params).flat().some(param => param.name === key))
            this.bindingError("A parameter conflicts with a scope declaration.", value, "name '" + key + "' is parameter and " + value.declaration);
          if (annotatedNames.has(key)) this.bindingError("Annotated name conflicts with a scope declaration.", value,
            "annotated name '" + key + "' can't be " + value.declaration);
          if (scope.uses.has(key) || scope.assigned.has(key)) this.bindingError("A name is used or assigned before its scope declaration.", value,
            "name '" + key + "' is " + (scope.uses.has(key) ? "used prior to " : "assigned to before ") + value.declaration + " declaration");
          if (!scope.declarations.has(key)) scope.declarations.set(key, value);
          (global ? scope.globals : scope.nonlocals).add(key); scope.locals.delete(key);
        }
        return;
      }
      if (["Function", "Class", "Lambda"].includes(value.kind)) {
        (value.decorators || []).forEach(visit);
        if (value.kind !== "Lambda") binding(value.bindingName ?? value.name, value);
        if (value.typeParameters) {
          if (node.kind === "Class") scope.locals.add("@source:class");
          const declaration = {...value, decorators: undefined, firstLine: value.decorators?.[0]?.span[0]};
          const defaults = [], forwarded = [];
          if (value.kind === "Function" && this.runtimeDefaults(value)) declaration.params = Object.fromEntries(
            Object.entries(value.params).map(([group, params]) => [group, params.map(param => {
              if (!param.value) return param;
              visit(param.value);
              defaults.push(param.value);
              const binding = {name: "@source:" + this.tempSerial++, value: null, span: param.value.span};
              forwarded.push(binding);
              return {...param, value: {kind: "Name", name: binding.name, span: binding.span}};
            })]));
          const definition = {kind: "GenericDeclaration", span: value.span, declaration};
          const factory = this.typeParameterFactory(value, value.typeParameters, definition, true);
          factory.params.posonly = forwarded;
          this.declarationFactories.set(value, {factory, defaults});
          this.bind(factory, scope);
        } else bindDeclaration(value);
        return;
      }
      if (value.kind === "GenericDeclaration") {
        if (value.declaration.kind === "Class") {
          value.parameters.forEach(visit);
          value.declaration.genericParameters = true;
          value.declaration.bases = [...value.declaration.bases,
            {kind: "GenericBase", parameters: value.parameters, span: value.span}];
        }
        bindDeclaration(value.declaration);
        return;
      }
      if (value.kind === "TypeAlias") {
        binding(value.bindingName ?? value.name, value);
        if (node.kind === "Class") scope.locals.add("@source:class");
        const evaluator = this.deferredValueFunction(value, value.name, value.value, true);
        if (value.parameters.length) {
          const factory = this.typeParameterFactory(value, value.parameters,
            {kind: "GenericTypeAlias", span: value.span, evaluator});
          this.annotatorOf.set(value, factory);
          this.bind(factory, scope);
        } else {
          this.annotatorOf.set(value, evaluator);
          this.bind(evaluator, scope);
        }
        return;
      }
      if (value.kind === "Name" && !storedNames.has(value)) {
        scope.uses.add(value.name);
        if (this.classes && value.name === "super" && ["Function", "Lambda"].includes(node.kind)) scope.uses.add("__class__");
      }
      if (value.kind === "NamedExpression") binding(value.name, value);
      if (value.kind === "GenericTypeAlias") {
        this.bind(value.evaluator, scope);
        value.parameters.forEach(visit);
        return;
      }
      if (value.kind === "TypeParameter") {
        for (const expression of [value.bound, value.defaultValue]) {
          if (!expression) continue;
          const evaluator = this.deferredValueFunction(expression, value.name, expression, true);
          this.annotatorOf.set(expression, evaluator);
          this.bind(evaluator, scope);
        }
        return;
      }
      if (value.kind === "AnnotatedAssign") {
        if (value.target.kind === "Name") {
          if (value.simple) annotatedNames.set(value.target.name, value);
          if (value.simple || value.value) target(value.target);
          if (value.simple && namespaceFields) {
            if (this.futureAnnotations) {
              binding("__annotations__", value);
              scope.stringAnnotations = true;
            } else {
              if (!namespaceFields.has(value)) this.fail("Conditional namespace annotations are not adopted.", value, "UNSUPPORTED", "bind");
              annotations.push(this.annotationEntry(value.target.name, value.annotation));
            }
          }
        } else visit(value.target);
        if (value.value) visit(value.value);
        return;
      }
      if (["Assign", "Delete"].includes(value.kind)) value.targets.forEach(target);
      if (value.kind === "Augment") target(value.target);
      if (value.kind === "For") target(value.target);
      if (value.kind === "With") for (const item of value.items) if (item.target) target(item.target);
      if (value.kind === "Handler" && value.alias) binding(value.alias, value);
      if (value.kind === "MatchCapture" && value.name !== null) binding(value.name, value);
      if (value.kind === "Import") for (const alias of value.aliases) binding(alias.bindingName ?? alias.asname ?? (value.specifier === null ? alias.name.split(".")[0] : alias.name), value);
      for (const [key, child] of Object.entries(value)) if (key !== "span") this.children(child, visit);
    };
    node.body.forEach(visit);
    for (const [name, site] of annotatedNames) {
      const declaration = scope.declarations.get(name);
      if (declaration) this.bindingError("Annotated name conflicts with a scope declaration.", site,
        "annotated name '" + name + "' can't be " + declaration.declaration);
    }
    if (annotations.length) {
      binding(node.kind === "Class" ? "__annotate_func__" : "__annotate__", node);
      if (node.kind === "Class") scope.locals.add("@source:class");
      const annotator = this.annotationFunction(node, annotations, true);
      this.annotatorOf.set(node, annotator);
      this.bind(annotator, scope);
    }
    return scope;
  }
  typeParameterFactory(node, parameters, definition, declarationScope = false) {
    const {span} = node;
    const names = parameters.map(parameter =>
      ({kind: "Name", span: parameter.span, name: parameter.bindingName ?? parameter.name}));
    const initializers = parameters.map((parameter, index) =>
      ({kind: "Assign", span: parameter.span, targets: [names[index]], value: parameter}));
    return {kind: "Function", name: node.name, span, params: {posonly: [], positional: [], kwonly: []}, declarationScope,
      body: [...initializers, {kind: "Return", span, value: {...definition, parameters: names}}]};
  }
  annotationEntry(name, value) {
    return [
      {kind: "Literal", span: value.span, literal: {type: "str", codepoints: Array.from(name, char => char.codePointAt(0))}}, value,
    ];
  }
  signatureAnnotator(node) {
    const entries = ["posonly", "positional", "vararg", "kwonly", "kwarg"].flatMap(group =>
      (node.params[group] ?? []).filter(param => param.annotation).map(param => this.annotationEntry(param.name, param.annotation)));
    if (node.returns) entries.push(this.annotationEntry("return", node.returns));
    if (!entries.length) return null;
    if (this.futureAnnotations) return {kind: "Dict", span: node.span,
      entries: entries.map(([key, value]) => [key, this.stringAnnotation(value)])};
    return this.annotationFunction(node, entries);
  }
  annotationFunction(node, entries, publicValue = false) {
    const annotator = this.deferredValueFunction(node, "__annotate__", {kind: "Dict", span: node.span, entries}, publicValue);
    if (this.options.annotationFormats) {
      const strings = entries.map(([key, value]) => [key, this.annotationText(value)]);
      if (strings.every(([, value]) => value !== null)) annotator.annotationStrings = strings;
      if (entries.every(([, value]) => this.forwardAnnotationExpression(value))) {
        const {span} = node;
        const statements = [];
        const bindValue = value => {
          const target = {kind: "Name", name: "@source:" + this.tempSerial++, span: value.span};
          statements.push({kind: "Assign", span: value.span, targets: [target], value});
          return {...target};
        };
        const resolve = value => {
          if (value.kind === "Tuple") return {...value, items: value.items.map(resolve)};
          if (value.kind === "Subscript") {
            const origin = bindValue(value.value);
            return bindValue({...value, kind: "AnnotationForwardAlias", value: origin, index: resolve(value.index)});
          }
          if (value.kind !== "Name") return value;
          const target = {kind: "Name", name: "@source:" + this.tempSerial++, span: value.span};
          const assign = item => ({kind: "Assign", span: value.span, targets: [target], value: item});
          statements.push({kind: "Try", span: value.span, body: [assign(value)], otherwise: [], final: [],
            handlers: [{kind: "Handler", span: value.span, alias: null,
              expression: {kind: "Name", name: "NameError", span: value.span},
              body: [assign({kind: "AnnotationForwardRef", name: value.name, span: value.span})]}]});
          return {...target};
        };
        const resolved = entries.map(([key, value]) => [key, resolve(value)]);
        annotator.body.unshift({kind: "If", span, test: {kind: "AnnotationForwardMode", span}, otherwise: [],
          body: [...statements, {kind: "Return", span, value: {kind: "Dict", span, entries: resolved}}]});
      }
    }
    return annotator;
  }
  forwardAnnotationExpression(value) {
    this.charge(value);
    if (value.kind === "Tuple") return value.items.every(item => this.forwardAnnotationExpression(item));
    if (value.kind === "Subscript") {
      return value.value.kind === "Name" && GENERIC_ALIAS_ORIGINS.includes(value.value.name) &&
        this.forwardAnnotationExpression(value.index);
    }
    return ["Name", "Literal", "Ellipsis"].includes(value.kind);
  }
  stringAnnotation(node) {
    const text = this.annotationText(node);
    if (text === null) this.fail("Expression is outside the string annotation profile.", node);
    return {kind: "Literal", span: node.span,
      literal: {type: "str", codepoints: Array.from(text, char => char.codePointAt(0))}};
  }
  annotationText(node) {
    this.charge(node);
    const render = value => this.annotationText(value);
    const joinTuple = value => {
      const items = value.items.map(render);
      if (items.includes(null)) return null;
      return items.join(", ") + (items.length === 1 ? "," : "");
    };
    if (node.kind === "Name") return node.sourceName ?? node.name;
    if (node.kind === "Ellipsis") return "...";
    if (node.kind === "Literal" && node.literal.type === "none") return "None";
    if (node.kind === "Literal" && node.literal.type === "int") return node.literal.value;
    if (node.kind === "Literal" && node.literal.type === "str") {
      const points = node.literal.codepoints;
      this.charge(node, points.length);
      return diagnosticStringRepr({points}, 10 * points.length + 2);
    }
    if (node.kind === "Literal" && node.literal.type === "bool") return node.literal.value ? "True" : "False";
    if (node.kind === "Call") {
      const callable = render(node.callable);
      const args = node.args.map(render);
      const keywords = node.keywords.map(({name, value}) => {
        const item = render(value);
        return item === null ? null : name === null ? "**" + item : name + "=" + item;
      });
      return callable === null || args.includes(null) || keywords.includes(null) ? null :
        callable + "(" + [...args, ...keywords].join(", ") + ")";
    }
    if (node.kind === "StarredArgument") {
      const value = render(node.value);
      return value === null ? null : "*" + value;
    }
    if (node.kind === "Attribute" && ["Name", "Attribute"].includes(node.value.kind)) {
      const owner = render(node.value);
      return owner === null ? null : owner + "." + (node.sourceName ?? node.name);
    }
    if (node.kind === "Tuple") {
      const items = joinTuple(node);
      return items === null ? null : "(" + items + ")";
    }
    if (node.kind === "List") {
      const items = node.items.map(render);
      return items.includes(null) ? null : "[" + items.join(", ") + "]";
    }
    if (node.kind === "Subscript" && ["Name", "Attribute", "Subscript"].includes(node.value.kind)) {
      const owner = render(node.value);
      const index = node.index.kind === "Tuple" && node.index.items.length ? joinTuple(node.index) : render(node.index);
      return owner === null || index === null ? null : owner + "[" + index + "]";
    }
    if (node.kind === "Binary" && node.operator === "bit-or") {
      const left = render(node.left), right = render(node.right);
      if (left === null || right === null) return null;
      return left + " | " + (node.right.kind === "Binary" ? "(" + right + ")" : right);
    }
    return null;
  }
  deferredValueFunction(node, name, value, publicValue) {
    const span = node.span;
    const format = publicValue ? {name: "@source:" + this.tempSerial++, value: null, span} : null;
    return {kind: "Function", name, span, params: {posonly: format ? [format] : [], positional: [], kwonly: []},
      ...(format ? {annotationFormat: format.name} : {}),
      body: [{kind: "Return", span, value}]};
  }
  comprehensions(root) {
    const lower = value => {
      if (!value || typeof value !== "object") return value;
      if (Array.isArray(value)) return value.map(lower);
      if (value.kind) this.charge(value);
      const node = Object.fromEntries(Object.entries(value).map(([key, child]) => [key, key === "span" ? child : lower(child)]));
      if (node.kind !== "Comprehension") return node;
      const walrusTargets = new Set(), comprehensionTargets = new Set();
      const targetNames = value => {
        if (value.kind === "Name") comprehensionTargets.add(value.name);
        else if (["Tuple", "List"].includes(value.kind)) value.items.forEach(targetNames);
        else if (value.kind === "Starred") targetNames(value.value);
      };
      node.clauses.forEach(clause => targetNames(clause.target));
      const iterableWalrus = value => {
        if (!value || typeof value !== "object") return;
        if (value.kind === "NamedExpression") this.fail("Assignment expressions cannot appear in comprehension iterables.", value, "SYNTAX", "bind");
        if (value.kind === "Lambda") return;
        Object.values(value).forEach(iterableWalrus);
      };
      node.clauses.forEach(clause => iterableWalrus(clause.iterable));
      let coroutine = node.clauses.some(clause => clause.asynchronous);
      const inspect = (child, inside) => {
        if (!child || typeof child !== "object") return;
        if (inside && child.kind === "Await") coroutine = true;
        if (child.kind === "Lambda") {
          // Defaults run in the containing comprehension; only the body has
          // the lambda's independent binding scope.
          for (const group of Object.values(child.params)) for (const param of group)
            if (param.value) inspect(param.value, inside);
          return;
        }
        if (child.kind === "Yield") this.fail("Yield and assignment expressions in comprehension defaults require a separate scope stage.", child);
        if (child.kind === "NamedExpression") {
          walrusTargets.add(child.name);
        }
        Object.values(child).forEach(value => inspect(value, inside));
      };
      inspect(node.element, true);
      inspect(node.key, true);
      for (const [index, clause] of node.clauses.entries()) {
        inspect(clause.iterable, index !== 0);
        inspect(clause.target, true);
        inspect(clause.filters, true);
      }
      const make = (kind, fields = {}) => ({kind, span: node.span, ...fields});
      const name = key => make("Name", {name: key});
      const parameter = "@source:" + this.tempSerial++, result = "@source:" + this.tempSerial++;
      let body;
      if (node.form === "generator") body = [make("Expr", {value: make("Yield", {value: node.element, delegate: false})})];
      else if (node.form === "dict") body = [make("ComprehensionInsert", {receiver: name(result), key: node.key, value: node.element})];
      else body = [make("ComprehensionInsert", {receiver: name(result), key: null, value: node.element, form: node.form})];
      for (let index = node.clauses.length - 1; index >= 0; index--) {
        const clause = node.clauses[index];
        for (const test of clause.filters.toReversed()) body = [make("If", {test, body, otherwise: []})];
        body = [make("For", {target: clause.target, iterable: index ? clause.iterable : name(parameter),
          acquired: index === 0, asynchronous: clause.asynchronous, body, otherwise: []})];
      }
      if (node.form !== "generator") body = [make("Assign", {targets: [name(result)], value: make(node.form === "dict" ? "Dict" : node.form === "set" ? "Set" : "List", node.form === "dict" ? {entries: []} : {items: []})}),
        ...body, make("Return", {value: name(result)})];
      const callable = make("Lambda", {walrusTargets: [...walrusTargets], comprehensionTargets: [...comprehensionTargets], name: {list: "<listcomp>", dict: "<dictcomp>", set: "<setcomp>", generator: "<genexpr>"}[node.form],
        ...(coroutine ? {coroutine: true} : {}),
        params: {posonly: [{name: parameter, value: null, span: node.span}], positional: [], kwonly: [], vararg: [], kwarg: []}, body});
      const call = make("ComprehensionCall", {callable, iterable: node.clauses[0].iterable, asynchronous: node.clauses[0].asynchronous});
      return coroutine && node.form !== "generator" ? make("Await", {value: call, displaySpan: node.displaySpan}) : call;
    };
    return lower(root);
  }
  resolve() {
    const lowered = this.comprehensions(this.parsed.module);
    const root = this.classes ? this.privateNames(lowered) : lowered;
    let index = stringLiteral(root.body[0]) ? 1 : 0;
    for (; index < root.body.length && futureImport(root.body[index]); index++) {
      const directive = root.body[index];
      for (const alias of directive.aliases) {
        if (alias.name !== "annotations")
          this.bindingError("Unknown future feature.", directive, "future feature " + alias.name + " is not defined");
      }
      this.futureDirectives.add(directive);
      this.futureAnnotations = true;
    }
    if (this.futureAnnotations) this.program.futureAnnotations = true;
    this.bind(root);
    for (const scope of this.scopes) {
      for (const [key, site] of scope.declarations) {
        if (scope.globals.has(key) && scope.nonlocals.has(key))
          this.bindingError("A name is both global and nonlocal.", site, "name '" + key + "' is nonlocal and global");
        if (scope.nonlocals.has(key) && !scope.parent)
          this.bindingError("Nonlocal declaration is not allowed at module level.", site, "nonlocal declaration not allowed at module level");
      }
      if (scope.locals.has("__debug__") || scope.assigned.has("__debug__")) this.fail("Cannot assign to or delete __debug__.", scope.node, "SYNTAX", "bind");
      if ([...scope.locals, ...scope.uses].some(name => ["None", "True", "False"].includes(name)))
        this.fail("A normalized identifier cannot name a reserved constant.", scope.node, "UNSUPPORTED", "bind");
      if (scope.node.kind === "Class" && [...scope.locals].some(name => !allowsClassSpecial(name, "define")))
        this.fail("Custom special methods require a later class stage.", scope.node, "UNSUPPORTED", "bind");
    }
    for (const scope of this.scopes.slice(1)) for (const name of new Set([...scope.nonlocals, ...scope.uses])) {
      this.charge(scope.node);
      if (scope.locals.has(name) || scope.globals.has(name)) continue;
      let owner = scope.parent;
      while (owner?.parent) {
        this.charge(scope.node);
        if (this.classes && name === "__class__" && owner.node.kind === "Class") {
          owner.locals.add("@source:class"); break;
        }
        if (owner.node.kind !== "Class") {
          if (owner.globals.has(name)) { owner = null; break; }
          if (owner.locals.has(name)) break;
        }
        owner = owner.parent;
      }
      if (!owner?.parent) {
        if (scope.nonlocals.has(name)) this.bindingError("No binding for nonlocal name in an enclosing function.", scope.node,
          "no binding for nonlocal '" + name + "' found", scope.declarations.get(name) ?? scope.node);
        continue;
      }
      if (scope.nonlocals.has(name) && owner.node.declarationScope)
        this.bindingError("Cannot rebind a type parameter through nonlocal.", scope.node,
          "nonlocal binding not allowed for type parameter '" + name + "'", scope.declarations.get(name) ?? scope.node);
      for (let current = scope; current !== owner; current = current.parent) { this.charge(scope.node); current.free.add(name); }
    }
  }

  constant(record, node) {
    this.charge(node);
    const key = JSON.stringify(record);
    this.charge(node, key.length);
    if (this.constants.has(key)) return this.constants.get(key);
    if (this.constants.size >= 256) this.fail("Constant pool budget exceeded.", node, "COMPILE_BUDGET");
    const index = this.program.constants.length; this.constants.set(key, index); this.program.constants.push(record); return index;
  }
  documentation(node) {
    const lines = [[]]; let column = 0;
    for (const point of node.value.literal.codepoints) {
      this.charge(node);
      if (point === 10) { lines.push([]); column = 0; }
      else if (point === 9) {
        const width = 8 - column % 8;
        this.charge(node, width); lines.at(-1).push(...Array(width).fill(32)); column += width;
      } else { lines.at(-1).push(point); column = point === 13 ? 0 : column + 1; }
    }
    let margin = Infinity;
    for (const line of lines.slice(1)) {
      this.charge(node, line.length);
      let leading = 0; while (line[leading] === 32) leading++;
      if (leading < line.length) margin = Math.min(margin, leading);
    }
    const codepoints = [];
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index]; this.charge(node, line.length);
      let leading = 0;
      while (line[leading] === 32 && (index === 0 || leading < (margin === Infinity ? 0 : margin))) leading++;
      if (index) codepoints.push(10);
      for (const point of line.slice(leading)) codepoints.push(point);
    }
    return {type: "str", codepoints};
  }
  literal(node) {
    if (node.kind === "Literal") return node.literal;
    if (node.kind === "Tuple") return {type: "tuple", items: node.items.map(value => this.literal(value))};
    if (node.kind === "Unary" && ["positive", "negative"].includes(node.operator)) {
      const literal = this.literal(node.value);
      if (literal.type === "int") return {type: "int", value: (node.operator === "negative" ? -BigInt(literal.value) : BigInt(literal.value)).toString()};
      if (literal.type === "float") return {...literal, bits: node.operator === "negative" ? (BigInt("0x" + literal.bits) ^ (1n << 63n)).toString(16).padStart(16, "0") : literal.bits};
      if (literal.type === "complex") {
        const signed = bits => node.operator === "negative" ? (BigInt('0x'+bits)^(1n<<63n)).toString(16).padStart(16,'0') : bits;
        return {...literal,real_bits:signed(literal.real_bits),imag_bits:signed(literal.imag_bits)};
      }
    }
    this.fail("Defaults require immutable literals or literal tuples.", node, "UNSUPPORTED", "bind");
  }
  runtimeDefaults(node) {
    const literal = value => value.kind === "Literal" || value.kind === "Tuple" && value.items.every(literal) ||
      value.kind === "Unary" && ["positive", "negative"].includes(value.operator) && value.value.kind === "Literal" &&
      ["int", "float", "complex"].includes(value.value.literal.type);
    return Object.values(node.params).flat().some(param => param.value !== null && !literal(param.value));
  }
  validateMappingPattern(entries, pattern) {
    if (entries.length > 128) this.fail("Mapping pattern exceeds the key budget.", pattern, "COMPILE_BUDGET");
    const values = new ValueRuntime({numeric: true, charge: () => this.charge(pattern)});
    const literal = node => node.kind === "Binary" ? values.binary(node.operator, literal(node.left), literal(node.right)) :
      values.decode(this.literal(node));
    const previous = [];
    for (const {key} of entries) {
      if (key.kind === "Attribute") continue;
      const value = literal(key);
      if (previous.some(before => values.equal(before, value)))
        this.fail("Mapping pattern checks a duplicate key.", key, "SYNTAX", "bind");
      previous.push(value);
    }
  }
  temporary(scope, node) {
    const name = "@source:" + this.tempSerial++;
    scope.locals.add(name);
    if (scope.locals.size > FUNCTION_LIMITS.names) this.fail("Local name budget exceeded.", node, "COMPILE_BUDGET");
    return name;
  }
  staticAttributes(node) {
    const names = new Set();
    const target = value => {
      if (value.kind === "Attribute" && value.value.kind === "Name" && value.value.name === "self") names.add(value.staticAttributeName ?? value.name);
      else if (["Tuple", "List"].includes(value.kind)) value.items.forEach(target);
      else if (value.kind === "Starred") target(value.value);
    };
    const visit = (value, method = false) => {
      if (!value || typeof value !== "object") return;
      if (Array.isArray(value)) { value.forEach(item => visit(item, method)); return; }
      if (value.kind === "Class" && value !== node) return;
      if (value.kind === "Function") method = true;
      if (method && value.kind === "Assign") value.targets.forEach(target);
      if (method && value.kind === "AnnotatedAssign" && value.value) target(value.target);
      if (method && value.kind === "With") for (const item of value.items) if (item.target) target(item.target);
      for (const [key, child] of Object.entries(value)) if (key !== "span") visit(child, method);
    };
    visit(node); return [...names].sort(nameOrder);
  }
  function(scope) {
    const node = scope.node, isModule = node.kind === "Module", isClass = node.kind === "Class";
    const document = this.classes ? docstring(node) || (isModule && this.options.mode === "exec" && node.body[0]?.kind === "Expr" && node.body[0].value.kind === "Literal" && node.body[0].value.literal.type === "str" ? node.body[0] : null) : null;
    if (isModule && document && this.options.optimize !== 2 && !scope.globals.has("__doc__")) scope.locals.add("__doc__");
    const stripDocument = document && this.options.optimize === 2;
    const documentation = document ? this.documentation(document) : null;
    if (scope.locals.size > FUNCTION_LIMITS.names || scope.free.size > FUNCTION_LIMITS.names) this.fail("Binding name budget exceeded.", node, "COMPILE_BUDGET", "bind");
    const params = {posonly: [], positional: [], kwonly: [], defaults: [], kwdefaults: {}};
    if (!isModule && !isClass) {
      for (const key of ["posonly", "positional", "kwonly"]) params[key] = node.params[key].map(param => param.name);
      for (const key of ["vararg", "kwarg"]) if (node.params[key]?.length) params[key] = node.params[key][0].name;
      const runtime = this.runtimeDefaults(node);
      params.defaults = [...node.params.posonly, ...node.params.positional].filter(param => param.value !== null).map(param => runtime ? null : this.constant(this.literal(param.value), param.value));
      params.kwdefaults = Object.fromEntries(node.params.kwonly.filter(param => param.value !== null).map(param => [param.name, runtime ? null : this.constant(this.literal(param.value), param.value)]));
    }
    const fn = {name: isModule ? "<module>" : node.name, qualname: scope.qualname, params,
      locals: [], free: [...scope.free].sort(nameOrder), body: null, blocks: [],
      ...(node.coroutine ? {coroutine: true} : {}),
      ...(this.classes ? {kind: isModule ? "module" : isClass ? "class" : "function"} : {}),
      ...(scope.globals.size ? {globals: [...scope.globals].sort()} : {}),
      ...(scope.nonlocals.size ? {nonlocals: [...scope.nonlocals].sort()} : {})};
    const staticAttributes = isClass ? this.staticAttributes(node) : [];
    if (staticAttributes.length) fn.staticAttributes = staticAttributes;
    if (isClass && this.classes) fn.firstLine = node.firstLine ?? node.decorators?.[0]?.span[0] ?? node.span[0];
    if (this.classes && !isModule && !isClass) fn.firstLine = node.firstLine ?? node.decorators?.[0]?.span[0] ?? node.span[0];
    if (node.kind === "Function" && document && !stripDocument) fn.doc = this.constant(documentation, document);
    if (node.annotationStrings) fn.annotationStrings = node.annotationStrings.map(([key, value]) => [
      this.constant(key.literal, key),
      this.constant({type: "str", codepoints: Array.from(value, char => char.codePointAt(0))}, key),
    ]);
    this.program.functions[scope.index] = fn;
    const makeBlock = (nodes, expression = false, entry = false) => {
      this.charge(node);
      if (++this.blocks > FUNCTION_LIMITS.blocks) this.fail("Block budget exceeded.", node, "COMPILE_BUDGET");
      const instructions = [], spans = [], block = {kind: expression ? "expression" : "statement", instructions,
        source: {filename: this.parsed.filename, spans}}, id = fn.blocks.length;
      fn.blocks.push(block);
      const emit = (site, ...instruction) => {
        this.charge(site);
        if (++this.instructions > this.maxInstructions) this.fail("Instruction budget exceeded.", site, "COMPILE_BUDGET");
        instructions.push(instruction); spans.push(site.span); return instructions.length - 1;
      };
      const pushNone = site => emit(site, "const", this.constant(NONE, site));
      const attribute = (value, write = false) => {
        if (write && !allowsClassSpecial(value.name, "mutate") && !(this.classes && ["__class__", "__value__"].includes(value.name)) && !["__qualname__", "__module__", "__dict__", "__func__", "__wrapped__", "__defaults__", "__kwdefaults__", "__globals__", "__builtins__", "__code__", "__closure__", "__path__", "__annotations__"].includes(value.name))
          this.fail("Special attribute mutation is outside C1.", value);
        return value.name;
      };
      const makeFunction = value => {
        if (this.runtimeDefaults(value)) {
          const positional = [...value.params.posonly, ...value.params.positional].filter(param => param.value !== null);
          const keywords = value.params.kwonly.filter(param => param.value !== null);
          [...positional, ...keywords].forEach(param => expr(param.value));
          emit(value, "function-defaults", this.scopeOf.get(value).index, positional.length, keywords.map(param => param.name));
        } else emit(value, "function", this.scopeOf.get(value).index);
        const annotator = this.annotatorOf.get(value);
        if (annotator && this.futureAnnotations) { expr(annotator); emit(value, "attach-string-annotations"); }
        else if (annotator) { emit(value, "function", this.scopeOf.get(annotator).index); emit(value, "attach-annotations"); }
      };
      const makeClass = value => {
        if (value.bases.length > 16) this.fail("Class base budget exceeded.", value, "COMPILE_BUDGET");
        if (value.bases.some(item => item.kind === "StarredArgument") || value.keywords?.some(item => item.name === null)) {
          pushNone(value); emit(value, "call-start");
          for (const base of value.bases) {
            expr(base.kind === "StarredArgument" ? base.value : base);
            if (base.kind === "StarredArgument" && value.bases.length > 1) emit(base, "call-star", "list");
            else emit(base, base.kind === "StarredArgument" ? "call-star" : "call-argument");
          }
          for (const keyword of value.keywords || []) {
            expr(keyword.value); emit(value, keyword.name === null ? "call-mapping" : "call-keyword", ...(keyword.name === null ? [] : [keyword.name]));
          }
          emit(value, "class-expanded", this.scopeOf.get(value).index);
        } else if (value.keywords) {
          value.bases.forEach(expr);
          value.keywords.forEach(item => expr(item.value));
          emit(value, "class-keywords", this.scopeOf.get(value).index, value.bases.length, value.keywords.map(item => item.name));
        } else {
          value.bases.forEach(expr);
          if (value.metaclass) expr(value.metaclass);
          emit(value, value.metaclass ? "class-meta" : "class", this.scopeOf.get(value).index, value.bases.length);
        }
      };
      const expr = value => {
        this.charge(value);
        if (value.kind === "Literal") emit(value, "const", this.constant(value.literal, value));
        else if (value.kind === "StarredTypeDefault") {
          expr(value.value);
          emit(value, "unpack-type-default");
        }
        else if (value.kind === "UnpackTypeParameter") {
          expr(value.value);
          emit(value, "unpack-type-parameter");
        }
        else if (value.kind === "TypeParameter") {
          let flags = value.parameterKind === "TypeVarTuple" ? 8 : value.parameterKind === "ParamSpec" ? 16 : 0;
          if (value.bound) {
            emit(value.bound, "function", this.scopeOf.get(this.annotatorOf.get(value.bound)).index);
            flags = value.bound.kind === "Tuple" ? 2 : 1;
          }
          if (value.defaultValue) {
            emit(value.defaultValue, "function", this.scopeOf.get(this.annotatorOf.get(value.defaultValue)).index);
            flags |= 4;
          }
          if (flags) emit(value, "make-type-var", value.name, flags);
          else emit(value, "make-type-var", value.name);
        }
        else if (value.kind === "GenericTypeAlias") {
          emit(value, "function", this.scopeOf.get(value.evaluator).index);
          value.parameters.forEach(expr);
          emit(value, "build-tuple", value.parameters.length);
          emit(value, "make-generic-type-alias");
        }
        else if (value.kind === "GenericDeclaration") {
          const declaration = value.declaration;
          if (declaration.kind === "Class") makeClass(declaration);
          else {
            makeFunction(declaration);
            value.parameters.forEach(expr);
            emit(value, "build-tuple", value.parameters.length);
            emit(value, "attach-type-parameters");
          }
        }
        else if (value.kind === "GenericBase") {
          value.parameters.forEach(expr);
          emit(value, "build-tuple", value.parameters.length);
          emit(value, "make-generic-base");
        }
        else if (value.kind === "AnnotationForwardMode") emit(value, "annotation-forward-mode");
        else if (value.kind === "AnnotationForwardRef") emit(value, "annotation-forward-ref", value.name);
        else if (value.kind === "AnnotationForwardAlias") {
          expr(value.value);
          expr(value.index);
          emit(value, "annotation-forward-alias");
        }
        else if (value.kind === "Ellipsis") emit(value, "load-ellipsis");
        else if (["FormattedString", "TemplateString"].includes(value.kind)) {
          if (value.parts.length > 256) this.fail("Formatted string part budget exceeded.", value, "COMPILE_BUDGET");
          value.parts.forEach(expr);
          emit(value, value.kind === "TemplateString" ? "build-template" : "build-string", value.parts.length);
        } else if (value.kind === "Interpolation") {
          const text = (value_, node) => emit(node, "const", this.constant({type: "str",
            codepoints: Array.from(value_, char => char.codePointAt(0))}, node));
          expr(value.value);
          text(value.expression, value);
          if (value.conversion) text(value.conversion, value);
          else pushNone(value);
          if (value.spec) expr(value.spec);
          else text("", value);
          emit(value, "build-interpolation");
        } else if (value.kind === "FormattedValue") {
          expr(value.value);
          if (value.conversion) emit(value, "convert-value", value.conversion);
          if (value.spec) expr(value.spec);
          emit(value, value.spec ? "format-with-spec" : "format-value");
        }
        else if (value.kind === "Yield") {
          value.value ? expr(value.value) : pushNone(value);
          emit(value, scope.asyncGenerator ? "async-yield" : value.delegate ? "yield-from" : "yield");
        }
        else if (value.kind === "Await") {
          if (!fn.coroutine && value.displaySpan)
            this.bindingError("Async comprehension outside async function.", value,
              "asynchronous comprehension outside of an asynchronous function", {span: value.displaySpan});
          if (!fn.coroutine) this.fail("Await requires a coroutine source scope.", value, "UNSUPPORTED");
          expr(value.value); emit(value, "await");
        }
        else if (value.kind === "NamedExpression") { expr(value.value); emit(value, "dup"); emit(value, "store", value.name); }
        else if (value.kind === "Lambda") makeFunction(value);
        else if (value.kind === "ComprehensionCall") {
          makeFunction(value.callable); expr(value.iterable); emit(value, value.asynchronous ? "async-iter" : "iter");
          if (this.classes && value.callable.name !== "<genexpr>") {
            if (!this.namespaceEvents.has(scope.index)) this.namespaceEvents.set(scope.index, new Map());
            const events = this.namespaceEvents.get(scope.index);
            if (!events.has(id)) events.set(id, new Map());
            events.get(id).set(instructions.length, this.scopeOf.get(value.callable));
          }
          emit(value, "call", 1, []);
        }
        else if (value.kind === "Name") value.name === "__debug__" ? emit(value, "const", this.constant({type: "bool", value: !(this.options.optimize > 0)}, value)) : emit(value, "load", value.name);
        else if (["List", "Tuple"].includes(value.kind)) {
          if (value.items.length > 1024) this.fail("Container item budget exceeded.", value, "COMPILE_BUDGET");
          if (value.items.some(item => item.kind === "Starred")) {
            emit(value, "build-list", 0);
            for (const item of value.items) {
              expr(item.kind === "Starred" ? item.value : item); emit(item, item.kind === "Starred" ? "list-extend" : "list-push");
            }
            if (value.kind === "Tuple") emit(value, "list-to-tuple");
          } else { value.items.forEach(expr); emit(value, value.kind === "List" ? "build-list" : "build-tuple", value.items.length); }
        } else if (value.kind === "Set") {
          if (value.items.length > 1024) this.fail("Container item budget exceeded.", value, "COMPILE_BUDGET");
          if (value.items.some(item => item.kind === "Starred")) {
            const first = value.items.findIndex(item => item.kind === "Starred");
            value.items.slice(0, first).forEach(expr); emit(value, "build-set", first);
            for (const item of value.items.slice(first)) {
              expr(item.kind === "Starred" ? item.value : item); emit(item, item.kind === "Starred" ? "set-extend" : "set-insert");
            }
          } else { value.items.forEach(expr); emit(value, "build-set", value.items.length); }
        } else if (value.kind === "Dict") {
          if (value.entries.length > 1024) this.fail("Container item budget exceeded.", value, "COMPILE_BUDGET");
          if (value.entries.some(pair => pair[0] === null)) {
            emit(value, "build-dict", 0);
            for (const [key, item] of value.entries) {
              if (key === null) { expr(item); emit(value, "dict-merge"); }
              else { expr(key); expr(item); emit(value, "dict-insert"); }
            }
          } else { value.entries.forEach(pair => pair.forEach(expr)); emit(value, "build-dict", value.entries.length); }
        } else if (value.kind === "Unary") { expr(value.value); emit(value, value.operator); }
        else if (value.kind === "Binary") { expr(value.left); expr(value.right); emit(value, value.operator); }
        else if (value.kind === "Boolean") {
          expr(value.left); emit(value.left, "dup");
          if (value.operator === "or") emit(value.left, "not");
          const jump = emit(value.left, "jump-if-false", 0); emit(value.left, "pop"); expr(value.right);
          instructions[jump][1] = instructions.length;
        } else if (value.kind === "Conditional") {
          expr(value.test); const otherwise = emit(value.test, "jump-if-false", 0);
          expr(value.body); const end = emit(value, "jump", 0); instructions[otherwise][1] = instructions.length;
          expr(value.otherwise); instructions[end][1] = instructions.length;
        } else if (value.kind === "Compare") {
          if (value.parts.length === 1) {
            expr(value.left); expr(value.parts[0].right); emit(value, value.parts[0].operator);
            if (value.parts[0].invert) emit(value, "not");
          } else {
            const left = this.temporary(scope, value), right = this.temporary(scope, value), exits = [];
            expr(value.left); emit(value.left, "store", left);
            value.parts.forEach((part, index) => {
              emit(value, "load", left); expr(part.right); emit(part.right, "dup"); emit(part.right, "store", right);
              emit(value, part.operator); if (part.invert) emit(value, "not");
              if (index < value.parts.length - 1) {
                emit(value, "dup"); exits.push(emit(value, "jump-if-false", 0)); emit(value, "pop");
                emit(value, "load", right); emit(value, "store", left);
              }
            });
            exits.forEach(at => { instructions[at][1] = instructions.length; });
            emit(value, "delete", left); emit(value, "delete", right);
          }
        } else if (value.kind === "Attribute") {
          expr(value.value); emit(value, this.classes ? "attribute-get" : "module-get", attribute(value));
        }
        else if (value.kind === "Slice") {
          if (!this.classes) this.fail("Slice-key construction requires classes-source/1.", value);
          for (const part of [value.start, value.stop, value.step]) part ? expr(part) : pushNone(value);
          emit(value, "build-slice");
        }
        else if (value.kind === "Subscript") {
          expr(value.value);
          if (value.index.kind === "Slice") {
            for (const part of [value.index.start, value.index.stop, value.index.step]) part ? expr(part) : pushNone(value);
            emit(value, "slice");
          } else { expr(value.index); emit(value, "getitem"); }
        } else if (value.kind === "Call") {
          if (value.args.length > 128 || value.keywords.length > 128) this.fail("Call argument budget exceeded.", value, "COMPILE_BUDGET");
          expr(value.callable);
          if (value.args.some(arg => arg.kind === "StarredArgument") || value.keywords.some(keyword => keyword.name === null)) {
            emit(value, "call-start");
            for (const arg of value.args) {
              expr(arg.kind === "StarredArgument" ? arg.value : arg);
              if (arg.kind === "StarredArgument" && value.args.length > 1) emit(arg, "call-star", "list");
              else emit(arg, arg.kind === "StarredArgument" ? "call-star" : "call-argument");
            }
            for (const keyword of value.keywords) {
              expr(keyword.value);
              if (keyword.name === null) emit(value, "call-mapping"); else emit(value, "call-keyword", keyword.name);
            }
            emit(value, "call-expanded");
          } else {
            value.args.forEach(expr); value.keywords.forEach(keyword => expr(keyword.value));
            emit(value, "call", value.args.length, value.keywords.map(keyword => keyword.name));
          }
        } else this.fail("Expression is outside the source profile.", value);
      };
      const assign = target => {
        if (target.kind === "Starred") { assign(target.value); return; }
        if (["List", "Tuple"].includes(target.kind)) {
          if (target.items.length > 128) this.fail("Unpacking target budget exceeded.", target, "COMPILE_BUDGET");
          const star = target.items.findIndex(item => item.kind === "Starred"), parts = this.temporary(scope, target);
          emit(target, "unpack", star < 0 ? target.items.length : star, star < 0 ? null : target.items.length - star - 1);
          emit(target, "store", parts);
          target.items.forEach((item, index) => {
            emit(item, "load", parts); emit(item, "const", this.constant({type: "int", value: String(index)}, item));
            emit(item, "getitem"); assign(item);
          });
          emit(target, "delete", parts); return;
        }
        if (target.kind === "Name") { emit(target, "store", target.name); return; }
        const item = this.temporary(scope, target); emit(target, "store", item);
        if (target.kind === "Attribute") {
          expr(target.value); emit(target, "load", item); emit(target, "attribute-set", attribute(target, true)); emit(target, "pop"); emit(target, "delete", item); return;
        }
        expr(target.value); expr(target.index); emit(target, "load", item); emit(target, "setitem"); emit(target, "pop"); emit(target, "delete", item);
      };
      const clearMatchCells = (names, site) => {
        for (const name of names) { pushNone(site); emit(site, "store", name); }
      };
      const matchCell = (site, scratch) => {
        const cell = this.temporary(scope, site); scratch.push(cell); return cell;
      };
      const requireMatch = (site, cell, misses) => {
        emit(site, "store", cell); emit(site, "load", cell); pushNone(site);
        emit(site, "is"); emit(site, "not"); misses.push(emit(site, "jump-if-false", 0));
      };
      const wildcard = pattern => pattern.kind === "MatchCapture" && pattern.name === null;
      const matchParts = (children, parts, captures, misses, scratch, discardedStar = -1) => {
        children.forEach((item, index) => {
          if (wildcard(item)) return;
          const child = matchCell(item, scratch), suffix = discardedStar >= 0 && index > discardedStar;
          emit(item, "load", parts);
          if (suffix) { emit(item, "dup"); emit(item, "len"); }
          emit(item, "const", this.constant({type: "int", value: String(suffix ? children.length - index : index)}, item));
          if (suffix) emit(item, "subtract");
          emit(item, "getitem"); emit(item, "store", child);
          matchPattern(item, child, captures, misses, scratch);
        });
      };
      const matchPattern = (pattern, subject, captures, misses, scratch) => {
        this.charge(pattern);
        if (pattern.kind === "MatchCapture") {
          if (pattern.name !== null) {
            emit(pattern, "load", subject);
            emit(pattern, "store", captures.get(pattern.name));
          }
        } else if (pattern.kind === "MatchValue") {
          emit(pattern, "load", subject);
          expr(pattern.value);
          emit(pattern, pattern.identity ? "is" : "equal");
          misses.push(emit(pattern, "jump-if-false", 0));
        } else if (pattern.kind === "MatchAs") {
          matchPattern(pattern.pattern, subject, captures, misses, scratch);
          matchPattern(pattern.target, subject, captures, misses, scratch);
        } else if (pattern.kind === "MatchSequence") {
          const {items} = pattern;
          if (items.length > 128) this.fail("Sequence pattern exceeds the item budget.", pattern, "COMPILE_BUDGET");
          const star = items.findIndex(item => item.kind === "MatchStar");
          const children = items.map(item => item.kind === "MatchStar" ? item.target : item);
          const mode = children.every(wildcard) ? "shape" : star >= 0 && wildcard(children[star]) ? "indexed" : "unpack";
          const parts = matchCell(pattern, scratch);
          emit(pattern, "load", subject);
          emit(pattern, "match-sequence", items.length, star < 0 ? null : star, mode);
          requireMatch(pattern, parts, misses);
          if (mode !== "shape") matchParts(children, parts, captures, misses, scratch, mode === "indexed" ? star : -1);
        } else if (pattern.kind === "MatchMapping") {
          const {entries, rest} = pattern;
          this.validateMappingPattern(entries, pattern);
          emit(pattern, "load", subject);
          emit(pattern, "match-mapping-shape", entries.length);
          misses.push(emit(pattern, "jump-if-false", 0));
          const keys = entries.length || rest ? matchCell(pattern, scratch) : null;
          if (keys !== null) {
            for (const entry of entries) expr(entry.key);
            emit(pattern, "build-tuple", entries.length); emit(pattern, "store", keys);
          }
          if (entries.length) {
            const parts = matchCell(pattern, scratch);
            emit(pattern, "load", subject); emit(pattern, "load", keys);
            emit(pattern, "match-mapping-keys");
            requireMatch(pattern, parts, misses);
            matchParts(entries.map(entry => entry.value), parts, captures, misses, scratch);
          }
          if (rest) {
            const remainder = matchCell(rest, scratch);
            emit(rest, "load", subject); emit(rest, "load", keys);
            emit(rest, "match-mapping-rest"); emit(rest, "store", remainder);
            matchPattern(rest, remainder, captures, misses, scratch);
          }
        } else if (pattern.kind === "MatchClass") {
          const {positional, keywords} = pattern;
          if (positional.length + keywords.length > 128)
            this.fail("Class pattern exceeds the attribute budget.", pattern, "COMPILE_BUDGET");
          const parts = matchCell(pattern, scratch);
          emit(pattern, "load", subject); expr(pattern.classRef);
          emit(pattern, "match-class", positional.length, keywords.map(entry => entry.name));
          requireMatch(pattern, parts, misses);
          matchParts([...positional, ...keywords.map(entry => entry.value)], parts, captures, misses, scratch);
        } else {
          const joined = [];
          for (const choice of pattern.alternatives.slice(0, -1)) {
            const retry = [], firstCell = scratch.length;
            matchPattern(choice, subject, captures, retry, scratch);
            joined.push(emit(choice, "jump", 0));
            for (const jump of retry) instructions[jump][1] = instructions.length;
            clearMatchCells([...pattern.names.map(name => captures.get(name)), ...scratch.slice(firstCell)], choice);
          }
          matchPattern(pattern.alternatives.at(-1), subject, captures, misses, scratch);
          for (const jump of joined) instructions[jump][1] = instructions.length;
        }
      };
      const discardAnnotationIndex = index => {
        // Without an assigned value, CPython evaluates each index component
        // for its effects without constructing a tuple or slice key.
        if (index.kind === "Tuple") index.items.forEach(discardAnnotationIndex);
        else if (index.kind === "Slice") [index.start, index.stop, index.step].filter(Boolean).forEach(discardAnnotationIndex);
        else { expr(index); emit(index, "pop"); }
      };
      const statement = value => {
        this.charge(value);
        if (value.kind === "Pass" || value.kind === "Declaration") return;
        if (value.kind === "Expr") {
          if (value === document && stripDocument) return;
          if (value === document) emit(value, "const", this.constant(documentation, value));
          else expr(value.value);
          if ((isClass || isModule) && value === document) emit(value, "store", "__doc__");
          else emit(value, isModule && this.options.mode === "single" ? "display" : "pop");
        }
        else if (value.kind === "Assert") {
          if (this.options.optimize > 0) return;
          expr(value.test); const failure = emit(value.test, "jump-if-false", 0), done = emit(value, "jump", 0);
          instructions[failure][1] = instructions.length;
          if (value.message) expr(value.message);
          emit(value, "assertion-error", value.message !== null); emit(value, "raise");
          instructions[done][1] = instructions.length;
        }
        else if (value.kind === "Assign") {
          expr(value.value);
          value.targets.forEach((target, index) => { if (index < value.targets.length - 1) emit(value, "dup"); assign(target); });
        } else if (value.kind === "TypeAlias") {
          emit(value, "function", this.scopeOf.get(this.annotatorOf.get(value)).index);
          if (value.parameters.length) {
            if (isClass) emit(value, "capture-annotation-namespace");
            emit(value, "call", 0, []);
          } else emit(value, "make-type-alias");
          emit(value, "store", value.bindingName ?? value.name);
        } else if (value.kind === "AnnotatedAssign") {
          const target = value.target;
          if (value.value) { expr(value.value); assign(target); }
          else if (target.kind !== "Name") {
            expr(target.value); emit(target.value, "pop");
            if (target.kind === "Subscript") discardAnnotationIndex(target.index);
          }
          if (scope.stringAnnotations && value.simple) {
            emit(value, "load", "__annotations__");
            expr(this.annotationEntry(target.name, value.annotation)[0]);
            expr(this.stringAnnotation(value.annotation));
            emit(value, "setitem"); emit(value, "pop");
          }
        } else if (value.kind === "Augment") {
          const target = value.target;
          if (target.kind === "Name") { expr(target); expr(value.value); emit(value, "inplace-" + value.operator); emit(target, "store", target.name); }
          else if (target.kind === "Attribute") {
            attribute(target, true);
            const owner = this.temporary(scope, value), item = this.temporary(scope, value);
            expr(target.value); emit(target, "store", owner); emit(target, "load", owner); emit(target, "attribute-get", target.name);
            expr(value.value); emit(value, "inplace-" + value.operator); emit(value, "store", item);
            emit(target, "load", owner); emit(value, "load", item); emit(target, "attribute-set", target.name); emit(value, "pop");
            emit(value, "delete", owner); emit(value, "delete", item);
          }
          else {
            const owner = this.temporary(scope, value), key = this.temporary(scope, value), item = this.temporary(scope, value);
            expr(target.value); emit(target, "store", owner); expr(target.index); emit(target, "store", key);
            emit(target, "load", owner); emit(target, "load", key); emit(target, "getitem"); expr(value.value); emit(value, "inplace-" + value.operator); emit(value, "store", item);
            emit(target, "load", owner); emit(target, "load", key); emit(value, "load", item); emit(value, "setitem"); emit(value, "pop");
            for (const name of [owner, key, item]) emit(value, "delete", name);
          }
        } else if (value.kind === "Delete") {
          const remove = target => {
            if (["Tuple", "List"].includes(target.kind)) { target.items.forEach(remove); return; }
            if (target.kind === "Name") emit(target, "delete", target.name);
            else if (target.kind === "Attribute") { expr(target.value); emit(target, "attribute-delete", attribute(target, true)); emit(target, "pop"); }
            else { expr(target.value); expr(target.index); emit(target, "dict-delete"); emit(target, "pop"); }
          };
          value.targets.forEach(remove);
        } else if (["Function", "Class"].includes(value.kind)) {
          const decorators = (value.decorators || []).map(decorator => {
            const name = this.temporary(scope, decorator); expr(decorator); emit(decorator, "store", name);
            return {name, site: decorator};
          });
          const generic = this.declarationFactories.get(value);
          if (generic) {
            const {factory, defaults} = generic;
            emit(value, "function", this.scopeOf.get(factory).index);
            if (isClass) emit(value, "capture-annotation-namespace");
            defaults.forEach(expr);
            emit(value, "call", defaults.length, []);
          } else if (value.kind === "Function") makeFunction(value);
          else makeClass(value);
          if (decorators.length) {
            const result = this.temporary(scope, value); emit(value, "store", result);
            for (const decorator of decorators.toReversed()) {
              emit(decorator.site, "load", decorator.name); emit(value, "load", result);
              emit(decorator.site, "call", 1, []); emit(value, "store", result);
            }
            emit(value, "load", result); emit(value, "delete", result);
            for (const decorator of decorators) emit(decorator.site, "delete", decorator.name);
          }
          emit(value, "store", value.bindingName ?? value.name);
        }
        else if (value.kind === "ComprehensionInsert") {
          expr(value.receiver);
          if (value.key) expr(value.key);
          expr(value.value);
          emit(value, value.key ? "dict-insert" : value.form === "set" ? "set-insert" : "list-push"); emit(value, "pop");
        }
        else if (value.kind === "Return") {
          if (scope.asyncGenerator && value.value) this.bindingError("Value returned from an async generator.", value, "'return' with value in async generator");
          value.value ? expr(value.value) : pushNone(value); emit(value, "return");
        }
        else if (value.kind === "Raise") {
          if (value.value) { expr(value.value); if (value.cause) expr(value.cause); emit(value, value.cause ? "raise-from" : "raise"); }
          else emit(value, "reraise");
        }
        else if (value.kind === "Break" || value.kind === "Continue") emit(value, value.kind.toLowerCase());
        else if (value.kind === "If") { expr(value.test); emit(value, "if", makeBlock(value.body), makeBlock(value.otherwise)); }
        else if (value.kind === "Match") {
          const before = new Set(scope.locals), span = value.span;
          const dispatch = makeBlock([{...value, kind: "MatchDispatch"}]);
          const cleanup = makeBlock([...scope.locals].filter(name => !before.has(name)).map(name =>
            ({kind: "Assign", span, targets: [{kind: "Name", span, name}], value: {kind: "Literal", span, literal: NONE}})));
          emit(value, "try", dispatch, [], null, cleanup);
        }
        else if (value.kind === "MatchDispatch") {
          const subject = this.temporary(scope, value.subject), empty = makeBlock([]), done = [];
          expr(value.subject); emit(value.subject, "store", subject);
          for (const clause of value.cases) {
            const captures = new Map(clause.names.map(name => [name, this.temporary(scope, clause)]));
            const misses = [], scratch = [];
            matchPattern(clause.pattern, subject, captures, misses, scratch);
            for (const [name, cell] of captures) {
              emit(clause.pattern, "load", cell);
              emit(clause.pattern, "store", name);
            }
            const temporary = [...captures.values(), ...scratch];
            clearMatchCells(temporary, clause.pattern);
            if (clause.guard) {
              expr(clause.guard);
              misses.push(emit(clause.guard, "jump-if-false", 0));
            }
            clearMatchCells([subject], clause);
            emit(clause, "const", this.constant({type: "bool", value: true}, clause));
            emit(clause, "if", makeBlock(clause.body), empty);
            done.push(emit(clause, "jump", 0));
            for (const jump of misses) instructions[jump][1] = instructions.length;
            clearMatchCells(temporary, clause.pattern);
          }
          for (const jump of done) instructions[jump][1] = instructions.length;
        }
        else if (value.kind === "While") emit(value, "while", makeBlock([value.test], true), makeBlock(value.body), makeBlock(value.otherwise));
        else if (value.kind === "For") {
          const op = value.asynchronous ? (value.acquired ? "async-for-iterator" : "async-for") : value.acquired ? "for-iterator" : "for";
          if (value.target.kind === "Name") emit(value, op, value.target.name, makeBlock([value.iterable], true), makeBlock(value.body), makeBlock(value.otherwise));
          else {
            const item = this.temporary(scope, value.target), span = value.target.span;
            const assignItem = {kind: "Assign", span, targets: [value.target], value: {kind: "Name", span, name: item}};
            const clearItem = {kind: "Delete", span, targets: [{kind: "Name", span, name: item}]};
            emit(value, op, item, makeBlock([value.iterable], true), makeBlock([assignItem, clearItem, ...value.body]), makeBlock(value.otherwise));
          }
        }
        else if (value.kind === "With") {
          if (value.items.length >= FUNCTION_LIMITS.depth) this.fail("With nesting budget exceeded.", value, "COMPILE_BUDGET");
          const [{manager, target}, ...remaining] = value.items;
          const body = remaining.length ? [{...value, span: remaining[0].manager.span, items: remaining}] : value.body;
          const generalTarget = target && target.kind !== "Name";
          const binding = generalTarget ? this.temporary(scope, target) : target?.name ?? null;
          const statements = generalTarget ? [{kind: "WithBinding", span: target.span, target, binding}, ...body] : body;
          expr(manager);
          emit(value, value.asynchronous ? "async-with" : "with", binding, makeBlock(statements));
        }
        else if (value.kind === "WithBinding") {
          const before = new Set(scope.locals), span = value.span;
          const binding = {kind: "Name", span, name: value.binding};
          const assignment = makeBlock([{kind: "Assign", span, targets: [value.target], value: binding}]);
          // Assignment operands may survive an interrupted setter until its
          // error is handled. Release compiler-owned cells before exit runs.
          const names = [value.binding, ...[...scope.locals].filter(name => !before.has(name))];
          const cleanup = makeBlock(names.map(name => ({kind: "Assign", span, targets: [{kind: "Name", span, name}],
            value: {kind: "Literal", span, literal: NONE}})));
          emit(value, "try", assignment, [], null, cleanup);
        }
        else if (value.kind === "Try") {
          const handlers = value.handlers.map(handler => {
            return [handler.expression === null ? [] : makeBlock([handler.expression], true), handler.alias, makeBlock(handler.body), handler.span];
          });
          emit(value, value.starred ? "try-star" : "try", makeBlock(value.body), handlers, value.otherwise.length ? makeBlock(value.otherwise) : null, value.final.length ? makeBlock(value.final) : null);
        } else if (value.kind === "Import") {
          const valid = name => name.length <= 192 && MODULE_NAME.test(name);
          if (value.level > 32 || (value.specifier && !valid(value.specifier)) || (value.specifier === null && value.aliases.some(alias => !valid(alias.name)))) this.fail("Module identities require the bounded ASCII registry profile.", value);
          this.imports.push({specifier: value.specifier, level: value.level, aliases: value.aliases.map(alias => ({...alias}))});
          if (value.specifier === null) for (const alias of value.aliases) {
            emit(value, "import", alias.name, 0, true, ...(this.classes ? [null] : []));
            if (alias.asname) for (const part of alias.name.split(".").slice(1)) emit(value, "import-from", part);
            emit(value, "store", alias.bindingName ?? alias.asname ?? alias.name.split(".")[0]);
          } else {
            emit(value, "import", value.specifier, value.level, false, ...(this.classes ? [value.aliases.map(alias => alias.name)] : []));
            value.aliases.forEach((alias, index) => {
              if (index < value.aliases.length - 1) emit(value, "dup");
              emit(value, "import-from", alias.name); emit(value, "store", alias.bindingName ?? alias.asname ?? alias.name);
            });
          }
        } else this.fail("Statement is outside the source profile.", value);
      };
      if (entry && scope.stringAnnotations) emit(node, "setup-annotations");
      if (entry && node.annotationFormat) {
        emit(node, "load", node.annotationFormat);
        emit(node, "check-annotation-format");
      }
      if (entry && (isClass || isModule) && this.annotatorOf.has(node)) {
        emit(node, "function", this.scopeOf.get(this.annotatorOf.get(node)).index);
        emit(node, "install-annotations");
      }
      if (entry && node.genericParameters) {
        emit(node, "load-class-type-parameters");
        emit(node, "store", "__type_params__");
      }
      for (const value of nodes) expression ? expr(value) : statement(value);
      emit(nodes.at(-1) || node, "end"); return id;
    };
    fn.body = makeBlock(node.body, false, true); fn.locals = [...scope.locals].sort();
    if (this.classes && !isModule && !isClass) {
      // Optimized namespace order is parameters, ordinary locals, then cells.
      // Captured parameters stay in their parameter positions.
      const parameters = [...params.posonly, ...params.positional, ...params.kwonly,
        ...(params.vararg ? [params.vararg] : []), ...(params.kwarg ? [params.kwarg] : [])];
      const captured = new Set(this.scopes.filter(child => child.parent === scope)
        .flatMap(child => [...child.free]).filter(key => scope.locals.has(key) && !parameters.includes(key)));
      const ordered = new Set(parameters), remember = key => { if (scope.locals.has(key)) ordered.add(key); };
      const visitBlock = id => {
        if (id === null) return;
        for (const [op, arg, extra, other, final] of fn.blocks[id].instructions) {
          this.charge(node);
          if (["load", "store", "delete"].includes(op)) remember(arg);
          else if (op === "if") { visitBlock(arg); visitBlock(extra); }
          else if (op === "while") { visitBlock(arg); visitBlock(extra); visitBlock(other); }
          else if (["for", "for-iterator", "async-for", "async-for-iterator"].includes(op)) {
            visitBlock(extra); remember(arg); visitBlock(other); visitBlock(final);
          } else if (op === "with") {
            if (arg !== null) remember(arg);
            visitBlock(extra);
          } else if (op === "try" || op === "try-star") {
            visitBlock(arg); visitBlock(other);
            for (const [types, alias, body] of extra) { if (Array.isArray(types)) types.forEach(remember); else visitBlock(types); if (alias) remember(alias); visitBlock(body); }
            visitBlock(final);
          }
        }
      };
      visitBlock(fn.body);
      for (const key of scope.locals) ordered.add(key);
      fn.locals = [...[...ordered].filter(key => !captured.has(key)), ...[...captured].sort(nameOrder)];
    }
  }
  comprehensionNamespaces() {
    const inline = scope => ["<listcomp>", "<dictcomp>", "<setcomp>"].includes(scope.node.name);
    for (const scope of this.scopes) {
      if (!["Function", "Lambda"].includes(scope.node.kind) || !inline(scope) && !this.namespaceEvents.has(scope.index)) continue;
      const group = [scope];
      for (let index = 0; index < group.length; index++)
        for (const child of this.scopes) if (child.parent === group[index] && inline(child)) group.push(child);
      const fn = this.program.functions[scope.index], params = fn.params;
      const parameters = [...params.posonly, ...params.positional, ...params.kwonly,
        ...(params.vararg ? [params.vararg] : []), ...(params.kwarg ? [params.kwarg] : [])];
      const captured = new Set();
      if (!inline(scope)) for (const child of this.scopes) if (group.includes(child.parent) && !inline(child)) {
        for (const key of child.free) {
          let owner = child.parent;
          while (owner !== scope && !owner.locals.has(key)) { this.charge(child.node); owner = owner.parent; }
          if (owner === scope && scope.locals.has(key) && !parameters.includes(key)) captured.add(key);
        }
      }
      const ordered = new Set(parameters);
      const visitBlock = (owner, id) => {
        if (id === null) return;
        const code = this.program.functions[owner.index];
        const remember = key => {
          if (owner.locals.has(key) && (owner !== scope || !captured.has(key)) ||
              owner.free.has(key) && scope.locals.has(key) && !captured.has(key)) ordered.add(key);
        };
        for (const [index, [op, arg, extra, other, final]] of code.blocks[id].instructions.entries()) {
          this.charge(owner.node);
          const child = this.namespaceEvents.get(owner.index)?.get(id)?.get(index);
          if (child) visitBlock(child, this.program.functions[child.index].body);
          if (["load", "store", "delete"].includes(op)) remember(arg);
          else if (op === "if") { visitBlock(owner, arg); visitBlock(owner, extra); }
          else if (op === "while") { visitBlock(owner, arg); visitBlock(owner, extra); visitBlock(owner, other); }
          else if (["for", "for-iterator", "async-for", "async-for-iterator"].includes(op)) {
            visitBlock(owner, extra); remember(arg); visitBlock(owner, other); visitBlock(owner, final);
          } else if (op === "with") {
            if (arg !== null) remember(arg);
            visitBlock(owner, extra);
          } else if (op === "try" || op === "try-star") {
            visitBlock(owner, arg); visitBlock(owner, other);
            for (const [types, alias, body] of extra) { if (Array.isArray(types)) types.forEach(remember); else visitBlock(owner, types); if (alias) remember(alias); visitBlock(owner, body); }
            visitBlock(owner, final);
          }
        }
      };
      visitBlock(scope, fn.body);
      for (const owner of group) for (const key of owner.locals) if (owner !== scope || !captured.has(key)) ordered.add(key);
      const visible = key => !key.startsWith("@source:") || fn.name === "<genexpr>" && key === params.posonly[0];
      fn.namespace = [...new Set([...ordered].filter(visible).concat([...captured].sort(nameOrder)))];
      if (captured.size) fn.namespaceCells = [...captured].sort(nameOrder);
      if (fn.namespace.length > FUNCTION_LIMITS.names) this.fail("Comprehension namespace budget exceeded.", scope.node, "COMPILE_BUDGET");
    }
  }
  firstCompileError() {
    const keywords = new Map((this.parsed.keywordErrors ?? []).map(({node, site}) => [node, site]));
    const handlers = new Set(this.parsed.handlerErrors ?? []);
    const keywordError = site => ({kind: "keyword", token: site, node: site, message: "keyword argument repeated: " + site.name});
    let found = null;
    const visit = node => {
      if (found) return;
      this.charge(node);
      if (node === this.parsed.controlError?.node) { found = this.parsed.controlError; return; }
      if (handlers.has(node)) {
        found = {kind: "handler", token: node, node, message: "default 'except:' must be last",
          qualified: this.options.mode !== "single" || this.parsed.source.endsWith("\n")};
        return;
      }
      const site = keywords.get(node);
      if (site && node.kind !== "Class") { found = keywordError(site); return; }
      const children = value => this.children(value, visit);
      if (["Function", "Lambda"].includes(node.kind)) {
        children(node.decorators);
        for (const group of Object.values(node.params)) for (const param of group) { children(param.value); children(param.annotation); }
        children(node.returns);
        children(node.body);
      } else if (node.kind === "Class") {
        children(node.decorators); children(node.body);
        if (!found && site) found = keywordError(site);
        children(node.bases);
        children(node.keywords ?? node.metaclass);
      } else if (node.kind === "Comprehension") {
        // Generator bodies compile before the outer iterator; inlined displays compile it first.
        node.clauses.forEach((clause, index) => {
          if (index || node.form !== "generator") children(clause.iterable);
          children(clause.target); children(clause.filters);
        });
        children(node.key); children(node.element);
        if (node.form === "generator") children(node.clauses[0].iterable);
      } else if (node.kind === "Conditional") {
        children(node.test); children(node.body); children(node.otherwise);
      } else if (node.kind === "Assign") {
        children(node.value); children(node.targets);
      } else if (node.kind === "For") {
        children(node.iterable); children(node.target); children(node.body); children(node.otherwise);
      } else if (node.kind === "Try") {
        children(node.body); children(node.otherwise); children(node.handlers); children(node.final);
      } else Object.values(node).forEach(children);
    };
    visit(this.parsed.module);
    return found;
  }
  compile() {
    this.resolve();
    const error = this.parsed.keywordErrors || this.parsed.handlerErrors ? this.firstCompileError() : this.parsed.controlError;
    if (error) {
      const {kind, token, node} = error;
      const message = error.message ?? (kind === "return" ? "'return' outside function" : kind === "break" ? "'break' outside loop" : "'continue' not properly in loop");
      const syntax = error.qualified === false ? undefined :
        {...syntaxDiagnostic(this.parsed.source, this.parsed.filename, message, node.span, {text: false}), offset: node.span[1], end_offset: node.span[3]};
      throw new SourceError("SYNTAX", kind === "keyword" ? "Duplicate keyword argument." : ["target", "handler"].includes(kind) ? message : kind === "return" ? "Return outside a function." : kind + " outside a loop.",
        {filename: this.parsed.filename, span: token.span, phase: ["keyword", "handler"].includes(kind) ? "compile" : "parse", syntax});
    }
    this.scopes.forEach(scope => this.function(scope));
    if (this.classes) this.comprehensionNamespaces();
    try { verifyFunctions(this.program); }
    catch (error) {
      if (/budget|exceed|nesting|bounded|256|128|1024/i.test(error.message)) this.fail(error.message, this.parsed.module, "COMPILE_BUDGET");
      throw error;
    }
    const bytecodeBytes = new TextEncoder().encode(JSON.stringify(this.program)).byteLength;
    if (bytecodeBytes > 1048576) this.fail("Bytecode asset budget exceeded.", this.parsed.module, "COMPILE_BUDGET");
    return freezeSourceTree({program: this.program, imports: this.imports, filename: this.parsed.filename, languageProfile: this.parsed.languageProfile,
      source: this.parsed.source, stats: {...this.parsed.stats, work: this.work, functions: this.scopes.length,
        blocks: this.blocks, instructions: this.instructions, bytecodeBytes}});
  }
}

export function compileSource(source, options = {}) { return new Compiler(parseSource(source, options), options).compile(); }
