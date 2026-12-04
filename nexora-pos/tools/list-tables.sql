/* شغّل هذا الاستعلام على قاعدة بيانات البرنامج القديم (في SQL Server Management Studio)
   وأرسل النتيجة: نستعملها لكتابة سكريبت نقل المنتجات والمخزون إلى Nexora POS. */
SELECT  c.TABLE_SCHEMA, c.TABLE_NAME, c.COLUMN_NAME, c.DATA_TYPE, c.CHARACTER_MAXIMUM_LENGTH
FROM    INFORMATION_SCHEMA.COLUMNS c
JOIN    INFORMATION_SCHEMA.TABLES  t ON t.TABLE_SCHEMA = c.TABLE_SCHEMA AND t.TABLE_NAME = c.TABLE_NAME
WHERE   t.TABLE_TYPE = 'BASE TABLE'
ORDER BY c.TABLE_SCHEMA, c.TABLE_NAME, c.ORDINAL_POSITION;
