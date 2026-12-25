/** Explicit local bootstrap/migration, never imported by SSR. */
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';

const base = new URL(process.argv[2] || 'http://localhost:4321');
if (!['http:', 'https:'].includes(base.protocol) || !['localhost','127.0.0.1','[::1]'].includes(base.hostname) || base.username || base.password) {
  throw new Error('This helper only writes to a local EmDash instance. Use Admin for remote sites.');
}
const input = JSON.parse(await readFile(new URL('../seed/site-logo.json', import.meta.url), 'utf8'));
if (input.file !== basename(input.file)) throw new Error('Invalid logo filename');
const bytes = await readFile(new URL(`../seed/${input.file}`, import.meta.url));
if (bytes.subarray(0,8).toString('hex') !== '89504e470d0a1a0a') throw new Error('Expected original PNG logo');
const headers = { 'X-EmDash-Request': '1', ...(process.env.EMDASH_API_TOKEN ? { Authorization: `Bearer ${process.env.EMDASH_API_TOKEN}` } : {}) };
async function api(path, options = {}) {
  const response = await fetch(new URL(path, base.origin), { ...options, headers: { ...headers, ...options.headers }, redirect:'error' });
  const body = await response.json().catch(() => null);
  if (!response.ok || body?.success !== true) throw new Error(`${path}: ${response.status} ${body?.error?.message ?? 'Authentication or API error. Use Admin or an authorized API token.'}`);
  return body.data;
}
// First verify the authenticated settings endpoint; do not upload on a wrong server.
await api('/_emdash/api/settings');
const form = new FormData();
form.set('file', new Blob([bytes], {type:input.mimeType}), input.filename);
form.set('width', String(input.width)); form.set('height', String(input.height));
form.set('deduplicate', 'true');
const uploaded = await api('/_emdash/api/media', {method:'POST', body:form});
const mediaId=uploaded?.item?.id;
if (typeof mediaId !== 'string' || !mediaId) throw new Error('Media upload did not return an ID');
await api('/_emdash/api/settings', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({logo:{mediaId,alt:input.alt}})});
const settings=await api('/_emdash/api/settings');
if(settings.logo?.mediaId!==mediaId || !settings.logo?.url) throw new Error('Site Settings did not resolve the selected logo');
const url=new URL(settings.logo.url,base.origin);
if(url.origin!==base.origin) throw new Error('Expected a local EmDash media URL');
const check=await fetch(url,{redirect:'error'});
if(!check.ok || !check.headers.get('content-type')?.startsWith('image/png')) throw new Error('Logo saved but public media response is not PNG');
const actual=Buffer.from(await check.arrayBuffer());
if(!actual.equals(bytes)) throw new Error('Public logo bytes differ from uploaded PNG');
console.log(`Logo saved and verified: ${mediaId} ${url.href}`);
