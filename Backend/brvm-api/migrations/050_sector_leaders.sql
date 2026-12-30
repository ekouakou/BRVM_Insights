-- Migration 050 : classement des sociétés par secteur, recalculé après chaque
-- synchronisation des cours (toutes les 10 minutes pendant la séance).
--
-- sector_rankings : l'état actuel, une ligne par société, réécrite à chaque calcul.
-- sector_leader_changes : une ligne seulement quand la société en tête change,
-- pour savoir qui menait, et depuis quand.
--
-- Pas de "USE brvm_trading_app" ici : exécute ceci sur la base déjà
-- sélectionnée (voir scripts/migrate.php).

CREATE TABLE IF NOT EXISTS sector_rankings (
  company_id INT NOT NULL,
  sector_id INT NULL,
  session_date DATE NOT NULL,
  close_price DECIMAL(15,2) NOT NULL,
  volume BIGINT NOT NULL DEFAULT 0,
  perf_session DECIMAL(10,2) NULL COMMENT 'Performances en %, dividendes nets inclus',
  perf_week DECIMAL(10,2) NULL COMMENT '5 séances',
  perf_month DECIMAL(10,2) NULL COMMENT '21 séances',
  perf_quarter DECIMAL(10,2) NULL COMMENT '63 séances',
  perf_ytd DECIMAL(10,2) NULL COMMENT 'Depuis la dernière séance de l''année précédente (hors note)',
  score DECIMAL(5,1) NULL COMMENT 'Note 0-100 par rapport à toute la cote ; NULL si trop peu d''historique',
  sector_rank INT NULL,
  market_rank INT NULL,
  liquidity VARCHAR(20) NULL,
  computed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (company_id),
  CONSTRAINT fk_sector_rankings_company FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sector_leader_changes (
  id BIGINT NOT NULL AUTO_INCREMENT,
  sector_id INT NULL COMMENT 'NULL = toute la cote',
  company_id INT NOT NULL,
  previous_company_id INT NULL,
  score DECIMAL(5,1) NOT NULL,
  session_date DATE NOT NULL,
  changed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_sector_leader (sector_id, id),
  CONSTRAINT fk_leader_change_company FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
