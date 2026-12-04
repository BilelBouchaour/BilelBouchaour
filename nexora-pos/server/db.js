require('dotenv').config();
const sql = require('mssql');
const crypto = require('crypto');

const env = process.env;
const config = {
  server: env.DB_SERVER || 'localhost',
  database: env.DB_NAME || 'NexoraPOS',
  user: env.DB_USER,
  password: env.DB_PASSWORD,
  options: {
    encrypt: env.DB_ENCRYPT === 'true',
    trustServerCertificate: env.DB_TRUST_CERT !== 'false',
    instanceName: env.DB_INSTANCE || undefined,
  },
  pool: { max: 10, min: 0, idleTimeoutMillis: 30000 },
};
if (!env.DB_INSTANCE) config.port = Number(env.DB_PORT || 1433);

let poolPromise;
function getPool() {
  if (!poolPromise) {
    poolPromise = new sql.ConnectionPool(config).connect().catch((e) => {
      poolPromise = null;
      throw e;
    });
  }
  return poolPromise;
}

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(pw), salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}
function verifyPassword(pw, stored) {
  const [kind, salt, hash] = String(stored || '').split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const a = Buffer.from(hash, 'hex');
  const b = crypto.scryptSync(String(pw), salt, 64);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = { sql, getPool, config, hashPassword, verifyPassword };
