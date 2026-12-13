// Run after npm run build. Uses only a disposable local PostgreSQL database.
const { Client } = require('pg');
const { randomBytes } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
process.chdir(path.join(__dirname, '..'));
require('dotenv').config({ quiet: true });
const url = new URL(process.env.DATABASE_URL);
if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.search)
  throw Error('Cần PostgreSQL cục bộ với URL không có tham số.');
const admin = new Client({ connectionString: url.href });
const db = 'qlth_functional_' + randomBytes(10).toString('hex');
url.pathname = '/' + db;
const sandbox = new Client({ connectionString: url.href });
async function run() {
  await admin.connect();
  await admin.query('CREATE DATABASE ' + db);
  try {
    await sandbox.connect();
    if ((await sandbox.query('SELECT current_database() db')).rows[0].db !== db)
      throw Error('Sai CSDL');
    for (const file of [
      'database/schema.sql',
      'database/roles.sql',
      ...fs
        .readdirSync('migrations')
        .filter((f) => f.endsWith('.sql'))
        .sort()
        .map((f) => 'migrations/' + f),
    ]) {
      // pg_dump adds psql-only guards around this schema.
      await sandbox.query(
        fs.readFileSync(file, 'utf8').replace(/^\\(?:un)?restrict \w+\r?$/gm, ''),
      );
      if (file === 'database/schema.sql') await sandbox.query('RESET ALL');
    }
    console.log('PASS schema, roles, migrations');
    for (const suite of ['integration', 'sprint1-completion', 'sprint2', 'sprint3-topics']) {
      if (process.argv.length > 2 && !process.argv.slice(2).includes(suite)) continue;
      console.log('Running', suite);
      const args = ['tests/' + suite + '.cjs'];
      if (suite === 'sprint3-topics' && process.env.PLAYWRIGHT_MODULE) args.push('--browser');
      const child = spawnSync(process.execPath, args, {
        env: {
          ...process.env,
          QLTH_DISPOSABLE: db,
          DATABASE_URL: url.href,
          SMTP_HOST: '',
          SMTP_FROM: '',
          JWT_SECRET: randomBytes(32).toString('hex'),
        },
        windowsHide: true,
        timeout: 180000,
        stdio: 'inherit',
      });
      if (child.error) throw child.error;
      if (child.status !== 0) process.exitCode = 1;
    }
  } finally {
    await sandbox.end();
    await admin.query('DROP DATABASE ' + db + ' WITH (FORCE)');
  }
}
run()
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => admin.end());
