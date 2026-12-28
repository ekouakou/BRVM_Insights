-- Facteurs externes qui pèsent sur les cours : matières premières (Banque
-- mondiale, mensuel), dollar (BCE, quotidien), taux de la BCEAO, et actualité
-- financière rattachée aux sociétés cotées.

CREATE TABLE IF NOT EXISTS market_factors (
    id INT AUTO_INCREMENT PRIMARY KEY,
    code VARCHAR(40) NOT NULL UNIQUE,
    name VARCHAR(120) NOT NULL,
    category ENUM('matiere_premiere','change','taux') NOT NULL,
    unit VARCHAR(30) NOT NULL,
    frequency ENUM('quotidien','mensuel','decision') NOT NULL,
    source_name VARCHAR(120) NOT NULL,
    source_key VARCHAR(120) NULL COMMENT 'intitulé de colonne ou de ligne chez la source',
    description VARCHAR(500) NULL,
    last_synced_at DATETIME NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS market_factor_values (
    factor_id INT NOT NULL,
    value_date DATE NOT NULL COMMENT 'mensuel : premier jour du mois ; decision : date d''effet',
    value DECIMAL(18,6) NOT NULL,
    PRIMARY KEY (factor_id, value_date),
    FOREIGN KEY (factor_id) REFERENCES market_factors(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Exposition d'une société à un facteur. direction : +1 une hausse du facteur
-- est favorable, -1 défavorable, 0 effet réel mais de sens incertain.
CREATE TABLE IF NOT EXISTS company_market_factors (
    company_id INT NOT NULL,
    factor_id INT NOT NULL,
    role ENUM('revenu','cout','economie') NOT NULL,
    direction TINYINT NOT NULL,
    rationale VARCHAR(500) NOT NULL,
    PRIMARY KEY (company_id, factor_id),
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
    FOREIGN KEY (factor_id) REFERENCES market_factors(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Titres et liens seulement : le texte des articles reste chez l'éditeur.
CREATE TABLE IF NOT EXISTS market_news (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    source VARCHAR(40) NOT NULL,
    title VARCHAR(500) NOT NULL,
    url VARCHAR(700) NOT NULL,
    url_hash CHAR(32) NOT NULL UNIQUE,
    published_at DATETIME NULL,
    fetched_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    KEY idx_news_published (published_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS market_news_companies (
    news_id BIGINT NOT NULL,
    company_id INT NOT NULL,
    PRIMARY KEY (news_id, company_id),
    KEY idx_news_company (company_id),
    FOREIGN KEY (news_id) REFERENCES market_news(id) ON DELETE CASCADE,
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO market_factors (code, name, category, unit, frequency, source_name, source_key, description) VALUES
('USD_XOF', 'Dollar américain', 'change', 'FCFA', 'quotidien', 'Banque centrale européenne', 'USD', 'Le FCFA est arrimé à l''euro (655,957) : le dollar en FCFA suit l''euro-dollar. Les matières premières sont cotées en dollars.'),
('BCEAO_TAUX_MIN', 'Taux directeur BCEAO (minimum de soumission)', 'taux', '%', 'decision', 'BCEAO', 'Taux minimum de soumission', 'Coût de refinancement des banques de l''UEMOA. Une hausse renchérit le crédit et rend les obligations plus attractives que les actions.'),
('BCEAO_TAUX_MARGINAL', 'Taux du guichet de prêt marginal BCEAO', 'taux', '%', 'decision', 'BCEAO', 'Taux du guichet de prêt marginal', 'Plafond du corridor de taux de la BCEAO.'),
('BRENT', 'Pétrole Brent', 'matiere_premiere', 'USD/baril', 'mensuel', 'Banque mondiale (Pink Sheet)', 'Crude oil, Brent', NULL),
('CAOUTCHOUC', 'Caoutchouc naturel TSR20', 'matiere_premiere', 'USD/kg', 'mensuel', 'Banque mondiale (Pink Sheet)', 'Rubber, TSR20', NULL),
('HUILE_PALME', 'Huile de palme', 'matiere_premiere', 'USD/tonne', 'mensuel', 'Banque mondiale (Pink Sheet)', 'Palm oil', NULL),
('HUILE_COCO', 'Huile de coco', 'matiere_premiere', 'USD/tonne', 'mensuel', 'Banque mondiale (Pink Sheet)', 'Coconut oil', NULL),
('CACAO', 'Cacao', 'matiere_premiere', 'USD/kg', 'mensuel', 'Banque mondiale (Pink Sheet)', 'Cocoa', NULL),
('CAFE_ROBUSTA', 'Café robusta', 'matiere_premiere', 'USD/kg', 'mensuel', 'Banque mondiale (Pink Sheet)', 'Coffee, Robusta', NULL),
('SUCRE', 'Sucre (cours mondial)', 'matiere_premiere', 'USD/kg', 'mensuel', 'Banque mondiale (Pink Sheet)', 'Sugar, world', NULL),
('COTON', 'Coton (indice A)', 'matiere_premiere', 'USD/kg', 'mensuel', 'Banque mondiale (Pink Sheet)', 'Cotton, A Index', NULL),
('TABAC', 'Tabac', 'matiere_premiere', 'USD/tonne', 'mensuel', 'Banque mondiale (Pink Sheet)', 'Tobacco, US import u.v.', NULL),
('CUIVRE', 'Cuivre', 'matiere_premiere', 'USD/tonne', 'mensuel', 'Banque mondiale (Pink Sheet)', 'Copper', NULL),
('ALUMINIUM', 'Aluminium', 'matiere_premiere', 'USD/tonne', 'mensuel', 'Banque mondiale (Pink Sheet)', 'Aluminum', NULL),
('UREE', 'Urée (engrais)', 'matiere_premiere', 'USD/tonne', 'mensuel', 'Banque mondiale (Pink Sheet)', 'Urea', NULL),
('OR', 'Or', 'matiere_premiere', 'USD/once', 'mensuel', 'Banque mondiale (Pink Sheet)', 'Gold', NULL);

INSERT IGNORE INTO company_market_factors (company_id, factor_id, role, direction, rationale)
SELECT c.id, f.id, x.role, x.direction, x.rationale
FROM (
    SELECT 'SPHC' AS symbol, 'CAOUTCHOUC' AS code, 'revenu' AS role, 1 AS direction, 'Le caoutchouc est vendu au cours mondial : le prix de vente suit le TSR20 avec quelques mois de décalage.' AS rationale
    UNION ALL SELECT 'SOGC', 'CAOUTCHOUC', 'revenu', 1, 'Le caoutchouc fait la majorité du chiffre d''affaires et se vend au cours mondial.'
    UNION ALL SELECT 'SOGC', 'HUILE_PALME', 'revenu', 1, 'Deuxième activité : huile de palme brute, dont le prix local suit le cours mondial.'
    UNION ALL SELECT 'PALC', 'HUILE_PALME', 'revenu', 1, 'Huile de palme brute : le prix de cession local est indexé sur le cours mondial.'
    UNION ALL SELECT 'SPHC', 'UREE', 'cout', -1, 'Les engrais sont un poste de coût des plantations.'
    UNION ALL SELECT 'SOGC', 'UREE', 'cout', -1, 'Les engrais sont un poste de coût des plantations.'
    UNION ALL SELECT 'PALC', 'UREE', 'cout', -1, 'Les engrais sont un poste de coût des plantations.'
    UNION ALL SELECT 'SICC', 'HUILE_COCO', 'revenu', 1, 'Produits du cocotier (coprah, huile), vendus à des prix liés au cours mondial.'
    UNION ALL SELECT 'SCRC', 'SUCRE', 'revenu', 1, 'Le marché ivoirien du sucre est protégé : le cours mondial joue surtout par la concurrence des importations, effet atténué.'
    UNION ALL SELECT 'NTLC', 'CAFE_ROBUSTA', 'cout', -1, 'Le café robusta est la matière première du café soluble.'
    UNION ALL SELECT 'NTLC', 'CACAO', 'cout', -1, 'Le cacao entre dans les boissons chocolatées.'
    UNION ALL SELECT 'SLBC', 'SUCRE', 'cout', -1, 'Le sucre est un intrant des boissons gazeuses.'
    UNION ALL SELECT 'SLBC', 'ALUMINIUM', 'cout', -1, 'Emballages : canettes et capsules.'
    UNION ALL SELECT 'CABC', 'CUIVRE', 'cout', -1, 'Le cuivre est le premier coût d''un câblier ; la hausse se répercute avec retard sur les prix de vente.'
    UNION ALL SELECT 'CABC', 'ALUMINIUM', 'cout', -1, 'Câbles en aluminium pour les réseaux électriques.'
    UNION ALL SELECT 'UNXC', 'COTON', 'cout', -1, 'Le tissu écru de coton est la matière première du pagne imprimé.'
    UNION ALL SELECT 'STBC', 'TABAC', 'cout', -1, 'Le tabac brut est importé.'
    UNION ALL SELECT 'FTSC', 'BRENT', 'cout', -1, 'Les sacs synthétiques sont en polypropylène, dérivé du pétrole.'
    UNION ALL SELECT 'FTSC', 'CACAO', 'revenu', 1, 'Les sacs d''exportation suivent le volume et la valeur de la campagne cacaoyère.'
    UNION ALL SELECT 'TTLC', 'BRENT', 'economie', 0, 'Prix à la pompe et marges sont administrés : le pétrole joue sur la valeur des stocks et le besoin de trésorerie, sans sens stable.'
    UNION ALL SELECT 'TTLS', 'BRENT', 'economie', 0, 'Prix à la pompe et marges sont administrés : le pétrole joue sur la valeur des stocks et le besoin de trésorerie, sans sens stable.'
    UNION ALL SELECT 'SHEC', 'BRENT', 'economie', 0, 'Prix à la pompe et marges sont administrés : le pétrole joue sur la valeur des stocks et le besoin de trésorerie, sans sens stable.'
    UNION ALL SELECT 'SMBC', 'BRENT', 'economie', 0, 'Le bitume est un résidu du raffinage : coût d''achat et prix de vente suivent tous deux le pétrole.'
    UNION ALL SELECT 'CBIBF', 'OR', 'economie', 1, 'L''or est la première exportation du Burkina Faso : il soutient les dépôts et la qualité du crédit.'
    UNION ALL SELECT 'BOABF', 'OR', 'economie', 1, 'L''or est la première exportation du Burkina Faso : il soutient les dépôts et la qualité du crédit.'
    UNION ALL SELECT 'BOAM', 'OR', 'economie', 1, 'L''or est la première exportation du Mali : il soutient les dépôts et la qualité du crédit.'
    UNION ALL SELECT 'SDSC', 'CACAO', 'economie', 1, 'La logistique portuaire dépend des volumes exportés, cacao en tête.'
) x
JOIN companies c ON c.symbol = x.symbol
JOIN market_factors f ON f.code = x.code;
