// Nexora POS - serveur API (Express + SQL Server)
require('dotenv').config();
const express = require('express');
const crypto = require('crypto');
const path = require('path');
const { sql, getPool, verifyPassword } = require('./db');

const app = express();
app.use(express.json({ limit: '1mb' }));

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const wrap = (fn) => (req, res) => fn(req, res).catch((e) => {
  console.error(e);
  const dup = /UX_Produits_CodeBarre|duplicate/i.test(e.message);
  res.status(dup ? 409 : e.status || 500).json({ error: dup ? 'هذا الباركود مستعمل لمنتج آخر' : e.expose ? e.message : 'خطأ في الخادم' });
});
const bad = (msg) => Object.assign(new Error(msg), { status: 400, expose: true });

/* ---------- sessions ---------- */
const sessions = new Map(); // token -> { user, exp }
const TTL = 12 * 3600 * 1000;
function auth(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const s = sessions.get(token);
  if (!s || s.exp < Date.now()) { sessions.delete(token); return res.status(401).json({ error: 'غير مسجّل' }); }
  s.exp = Date.now() + TTL;
  req.user = s.user;
  req.token = token;
  next();
}
const adminOnly = (req, res, next) => (req.user.role === 'admin' ? next() : res.status(403).json({ error: 'صلاحية المدير مطلوبة' }));

/* ---------- public ---------- */
app.get('/api/health', wrap(async (req, res) => {
  let db = false;
  try { await (await getPool()).request().query('SELECT 1'); db = true; } catch (e) { /* db down */ }
  res.json({ ok: true, app: 'nexora', db });
}));

app.post('/api/login', wrap(async (req, res) => {
  const { username, password } = req.body || {};
  const pool = await getPool();
  const r = await pool.request().input('l', sql.NVarChar(50), String(username || ''))
    .query('SELECT Login, Nom, MotDePasse, Role FROM nx.Utilisateurs WHERE Login=@l AND Actif=1');
  const u = r.recordset[0];
  if (!u || !verifyPassword(password, u.MotDePasse)) return res.status(401).json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة' });
  const token = crypto.randomBytes(32).toString('hex');
  const user = { username: u.Login, name: u.Nom || u.Login, role: u.Role };
  sessions.set(token, { user, exp: Date.now() + TTL });
  res.json({ token, user });
}));

app.use('/api', auth);
app.post('/api/logout', (req, res) => { sessions.delete(req.token); res.json({ ok: true }); });

/* ---------- produits ---------- */
const PCOLS = `Id AS id, CodeBarre AS barcode, Libelle AS name, Categorie AS category,
  CAST(PrixAchat AS FLOAT) AS cost, CAST(PrixVente AS FLOAT) AS price, Stock AS stock, StockMin AS minStock, Favori AS fav`;
async function getProduct(pool, id) {
  const r = await pool.request().input('id', sql.Int, id).query(`SELECT ${PCOLS} FROM nx.Produits WHERE Id=@id`);
  return r.recordset[0];
}
function productInputs(rq, p) {
  if (!String(p.name || '').trim()) throw bad('اسم المنتج مطلوب');
  return rq.input('bc', sql.NVarChar(50), String(p.barcode || '').trim() || null)
    .input('nm', sql.NVarChar(200), String(p.name).trim())
    .input('cat', sql.NVarChar(100), String(p.category || '').trim() || null)
    .input('cost', sql.Decimal(18, 2), r2(p.cost))
    .input('price', sql.Decimal(18, 2), r2(p.price))
    .input('min', sql.Int, Math.round(Number(p.minStock) || 0))
    .input('fav', sql.Bit, !!p.fav);
}

app.get('/api/products', wrap(async (req, res) => {
  const r = await (await getPool()).request().query(`SELECT ${PCOLS} FROM nx.Produits WHERE Actif=1 ORDER BY Libelle`);
  res.json(r.recordset);
}));

app.post('/api/products', adminOnly, wrap(async (req, res) => {
  const pool = await getPool();
  const r = await productInputs(pool.request(), req.body || {})
    .input('st', sql.Int, Math.round(Number(req.body.stock) || 0))
    .query(`INSERT INTO nx.Produits(CodeBarre,Libelle,Categorie,PrixAchat,PrixVente,Stock,StockMin,Favori)
            OUTPUT INSERTED.Id VALUES(@bc,@nm,@cat,@cost,@price,@st,@min,@fav)`);
  res.json(await getProduct(pool, r.recordset[0].Id));
}));

