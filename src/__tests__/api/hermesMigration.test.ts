import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { transact } from '@/app/api/agent/_lib/hermesStore';

test('migration retains the original pending run and binds all new roles to its project owner', () => {
  const dir = mkdtempSync(join(tmpdir(), 'workbench-migration-'));
  const previous = process.env.WORKBENCH_DATA_DIR;
  process.env.WORKBENCH_DATA_DIR = dir;
  try {
    const file = join(dir, 'workbench.sqlite');
    const db = new DatabaseSync(file);
    db.exec(`
      CREATE TABLE conversations (
        thread TEXT PRIMARY KEY, owner TEXT NOT NULL, project TEXT NOT NULL UNIQUE,
        profile TEXT NOT NULL, session TEXT NOT NULL UNIQUE
      ) STRICT;
      CREATE TABLE turns (
        submission TEXT PRIMARY KEY, thread TEXT NOT NULL REFERENCES conversations(thread),
        input TEXT NOT NULL, idem TEXT NOT NULL UNIQUE, created INTEGER NOT NULL,
        run TEXT UNIQUE, state TEXT NOT NULL, output TEXT
      ) STRICT;
      INSERT INTO conversations VALUES ('a','owner','project','web_architect_agent','original');
      INSERT INTO turns VALUES ('turn','a','prompt','test-only',1,'run_original','pending',NULL);
    `);
    db.close();
    const scope = { owner: 'owner', project_id: 'project', agent_name: 'web_architect_agent', session_id: 'a' } as const;
    const original = transact(scope, 'turn');
    expect(original.session).toBe('original');
    expect(original.last.run).toBe('run_original');
    const designer = { ...scope, agent_name: 'web_designer_agent', session_id: 'd' } as const;
    const reserve = { type: 'reserve', input: 'design', previous: null } as const;
    expect(() => transact({ ...designer, owner: 'someone else' }, 'new', reserve)).toThrow();
    expect(transact(designer, 'new', reserve).session).not.toBe(original.session);
    expect(transact(scope, 'turn').last).toEqual(original.last);
    const result = new DatabaseSync(file);
    expect(result.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(result.prepare('PRAGMA user_version').get()?.user_version).toBe(2);
    result.close();
  } finally {
    if (previous === undefined) delete process.env.WORKBENCH_DATA_DIR;
    else process.env.WORKBENCH_DATA_DIR = previous;
    rmSync(dir, { recursive: true, force: true });
  }
});
