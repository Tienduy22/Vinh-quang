import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { handleRescue } from '../../src/lib/rescue/http.mjs';
import { scheduledRescue } from '../../src/lib/rescue/maintenance.mjs';

const migrationDir = new URL('../../migrations/', import.meta.url);
const files = readdirSync(migrationDir).filter(f => f.endsWith('.sql')).sort();
const apply = (db, entries) => entries.forEach(f => db.exec(readFileSync(new URL(f, migrationDir), 'utf8')));

test('shared DB upgrade preserves existing website records and creates exactly 23 rescue tables', () => {
  const db = new DatabaseSync(':memory:');
  try {
    apply(db, files.filter(f => !f.includes('-vq-rescue-')));
    db.exec('CREATE TABLE cms_fixture(id TEXT PRIMARY KEY, content TEXT); INSERT INTO cms_fixture VALUES(\'page1\',\'existing content\');');
    db.prepare('INSERT INTO vq_service_requests(id,kind,customer_name,phone,payload) VALUES(?,?,?,?,?)').run('booking1','booking','Customer','0900000000','{}');
    const before = db.prepare('SELECT * FROM vq_service_requests').all();
    const oldSchema = db.prepare("SELECT name,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY name").all();
    const rescue = files.filter(f => f.includes('-vq-rescue-'));
    assert.equal(rescue.length, 8);
    apply(db, rescue);
    assert.deepEqual(db.prepare('SELECT * FROM vq_service_requests').all(), before);
    assert.equal(db.prepare('SELECT content FROM cms_fixture').get().content,'existing content');
    for (const obj of oldSchema) assert.equal(db.prepare('SELECT sql FROM sqlite_schema WHERE name=?').get(obj.name).sql,obj.sql);
    assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE type='table' AND name LIKE 'rescue_%'").get().n,23);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally { db.close(); }
});

test('legacy rescue binding blocks API and maintenance before any shared DB access', async () => {
  const db = { prepare(){ throw new Error('unexpected query'); } };
  const env = { DB:db, RESCUE_DB:db, RESCUE_ENABLED:'true', RESCUE_SECRET:'test-secret-only-0123456789-0123456789' };
  const url = new URL('https://example.test/api/rescue/config');
  const res = await handleRescue({request:new Request(url),url,params:{path:'config'},locals:{}},env);
  assert.equal(res.status,503);
  await scheduledRescue(env);
});
