import { createHash } from 'node:crypto';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';

/** Version the application scripts and styles even before a worker controls the page. */
export async function fingerprintProductionAssets(directory, base) {
  const path = join(directory, 'index.html');
  let html = await readFile(path, 'utf8');
  const sources = new Map();
  for (const [, source] of html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)) sources.set(source, { attribute: 'src', extension: '.js' });
  for (const [, source] of html.matchAll(/<link\b[^>]*\brel=["']stylesheet["'][^>]*\bhref=["']([^"']+)["'][^>]*>/gi)) sources.set(source, { attribute: 'href', extension: '.css' });
  const origin = 'https://policy-tree.test';
  for (const [source, { attribute, extension }] of sources) {
    const url = new URL(source, origin + base);
    if (url.origin !== origin || !url.pathname.startsWith(base + 'app/') || !url.pathname.endsWith(extension)) throw new Error('Unexpected production asset URL: ' + source);
    const file = url.pathname.slice(base.length);
    const content = await readFile(join(directory, file));
    const digest = createHash('sha256').update(content).digest('hex').slice(0, 12);
    const hashed = file.slice(0, -extension.length) + '.' + digest + extension;
    await writeFile(join(directory, hashed), content);
    for (const quote of ['"', "'"]) html = html.replaceAll(`${attribute}=${quote}${source}${quote}`, `${attribute}=${quote}${base}${hashed}${quote}`);
    if (hashed !== file) await unlink(join(directory, file));
  }
  await writeFile(path, html);
}
