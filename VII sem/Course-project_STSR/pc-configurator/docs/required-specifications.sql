-- Run in the existing PC Configurator database when DB_SYNCHRONIZE=false.
SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF OBJECT_ID(N'dbo.category_required_specifications', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.category_required_specifications (
        id uniqueidentifier NOT NULL DEFAULT NEWSEQUENTIALID() PRIMARY KEY,
        category_id uniqueidentifier NOT NULL REFERENCES dbo.component_categories(id) ON DELETE CASCADE,
        [key] nvarchar(160) NOT NULL,
        label nvarchar(160) NOT NULL,
        kind nvarchar(24) NOT NULL,
        [condition] nvarchar(24) NULL,
        CONSTRAINT UQ_category_required_specifications_key UNIQUE (category_id, [key])
    );
END;

IF COL_LENGTH(N'dbo.component_specifications', N'requirement_id') IS NULL
    ALTER TABLE dbo.component_specifications ADD requirement_id uniqueidentifier NULL
        REFERENCES dbo.category_required_specifications(id);

COMMIT;
