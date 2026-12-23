import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';

const read = path => readFileSync(path, 'utf8');
const root = readdirSync('.', {withFileTypes: true}).filter(entry => entry.isFile()).map(entry => entry.name);
const sdkUrl = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2';
const sdkIntegrity = 'sha384-7i/4BYWz4Mn+lJfg2HWfEPfZQ7tmFKF3CTSKlXBpxWjNlLjcg+T6smpHG4gLmU1u';
const privatePages = [
  'adhesion.html', 'adhesion-admin.html', 'adhesion-test.html', 'clients.html',
  'course-admin.html', 'course-booking.html', 'course-operations.html', 'news-admin.html',
  'trials.html', 'tee-shirts.html', 'checkout-reminder-stop.html', 'trial-stop.html',
];

for (const path of root.filter(name => name.endsWith('.html') && !/^google[a-f0-9]+\.html$/i.test(name))) {
  const html = read(path);
  const csp = html.match(/<meta[^>]+http-equiv="Content-Security-Policy"[^>]+content="([^"]+)"/i)?.[1];
  assert.ok(csp, path + ': missing Content Security Policy');
  assert.match(csp, /(?:^|;)\s*base-uri\s+'none'(?:;|$)/, path);
  assert.match(csp, /(?:^|;)\s*object-src\s+'none'(?:;|$)/, path);
  const scripts = [...html.matchAll(/<script\b([^>]*)>/gi)];
  for (const [, attributes] of scripts) {
    if (!attributes.includes('@supabase/supabase-js')) continue;
    assert.ok(attributes.includes('src="' + sdkUrl + '"'), path + ': unpinned Supabase SDK');
    assert.ok(attributes.includes('integrity="' + sdkIntegrity + '"'), path + ': SDK SRI missing');
    assert.match(attributes, /crossorigin="anonymous"/i, path);
  }
  if (privatePages.includes(path)) {
    assert.match(html, /<meta\s+name="referrer"\s+content="no-referrer"/i, path);
    assert.match(csp, /(?:^|;)\s*script-src\s+'self'/, path);
  } else {
    assert.match(html, /<meta\s+name="referrer"\s+content="strict-origin-when-cross-origin"/i, path);
    if (path !== 'index.html') {
      assert.match(csp, /(?:^|;)\s*script-src\s+'self'(?:;|$)/, path);
      assert.match(csp, /(?:^|;)\s*form-action\s+'none'(?:;|$)/, path);
    }
  }
  if (path === 'index.html' || path === 'adhesion.html') {
    assert.match(csp, /(?:^|;)\s*form-action\s+'self'(?:;|$)/, path + ': form submissions must stay on the application origin');
  }
  if (path === 'adhesion.html') {
    assert.equal(csp.split(';').map(part => part.trim()).find(part => part.startsWith('script-src ')),
      "script-src 'self' " + sdkUrl + " https://www.googletagmanager.com", path + ': use the explicit SDK and consent-gated analytics sources only');
    assert.ok(html.includes('<script src="./adhesion-navigation.js"></script>'), path + ': early routing must be an external same-origin script');
  }
  assert.doesNotMatch(csp, /'unsafe-inline'|'unsafe-eval'/, path);
}

const video = read('video-account.mjs');
assert.ok(video.includes("script.src='" + sdkUrl + "'"), 'Video SDK needs a fixed version');
assert.ok(video.includes("script.integrity='" + sdkIntegrity + "'"), 'Video SDK needs a validated SRI digest');
assert.match(video, /script\.crossOrigin='anonymous'/);

const sw = read('sw.js');
for (const name of [...privatePages, 'video-account.mjs']) {
  assert.ok(!new RegExp("['\"]\\./" + name.replace('.', '\\.') + "(?:\\?[^'\"]*)?['\"]").test(
    sw.slice(0, sw.indexOf("self.addEventListener('install'"))), name + ': not allowed in service worker cache lists');
}
assert.match(sw, /const PAGES=\['\.\/','\.\/index\.html'\]/, 'only public pages may be prefetched');
assert.match(sw, /request\.method!=='GET'/, 'never cache mutating requests');

