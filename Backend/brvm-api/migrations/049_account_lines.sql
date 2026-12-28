-- Migration 049 : historique des lignes comptables publiées dans les rapports.
--
-- Les rapports donnent chaque ligne (Produit Net Bancaire, Total Bilan,
-- Créances en souffrance…) pour la période N et pour la même période N-1.
-- On garde ici chaque ligne telle que la société la nomme, avec une valeur
-- par date de fin de période, pour la comparer d'une année sur l'autre
-- (septembre 2024, septembre 2025, septembre 2026…).
--
-- Volontairement libre : pas de plan de comptes imposé, contrairement aux
-- états financiers de la migration 023. Une banque, un industriel et un
-- distributeur ne publient pas les mêmes lignes.
--
-- Pas de "USE brvm_trading_app" ici : exécute ceci sur la base déjà
-- sélectionnée (voir scripts/migrate.php).

CREATE TABLE IF NOT EXISTS account_lines (
  id BIGINT NOT NULL AUTO_INCREMENT,
  company_id INT NOT NULL,
  label VARCHAR(200) NOT NULL COMMENT 'Libellé tel que publié par la société',
  label_key VARCHAR(190) NOT NULL COMMENT 'Libellé sans accents, casse ni ponctuation : deux rapports qui nomment la ligne pareil alimentent la même série',
  section ENUM('resultat','bilan','flux','ratios','autre') NOT NULL DEFAULT 'autre',
  value_kind ENUM('montant','pourcentage','nombre') NOT NULL DEFAULT 'montant' COMMENT 'montant : stocké en francs CFA ; pourcentage et nombre : stockés tels quels',
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_account_line (company_id, label_key),
  CONSTRAINT fk_account_line_company FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS account_line_values (
  id BIGINT NOT NULL AUTO_INCREMENT,
  line_id BIGINT NOT NULL,
  period_end_date DATE NOT NULL COMMENT 'Fin de la période : 2026-09-30 pour « à fin septembre 2026 »',
  value DECIMAL(26,4) NOT NULL,
  source ENUM('manuel','rapport') NOT NULL DEFAULT 'manuel' COMMENT 'rapport : lu dans un rapport puis validé à l''écran ; manuel : saisi ou corrigé à la main',
  source_report_id BIGINT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_account_value (line_id, period_end_date),
  KEY idx_account_value_report (source_report_id),
  CONSTRAINT fk_account_value_line FOREIGN KEY (line_id) REFERENCES account_lines (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
