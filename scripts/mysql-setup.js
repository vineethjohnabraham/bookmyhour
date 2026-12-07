// Checks the MySQL connection in .env and creates/updates the tables.
// The app also does this by itself every time it starts.
// Usage: npm run mysql:setup
import '../env.js';

if (!process.env.DB_HOST) {
  console.error('Set DB_HOST, DB_NAME, DB_USER and DB_PASSWORD in .env first.');
  process.exit(1);
}
const { all, closeDb } = await import('../db.js'); // connects and creates the tables
const tables = await all('SHOW TABLES');
console.log(`Connected to ${process.env.DB_NAME}. Tables:`, tables.map((r) => Object.values(r)[0]).join(', '));
await closeDb();
