import { readFileSync } from 'node:fs';
import vm from 'node:vm';

/* Every runtime module now expects the shared layer to be on the page first.
   Load it explicitly so tests exercise the same order as index.html. */
export const shared = ['shared/text.js', 'shared/values.js', 'shared/ids.js', 'shared/clock.js'];

const app = new URL('../../public/app/', import.meta.url);

export function load(context, files) {
  for (const file of [...shared, ...files]) {
    vm.runInContext(readFileSync(new URL(file, app), 'utf8'), context);
  }
}