app.put('/api/products/:id', adminOnly, wrap(async (req, res) => {
  const pool = await getPool();
  const id = Number(req.params.id);
  await productInputs(pool.request(), req.body || {}).input('id', sql.Int, id)
    .query(`UPDATE nx.Produits SET CodeBarre=@bc,Libelle=@nm,Categorie=@cat,PrixAchat=@cost,PrixVente=@price,StockMin=@min,Favori=@fav WHERE Id=@id`);
  res.json(await getProduct(pool, id));
}));

app.delete('/api/products/:id', adminOnly, wrap(async (req, res) => {
  await (await getPool()).request().input('id', sql.Int, Number(req.params.id)).query('UPDATE nx.Produits SET Actif=0 WHERE Id=@id');
  res.json({ ok: true });
}));

app.post('/api/products/:id/adjust', wrap(async (req, res) => {
  const pool = await getPool();
  const id = Number(req.params.id);
  const delta = Math.round(Number(req.body?.delta) || 0);
  if (!delta) throw bad('الكمية مطلوبة');
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    await new sql.Request(tx).input('id', sql.Int, id).input('d', sql.Int, delta).query('UPDATE nx.Produits SET Stock=Stock+@d WHERE Id=@id');
    await new sql.Request(tx).input('id', sql.Int, id).input('d', sql.Int, delta)
      .input('m', sql.NVarChar(200), String(req.body?.reason || '').slice(0, 200)).input('u', sql.NVarChar(50), req.user.username)
      .query('INSERT INTO nx.MouvementsStock(ProduitId,Delta,Motif,Utilisateur) VALUES(@id,@d,@m,@u)');
    await tx.commit();
  } catch (e) { await tx.rollback(); throw e; }
  res.json(await getProduct(pool, id));
}));

/* ---------- ventes ---------- */
async function loadSales(pool, where, bind) {
  const rq = bind(pool.request());
  const v = await rq.query(`SELECT Id AS id, NoJour AS no, CONVERT(varchar(19),DateVente,120) AS date, TypeVente AS type, Utilisateur AS [user],
      CAST(RemisePct AS FLOAT) AS discountPct, CAST(Total AS FLOAT) AS total, CAST(Paye AS FLOAT) AS paid, CAST(Rendu AS FLOAT) AS change, ModePaiement AS pay
    FROM nx.Ventes WHERE ${where} ORDER BY DateVente, Id`);
  const sales = v.recordset;
  if (!sales.length) return sales;
  const l = await bind(pool.request()).query(`SELECT l.VenteId AS saleId, l.ProduitId AS pid, l.Libelle AS name, l.Qte AS qty, CAST(l.PrixUnit AS FLOAT) AS price,
      CAST(l.PrixAchat AS FLOAT) AS cost, CAST(l.RemisePct AS FLOAT) AS disc
    FROM nx.LignesVente l JOIN nx.Ventes v ON v.Id=l.VenteId WHERE ${where.replace(/DateVente|Id(?=\s*=)/g, (m) => 'v.' + m)} ORDER BY l.Id`);
  const byId = new Map(sales.map((s) => [s.id, Object.assign(s, { lines: [] })]));
  for (const x of l.recordset) { const s = byId.get(x.saleId); delete x.saleId; s && s.lines.push(x); }
  return sales;
}

app.get('/api/sales', wrap(async (req, res) => {
  const { from, to } = req.query;
  if (!isDate(from) || !isDate(to)) throw bad('تاريخ غير صالح');
  const pool = await getPool();
  res.json(await loadSales(pool, 'DateVente >= @f AND DateVente < DATEADD(day,1,CAST(@t AS date))',
    (rq) => rq.input('f', sql.Date, from).input('t', sql.Date, to)));
}));

