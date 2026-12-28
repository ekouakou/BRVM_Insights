-- Migration 047 : étiquettes d'entreprise recalculées automatiquement.
--
-- Certaines étiquettes suivent désormais les données (voir
-- class/CompanyTagRules.php) : peu liquide, valeur de rendement, en
-- redressement, croissance, et celles qui découlent de la fiche de la
-- société. Le recalcul ne touche qu'aux lignes source = 'auto'.
--
-- excluded = 1 : l'utilisateur a retiré à la main une étiquette qu'une règle
-- pose. On garde la ligne pour s'en souvenir — sans cela, le recalcul
-- suivant la reposerait. Une ligne exclue n'est jamais affichée.
--
-- Pas de "USE brvm_trading_app" ici : exécute ceci sur la base déjà
-- sélectionnée (voir scripts/migrate.php).

ALTER TABLE company_tag_links
    ADD COLUMN excluded TINYINT(1) NOT NULL DEFAULT 0
        COMMENT '1 = retirée à la main : le recalcul automatique ne la repose pas'
        AFTER source,
    ADD COLUMN updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        AFTER created_at;
