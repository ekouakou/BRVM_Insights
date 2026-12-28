-- Migration 046 : analyses externes de l'écran Classements.
--
-- La table des analyses externes (migration 041) ne savait ranger que des
-- analyses d'une entreprise. L'export des classements porte sur toute la
-- cote : son analyse n'appartient à aucune société. scope dit de quel écran
-- vient la fiche : 'entreprise' (company_id obligatoire) ou 'classements'
-- (company_id vide). Les fiches existantes restent des fiches d'entreprise.
--
-- Pas de "USE brvm_trading_app" ici : exécute ceci sur la base déjà
-- sélectionnée (voir scripts/migrate.php).

ALTER TABLE company_external_analyses
    MODIFY company_id INT NULL,
    ADD COLUMN scope VARCHAR(30) NOT NULL DEFAULT 'entreprise' COMMENT 'entreprise ou classements' AFTER company_id,
    ADD KEY idx_external_analyses_scope (scope, analysis_date);