// Check the whole repository, not just files at its root. SQL migrations, server
// functions, scripts, tests and hidden configuration are also public in this repo.
// Never print matching secret text (including in CI error messages).
const secretPatterns = [
  ['Stripe secret or restricted key', /\b(?:sk|rk)_(?:live|test)_[a-zA-Z0-9]{16,}\b/],
  ['Stripe webhook secret', /\bwhsec_[a-zA-Z0-9]{16,}\b/],
  ['Supabase secret key or personal access token', /\b(?:sb_secret_[a-zA-Z0-9_-]{16,}|sbp_[a-f0-9]{40})\b/],
  ['GitHub token', /\b(?:gh[pousr]_|github_pat_)[a-zA-Z0-9_]{20,}\b/],
  ['Private key', /-----BEGIN (?:(?:RSA|EC|DSA|OPENSSH|ENCRYPTED) )?PRIVATE KEY-----|-----BEGIN PGP[ ]PRIVATE KEY BLOCK-----/],
];

function secretKind(source) {
  for (const [kind, pattern] of secretPatterns) {
    if (pattern.test(source)) return kind;
  }
  for (const token of source.matchAll(/\beyJ[\w-]+\.(eyJ[\w-]+)\.[\w-]+\b/g)) {
    let payload;
    try { payload = JSON.parse(Buffer.from(token[1], 'base64url').toString('utf8')); } catch { continue; }
    if (payload?.role === 'service_role') return 'privileged Supabase JWT';
  }
  return null;
}

function* repositoryFiles(directory = '.') {
  for (const entry of readdirSync(directory, {withFileTypes: true})) {
    if (entry.name === '.git' || entry.name === 'node_modules') continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) yield* repositoryFiles(path);
    else if (entry.isFile()) yield path;
  }
}

// Synthetic fixtures are assembled at runtime, never real credentials.
assert.ok(secretKind('sk_' + 'live_' + 'x'.repeat(24)));
assert.ok(secretKind('ghs_' + 'x'.repeat(36)));
assert.ok(secretKind('sb_' + 'secret_' + 'x'.repeat(24)));
assert.ok(secretKind('-----BEGIN ' + 'PRIVATE KEY-----'));
const jwtPayload = role => Buffer.from(JSON.stringify({role})).toString('base64url');
assert.ok(secretKind('eyJhbGciOiJIUzI1NiJ9.' + jwtPayload('service_role') + '.signature'));
assert.equal(secretKind('eyJhbGciOiJIUzI1NiJ9.' + jwtPayload('anon') + '.signature'), null);
assert.equal(secretKind('Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")'), null);

let checkedTextFiles = 0;
const decoder = new TextDecoder('utf-8', {fatal: true});
for (const path of repositoryFiles()) {
  const bytes = readFileSync(path);
  if (bytes.includes(0)) continue; // Binary asset, not source/configuration.
  let source;
  try { source = decoder.decode(bytes); } catch { continue; }
  checkedTextFiles++;
  const kind = secretKind(source);
  assert.ok(!kind, path + ': possible ' + kind + '; inspect privately and revoke if genuine');
}
// Ensure nested source and hidden workflow configuration are included in the scan.
const scannedPaths = new Set(repositoryFiles());
assert.ok(scannedPaths.has(join('supabase', 'functions', 'km16-adhesions', 'index.ts')));
assert.ok(scannedPaths.has(join('.github', 'workflows', 'km16-javascript-check.yml')));
console.log('KM16 credential pattern checks passed for ' + checkedTextFiles + ' text files.');

for (const path of readdirSync('.github/workflows').filter(name => /\.ya?ml$/.test(name))) {
  const yaml = read('.github/workflows/' + path);
  for (const [, action, ref] of yaml.matchAll(/^\s*(?:-\s*)?uses:\s+([\w-]+\/[\w-]+)@([^\s#]+)/gm)) {
    assert.match(ref, /^[a-f0-9]{40}$/, path + ': unpinned action ' + action);
  }
  if (path === 'optimize-team-image.yml') {
    assert.match(yaml, /on:\s*\n\s+workflow_dispatch:\s*\npermissions:/, 'write-enabled image optimization must be manual');
  } else {
    assert.doesNotMatch(yaml, /^\s*contents:\s*write\s*$/m, path);
    assert.equal((yaml.match(/uses:\s+actions\/checkout@/g) || []).length,
      (yaml.match(/persist-credentials:\s*false/g) || []).length, path + ': checkout credentials must not persist');
  }
}
console.log('KM16 static security protections verified.');
