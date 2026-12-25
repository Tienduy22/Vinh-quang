import { readFile, writeFile } from 'node:fs/promises';
import ts from 'typescript';
const read = async file => {
  const text = await readFile(new URL(`../${file}`, import.meta.url), 'utf8');
  const result = ts.parseConfigFileTextToJson(file, text);
  if (result.error) throw new Error(`Invalid JSONC: ${file}`);
  return result.config;
};
const stage = await read('wrangler.staging.jsonc');
const prod = await read('wrangler.jsonc');
const binding = (config, name, key) => config[key]?.find(x => x.binding === name);
const stageDb = binding(stage, 'DB', 'd1_databases'), prodDb = binding(prod, 'DB', 'd1_databases');
const stageR2 = binding(stage, 'MEDIA', 'r2_buckets'), prodR2 = binding(prod, 'MEDIA', 'r2_buckets');
const stageKv = binding(stage, 'SESSION', 'kv_namespaces'), prodKv = binding(prod, 'SESSION', 'kv_namespaces');
const stageGemini = binding(stage, 'GEMINI_GATEWAY', 'services');
if (stageGemini?.service !== 'drbulja-gemini-gateway-staging' ||
    prod.services?.some(x => x.binding === 'GEMINI_GATEWAY' && /staging/i.test(x.service)))
  throw new Error('Staging Gemini Service Binding must target Dr Bulja staging; production must not target staging.');
if (stage.name !== 'vinhquang-motors-staging' || !stageDb || stageDb.database_name !== 'vinhquang-motors-staging' ||
    !/^[0-9a-f-]{36}$/i.test(stageDb.database_id || '') || stageDb.database_id === prodDb?.database_id || stageDb.remote !== false ||
    !stageR2?.bucket_name || stageR2.bucket_name === prodR2?.bucket_name || stageR2.remote !== false ||
    !/^[0-9a-f]{32}$/i.test(stageKv?.id || '') || stageKv.id === prodKv?.id ||
    !stage.vars?.EMDASH_SITE_URL || !/^https:\/\//.test(stage.vars.EMDASH_SITE_URL) || /REPLACE|vinhquang-motors\.tienduy\.workers\.dev/i.test(stage.vars.EMDASH_SITE_URL) ||
    stage.vars.EMDASH_SITE_URL === prod.vars?.EMDASH_SITE_URL ||
    /(^|\.)vinhquangmotors\.com\.vn$/i.test(new URL(stage.vars.EMDASH_SITE_URL).hostname) ||
    (stage.vars.VQ_CANONICAL_ORIGIN && stage.vars.VQ_CANONICAL_ORIGIN !== new URL(stage.vars.EMDASH_SITE_URL).origin)) {
  throw new Error('Staging guard: configure distinct staging DB, MEDIA, SESSION and HTTPS site URL; production is not allowed.');
}
if (process.argv.includes('--prepare-deploy')) {
  // Use Astro's actual compiled entry and asset paths, not the TS source worker.
  const built = await read('dist/server/wrangler.json');
  if (!built.main || !built.assets?.directory) throw new Error('Missing Astro build output');
  const config = {...built, name:stage.name, vars:stage.vars, d1_databases:stage.d1_databases,
    r2_buckets:stage.r2_buckets, kv_namespaces:stage.kv_namespaces, worker_loaders:stage.worker_loaders,
    triggers:stage.triggers, services:stage.services};
  // Paths in generated config are relative to dist/server. Migrations use the source config explicitly.
  delete config.configPath; delete config.userConfigPath; delete config.topLevelName; delete config.definedEnvironments;
  for (const db of config.d1_databases) delete db.migrations_dir;
  await writeFile(new URL('../dist/server/wrangler.staging.json', import.meta.url), JSON.stringify(config, null, 2));
}
console.log('Staging config guard PASS');
