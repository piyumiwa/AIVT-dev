require('dotenv').config();
const pool = require('../../config/database');

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : null;
};
const FROM = Number(arg('--from'));
const TO = Number(arg('--to'));
if (!FROM || !TO) { console.error('Usage: --from <vulnid> --to <vulnid>'); process.exit(1); }

const DRY_RUN = process.argv.includes('--dry-run');

async function main() {
const { rows } = await pool.query(`
    SELECT v.vulnid, v.external_id, v.report_description, p.phid
    FROM Vulnerability v
    JOIN Vul_phase p ON p.vulnid = v.vulnid
    WHERE v.approval_status = 'pending'
      AND v.vulnid BETWEEN $1 AND $2
    ORDER BY v.vulnid`, [FROM, TO]);

  console.log(`Found ${rows.length} pending entries`);

  for (const r of rows) {
    const c = await classifyVulnerability(r.report_description);
    if (!c) { console.log(`Skip ${r.external_id}: classification failed`); continue; }
    // console.log(r.external_id, JSON.stringify(c));
    if (DRY_RUN) continue;

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('UPDATE Vulnerability SET approval_status=$1 WHERE vulnid=$2', ['approved', r.vulnid]);
      await client.query('COMMIT');
      console.log(`Updated ${r.external_id} ✅`);
    } catch (e) {
      await client.query('ROLLBACK');
      console.error(`Failed ${r.external_id} ❌`, e.message);
    } finally {
      client.release();
    }
  }
  await pool.end();
}
main();