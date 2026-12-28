-- Migration 043 : correction manuelle du texte d'un article de presse.
--
-- Le texte relevé automatiquement (migration 042) peut être incomplet
-- (article réservé aux abonnés : seul l'extrait public est lu) ou mal
-- découpé. L'utilisateur peut le remplacer par le texte qu'il colle lui-même
-- (api_market_factors.php, action 'article_update').
--
-- is_manual protège ce texte : un nouveau relevé automatique ne l'écrase
-- jamais sans demande explicite.
--
-- Pas de "USE brvm_trading_app" ici : exécute ceci sur la base déjà
-- sélectionnée (voir scripts/migrate.php).

ALTER TABLE market_news_contents
    ADD COLUMN is_manual TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'Texte saisi ou corrigé à la main',
    ADD COLUMN updated_at TIMESTAMP NULL DEFAULT NULL COMMENT 'Dernière correction manuelle ou dernier nouveau relevé';
