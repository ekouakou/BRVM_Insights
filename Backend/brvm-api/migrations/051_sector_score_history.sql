-- Migration 051 : historique du classement par secteur, une ligne par société
-- et par séance (class/SectorLeaderHistory.php). Le passé est reconstitué à
-- partir des cours enregistrés au premier calcul, puis chaque synchronisation
-- des cours ajoute ou corrige les séances concernées.
--
-- Pas de "USE brvm_trading_app" ici : exécute ceci sur la base déjà
-- sélectionnée (voir scripts/migrate.php).

CREATE TABLE IF NOT EXISTS sector_score_history (
  session_date DATE NOT NULL,
  company_id INT NOT NULL,
  sector_id INT NULL,
  score DECIMAL(5,1) NULL COMMENT 'Note de Bourse 0-100 à la clôture ; NULL si trop peu d''historique',
  sector_rank INT NULL,
  computed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (session_date, company_id),
  KEY idx_score_history_computed (computed_at),
  CONSTRAINT fk_score_history_company FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
