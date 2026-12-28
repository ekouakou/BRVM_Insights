-- Migration 042 : conservation du texte des articles de presse.
--
-- Jusqu'ici market_news ne gardait que le titre, la date et le lien de chaque
-- article. Or un article peut être retiré du site qui l'a publié : le lien
-- ne mène alors plus à rien. On enregistre donc aussi le texte de l'article,
-- relevé une fois par la tâche planifiée (cron_sync_brvm.php, voir
-- MarketNewsScraper::syncArticleContents()).
--
-- Le texte vit dans une table à part pour que les listes d'articles restent
-- légères. L'état du relevé est suivi sur market_news :
--   en_attente : pas encore relevé (ou échec provisoire, à retenter)
--   ok         : texte enregistré
--   echec      : abandonné après plusieurs tentatives (page disparue,
--                page sans texte lisible, site injoignable)
--
-- Pas de "USE brvm_trading_app" ici : exécute ceci sur la base déjà
-- sélectionnée (voir scripts/migrate.php).

ALTER TABLE market_news
    ADD COLUMN content_status ENUM('en_attente','ok','echec') NOT NULL DEFAULT 'en_attente',
    ADD COLUMN content_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
    ADD COLUMN content_error VARCHAR(255) NULL,
    ADD COLUMN content_checked_at DATETIME NULL COMMENT 'Dernière tentative de relevé du texte',
    ADD KEY idx_news_content_status (content_status, content_checked_at);

CREATE TABLE IF NOT EXISTS market_news_contents (
    news_id BIGINT NOT NULL PRIMARY KEY,
    content LONGTEXT NOT NULL COMMENT 'Texte de l''article, paragraphes séparés par une ligne vide',
    char_count INT UNSIGNED NOT NULL,
    is_partial TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'Article réservé aux abonnés : seul l''extrait public a pu être lu',
    stored_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (news_id) REFERENCES market_news(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