app.post('/api/sales', wrap(async (req, res) => {
  const b = req.body || {};
  const type = b.type === 'return' ? 'return' : 'sale';
  const pay = ['cash', 'card', 'credit'].includes(b.pay) ? b.pay : 'cash';
  const lines = Array.isArray(b.lines) ? b.lines : [];
  if (!lines.length) throw bad('التذكرة فارغة');
  const disc = Math.min(100, Math.max(0, Number(b.discountPct) || 0));
  const clean = lines.map((l) => {
    const qty = Math.round(Number(l.qty));
    if (!(qty > 0)) throw bad('كمية غير صالحة');
    const price = Math.max(0, r2(l.price));
    const ld = Math.min(100, Math.max(0, Number(l.disc) || 0));
    return { pid: l.pid == null ? null : Number(l.pid), name: String(l.name || 'Divers').slice(0, 200), qty, price, disc: ld, amount: r2(qty * price * (1 - ld / 100)) };
  });
  const sign = type === 'return' ? -1 : 1;
  const total = r2(clean.reduce((a, l) => a + l.amount, 0) * (1 - disc / 100)) * sign;
  const paid = type === 'return' || pay !== 'cash' ? total : r2(b.paid);
  if (type === 'sale' && pay === 'cash' && paid < total) throw bad('المبلغ المستلم أقل من المطلوب');

  const pool = await getPool();
  const tx = new sql.Transaction(pool);
  await tx.begin();
  let id;
  try {
    const no = (await new sql.Request(tx).query(
      `SELECT COUNT(*)+1 AS n FROM nx.Ventes WITH (UPDLOCK, HOLDLOCK) WHERE DateVente >= CAST(GETDATE() AS date)`)).recordset[0].n;
    id = (await new sql.Request(tx)
      .input('no', sql.Int, no).input('ty', sql.NVarChar(10), type).input('u', sql.NVarChar(50), req.user.username)
      .input('d', sql.Decimal(5, 2), disc).input('t', sql.Decimal(18, 2), total).input('p', sql.Decimal(18, 2), paid)
      .input('c', sql.Decimal(18, 2), type === 'sale' && pay === 'cash' ? r2(paid - total) : 0).input('m', sql.NVarChar(20), pay)
      .query(`INSERT INTO nx.Ventes(NoJour,TypeVente,Utilisateur,RemisePct,Total,Paye,Rendu,ModePaiement)
              OUTPUT INSERTED.Id VALUES(@no,@ty,@u,@d,@t,@p,@c,@m)`)).recordset[0].Id;
    for (const l of clean) {
      let cost = 0;
      if (l.pid != null) {
        const pr = await new sql.Request(tx).input('id', sql.Int, l.pid).input('q', sql.Int, l.qty * sign)
          .query('UPDATE nx.Produits SET Stock = Stock - @q OUTPUT CAST(INSERTED.PrixAchat AS FLOAT) AS cost WHERE Id=@id');
        if (!pr.recordset.length) l.pid = null; else cost = pr.recordset[0].cost;
      }
      await new sql.Request(tx).input('v', sql.Int, id).input('pid', sql.Int, l.pid).input('n', sql.NVarChar(200), l.name)
        .input('q', sql.Int, l.qty).input('pu', sql.Decimal(18, 2), l.price).input('pa', sql.Decimal(18, 2), cost)
        .input('r', sql.Decimal(5, 2), l.disc).input('mt', sql.Decimal(18, 2), l.amount)
        .query('INSERT INTO nx.LignesVente(VenteId,ProduitId,Libelle,Qte,PrixUnit,PrixAchat,RemisePct,Montant) VALUES(@v,@pid,@n,@q,@pu,@pa,@r,@mt)');
    }
    await tx.commit();
  } catch (e) { await tx.rollback(); throw e; }
  const [sale] = await loadSales(pool, 'Id = @id', (rq) => rq.input('id', sql.Int, id));
  res.json(sale);
}));

/* ---------- paramètres ---------- */
app.get('/api/settings', wrap(async (req, res) => {
  const r = await (await getPool()).request().query('SELECT Cle, Valeur FROM nx.Parametres');
  const out = {};
  for (const x of r.recordset) { try { out[x.Cle] = JSON.parse(x.Valeur); } catch (e) { out[x.Cle] = x.Valeur; } }
  res.json(out);
}));
app.put('/api/settings', adminOnly, wrap(async (req, res) => {
  const pool = await getPool();
  for (const [k, v] of Object.entries(req.body || {}).slice(0, 50)) {
    await pool.request().input('k', sql.NVarChar(50), k.slice(0, 50)).input('v', sql.NVarChar(sql.MAX), JSON.stringify(v))
      .query(`MERGE nx.Parametres AS t USING (SELECT @k AS Cle) s ON t.Cle=s.Cle
              WHEN MATCHED THEN UPDATE SET Valeur=@v WHEN NOT MATCHED THEN INSERT(Cle,Valeur) VALUES(@k,@v);`);
  }
  res.json({ ok: true });
}));

/* ---------- interface ---------- */
app.use(express.static(path.join(__dirname, '..', 'web')));

const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`Nexora POS : http://localhost:${port}`));
