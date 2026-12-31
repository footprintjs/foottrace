// Trace paths use a unit separator. The saved patch uses nested own fields,
// including for names like 'constructor'. A dot stays part of a field name.
export function recordPatch(paths: readonly string[], value: unknown): Record<string, unknown> {
  const patch: Record<string, unknown> = Object.create(null);
  for (const path of paths) {
    const parts = path.split('\u001f');
    let parent = patch;
    for (const part of parts.slice(0, -1)) {
      const child = parent[part];
      if (child !== undefined && (child === null || typeof child !== 'object' || child === value)) {
        throw new Error('Conflicting fixture paths');
      }
      parent = (parent[part] ??= Object.create(null)) as Record<string, unknown>;
    }
    parent[parts[parts.length - 1]] = value;
  }
  return patch;
}
