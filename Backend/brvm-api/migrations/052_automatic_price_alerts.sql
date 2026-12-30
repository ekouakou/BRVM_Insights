-- Migration 052 : alertes de prix automatiques, calculées pour toutes les
-- sociétés après chaque synchronisation des cours (class/PriceAlertService.php).
--
-- price_alert_rules : réglage de chaque règle (activée ou non, seuil). Les
-- lignes sont créées par le service à partir de class/PriceAlertRules.php.
-- price_alert_events : une ligne par société, règle et séance.
--
-- Pas de "USE brvm_trading_app" ici : exécute ceci sur la base déjà
-- sélectionnée (voir scripts/migrate.php).

CREATE TABLE IF NOT EXISTS price_alert_rules (
  rule_key VARCHAR(40) NOT NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  threshold DECIMAL(8,2) NULL COMMENT 'NULL = règle sans seuil',
  checked_at DATETIME NULL COMMENT 'Dernier calcul',
  PRIMARY KEY (rule_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS price_alert_events (
  id BIGINT NOT NULL AUTO_INCREMENT,
  company_id INT NOT NULL,
  rule_key VARCHAR(40) NOT NULL,
  session_date DATE NOT NULL,
  direction VARCHAR(10) NOT NULL COMMENT 'hausse, baisse ou neutre',
  message VARCHAR(255) NOT NULL,
  close_price DECIMAL(15,2) NOT NULL,
  still_valid TINYINT(1) NOT NULL DEFAULT 1 COMMENT '0 = notifiée, puis démentie par un cours plus récent',
  detected_at DATETIME NOT NULL,
  notified_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_price_alert_event (company_id, rule_key, session_date),
  KEY idx_price_alert_session (session_date),
  CONSTRAINT fk_price_alert_event_company FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE price_alerts ADD COLUMN notified_at DATETIME NULL AFTER triggered_at;
