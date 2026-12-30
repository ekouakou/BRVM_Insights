-- Migration 053 : sociétés adaptées à chaque profil d'investisseur, recalculées
-- après chaque synchronisation des cours (class/InvestorProfileService.php).
--
-- investor_profile_rankings : l'état actuel, une ligne par profil et par société, réécrite à chaque calcul.
-- investor_profile_changes : une ligne quand une société entre dans une proposition ou en sort.
--
-- Pas de "USE brvm_trading_app" ici : exécute ceci sur la base déjà
-- sélectionnée (voir scripts/migrate.php).

CREATE TABLE IF NOT EXISTS investor_profile_rankings (
  profile VARCHAR(20) NOT NULL,
  company_id INT NOT NULL,
  score DECIMAL(5,1) NULL COMMENT 'Note 0-100 pour ce profil ; NULL si la société est écartée',
  profile_rank INT NULL,
  selected TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = fait partie de la proposition',
  excluded_reason VARCHAR(255) NULL,
  details TEXT NOT NULL COMMENT 'JSON : parts (0-100 par critère), strengths, warnings',
  session_date DATE NOT NULL,
  computed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (profile, company_id),
  CONSTRAINT fk_profile_ranking_company FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS investor_profile_changes (
  id BIGINT NOT NULL AUTO_INCREMENT,
  profile VARCHAR(20) NOT NULL,
  company_id INT NOT NULL,
  entered TINYINT(1) NOT NULL COMMENT '1 = entrée dans la proposition, 0 = sortie',
  score DECIMAL(5,1) NULL,
  reason VARCHAR(255) NULL COMMENT 'Pour une sortie : pourquoi',
  session_date DATE NOT NULL,
  changed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT fk_profile_change_company FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
