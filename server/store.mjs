import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const connectionString = process.env.DATABASE_URL || process.env.NETLIFY_DATABASE_URL;
const postgres = Boolean(connectionString);
let sqlite, pool, queue = Promise.resolve();

function session(query) {
  return {
    all: (sql, ...args) => query(sql, args),
    one: async (sql, ...args) => (await query(sql, args))[0],
    run: (sql, ...args) => query(sql, args),
  };
}
async function configure() {
  if (postgres) {
    const { default: pg } = await import('pg');
    pg.types.setTypeParser(20, Number);
    pool = new pg.Pool({connectionString, max: 6, connectionTimeoutMillis: 10000});
    pool.on('error', e => console.error('Database pool:', e.code || e.name));
    return;
  }
  if (process.env.NETLIFY === 'true' || process.env.SORA_REQUIRE_POSTGRES === '1')
    throw Error('A persistent PostgreSQL DATABASE_URL is required here.');
  const { DatabaseSync } = await import('node:sqlite');
  const dir = path.resolve(process.env.SORA_DATA_DIR || path.join(root, 'data'));
  fs.mkdirSync(dir, {recursive: true, mode: 0o700});
  sqlite = new DatabaseSync(path.join(dir, 'workspace.sqlite'));
  sqlite.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=10000;');
}
const configured = configure();
async function access(write, fn) {
  await configured;
  if (!postgres) {
    const task = queue.then(async () => {
      sqlite.exec(write ? 'BEGIN IMMEDIATE' : 'BEGIN');
      const sql = session((stmt, args) => sqlite.prepare(stmt).all(...args));
      try {
        const result = await fn(sql);
        sqlite.exec('COMMIT');
        return result;
      } catch (e) { sqlite.exec('ROLLBACK'); throw e; }
    });
    queue = task.catch(() => {});
    return task;
  }
  for (let attempt = 0; ; attempt++) {
    const client = await pool.connect();
    try {
      await client.query(write ? 'BEGIN ISOLATION LEVEL SERIALIZABLE' : 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const sql = session(async (stmt, args) => {
        let n = 0;
        return (await client.query(stmt.replace(/\?/g, () => '$' + (++n)), args)).rows;
      });
      const value = await fn(sql);
      await client.query('COMMIT');
      return value;
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      if (!['40001','40P01'].includes(e.code) || attempt >= 4) throw e;
    } finally { client.release(); }
  }
}
export const read = fn => access(false, fn);
export const write = fn => access(true, fn);
export const closeStore = async () => { await configured; if (pool) await pool.end(); else sqlite.close(); };
const identity = postgres ? 'BIGSERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
const schema = [
  'CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)',
  `CREATE TABLE IF NOT EXISTS people (id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, name TEXT NOT NULL, hash TEXT NOT NULL, admin INTEGER NOT NULL DEFAULT 0, enabled INTEGER NOT NULL DEFAULT 1, about TEXT NOT NULL DEFAULT '', avatar TEXT NOT NULL DEFAULT '', avatar_version BIGINT NOT NULL DEFAULT 0, visible INTEGER NOT NULL DEFAULT 1, created BIGINT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, person TEXT NOT NULL REFERENCES people(id), expires BIGINT NOT NULL, last_seen BIGINT NOT NULL, agent TEXT NOT NULL)`,
  'CREATE INDEX IF NOT EXISTS sessions_person ON sessions(person)',
  'CREATE TABLE IF NOT EXISTS presence (connection TEXT PRIMARY KEY, session_token TEXT NOT NULL REFERENCES sessions(token) ON DELETE CASCADE, person TEXT NOT NULL REFERENCES people(id), last_seen BIGINT NOT NULL)',
  'CREATE INDEX IF NOT EXISTS presence_person ON presence(person,last_seen)',
  'CREATE TABLE IF NOT EXISTS security_alerts (id TEXT PRIMARY KEY, person TEXT NOT NULL REFERENCES people(id), session_token TEXT NOT NULL REFERENCES sessions(token) ON DELETE CASCADE, agent TEXT NOT NULL, created BIGINT NOT NULL, seen INTEGER NOT NULL DEFAULT 0)',
  'CREATE INDEX IF NOT EXISTS alerts_session ON security_alerts(session_token,created)',
  'CREATE TABLE IF NOT EXISTS throttles (bucket TEXT PRIMARY KEY, hits INTEGER NOT NULL, until_at BIGINT NOT NULL)',
  `CREATE TABLE IF NOT EXISTS rooms (id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, owner TEXT NOT NULL REFERENCES people(id), pair_key TEXT UNIQUE, created BIGINT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS members (room TEXT NOT NULL REFERENCES rooms(id), person TEXT NOT NULL REFERENCES people(id), favorite INTEGER NOT NULL DEFAULT 0, archived INTEGER NOT NULL DEFAULT 0, pinned INTEGER NOT NULL DEFAULT 0, muted INTEGER NOT NULL DEFAULT 0, last_read BIGINT NOT NULL DEFAULT 0, PRIMARY KEY(room,person))`,
  'CREATE INDEX IF NOT EXISTS members_person ON members(person,room)',
  'CREATE TABLE IF NOT EXISTS room_unlocks (person TEXT NOT NULL REFERENCES people(id), room TEXT NOT NULL REFERENCES rooms(id), session_token TEXT NOT NULL REFERENCES sessions(token) ON DELETE CASCADE, expires BIGINT NOT NULL, PRIMARY KEY(person,room,session_token))',
  'CREATE TABLE IF NOT EXISTS blocks (person TEXT NOT NULL REFERENCES people(id), target TEXT NOT NULL REFERENCES people(id), PRIMARY KEY(person,target))',
  'CREATE TABLE IF NOT EXISTS call_reads (person TEXT PRIMARY KEY REFERENCES people(id), through_time BIGINT NOT NULL DEFAULT 0)',
  `CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, encoded TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS messages (seq ${identity}, id TEXT UNIQUE NOT NULL, room TEXT NOT NULL REFERENCES rooms(id), sender TEXT NOT NULL REFERENCES people(id), client TEXT NOT NULL, body TEXT NOT NULL, file_id TEXT REFERENCES files(id), reply TEXT, forwarded INTEGER NOT NULL DEFAULT 0, edited INTEGER NOT NULL DEFAULT 0, deleted INTEGER NOT NULL DEFAULT 0, created BIGINT NOT NULL, UNIQUE(sender,client))`,
  'CREATE INDEX IF NOT EXISTS messages_room ON messages(room,seq)',
  'CREATE INDEX IF NOT EXISTS messages_file ON messages(file_id)',
  'CREATE TABLE IF NOT EXISTS hidden_messages (msg TEXT NOT NULL REFERENCES messages(id), person TEXT NOT NULL REFERENCES people(id), PRIMARY KEY(msg,person))',
  'CREATE TABLE IF NOT EXISTS deliveries (room TEXT NOT NULL REFERENCES rooms(id), person TEXT NOT NULL REFERENCES people(id), through_seq BIGINT NOT NULL, PRIMARY KEY(room,person))',
  'CREATE TABLE IF NOT EXISTS reactions (msg TEXT NOT NULL REFERENCES messages(id), person TEXT NOT NULL REFERENCES people(id), emoji TEXT NOT NULL, PRIMARY KEY(msg,person))',
  'CREATE TABLE IF NOT EXISTS stars (msg TEXT NOT NULL REFERENCES messages(id), person TEXT NOT NULL REFERENCES people(id), PRIMARY KEY(msg,person))',
  'CREATE TABLE IF NOT EXISTS communities (id TEXT PRIMARY KEY, title TEXT NOT NULL, about TEXT NOT NULL, owner TEXT NOT NULL REFERENCES people(id), created BIGINT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS community_rooms (community TEXT NOT NULL REFERENCES communities(id), room TEXT UNIQUE NOT NULL REFERENCES rooms(id), PRIMARY KEY(community,room))',
  'CREATE TABLE IF NOT EXISTS stories (id TEXT PRIMARY KEY, author TEXT NOT NULL REFERENCES people(id), body TEXT NOT NULL, color TEXT NOT NULL, picture TEXT NOT NULL, created BIGINT NOT NULL, expires BIGINT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS story_views (story TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE, person TEXT NOT NULL REFERENCES people(id), PRIMARY KEY(story,person))',
  'CREATE TABLE IF NOT EXISTS story_reactions (story TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE, person TEXT NOT NULL REFERENCES people(id), emoji TEXT NOT NULL, created BIGINT NOT NULL, PRIMARY KEY(story,person))',
  'CREATE TABLE IF NOT EXISTS lists (id TEXT PRIMARY KEY, person TEXT NOT NULL REFERENCES people(id), title TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS list_rooms (list_id TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE, room TEXT NOT NULL REFERENCES rooms(id), PRIMARY KEY(list_id,room))',
  'CREATE TABLE IF NOT EXISTS calls (id TEXT PRIMARY KEY, room TEXT NOT NULL REFERENCES rooms(id), creator TEXT NOT NULL REFERENCES people(id), video INTEGER NOT NULL, invited TEXT NOT NULL, joined TEXT NOT NULL, declined TEXT NOT NULL, ended INTEGER NOT NULL DEFAULT 0, had_peer INTEGER NOT NULL DEFAULT 0, started BIGINT NOT NULL, touched BIGINT NOT NULL)',
  `CREATE TABLE IF NOT EXISTS events (seq ${identity}, target TEXT NOT NULL, payload TEXT NOT NULL, created BIGINT NOT NULL)`,
  'CREATE INDEX IF NOT EXISTS events_time ON events(created)',
  'CREATE TABLE IF NOT EXISTS subscriptions (endpoint TEXT PRIMARY KEY, person TEXT NOT NULL REFERENCES people(id), session_token TEXT NOT NULL REFERENCES sessions(token) ON DELETE CASCADE)',
  'CREATE TABLE IF NOT EXISTS push_keys (endpoint TEXT PRIMARY KEY REFERENCES subscriptions(endpoint) ON DELETE CASCADE,p256dh TEXT NOT NULL,auth TEXT NOT NULL)',
];
export async function initialize() {
  await write(async db => {
    if (postgres) await db.run('SELECT pg_advisory_xact_lock(18741329)');
    for (const sql of schema) await db.run(sql);
    // Existing installations keep their data; add the system-message column once.
    if (postgres) await db.run('ALTER TABLE messages ADD COLUMN IF NOT EXISTS system INTEGER NOT NULL DEFAULT 0');
    else if (!(await db.all('PRAGMA table_info(messages)')).some(c=>c.name==='system'))
      await db.run('ALTER TABLE messages ADD COLUMN system INTEGER NOT NULL DEFAULT 0');
    if (postgres) await db.run('ALTER TABLE people ADD COLUMN IF NOT EXISTS last_seen BIGINT NOT NULL DEFAULT 0');
    else if (!(await db.all('PRAGMA table_info(people)')).some(c=>c.name==='last_seen'))
      await db.run('ALTER TABLE people ADD COLUMN last_seen BIGINT NOT NULL DEFAULT 0');
    if (postgres) await db.run('ALTER TABLE stories ADD COLUMN IF NOT EXISTS video_id TEXT REFERENCES files(id)');
    else if (!(await db.all('PRAGMA table_info(stories)')).some(c=>c.name==='video_id'))
      await db.run('ALTER TABLE stories ADD COLUMN video_id TEXT REFERENCES files(id)');
    for(const column of ['locked','hidden']){
      if(postgres) await db.run(`ALTER TABLE members ADD COLUMN IF NOT EXISTS ${column} INTEGER NOT NULL DEFAULT 0`);
      else if(!(await db.all('PRAGMA table_info(members)')).some(c=>c.name===column))
        await db.run(`ALTER TABLE members ADD COLUMN ${column} INTEGER NOT NULL DEFAULT 0`);
    }
    // Backfill existing accounts before older session records expire.
    await db.run('UPDATE people SET last_seen=COALESCE((SELECT MAX(last_seen) FROM sessions s WHERE s.person=people.id),0) WHERE last_seen=0');
    await db.run("INSERT INTO meta(k,v) VALUES('schema','1') ON CONFLICT(k) DO NOTHING");
  });
}
export async function notify(db, targets, event = {type:'sync'}) {
  // PostgreSQL identities are reserved before commit. Serialize event appends so every reader sees them in cursor order.
  if (postgres) await db.run('SELECT pg_advisory_xact_lock(18741330)');
  for (const target of new Set(targets)) {
    await db.run('INSERT INTO events(target,payload,created) VALUES(?,?,?)', target, JSON.stringify(event), Date.now());
  }
}
export async function everyone(db) {
  return (await db.all('SELECT id FROM people WHERE enabled=1')).map(p => p.id);
}
export async function audience(db, room) {
  return (await db.all('SELECT person FROM members WHERE room=?', room)).map(x => x.person);
}
