import {compileProfileSource, verifyLibraries} from "./library-profiles.mjs";
import {qualifyLayout} from "./layout-qualification.mjs";
import {ModuleSession} from "./module-session.mjs";
import {compileSelectedModules, compileSourceModules} from "./source-modules.mjs";
import {ClassValue, CodePool, Environment, InstanceValue, ModuleValue} from "./function-objects.mjs";

function retainedOwners(memory) {
  const attribution = new Map();
  const assign = (owner, module, category) => {
    if (owner === null || typeof owner !== "object") return;
    const previous = attribution.get(owner);
    attribution.set(owner, [previous && previous[0] !== module ? "(shared)" : module, previous?.[1] ?? category]);
  };
  const assignNamespace = (dictionary, module) => {
    assign(dictionary, module, "namespace");
    for (const {key} of dictionary?.entries ?? []) assign(key, module, "namespace");
  };
  memory.visitRetained(owner => {
    const module = owner instanceof ModuleValue ? owner.name :
      owner.pool?.module?.name ?? (owner instanceof ClassValue ? owner.module : owner.type?.module);
    if (typeof module !== "string" || !module) return;
    const category = owner instanceof InstanceValue ? "records" : owner instanceof ModuleValue ? "namespace" : "code";
    assign(owner, module, category);
    if (owner instanceof CodePool) for (const constant of owner.code.constants) assign(constant, module, "code");
    for (const annotation of [owner.annotator, owner.annotations, owner.annotationNamespace, owner.typeParameters])
      assign(annotation, module, "annotations");
    const environment = owner.environment ?? owner.globals;
    if (environment instanceof Environment) {
      assign(environment, module, "namespace");
      for (const cell of environment.cells.values()) assign(cell, module, "namespace");
      assignNamespace(environment.dictionary, module);
    }
    assignNamespace(owner.namespaceDictionary, module);
  });
  const modules = Object.create(null);
  memory.visitRetained(owner => {
    const [module, category] = attribution.get(owner) ?? ["(unattributed)", "other"];
    const counts = modules[module] ??= Object.create(null);
    const key = category + "/" + Object.getPrototypeOf(owner).constructor.name;
    counts[key] = (counts[key] ?? 0) + 1;
  });
  return {objects: memory.stats().objects, modules};
}

export async function runLibraryProfileRequest(request) {
  let registry = null, session = null, stdout = "", response;
  let parked = 0;
  let ownerPeak = null;
  const collections = Object.create(null);
  try {
    const result = request.modules
      ? request.profile === undefined
        ? await compileSourceModules(request.modules, request.compileOptions)
        : await compileSelectedModules(request.modules, await verifyLibraries(request.profile, request.libraries),
          request.compileOptions)
      : await compileProfileSource(request.source, {profile: request.profile,
        libraries: request.libraries, host: request.host, ...request.compileOptions});
    registry = result.registry;
    session = new ModuleSession(registry, {memoryLimits: request.memoryLimits});
    if (request.layoutEntries) {
      const observations = await qualifyLayout(session, request.layoutEntries, request.options);
      response = {ok: true, ...observations};
      return response;
    }
    if (request.measureWork || request.measureOwners) {
      const collect = session.memory.collect.bind(session.memory);
      session.memory.collect = (roots, options) => {
        const kind = options?.cleanup ? "cleanup" : options?.probe ? "allocation" :
          options?.replacement ? "mutation" : options?.extraBytes !== undefined ? "lease" :
          roots?.length ? "value" : "roots";
        const measurements = collections[kind] ??= {count: 0, work: 0};
        const before = session.context.work ?? 0;
        try {
          const stats = collect(roots, options);
          if (request.measureOwners && !options?.validateOnly && stats.objects > (ownerPeak?.objects ?? 0))
            ownerPeak = retainedOwners(session.memory);
          return stats;
        }
        finally {
          measurements.count++;
          measurements.work += (session.context.work ?? 0) - before;
        }
      };
    }
    const activation = session.start(request.options, text => { stdout += text; });
    if (request.quantum) {
      while (activation.advance(request.quantum).state === "parked") {
        session.memory.collect([], {cleanup: true});
        parked++;
      }
    } else {
      activation.drain();
    }
    response = {ok: true, stdout, library: result.library, compilation: result.compilations,
      stats: session.stats(), parked};
  } catch (error) {
    response = {ok: false, stdout, error: {type: error.name, code: error.code || "HOST", message: error.message,
      location: error.location || null, traceback: error.traceback || [],
      ...(error.notes ? {notes: error.notes} : {})}, stats: session?.stats() || null, parked};
  } finally {
    session?.close(); registry?.close();
    if (session) {
      response.closed = session.stats();
      if (request.measureOwners) response.retainedOwners = ownerPeak;
      if (request.measureWork) response.measurement = {
        steps: session.context.steps, work: session.context.work, collections,
        collectionWork: Object.values(collections).reduce((total, item) => total + item.work, 0),
      };
    }
  }
  return response;
}
