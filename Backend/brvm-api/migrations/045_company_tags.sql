-- Migration 045 : étiquettes d'entreprise.
--
-- Une étiquette classe une société selon la façon dont il faut l'étudier :
-- cyclique, défensive, valeur de rendement, banque, peu liquide… Chaque
-- étiquette du catalogue fourni (is_system = 1) a un guide d'étude rédigé
-- dans l'application (Frontend : src/lib/companyGuides.ts), retrouvé par son
-- code. L'utilisateur peut aussi créer ses propres étiquettes (famille
-- « perso »), sans guide.
--
-- company_tag_links porte le classement lui-même. source = 'auto' : posé par
-- cette migration à partir de ce que la base savait déjà (profil de
-- cyclicité, secteur, saisonnalité, groupe actionnaire) ; 'manuel' : choisi
-- par l'utilisateur. Dans les deux cas l'étiquette se retire librement.
--
-- Pas de "USE brvm_trading_app" ici : exécute ceci sur la base déjà
-- sélectionnée (voir scripts/migrate.php).

CREATE TABLE IF NOT EXISTS company_tags (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    code VARCHAR(40) NOT NULL,
    label VARCHAR(80) NOT NULL,
    family ENUM('profil','metier','bourse','perso') NOT NULL DEFAULT 'perso',
    description VARCHAR(500) NULL COMMENT 'Ce que l''étiquette veut dire, en une phrase',
    is_system TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = étiquette du catalogue fourni, non supprimable',
    sort_order INT NOT NULL DEFAULT 100,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uk_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS company_tag_links (
    company_id INT NOT NULL,
    tag_id INT UNSIGNED NOT NULL,
    note VARCHAR(500) NULL COMMENT 'Pourquoi cette société porte cette étiquette',
    source ENUM('auto','manuel') NOT NULL DEFAULT 'manuel',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (company_id, tag_id),
    KEY idx_tag (tag_id),
    CONSTRAINT fk_tag_links_company FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE,
    CONSTRAINT fk_tag_links_tag FOREIGN KEY (tag_id) REFERENCES company_tags (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO company_tags (code, label, family, description, is_system, sort_order) VALUES
('cyclique', 'Cyclique', 'profil', 'Ses bénéfices montent et descendent fortement avec un cycle : cours d''une matière première, conjoncture, BTP.', 1, 10),
('defensive', 'Défensive', 'profil', 'Son activité résiste aux mauvaises années : on continue de téléphoner, de s''éclairer, de se nourrir.', 1, 20),
('croissance', 'Croissance', 'profil', 'Ses ventes et ses bénéfices progressent nettement plus vite que l''économie, et elle réinvestit pour continuer.', 1, 30),
('rendement', 'Valeur de rendement', 'profil', 'On la détient d''abord pour son dividende, élevé et régulier.', 1, 40),
('fond_portefeuille', 'Fond de portefeuille', 'profil', 'Grande société mûre et solide : croissance lente, résultats réguliers, peu de surprises.', 1, 50),
('retournement', 'En redressement', 'profil', 'Société en difficulté ou en perte, dont on attend le retour à meilleure fortune.', 1, 60),
('valeur_actifs', 'Valeur d''actifs', 'profil', 'Elle vaut par ce qu''elle possède (terres, immeubles, trésorerie, filiales) plus que par ce qu''elle gagne.', 1, 70),
('banque', 'Banque', 'metier', 'Son métier est de prêter : ses comptes se lisent autrement que ceux d''une entreprise ordinaire.', 1, 110),
('matieres_premieres', 'Matières premières', 'metier', 'Elle vend ou transforme une matière dont le prix se fixe sur le marché mondial.', 1, 120),
('concession', 'Concession, tarifs réglementés', 'metier', 'Elle exploite un service public sous contrat avec l''État, qui fixe ou encadre ses tarifs.', 1, 130),
('filiale_groupe', 'Filiale d''un grand groupe', 'metier', 'Un groupe détient la majorité du capital et décide de la stratégie, du dividende et des contrats internes.', 1, 140),
('saisonniere', 'Saisonnière', 'metier', 'Son activité se concentre sur certains mois de l''année : un semestre ne ressemble pas à l''autre.', 1, 150),
('peu_liquide', 'Peu liquide', 'bourse', 'Peu de titres s''échangent : acheter et surtout revendre prend du temps et peut coûter cher.', 1, 210),
('trading', 'Valeur de trading', 'bourse', 'Titre qu''on achète et revend sur ses mouvements plutôt qu''on ne le garde des années.', 1, 220);

-- Pré-étiquetage à partir de ce que la base sait déjà. INSERT IGNORE : rejouer
-- la migration ne réécrit pas un classement déjà posé ou retiré puis reposé.

INSERT IGNORE INTO company_tag_links (company_id, tag_id, note, source)
SELECT p.company_id, t.id, 'Profil de cyclicité : forte', 'auto'
FROM company_cyclicality_profile p JOIN company_tags t ON t.code = 'cyclique'
WHERE p.cyclicality_level = 'fort';

INSERT IGNORE INTO company_tag_links (company_id, tag_id, note, source)
SELECT p.company_id, t.id, 'Profil de cyclicité : non cyclique', 'auto'
FROM company_cyclicality_profile p JOIN company_tags t ON t.code = 'defensive'
WHERE p.cyclicality_level = 'non_cyclique';

INSERT IGNORE INTO company_tag_links (company_id, tag_id, note, source)
SELECT c.id, t.id, 'Secteur : Banques', 'auto'
FROM companies c JOIN sectors s ON s.id = c.sector_id JOIN company_tags t ON t.code = 'banque'
WHERE s.name = 'Banques';

INSERT IGNORE INTO company_tag_links (company_id, tag_id, note, source)
SELECT c.id, t.id, 'Secteur : Agriculture', 'auto'
FROM companies c JOIN sectors s ON s.id = c.sector_id JOIN company_tags t ON t.code = 'matieres_premieres'
WHERE s.name = 'Agriculture';

INSERT IGNORE INTO company_tag_links (company_id, tag_id, note, source)
SELECT p.company_id, t.id, LEFT(CONCAT('Matière de référence : ', p.commodity_reference), 500), 'auto'
FROM company_cyclicality_profile p JOIN company_tags t ON t.code = 'matieres_premieres'
WHERE p.commodity_reference IS NOT NULL AND p.commodity_reference <> '';

INSERT IGNORE INTO company_tag_links (company_id, tag_id, note, source)
SELECT c.id, t.id, 'Fiche société : activité saisonnière', 'auto'
FROM companies c JOIN company_tags t ON t.code = 'saisonniere'
WHERE c.is_seasonal = 'oui';

INSERT IGNORE INTO company_tag_links (company_id, tag_id, note, source)
SELECT c.id, t.id, LEFT(CONCAT('Groupe : ', c.parent_group_name), 500), 'auto'
FROM companies c JOIN company_tags t ON t.code = 'filiale_groupe'
WHERE c.parent_group_name IS NOT NULL AND c.parent_group_name <> '';

INSERT IGNORE INTO company_tag_links (company_id, tag_id, note, source)
SELECT c.id, t.id, 'Classée « entreprise de trading » dans sa fiche', 'auto'
FROM companies c JOIN company_tags t ON t.code = 'trading'
WHERE c.is_trading_company = 1;

INSERT IGNORE INTO company_tag_links (company_id, tag_id, note, source)
SELECT c.id, t.id, 'Service public d''électricité ou d''eau exploité sous contrat avec l''État', 'auto'
FROM companies c JOIN company_tags t ON t.code = 'concession'
WHERE c.symbol IN ('CIEC', 'SDCC');
