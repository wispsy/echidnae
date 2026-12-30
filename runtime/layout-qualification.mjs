export async function qualifyLayout(session, entries, options) {
  const measurements = [];
  let stdout = "";
  const output = text => { stdout += text; };
  const measure = () => measurements.push({steps: session.context.steps, work: session.context.work});
  let cancelled = false;
  const activation = session.start(options, output);
  try {
    activation.drain();
    measure();
    const callback = session.register("layout_case");
    const interrupted = session.enqueue(callback, [{type: "int", value: "0"}], options, output);
    session.pump(1);
    if (!session.pending || !interrupted.cancel()) throw new Error("Layout activation did not park before cancellation.");
    try { await interrupted.result; }
    catch (error) {
      if (error.code !== "CANCELLED") throw error;
      cancelled = true;
    }
    if (stdout || !cancelled) throw new Error("Cancelled layout activation produced an observation.");
    for (let index = 0; index < entries; index++) {
      const event = session.enqueue(callback, [{type: "int", value: String(index)}], options, output);
      while (session.pending) session.pump(256);
      await event.result;
      measure();
    }
    session.unregister(callback);
  } finally {
    session.close();
  }
  return {stdout, measurements, cancelled};
}
