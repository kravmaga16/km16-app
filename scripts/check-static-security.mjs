import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';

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
    if (path !== 'adhesion.html') assert.match(csp, /(?:^|;)\s*script-src\s+'self'/, path);
  } else {
    assert.match(html, /<meta\s+name="referrer"\s+content="strict-origin-when-cross-origin"/i, path);
    if (path !== 'index.html') {
      assert.match(csp, /(?:^|;)\s*script-src\s+'self'(?:;|$)/, path);
      assert.match(csp, /(?:^|;)\s*form-action\s+'none'(?:;|$)/, path);
    }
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

// Scan only public source/configuration files; report names, never matched secret values.
const secretPatterns = [
  /\b(?:sk|rk)_(?:live|test)_[a-zA-Z0-9]{16,}\b/,
  /\bwhsec_[a-zA-Z0-9]{16,}\b/,
  /\bsb_secret_[a-zA-Z0-9_-]{16,}\b/,
  /\b(?:ghp_|github_pat_)[a-zA-Z0-9_]{20,}\b/,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
];
for (const path of root.filter(name => /\.(html|m?js|json|txt|xml|webmanifest)$/i.test(name))) {
  const source = read(path);
  for (const pattern of secretPatterns) assert.ok(!pattern.test(source), path + ': possible private credential');
  for (const token of source.matchAll(/\beyJ[\w-]+\.(eyJ[\w-]+)\.[\w-]+\b/g)) {
    let payload;
    try { payload = JSON.parse(Buffer.from(token[1], 'base64url').toString('utf8')); } catch { continue; }
    assert.ok(payload.role !== 'service_role', path + ': possible privileged Supabase credential');
  }
}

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
