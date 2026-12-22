/** The code between `#region` and `#endregion` in a file: what the pages show is what ran. */
export function region(code: string, name: string): string {
  const [, inside] = code.match(new RegExp(`^// #region ${name}\\n([\\s\\S]*?)\\n// #endregion`, 'm')) ?? [];
  if (!inside) throw new Error(`No region ${name}`);
  return inside;
}
