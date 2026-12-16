
require('dotenv').config();

const { Pool } = require('pg');
const crypto = require('crypto');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes('localhost')
    ? false
    : { rejectUnauthorized: false },
  connectionTimeoutMillis: 10000,
  query_timeout: 15000,
  statement_timeout: 15000
});

const fresh = () => ({
  leads: [],
  messages: [],
  events: [],
  reports: [],
  callbacks: [],
  playbook: [],
  evalRuns: [],
  settings: {
    failureMode: false,
    clockOffset: 0
  }
});

const db = fresh();

const tables = {
  leads: 'leads',
  messages: 'messages',
  events: 'events',
  reports: 'reports',
  callbacks: 'callbacks',
  playbook: 'playbook',
  evalRuns: 'eval_runs'
};

const childTables = ['messages', 'events', 'callbacks'];
const simpleTables = ['reports', 'playbook', 'evalRuns'];

let initialized = false;
let writeQueue = Promise.resolve();
let persistedSnapshot = null;

const id = () => crypto.randomUUID();

const clone = (value) => JSON.parse(JSON.stringify(value));

function snapshotDb() {
  return clone(db);
}

function timestamp(item) {
  const value = item.createdAt ?? item.ts ?? item.at ?? item.ranAt;

  if (value === undefined || value === null) {
    return new Date();
  }

  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? new Date() : date;
}

function enqueueWrite(operation) {
  const task = writeQueue.then(operation);
  writeQueue = task.catch(() => {});
  return task;
}

async function init() {
  if (initialized) return;

  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is missing from environment variables');
  }

  await pool.query('SELECT NOW()');

  for (const [key, table] of Object.entries(tables)) {
    const result = await pool.query(
      `SELECT data FROM ${table} ORDER BY created_at ASC`
    );

    db[key] = result.rows.map((row) => row.data);
  }

  const settingsResult = await pool.query(
    'SELECT data FROM app_settings WHERE id = 1'
  );

  if (settingsResult.rows.length) {
    db.settings = {
      ...db.settings,
      ...settingsResult.rows[0].data
    };
  }

  persistedSnapshot = snapshotDb();
  initialized = true;

  console.log('PostgreSQL connected and data loaded');
}


