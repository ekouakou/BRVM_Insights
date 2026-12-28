-- Migration 041 : historique des analyses externes d'une entreprise.
--
-- Une « analyse externe » est le résultat d'une analyse faite hors de
-- l'application (par exemple par un assistant IA à qui l'on a donné le
-- dossier complet exporté depuis le Tableau de bord). On la conserve sous
-- les formes dans lesquelles elle a été rendue — code HTML collé, texte
-- Markdown collé, fichier PDF joint — pour garder une trace datée de ce qui
-- a été conclu, sur quelles données et par qui.
--
-- Le PDF est stocké sur disque (storage/external_analyses/<SYMBOLE>/), la
-- table n'en garde que le chemin. Voir api_company_external_analyses.php.
--
-- Pas de "USE brvm_trading_app" ici : exécute ceci sur la base déjà
-- sélectionnée (voir scripts/migrate.php).

CREATE TABLE IF NOT EXISTS company_external_analyses (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    company_id INT NOT NULL,
    title VARCHAR(255) NOT NULL,
    analysis_date DATE NOT NULL COMMENT 'Date à laquelle l''analyse a été faite',
    source VARCHAR(150) NULL COMMENT 'Qui a produit l''analyse : nom de l''IA, du modèle ou de l''analyste',
    period_start DATE NULL COMMENT 'Début de la période de données analysée',
    period_end DATE NULL COMMENT 'Fin de la période de données analysée',
    summary TEXT NULL COMMENT 'Conclusion en quelques lignes, affichée dans l''historique',
    html_content LONGTEXT NULL,
    markdown_content LONGTEXT NULL,
    pdf_path VARCHAR(500) NULL,
    pdf_original_name VARCHAR(255) NULL,
    pdf_size INT UNSIGNED NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY idx_external_analyses_company (company_id, analysis_date),
    CONSTRAINT fk_external_analyses_company FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
