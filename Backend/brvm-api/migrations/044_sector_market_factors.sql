-- Facteurs de marché par secteur d'activité : ce qui pèse sur toutes les
-- sociétés d'un même métier (taux de la BCEAO pour une banque, dollar pour un
-- importateur...), en plus des matières premières propres à chaque société
-- (company_market_factors). direction : +1 une hausse du facteur est
-- favorable au secteur, -1 défavorable, 0 effet réel mais de sens incertain.

CREATE TABLE IF NOT EXISTS sector_market_factors (
    sector_id INT NOT NULL,
    factor_id INT NOT NULL,
    role ENUM('revenu','cout','economie') NOT NULL,
    direction TINYINT NOT NULL,
    rationale VARCHAR(500) NOT NULL,
    PRIMARY KEY (sector_id, factor_id),
    FOREIGN KEY (sector_id) REFERENCES sectors(id) ON DELETE CASCADE,
    FOREIGN KEY (factor_id) REFERENCES market_factors(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO sector_market_factors (sector_id, factor_id, role, direction, rationale)
SELECT s.id, f.id, x.role, x.direction, x.rationale
FROM (
    SELECT 'Banques' AS sector, 'BCEAO_TAUX_MIN' AS code, 'economie' AS role, 0 AS direction, 'Le taux directeur fixe le prix de l''argent : sa hausse renchérit le refinancement des banques mais relève aussi le rendement des crédits et des titres d''État qu''elles détiennent. Le sens dépend de la structure du bilan.' AS rationale
    UNION ALL SELECT 'Banques', 'BCEAO_TAUX_MARGINAL', 'cout', -1, 'Taux payé par une banque qui manque de liquidité et emprunte au guichet de secours de la BCEAO : sa hausse pèse sur la marge.'
    UNION ALL SELECT 'Banques', 'CACAO', 'economie', 1, 'Le cacao est la première exportation de la Côte d''Ivoire, où la plupart des banques cotées travaillent : une bonne campagne gonfle les dépôts et soutient le remboursement des crédits.'
    UNION ALL SELECT 'Banques', 'OR', 'economie', 1, 'L''or est la première exportation du Burkina Faso et du Mali : il soutient les dépôts et la qualité du crédit des banques de ces pays.'
    UNION ALL SELECT 'Banques', 'USD_XOF', 'economie', 0, 'Un dollar fort gonfle les recettes des exportateurs clients des banques, mais alourdit la dette extérieure des États dont elles détiennent les titres.'
    UNION ALL SELECT 'Assurances', 'BCEAO_TAUX_MIN', 'revenu', 1, 'Un assureur place les primes en titres d''État et en dépôts : des taux plus hauts relèvent le rendement de ses placements.'
    UNION ALL SELECT 'Distribution', 'USD_XOF', 'cout', -1, 'Les marchandises sont en grande partie importées : un dollar plus cher renchérit les achats avant de pouvoir être répercuté sur les prix.'
    UNION ALL SELECT 'Distribution', 'BRENT', 'cout', -1, 'Le pétrole pèse sur le fret maritime et le transport routier des marchandises.'
    UNION ALL SELECT 'Distribution', 'BCEAO_TAUX_MIN', 'economie', -1, 'Des taux plus hauts renchérissent le crédit des clients (véhicules, équipement) et le financement des stocks.'
    UNION ALL SELECT 'Agriculture', 'USD_XOF', 'revenu', 1, 'Caoutchouc, huile de palme et sucre se négocient en dollars : un dollar plus fort relève les recettes en FCFA à prix mondial égal.'
    UNION ALL SELECT 'Agriculture', 'CAOUTCHOUC', 'revenu', 1, 'Le caoutchouc naturel est la première production des plantations cotées.'
    UNION ALL SELECT 'Agriculture', 'HUILE_PALME', 'revenu', 1, 'L''huile de palme est la deuxième production des plantations cotées. Son prix local suit le cours mondial.'
    UNION ALL SELECT 'Agriculture', 'UREE', 'cout', -1, 'Les engrais sont un poste de coût important des plantations.'
    UNION ALL SELECT 'Agriculture', 'BRENT', 'cout', -1, 'Carburant des engins et du transport des récoltes. Le pétrole tire aussi le prix du caoutchouc synthétique, concurrent du naturel.'
    UNION ALL SELECT 'Industrie', 'USD_XOF', 'cout', -1, 'Matières premières et pièces sont importées et payées en dollars : un dollar plus cher comprime la marge.'
    UNION ALL SELECT 'Industrie', 'BRENT', 'cout', -1, 'Énergie des usines, transport et emballages plastiques suivent le pétrole.'
    UNION ALL SELECT 'Industrie', 'BCEAO_TAUX_MIN', 'cout', -1, 'Des taux plus hauts renchérissent le financement des stocks et des investissements.'
    UNION ALL SELECT 'Transport', 'BRENT', 'cout', -1, 'Le carburant est un coût direct du transport et de la manutention.'
    UNION ALL SELECT 'Transport', 'CACAO', 'economie', 1, 'Les volumes portuaires suivent les exportations, cacao en tête.'
    UNION ALL SELECT 'Transport', 'USD_XOF', 'economie', 0, 'Le fret maritime est facturé en dollars : effet sur les recettes comme sur les coûts.'
    UNION ALL SELECT 'Télécommunications', 'USD_XOF', 'cout', -1, 'Équipements de réseau, licences logicielles et capacités internationales sont payés en devises.'
    UNION ALL SELECT 'Télécommunications', 'BRENT', 'cout', -1, 'Beaucoup d''antennes tournent au groupe électrogène : le gasoil est un poste de coût du réseau.'
    UNION ALL SELECT 'Télécommunications', 'BCEAO_TAUX_MIN', 'economie', -1, 'Valeurs de rendement : quand les taux montent, les obligations concurrencent le dividende et la dette d''investissement coûte plus cher.'
    UNION ALL SELECT 'Énergie', 'BRENT', 'economie', 0, 'Le pétrole fixe la valeur des stocks des distributeurs de carburant et le coût du gaz des centrales. Les prix de vente étant administrés, le sens n''est pas stable.'
    UNION ALL SELECT 'Énergie', 'USD_XOF', 'cout', -1, 'Produits pétroliers et gaz sont achetés en dollars alors que les prix de vente sont fixés en FCFA.'
    UNION ALL SELECT 'Énergie', 'BCEAO_TAUX_MIN', 'economie', -1, 'Eau et électricité sont des valeurs de rendement : des taux plus hauts rendent leur dividende moins attrayant face aux obligations.'
    UNION ALL SELECT 'Services', 'BCEAO_TAUX_MIN', 'cout', -1, 'Le crédit-bail et les services financés à crédit se refinancent auprès des banques : des taux plus hauts réduisent la marge.'
    UNION ALL SELECT 'Services', 'BRENT', 'economie', -1, 'Un pétrole cher pèse sur le trafic aérien et sur le pouvoir d''achat des ménages.'
    UNION ALL SELECT 'Immobilier', 'BCEAO_TAUX_MIN', 'economie', -1, 'Des taux plus hauts renchérissent le crédit immobilier et le financement des programmes.'
) x
JOIN sectors s ON s.name = x.sector
JOIN market_factors f ON f.code = x.code;
