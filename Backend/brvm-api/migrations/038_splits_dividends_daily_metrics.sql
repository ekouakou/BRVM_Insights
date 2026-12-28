-- Fiabilisation des cours : divisions d'actions, dividendes nets payés,
-- PER/rendement quotidiens officiels et jours sans séance.
--
-- stock_quotes contient désormais des cours AJUSTÉS des divisions.
-- Le cours réellement coté à l'époque se retrouve par close_price * split_factor.

ALTER TABLE stock_quotes
    ADD COLUMN split_factor DECIMAL(12,6) NOT NULL DEFAULT 1 COMMENT 'cours brut = cours * split_factor',
    ADD COLUMN source VARCHAR(20) NOT NULL DEFAULT 'site' COMMENT 'site (scraping) ou bulletin (BOC officiel)';

CREATE TABLE IF NOT EXISTS stock_splits (
    id INT AUTO_INCREMENT PRIMARY KEY,
    company_id INT NOT NULL,
    effective_date DATE NOT NULL COMMENT 'première séance au nouveau nominal',
    ratio DECIMAL(12,6) NOT NULL COMMENT 'nouvelles actions pour une ancienne',
    source VARCHAR(255) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uniq_split (company_id, effective_date),
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS company_dividends (
    id INT AUTO_INCREMENT PRIMARY KEY,
    company_id INT NOT NULL,
    payment_date DATE NOT NULL,
    net_amount DECIMAL(15,4) NOT NULL COMMENT 'montant net par action, ajusté des divisions',
    source VARCHAR(20) NOT NULL DEFAULT 'bulletin',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uniq_dividend (company_id, payment_date),
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS stock_daily_metrics (
    company_id INT NOT NULL,
    trading_date DATE NOT NULL,
    reference_price DECIMAL(15,4) NULL COMMENT 'cours de référence, ajusté des divisions',
    per DECIMAL(12,4) NULL,
    yield_net_percent DECIMAL(10,4) NULL COMMENT 'dernier dividende net / cours de référence',
    PRIMARY KEY (company_id, trading_date),
    KEY idx_metrics_date (trading_date),
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS market_holidays (
    holiday_date DATE PRIMARY KEY,
    reason VARCHAR(255) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 730 jours effaçaient les cotations de plus de 2 ans, dont l'historique importé des bulletins.
UPDATE system_config SET config_value = '3650' WHERE config_key = 'data_retention_days' AND config_value = '730';

-- Bridge Bank n'avait pas de secteur : absente des comparaisons sectorielles.
UPDATE companies SET sector_id = (SELECT id FROM sectors WHERE name = 'Banques') WHERE symbol = 'BBGC' AND sector_id IS NULL;
