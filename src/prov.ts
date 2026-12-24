/**
 * Optional value-free, single-record PROV-O JSON-LD projection. Never pulled in by the root door.
 *
 * @module foottrace/prov
 */
export { exportProv } from './lib/prov/exportProv.js';
export { ProvExportRefusal } from './lib/prov/options.js';
export type { ProvExport, ProvExportOptions, ProvDocument, ProvNode, ProvExportGap } from './lib/prov/types.js';
