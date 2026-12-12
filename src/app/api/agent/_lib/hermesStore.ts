import 'server-only';
import { randomUUID } from 'node:crypto';
import { closeSync, mkdirSync, openSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { HermesProfile } from './hermes';

interface Scope {
  owner: string;
  project_id: string;
  session_id: string; // Local Workbench UUID, never the upstream session.
  agent_name: HermesProfile;
}
export type Turn = {
  submission: string; input: string; idem: string; created: number;
  run: string | null; state: 'pending' | 'completed' | 'failed' | 'cancelled' | 'interrupted';
  output: string | null;
};
type Change =
  | { type: 'reserve'; input: string; previous: string | null }
  | { type: 'admit'; run: string }
  | { type: 'finish'; run: string; state: Exclude<Turn['state'], 'pending'>; output: string | null }
  | { type: 'read' };

export class OwnershipError extends Error {
  constructor(readonly status: 404 | 409) { super('Conversation unavailable'); }
}

function open() {
  const dir = process.env.WORKBENCH_DATA_DIR || join(homedir(), '.local/share/stark-webfactory');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, 'workbench.sqlite');
  closeSync(openSync(file, 'a', 0o600));
  const db = new DatabaseSync(file);
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    if (db.prepare('PRAGMA user_version').get()?.user_version === 0) migrate(db);
    db.exec('PRAGMA foreign_keys = ON');
    return db;
  } catch (error) { db.close(); throw error; }
}

// v1 allowed one thread per project. Preserve every thread and turn while
// separating project ownership from the unique (project, profile) binding.
// Changing a referenced table requires disabling FKs before BEGIN, followed
// by foreign_key_check inside the same transaction.
function migrate(db: DatabaseSync) {
  db.exec('PRAGMA foreign_keys = OFF; BEGIN IMMEDIATE');
  if (db.prepare('PRAGMA user_version').get()?.user_version !== 0) {
    db.exec('COMMIT');
    return;
  }
  db.exec(`
    CREATE TABLE projects (
      project TEXT PRIMARY KEY, owner TEXT NOT NULL, UNIQUE(project,owner)
    ) STRICT;
    CREATE TABLE new_conversations (
      thread TEXT PRIMARY KEY, owner TEXT NOT NULL, project TEXT NOT NULL,
      profile TEXT NOT NULL, session TEXT NOT NULL UNIQUE, UNIQUE(project,profile),
      FOREIGN KEY(project,owner) REFERENCES projects(project,owner)
    ) STRICT;
  `);
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='conversations'").get()) {
    db.exec(`
      INSERT INTO projects SELECT DISTINCT project,owner FROM conversations;
      INSERT INTO new_conversations SELECT thread,owner,project,profile,session FROM conversations;
      DROP TABLE conversations;
    `);
  }
  db.exec(`
    ALTER TABLE new_conversations RENAME TO conversations;
    CREATE TABLE IF NOT EXISTS turns (
      submission TEXT PRIMARY KEY, thread TEXT NOT NULL REFERENCES conversations(thread),
      input TEXT NOT NULL, idem TEXT NOT NULL UNIQUE, created INTEGER NOT NULL,
      run TEXT UNIQUE, state TEXT NOT NULL, output TEXT
    ) STRICT;
    CREATE INDEX IF NOT EXISTS by_thread ON turns(thread);
    CREATE UNIQUE INDEX IF NOT EXISTS one_pending ON turns(thread) WHERE state='pending';
  `);
  if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error('Inconsistent Workbench data');
  db.exec('PRAGMA user_version = 2; COMMIT');
}

// Short synchronous transactions only. Recheck ownership and the latest turn
// after every network hop so delayed replies cannot advance a different turn.
export function transact(scope: Scope, submission: string, change: Change = { type: 'read' }) {
  const db = open();
  try {
    db.exec('BEGIN IMMEDIATE');
    const { owner, project_id: project, session_id: thread, agent_name: profile } = scope;
    const binding = [thread, owner, project, profile];
    if (change.type === 'reserve') {
      db.prepare('INSERT OR IGNORE INTO projects VALUES (?,?)').run(project, owner);
      if (!db.prepare('SELECT 1 FROM projects WHERE project=? AND owner=?').get(project, owner))
        throw new OwnershipError(404);
      db.prepare('INSERT OR IGNORE INTO conversations VALUES (?,?,?,?,?)').run(...binding, randomUUID());
    }
    const row = db.prepare('SELECT session FROM conversations WHERE thread=? AND owner=? AND project=? AND profile=?')
      .get(...binding);
    if (!row) throw new OwnershipError(404);
    const list = db.prepare('SELECT * FROM turns WHERE thread=? ORDER BY rowid');
    const last = list.all(thread).at(-1) as Turn | undefined;
    const fresh = change.type === 'reserve' && last?.submission !== submission;
    if (fresh) {
      if ((last?.submission ?? null) !== change.previous || last?.state === 'pending' ||
          db.prepare('SELECT 1 FROM turns WHERE submission=?').get(submission)) throw new OwnershipError(409);
      db.prepare("INSERT INTO turns(submission,thread,input,idem,created,state) VALUES (?,?,?,?,?,'pending')")
        .run(submission, thread, change.input, randomUUID(), Date.now());
    } else {
      if (!last || last.submission !== submission) throw new OwnershipError(409);
      if (change.type === 'reserve' && last.input !== change.input) throw new OwnershipError(409);
      if (change.type === 'admit') {
        if (last.run && last.run !== change.run) throw new OwnershipError(409);
        db.prepare('UPDATE turns SET run=? WHERE submission=? AND run IS NULL').run(change.run, submission);
      }
      if (change.type === 'finish') {
        if (last.run !== change.run) throw new OwnershipError(409);
        db.prepare("UPDATE turns SET state=?,output=? WHERE submission=? AND state='pending'")
          .run(change.state, change.output, submission);
      }
    }
    const turns = list.all(thread) as Turn[];
    db.exec('COMMIT');
    return { session: String(row.session), turns, last: turns[turns.length - 1], fresh };
  } finally {
    // Closing an uncommitted transaction rolls it back, including a first claim.
    db.close();
  }
}
