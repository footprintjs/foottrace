/**
 * Tables on a phone. A table with more than two columns, and too many words for a narrow window, is shown there as cards:
 * the values of a row one under the other, each with the name of its column (src/styles/custom.css). The build adds what a card
 * needs: the name on each cell, and the roles of a table, which a browser may forget when a table is not drawn as one.
 */
const FITS = 60;

const inside = (node, tag) => node.children.filter((child) => child.tagName === tag);

const plugin = {
  name: 'stacked-tables',
  element: {
    filter: ['table'],
    visit(table, ctx) {
      const [head, body] = [inside(table, 'thead')[0], inside(table, 'tbody')[0]];
      if (!head || !body) return;
      const top = inside(head, 'tr')[0];
      const names = inside(top, 'th');
      const rows = inside(body, 'tr').map((row) => ({ row, cells: inside(row, 'td') }));
      const longest = Math.max(...rows.map(({ cells }) => cells.map((cell) => ctx.textContent(cell)).join(' ').length));
      if (names.length < 3 || longest <= FITS) return;
      const role = (node, name) => ctx.setProperty(node, 'role', name);
      ctx.setProperty(table, 'className', ['stacks']);
      role(table, 'table');
      for (const part of [head, body]) role(part, 'rowgroup');
      for (const { row, cells } of [{ row: top, cells: [] }, ...rows]) {
        role(row, 'row');
        cells.forEach((cell, i) => {
          role(cell, 'cell');
          ctx.setProperty(cell, 'data-column', ctx.textContent(names[i]));
        });
      }
      for (const name of names) role(name, 'columnheader');
    },
  },
};

/** Every page that is written in Markdown gets the step, in the place where the docs theme adds its own. */
export default function stackedTables() {
  return { name: plugin.name, hooks: { 'astro:config:setup': ({ config }) => { config.markdown.processor.options.hastPlugins.push(plugin); } } };
}
