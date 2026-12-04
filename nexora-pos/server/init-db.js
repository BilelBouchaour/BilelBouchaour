// Crée la base (si besoin), les tables du schéma nx et le premier administrateur.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { sql, config, hashPassword } = require('./db');

(async () => {
  const dbName = config.database;
  if (!/^[A-Za-z0-9_]+$/.test(dbName)) throw new Error('DB_NAME doit contenir seulement lettres, chiffres et _');

  // 1) créer la base si elle n'existe pas
  const master = await new sql.ConnectionPool({ ...config, database: 'master' }).connect();
  await master.request().query(`IF DB_ID('${dbName}') IS NULL CREATE DATABASE [${dbName}]`);
  await master.close();

  // 2) tables
  const pool = await new sql.ConnectionPool(config).connect();
  const script = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  for (const batch of script.split(/^\s*GO\s*$/im)) {
    if (batch.trim()) await pool.request().batch(batch);
  }

  // 3) administrateur
  const login = process.env.ADMIN_USER || 'admin';
  const pw = process.env.ADMIN_PASSWORD;
  const exists = await pool.request().input('l', login).query('SELECT 1 FROM nx.Utilisateurs WHERE Login=@l');
  if (!exists.recordset.length) {
    if (!pw) throw new Error('Définissez ADMIN_PASSWORD dans .env');
    await pool.request()
      .input('l', login).input('p', hashPassword(pw))
      .query("INSERT INTO nx.Utilisateurs(Login,Nom,MotDePasse,Role) VALUES(@l,N'المدير',@p,'admin')");
    console.log(`Administrateur "${login}" créé.`);
  }
  await pool.close();
  console.log(`Base "${dbName}" prête.`);
})().catch((e) => {
  console.error('Erreur :', e.message);
  process.exit(1);
});
