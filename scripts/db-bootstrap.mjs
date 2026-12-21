// Creates the three PostgreSQL roles and the dev/test databases on a LOCAL server.
// Idempotent. Usage: npm run db:bootstrap (local PostgreSQL must be running).
// Roles:
//   erp_owner    — owns schema objects; used only to run migrations
//   erp_app      — application runtime; NOBYPASSRLS so Row-Level Security always applies
//   erp_platform — Super Admin runtime; BYPASSRLS, used only by src/platform/admin
import 'dotenv/config';
import pg from 'pg';

const env = (k) => {
  const v = process.env[k];
  if (!v) throw new Error(`${k} manquant dans .env`);
  return v;
};

const su = new pg.Client({
  host: 'localhost',
  port: Number(process.env.PG_PORT ?? 5433),
  user: 'postgres',
  password: env('PG_SUPERUSER_PASSWORD'),
  database: 'postgres',
});
await su.connect();

const roles = [
  ['erp_owner', env('ERP_OWNER_PASSWORD'), 'LOGIN NOSUPERUSER NOBYPASSRLS CREATEDB'],
  ['erp_app', env('ERP_APP_PASSWORD'), 'LOGIN NOSUPERUSER NOBYPASSRLS'],
  ['erp_platform', env('ERP_PLATFORM_PASSWORD'), 'LOGIN NOSUPERUSER BYPASSRLS'],
];
for (const [name, password, attrs] of roles) {
  const { rowCount } = await su.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [name]);
  const verb = rowCount ? 'ALTER' : 'CREATE';
  const lit = (await su.query('SELECT quote_literal($1) AS q', [password])).rows[0].q;
  await su.query(`${verb} ROLE ${name} WITH ${attrs} PASSWORD ${lit}`);
  console.log(`rôle ${name} : ${verb === 'CREATE' ? 'créé' : 'mis à jour'}`);
}

for (const db of ['erp_dev', 'erp_test']) {
  const { rowCount } = await su.query('SELECT 1 FROM pg_database WHERE datname = $1', [db]);
  if (!rowCount) {
    await su.query(`CREATE DATABASE ${db} OWNER erp_owner ENCODING 'UTF8' TEMPLATE template0`);
    console.log(`base ${db} : créée`);
  }
  await su.query(`REVOKE ALL ON DATABASE ${db} FROM PUBLIC`);
  await su.query(`GRANT CONNECT ON DATABASE ${db} TO erp_app, erp_platform`);
}
// Shadow database used by `prisma migrate dev`
await su.query('ALTER ROLE erp_owner CREATEDB');
await su.end();
console.log('Bootstrap terminé.');
