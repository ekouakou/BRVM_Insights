-- Écran « Fiabilité des données » : alertes écartées et journal des corrections.

-- L'empreinte est celle des valeurs au moment du choix : si la donnée change
-- ensuite, l'alerte réapparaît.
CREATE TABLE IF NOT EXISTS data_reliability_ignored (
    issue_key VARCHAR(190) NOT NULL PRIMARY KEY,
    fingerprint CHAR(32) NOT NULL,
    note VARCHAR(500) NULL,
    admin_user_id INT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS data_corrections (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    issue_key VARCHAR(190) NOT NULL,
    title VARCHAR(500) NOT NULL,
    summary TEXT NULL COMMENT 'JSON : [{label, before, after}] pour affichage',
    changes LONGTEXT NOT NULL COMMENT 'JSON : [{table, key, before, after}], suffisant pour tout annuler',
    note VARCHAR(500) NULL,
    admin_user_id INT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    reverted_at DATETIME NULL,
    KEY idx_correction_date (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
