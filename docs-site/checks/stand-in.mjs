/** Plain objects in place of a browser, for the scripts of the pages. */

/** These names are there until the test ends. */
export function standIn(t, names) {
  for (const [name, stands] of Object.entries(Object.getOwnPropertyDescriptors(names))) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, stands);
    t.after(() => { if (before) Object.defineProperty(globalThis, name, before); else delete globalThis[name]; });
  }
}

/** An element. `on` has what listens to it, and `says` what it says about itself. */
export function thing(more = {}) {
  const [says, names] = [new Map(), new Set()];
  return {
    on: {}, dataset: {}, style: { setProperty() {} }, says, clientWidth: 390, clientHeight: 788, offsetTop: 20, offsetHeight: 100, offsetLeft: 0, offsetWidth: 300,
    classList: { toggle: (name, on) => void (on ? names.add(name) : names.delete(name)), add: (name) => void names.add(name), remove: (name) => void names.delete(name), contains: (name) => names.has(name), has: (name) => names.has(name) },
    getAttribute: (name) => says.get(name) ?? null, setAttribute: (name, value) => void says.set(name, value), removeAttribute: (name) => void says.delete(name),
    toggleAttribute: (name, on) => { if (on) says.set(name, ''); else says.delete(name); return on; },
    addEventListener(name, act) { this.on[name] = act; }, dispatchEvent() {}, ...more,
  };
}
