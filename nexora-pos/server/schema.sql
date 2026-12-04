/* =========================================================
   Nexora POS - schéma SQL Server
   Toutes les tables sont dans le schéma [nx] : elles peuvent
   vivre dans la même base que votre ancien logiciel sans
   toucher à ses tables.
   ========================================================= */
IF NOT EXISTS (SELECT 1 FROM sys.schemas WHERE name = 'nx') EXEC('CREATE SCHEMA nx');
GO

IF OBJECT_ID('nx.Utilisateurs') IS NULL
CREATE TABLE nx.Utilisateurs (
  Id          INT IDENTITY(1,1) PRIMARY KEY,
  Login       NVARCHAR(50)  NOT NULL UNIQUE,
  Nom         NVARCHAR(100) NULL,
  MotDePasse  NVARCHAR(200) NOT NULL,          -- scrypt$sel$hash
  Role        NVARCHAR(20)  NOT NULL DEFAULT 'vendeur',
  Actif       BIT           NOT NULL DEFAULT 1
);
GO

IF OBJECT_ID('nx.Produits') IS NULL
CREATE TABLE nx.Produits (
  Id         INT IDENTITY(1,1) PRIMARY KEY,
  CodeBarre  NVARCHAR(50)   NULL,
  Libelle    NVARCHAR(200)  NOT NULL,
  Categorie  NVARCHAR(100)  NULL,
  PrixAchat  DECIMAL(18,2)  NOT NULL DEFAULT 0,
  PrixVente  DECIMAL(18,2)  NOT NULL DEFAULT 0,
  Stock      INT            NOT NULL DEFAULT 0,
  StockMin   INT            NOT NULL DEFAULT 0,
  Favori     BIT            NOT NULL DEFAULT 0,
  Actif      BIT            NOT NULL DEFAULT 1,
  CreeLe     DATETIME2      NOT NULL DEFAULT SYSDATETIME()
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Produits_CodeBarre')
CREATE UNIQUE INDEX UX_Produits_CodeBarre ON nx.Produits(CodeBarre) WHERE CodeBarre IS NOT NULL AND Actif = 1;
GO

IF OBJECT_ID('nx.Ventes') IS NULL
CREATE TABLE nx.Ventes (
  Id            INT IDENTITY(1,1) PRIMARY KEY,
  NoJour        INT           NOT NULL,
  DateVente     DATETIME2(0)  NOT NULL DEFAULT GETDATE(),
  TypeVente     NVARCHAR(10)  NOT NULL DEFAULT 'sale',   -- sale | return
  Utilisateur   NVARCHAR(50)  NOT NULL,
  RemisePct     DECIMAL(5,2)  NOT NULL DEFAULT 0,
  Total         DECIMAL(18,2) NOT NULL,
  Paye          DECIMAL(18,2) NOT NULL,
  Rendu         DECIMAL(18,2) NOT NULL DEFAULT 0,
  ModePaiement  NVARCHAR(20)  NOT NULL DEFAULT 'cash'    -- cash | card | credit
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Ventes_Date')
CREATE INDEX IX_Ventes_Date ON nx.Ventes(DateVente);
GO

IF OBJECT_ID('nx.LignesVente') IS NULL
CREATE TABLE nx.LignesVente (
  Id         INT IDENTITY(1,1) PRIMARY KEY,
  VenteId    INT NOT NULL REFERENCES nx.Ventes(Id),
  ProduitId  INT NULL REFERENCES nx.Produits(Id),
  Libelle    NVARCHAR(200) NOT NULL,
  Qte        INT           NOT NULL,
  PrixUnit   DECIMAL(18,2) NOT NULL,
  PrixAchat  DECIMAL(18,2) NOT NULL DEFAULT 0,
  RemisePct  DECIMAL(5,2)  NOT NULL DEFAULT 0,
  Montant    DECIMAL(18,2) NOT NULL
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_LignesVente_Vente')
CREATE INDEX IX_LignesVente_Vente ON nx.LignesVente(VenteId);
GO

IF OBJECT_ID('nx.MouvementsStock') IS NULL
CREATE TABLE nx.MouvementsStock (
  Id           INT IDENTITY(1,1) PRIMARY KEY,
  ProduitId    INT NOT NULL REFERENCES nx.Produits(Id),
  Delta        INT NOT NULL,
  Motif        NVARCHAR(200) NULL,
  Utilisateur  NVARCHAR(50)  NULL,
  DateMvt      DATETIME2(0)  NOT NULL DEFAULT GETDATE()
);
GO

IF OBJECT_ID('nx.Parametres') IS NULL
CREATE TABLE nx.Parametres (
  Cle     NVARCHAR(50) PRIMARY KEY,
  Valeur  NVARCHAR(MAX) NULL
);
GO
