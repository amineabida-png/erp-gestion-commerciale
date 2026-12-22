// Local development PostgreSQL 18.7 (same major/minor as production) (real binaries via embedded-postgres).
// Usage: npm run db:start   (keeps running; Ctrl+C to stop)
// Data lives in .pgdata/ (git-ignored). Never used for production.
import 'dotenv/config';
import { existsSync } from 'node:fs';
import EmbeddedPostgres from 'embedded-postgres';

const port = Number(process.env.PG_PORT ?? 5433);
const password = process.env.PG_SUPERUSER_PASSWORD;
if (!password) throw new Error('PG_SUPERUSER_PASSWORD manquant dans .env');

const databaseDir = './.pgdata';
const pg = new EmbeddedPostgres({
  databaseDir,
  user: 'postgres',
  password,
  port,
  persistent: true,
  // Same as production: UTF8 cluster, locale-independent collation (Windows defaults to WIN1252).
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
  onLog: () => {},
});

if (!existsSync(databaseDir)) {
  await pg.initialise();
}
await pg.start();
console.log(`PostgreSQL local démarré sur le port ${port}`);

const stop = async () => {
  await pg.stop();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
setInterval(() => {}, 1 << 30);
