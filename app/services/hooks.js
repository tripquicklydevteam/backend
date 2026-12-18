/**
 * Lightweight async hook bus used by core services and plugins.
 *
 *  hooks.register(name, handler, { priority, plugin })   lower priority runs first
 *  await hooks.run(name, payload)       → run handlers sequentially (errors propagate)
 *  await hooks.collect(name, payload)   → run all, return flattened non-null results
 *  hooks.emit(name, payload)            → fire-and-forget (errors are logged, never thrown)
 */
const registry = new Map();

export const hooks = {
  register(name, handler, { priority = 10, plugin = null } = {}) {
    const list = registry.get(name) || [];
    list.push({ handler, priority, plugin });
    list.sort((a, b) => a.priority - b.priority);
    registry.set(name, list);
    return () => registry.set(name, (registry.get(name) || []).filter((h) => h.handler !== handler));
  },

  async run(name, payload) {
    for (const { handler } of registry.get(name) || []) await handler(payload);
    return payload;
  },

  async collect(name, payload) {
    const out = [];
    for (const { handler } of registry.get(name) || []) {
      const res = await handler(payload);
      if (Array.isArray(res)) out.push(...res.filter((r) => r !== null && r !== undefined));
      else if (res !== null && res !== undefined) out.push(res);
    }
    return out;
  },

  emit(name, payload) {
    const list = registry.get(name) || [];
    for (const { handler, plugin } of list) {
      Promise.resolve()
        .then(() => handler(payload))
        .catch((err) => console.error(`[hooks] "${name}" handler${plugin ? ` (${plugin})` : ''} failed:`, err));
    }
  },

  list() {
    return [...registry.entries()].map(([name, l]) => ({ name, handlers: l.length }));
  },
};

export default hooks;
