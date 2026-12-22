// Prints the draws, players, their cards and the won counts of a tarot.db as one line for the SEED_DATA variable
// (server/api.mjs merges it in once, next to any draws already made there). Reads only; leaves out the admin password
// hash and the signing secret, so the new server makes its own.
//   node scripts/export_seed.mjs /data/tarot.db
import { DatabaseSync } from 'node:sqlite';
import { gzipSync } from 'node:zlib';

const db = new DatabaseSync(process.argv[2] ?? 'server/data/tarot.db', { readOnly: true });
const seed = {
  draws: db.prepare('SELECT * FROM draws ORDER BY id').all(),
  players: db.prepare('SELECT * FROM players').all(),
  cards: db.prepare('SELECT * FROM player_cards').all(),
  claims: db.prepare('SELECT * FROM claims').all(),
  won: Object.fromEntries(db.prepare('SELECT id, won FROM prizes').all().map((p) => [p.id, p.won])),
};
console.log(gzipSync(JSON.stringify(seed)).toString('base64'));
