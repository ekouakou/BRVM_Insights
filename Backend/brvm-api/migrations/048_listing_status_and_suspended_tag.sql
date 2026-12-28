-- Migration 048 : statut de cotation tenu à jour, et étiquette « Suspendue ».
--
-- Le Bulletin Officiel de la Cote marque « SP » les titres dont la cotation
-- est suspendue. scripts/import_bulletin_history.php tient désormais
-- companies.listing_status à jour à partir de cette mention, et l'étiquette
-- automatique « Suspendue » (class/CompanyTagRules.php) la rend visible.
--
-- Mise à niveau ponctuelle, état au 28/12/2026 : SICOR (SICC) et SONOCO
-- METAL PACKAGING SIEM (SEMC) sont suspendues depuis le 16/09/2026 (avis
-- BRVM) ; UNILEVER (UNLC) était restée marquée suspendue alors qu'elle cote.
-- BRIDGE BANK GROUP (BBGC) a été introduite le 24/09/2026 : sans cette date,
-- les séances d'avant son introduction passaient pour des données manquantes.
--
-- Pas de "USE brvm_trading_app" ici : exécute ceci sur la base déjà
-- sélectionnée (voir scripts/migrate.php).

INSERT IGNORE INTO company_tags (code, label, family, description, is_system, sort_order) VALUES
('suspendue', 'Cotation suspendue', 'bourse', 'La BRVM a suspendu la cotation : le titre ne s''échange plus, son cours affiché est figé.', 1, 205);

UPDATE companies SET listing_status = 'suspendue' WHERE symbol IN ('SICC', 'SEMC') AND listing_status = 'cotee';
UPDATE companies SET listing_status = 'cotee' WHERE symbol = 'UNLC' AND listing_status = 'suspendue';
UPDATE companies SET listing_date = '2026-09-24' WHERE symbol = 'BBGC' AND listing_date IS NULL;