async function syncCollection(client, key, snapshot, previous, phase = 'all') {
  const table = tables[key];
  const oldItems = previous?.[key] || [];
  const newItems = snapshot[key] || [];

  const newIds = new Set(newItems.map((item) => item.id));
  const oldMap = new Map(oldItems.map((item) => [item.id, item]));

  // Delete records first when requested.
  if (phase === 'all' || phase === 'delete') {
    const removedIds = oldItems
      .filter((item) => !newIds.has(item.id))
      .map((item) => item.id);

    if (removedIds.length) {
      await client.query(
        `DELETE FROM ${table} WHERE id = ANY($1::text[])`,
        [removedIds]
      );
    }
  }

  // Insert or update records when requested.
  if (phase === 'all' || phase === 'upsert') {
    for (const item of newItems) {
      const oldItem = oldMap.get(item.id);

      if (oldItem && JSON.stringify(oldItem) === JSON.stringify(item)) {
        continue;
      }

      const createdAt = timestamp(item);

      if (key === 'leads') {
        await client.query(
          `INSERT INTO ${table} (id, data, created_at, updated_at)
           VALUES ($1, $2::jsonb, $3, NOW())
           ON CONFLICT (id)
           DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
          [item.id, JSON.stringify(item), createdAt]
        );
      } else if (childTables.includes(key)) {
        await client.query(
          `INSERT INTO ${table} (id, lead_id, data, created_at)
           VALUES ($1, $2, $3::jsonb, $4)
           ON CONFLICT (id)
           DO UPDATE SET lead_id = EXCLUDED.lead_id, data = EXCLUDED.data`,
          [
            item.id,
            item.leadId || null,
            JSON.stringify(item),
            createdAt
          ]
        );
      } else {
        await client.query(
          `INSERT INTO ${table} (id, data, created_at)
           VALUES ($1, $2::jsonb, $3)
           ON CONFLICT (id)
           DO UPDATE SET data = EXCLUDED.data`,
          [item.id, JSON.stringify(item), createdAt]
        );
      }
    }
  }
}

async function writeToDatabase(snapshot) {
  const client = await pool.connect();
  const previous = persistedSnapshot || fresh();

  try {
    await client.query('BEGIN');

    // 1. Delete child records before deleting their parent leads.
    for (const key of childTables) {
      await syncCollection(client, key, snapshot, previous, 'delete');
    }

    // 2. Delete removed leads.
    await syncCollection(client, 'leads', snapshot, previous, 'delete');

    // 3. Insert/update leads before inserting their child records.
    await syncCollection(client, 'leads', snapshot, previous, 'upsert');

    // 4. Insert/update messages, events and callbacks.
    for (const key of childTables) {
      await syncCollection(client, key, snapshot, previous, 'upsert');
    }

    // 5. Synchronize independent tables.
    for (const key of simpleTables) {
      await syncCollection(client, key, snapshot, previous);
    }

    // 6. Persist settings only when changed.
    if (
      JSON.stringify(snapshot.settings) !==
      JSON.stringify(previous.settings)
    ) {
      await client.query(
        `INSERT INTO app_settings (id, data)
         VALUES (1, $1::jsonb)
         ON CONFLICT (id)
         DO UPDATE SET data = EXCLUDED.data`,
        [JSON.stringify(snapshot.settings)]
      );
    }

    await client.query('COMMIT');

    persistedSnapshot = clone(snapshot);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}


async function writeToDatabase(snapshot) {
  const client = await pool.connect();
  const previous = persistedSnapshot || fresh();

  try {
    await client.query('BEGIN');

    for (const key of [...childTables, ...simpleTables]) {
      await syncCollection(client, key, snapshot, previous);
    }

    await syncCollection(client, 'leads', snapshot, previous);

    if (
      JSON.stringify(snapshot.settings) !==
      JSON.stringify(previous.settings)
    ) {
      await client.query(
        `INSERT INTO app_settings (id, data)
         VALUES (1, $1::jsonb)
         ON CONFLICT (id)
         DO UPDATE SET data = EXCLUDED.data`,
        [JSON.stringify(snapshot.settings)]
      );
    }

    await client.query('COMMIT');

    persistedSnapshot = clone(snapshot);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

function save() {
  return enqueueWrite(() => {
    const snapshot = snapshotDb();
    return writeToDatabase(snapshot);
  });
}

function reset() {
  return enqueueWrite(async () => {
    const client = await pool.connect();
    const empty = fresh();

    try {
      await client.query('BEGIN');

      await client.query('DELETE FROM messages');
      await client.query('DELETE FROM callbacks');
      await client.query('DELETE FROM events');
      await client.query('DELETE FROM reports');
      await client.query('DELETE FROM playbook');
      await client.query('DELETE FROM eval_runs');
      await client.query('DELETE FROM leads');

      await client.query(
        `INSERT INTO app_settings (id, data)
         VALUES (1, $1::jsonb)
         ON CONFLICT (id)
         DO UPDATE SET data = EXCLUDED.data`,
        [JSON.stringify(empty.settings)]
      );

      await client.query('COMMIT');

      Object.assign(db, empty);
      persistedSnapshot = clone(empty);
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  });
}

async function getAll(table) {
  if (!Object.values(tables).includes(table)) {
    throw new Error('Invalid table name');
  }

  const result = await pool.query(
    `SELECT data FROM ${table} ORDER BY created_at ASC`
  );

  return result.rows.map((row) => row.data);
}

async function saveItem(table, item) {
  if (!Object.values(tables).includes(table)) {
    throw new Error('Invalid table name');
  }

  if (!item || !item.id) {
    throw new Error('Item with an id is required');
  }

  return enqueueWrite(async () => {
    const client = await pool.connect();

    try {
      if (table === 'leads') {
        await client.query(
          `INSERT INTO leads (id, data, created_at, updated_at)
           VALUES ($1, $2::jsonb, $3, NOW())
           ON CONFLICT (id)
           DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
          [item.id, JSON.stringify(item), timestamp(item)]
        );
      } else if (childTables.includes(table)) {
        await client.query(
          `INSERT INTO ${table} (id, lead_id, data, created_at)
           VALUES ($1, $2, $3::jsonb, $4)
           ON CONFLICT (id)
           DO UPDATE SET lead_id = EXCLUDED.lead_id, data = EXCLUDED.data`,
          [
            item.id,
            item.leadId || null,
            JSON.stringify(item),
            timestamp(item)
          ]
        );
      } else {
        await client.query(
          `INSERT INTO ${table} (id, data, created_at)
           VALUES ($1, $2::jsonb, $3)
           ON CONFLICT (id)
           DO UPDATE SET data = EXCLUDED.data`,
          [item.id, JSON.stringify(item), timestamp(item)]
        );
      }
    } finally {
      client.release();
    }
  });
}

async function deleteItem(table, itemId) {
  if (!Object.values(tables).includes(table)) {
    throw new Error('Invalid table name');
  }

  return enqueueWrite(async () => {
    await pool.query(
      `DELETE FROM ${table} WHERE id = $1`,
      [itemId]
    );
  });
}

async function getSettings() {
  const result = await pool.query(
    'SELECT data FROM app_settings WHERE id = 1'
  );

  return result.rows[0]?.data || fresh().settings;
}

async function updateSettings(settings) {
  return enqueueWrite(async () => {
    await pool.query(
      `INSERT INTO app_settings (id, data)
       VALUES (1, $1::jsonb)
       ON CONFLICT (id)
       DO UPDATE SET data = EXCLUDED.data`,
      [JSON.stringify(settings)]
    );

    db.settings = settings;
    if (persistedSnapshot) {
      persistedSnapshot.settings = clone(settings);
    }
  });
}

async function close() {
  await writeQueue;
  await pool.end();
}

module.exports = {
  db,
  pool,
  fresh,
  init,
  save,
  reset,
  id,
  getAll,
  saveItem,
  deleteItem,
  getSettings,
  updateSettings,
  close
};
