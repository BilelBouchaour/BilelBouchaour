/* قالب لنقل المنتجات من جدول البرنامج القديم إلى Nexora POS.
   غيّر الأسماء بين <...> حسب نتيجة list-tables.sql ثم شغّله مرة واحدة. */
INSERT INTO nx.Produits (CodeBarre, Libelle, Categorie, PrixAchat, PrixVente, Stock, StockMin)
SELECT  <عمود_الباركود>,
        <عمود_الاسم>,
        <عمود_الفئة>,
        ISNULL(<عمود_سعر_الشراء>, 0),
        ISNULL(<عمود_سعر_البيع>, 0),
        ISNULL(<عمود_الكمية>, 0),
        0
FROM    <قاعدة_البرنامج_القديم>.dbo.<جدول_المنتجات> AS old
WHERE   NOT EXISTS (SELECT 1 FROM nx.Produits p WHERE p.CodeBarre = old.<عمود_الباركود> AND p.Actif = 1);
