export async function replayRenderers(manifest, libraries, {verifyLibraries, compileSelectedModules, ModuleSession}) {
  const selection = await verifyLibraries("spatial-ui-renderer/1", libraries);
  const results = [];
  for (const test of manifest.cases) {
    const {registry} = await compileSelectedModules(test.modules, selection, test.compileOptions);
    let session, stdout = "", measurements;
    try {
      session = new ModuleSession(registry, {memoryLimits: test.memoryLimits});
      session.run(test.options, chunk => { stdout += chunk; });
      measurements = {steps: session.context.steps, work: session.context.work};
    } finally {
      session?.close();
      registry.close();
    }
    const closed = session.stats();
    if (["bytes", "objects", "roots", "frames", "external"].some(key => closed[key]))
      throw new Error("Installed renderer retained owners: " + test.id);
    results.push({id: test.id, output: JSON.parse(stdout), measurements, closed});
  }
  return results;
}
