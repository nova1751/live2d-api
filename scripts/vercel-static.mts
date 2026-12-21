import { cp, mkdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';

import { siteFiles } from './site-files.mts';
const { files } = JSON.parse(await readFile('package.json', 'utf8'));
// The local demo includes the complete site. Hosted builds link to the
// Pages collection and omit its packs, thumbnails, index and runtime.
const linkNine = process.argv.includes('--pages-link') || process.env.VERCEL === '1';
const include = (file: string) => !linkNine ||
  !/^catalog\/games\/(?:nine(?:\.json)?$|portraits\/nine-)/.test(relative('.', file).split(sep).join('/'));
await mkdir('public', { recursive: true });
for (const path of siteFiles(files).filter(path => path !== 'model/' && path !== 'model_list.json')) {
  await cp(path, join('public', path), { recursive: true, filter: include });
}
