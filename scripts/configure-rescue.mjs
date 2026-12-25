// Local configuration only: never calls Cloudflare or deploys.
import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import ts from 'typescript';
const { values } = parseArgs({ options: { config: { type: 'string' }, bucket: { type: 'string' }, hotline: { type: 'string' }, enable: { type: 'boolean', default: false }, disable: { type: 'boolean', default: false }, 'bootstrap-admin-id': { type: 'string' }, 'legacy-db-migrated': { type: 'boolean', default: false } }, strict: true });
const file = values.config;
if (!file || !['wrangler.jsonc', 'wrangler.staging.jsonc'].includes(file)) throw new Error('Chỉ định --config wrangler.jsonc hoặc wrangler.staging.jsonc (file thực tế).');
if (values.enable && values.disable) throw new Error('Không dùng --enable cùng --disable.');
const readConfig = async name => {
  const parsed = ts.parseConfigFileTextToJson(name, await readFile(name, 'utf8'));
  if (parsed.error) throw new Error('Config JSONC không hợp lệ: ' + name);
  return parsed.config;
};
const c = await readConfig(file);
const save = () => writeFile(file, JSON.stringify(c, null, 2) + '\n');
if (values.disable) {
  c.vars = { ...c.vars, RESCUE_ENABLED: 'false' };
  await save();
  console.log('Smart Rescue disabled locally. No deploy performed.');
  process.exit(0);
}
const db = c.d1_databases?.find(x => x.binding === 'DB');
const legacy = c.d1_databases?.find(x => x.binding === 'RESCUE_DB');
const bucket = values.bucket || c.r2_buckets?.find(x => x.binding === 'RESCUE_MEDIA')?.bucket_name;
if (!db || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(db.database_id || '') || !db.database_name || !['./migrations','migrations'].includes(db.migrations_dir)) throw new Error('Cần binding DB hiện có với UUID hợp lệ và migrations_dir ./migrations.');
if (legacy && legacy.database_id !== db.database_id && !values['legacy-db-migrated']) throw new Error('Phát hiện RESCUE_DB cũ. Tạm dừng, sao lưu và xác minh chuyển dữ liệu trước khi dùng --legacy-db-migrated. Xem docs/rescue/SETUP.md.');
if (!bucket || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) throw new Error('Cần --bucket R2 private của Smart Rescue.');
if (c.r2_buckets?.some(x => x.binding !== 'RESCUE_MEDIA' && x.bucket_name === bucket)) throw new Error('Không dùng chung bucket ảnh website/chatbot.');
if (file.includes('staging')) {
  const p = await readConfig('wrangler.jsonc');
  if (p.d1_databases?.some(x => x.database_id === db.database_id) || p.r2_buckets?.some(x => x.bucket_name === bucket) || db.remote !== false) throw new Error('Không dùng tài nguyên production hoặc DB remote:true cho staging.');
}
if (values.hotline && !/^[+0-9][0-9 .()-]{7,23}$/.test(values.hotline)) throw new Error('Hotline không hợp lệ.');
c.d1_databases = c.d1_databases.filter(x => x.binding !== 'RESCUE_DB');
c.r2_buckets = [...(c.r2_buckets || []).filter(x => x.binding !== 'RESCUE_MEDIA'), { binding: 'RESCUE_MEDIA', bucket_name: bucket, remote: !file.includes('staging') }];
c.vars = { ...c.vars, RESCUE_ENABLED: values.enable ? 'true' : 'false', ...(values.hotline ? { RESCUE_HOTLINE: values.hotline } : {}), ...(values['bootstrap-admin-id'] ? { RESCUE_BOOTSTRAP_ADMIN_ID: values['bootstrap-admin-id'] } : {}) };
c.triggers = { ...c.triggers, crons: [...new Set([...(c.triggers?.crons || []), '* * * * *'])] };
await save();
console.log('Updated local config only: existing DB + private RESCUE_MEDIA. Run DB migrations and configure secrets before enabling/deploying.');
