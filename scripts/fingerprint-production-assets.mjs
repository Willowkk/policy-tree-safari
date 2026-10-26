import { createHash } from 'node:crypto';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';

/** Change executable URLs with their content even before a worker controls the page. */
export async function fingerprintProductionAssets(directory, base) {
  const path = join(directory, 'index.html');
  let html = await readFile(path, 'utf8');
  const sources = [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)].map(match => match[1]);
  for (const source of new Set(sources)) {
    const url = new URL(source, 'https://policy-tree.test' + base);
    if (!url.pathname.startsWith(base + 'app/') || !url.pathname.endsWith('.js')) throw new Error('Unexpected executable URL: ' + source);
    const file = url.pathname.slice(base.length);
    const content = await readFile(join(directory, file));
    const digest = createHash('sha256').update(content).digest('hex').slice(0, 12);
    const hashed = file.slice(0, -3) + '.' + digest + '.js';
    await writeFile(join(directory, hashed), content);
    html = html.replaceAll('src="' + source + '"', 'src="' + base + hashed + '"').replaceAll("src='" + source + "'", "src='" + base + hashed + "'");
    if (hashed !== file) await unlink(join(directory, file));
  }
  await writeFile(path, html);
}
