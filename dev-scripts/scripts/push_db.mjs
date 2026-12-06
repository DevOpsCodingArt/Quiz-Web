import fs from "node:fs";
import path from "node:path";
import pg from "pg";

function loadEnvLocal() {
  const envPath = path.resolve(".env.local");
  if (!fs.existsSync(envPath)) return;
  for (const rawLine of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

loadEnvLocal();

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("Missing DATABASE_URL in .env.local");
  process.exit(1);
}

const client = new pg.Client({
  connectionString: databaseUrl,
  ssl: { rejectUnauthorized: false },
});

await client.connect();
console.log("Connected to Supabase PostgreSQL.");

const migDir = path.resolve("db/migrations");
const migFiles = fs
  .readdirSync(migDir)
  .filter((f) => f.endsWith(".sql"))
  .sort();

for (const file of migFiles) {
  const sql = fs.readFileSync(path.join(migDir, file), "utf8");
  process.stdout.write(`Running migration ${file}... `);
  await client.query(sql);
  console.log("OK");
}

const seedFile = path.resolve("db/seed/0001_initial_catalog_seed.sql");
if (fs.existsSync(seedFile)) {
  process.stdout.write("Running seed 0001_initial_catalog_seed.sql... ");
  await client.query(fs.readFileSync(seedFile, "utf8"));
  console.log("OK");
}

const { rows: summary } = await client.query(`
  select
    (select count(*)::int from information_schema.tables where table_schema = 'public') as public_tables,
    (select count(*)::int from information_schema.tables where table_schema = 'private') as private_tables,
    (select count(*)::int from public.agencies) as agencies,
    (select count(*)::int from public.exams) as exams,
    (select count(*)::int from public.subjects) as subjects
`);
console.log("Database verification:", summary[0]);

await client.end();
