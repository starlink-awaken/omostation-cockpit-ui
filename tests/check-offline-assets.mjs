// Build artifact contract: no eager third-party HTML/CSS resources and all local assets present.
// This check intentionally does not assert that all application/API navigation is offline.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';

const dist = path.resolve(process.argv[2] ?? 'dist');
const root = realpathSync(dist);
const base = 'http://offline.invalid';
const fontPath = '/fonts/InterVariable.woff2';
const fontHash = '693b77d4f32ee9b8bfc995589b5fad5e99adf2832738661f5402f9978429a8e3';
let localRefs = 0;

function localAsset(ref, from, { inline = false } = {}) {
  assert(ref.length > 0, `Empty resource reference in ${from}`);
  if (inline && (ref.startsWith('data:') || ref.startsWith('#'))) return;
  const url = new URL(ref, base + '/' + from);
  assert.equal(url.origin, base, `External resource in ${from}: ${ref}`);
  const file = path.resolve(root, '.' + decodeURIComponent(url.pathname));
  assert(file.startsWith(root + path.sep), `Resource escapes build root: ${ref}`);
  assert(existsSync(file), `Missing build asset: ${ref} from ${from}`);
  assert(realpathSync(file).startsWith(root + path.sep) && statSync(file).isFile(),
    `Resource is not a local file: ${ref}`);
  localRefs += 1;
}

const html = readFileSync(path.join(root, 'index.html'), 'utf8');
const entryTags = [...html.matchAll(/<(?:script|link)\b[^>]*>/gi)];
assert(entryTags.length > 0, 'Missing built HTML resource tags');
for (const [tag] of entryTags) {
  for (const [, , ref] of tag.matchAll(/\b(?:href|src)\s*=\s*(["'])(.*?)\1/gi)) {
    // Resource-bearing tags must not reference a different origin, including preconnect.
    localAsset(ref, 'index.html');
  }
}

function list(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const next = path.join(dir, entry.name);
    return entry.isDirectory() ? list(next) : [next];
  });
}
const cssFiles = list(root).filter((file) => file.endsWith('.css'));
assert(cssFiles.length > 0, 'Expected compiled stylesheets');
let localFontReferenced = false;
for (const file of cssFiles) {
  const rel = path.relative(root, file).split(path.sep).join('/');
  const css = readFileSync(file, 'utf8');
  // Quoted @import declarations without url() also load resources.
  for (const [, , ref] of css.matchAll(/@import\s+(["'])([^"']+)\1/gi)) localAsset(ref, rel);
  for (const [, , raw] of css.matchAll(/url\(\s*(["']?)(.*?)\1\s*\)/gi)) {
    const ref = raw.trim();
    localAsset(ref, rel, { inline: true });
    if (new URL(ref, base + '/' + rel).pathname === fontPath) localFontReferenced = true;
  }
}
assert(localFontReferenced, 'Compiled stylesheet must reference the bundled Inter variable font');
const font = readFileSync(path.join(root, fontPath.slice(1)));
assert.equal(font.subarray(0, 4).toString('ascii'), 'wOF2', 'Expected WOFF2 signature');
assert.equal(createHash('sha256').update(font).digest('hex'), fontHash,
  'Bundled Inter bytes do not match the pinned upstream release');
assert.match(readFileSync(path.join(root, 'fonts/Inter-OFL.txt'), 'utf8'), /SIL Open Font License/i);
console.log(JSON.stringify({ status: 'PASS', localRefs, cssFiles: cssFiles.length, fontSha256: fontHash,
  scope: 'built HTML and CSS automatic assets; application/API calls not verified' }));
