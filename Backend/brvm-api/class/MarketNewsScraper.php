<?php
require_once __DIR__ . '/HttpFetcher.php';

/**
 * Relève les titres de l'actualité financière et les rattache aux sociétés
 * cotées. Sources : Sika Finance (fil BRVM et page de chaque titre) et le flux
 * RSS de Financial Afrik. Seuls le titre, le lien et la date sont conservés.
 *
 * Les méthodes parse*() et matchCompanies() ne touchent ni au réseau ni à la base.
 */
class MarketNewsScraper {
    private const SIKA_BASE = 'https://www.sikafinance.com';
    private const SIKA_FEED = 'https://www.sikafinance.com/marches/actualites_bourse_brvm';
    private const FINANCIAL_AFRIK_FEED = 'https://www.financialafrik.com/feed/';

    /** Un article sans société ni facteur reconnu n'est gardé que s'il parle du marché régional. */
    private const MARKET_PATTERN = '/\\b(BRVM|BCEAO|UEMOA|UMOA|CREPMF|AMF-UMOA|anacarde)\\b/i';

    /**
     * Mots qui rattachent un titre à un facteur de marché (market_factors.code).
     * Appliqués au titre sans accents, sans tenir compte de la casse.
     */
    private const FACTOR_KEYWORDS = [
        'USD_XOF' => '\\bdollar\\b|franc cfa',
        'BCEAO_TAUX_MIN' => '\\bbceao\\b|taux directeur|politique monetaire',
        'BCEAO_TAUX_MARGINAL' => '\\bbceao\\b|taux directeur|politique monetaire',
        'BRENT' => '\\bpetrole\\b|\\bbrent\\b|\\bbaril\\b|\\bcarburants?\\b|\\bpetrolier',
        'CAOUTCHOUC' => 'caoutchouc|\\bhevea',
        'HUILE_PALME' => 'huile de palme|palmier a huile',
        'HUILE_COCO' => '\\bcoprah\\b|noix de coco|huile de coco',
        'CACAO' => '\\bcacao',
        'CAFE_ROBUSTA' => '\\bcafe\\b|\\brobusta\\b',
        'SUCRE' => '\\bsucre\\b|\\bsucrier',
        'COTON' => '\\bcoton',
        'TABAC' => '\\btabac\\b|\\bcigarettes?\\b',
        'CUIVRE' => '\\bcuivre\\b',
        'ALUMINIUM' => '\\baluminium\\b|\\bbauxite\\b',
        'UREE' => '\\bengrais\\b|\\buree\\b',
        'OR' => "\\bl'or\\b|\\bd'or\\b|\\baurifere|\\borpaillage",
    ];

    /**
     * Noms d'usage de chaque société dans la presse. Motifs appliqués au titre
     * sans accents ; sensibles à la casse sauf (?i), pour que les sigles courts
     * (CIE, SIB, SMB) ne se confondent pas avec des mots.
     */
    private const ALIASES = [
        'ABJC' => '(?i)servair',
        'BBGC' => '(?i)bridge bank',
        'BICB' => '\bBIIC\b',
        'BICC' => '(?i)\bbicici\b|\bbici (ci|cote d\'ivoire)',
        'BNBC' => '(?i)\bbernabe\b',
        'BOAB' => '(?i)\b(boa|bank of africa)[ -]+benin',
        'BOABF' => '(?i)\b(boa|bank of africa)[ -]+(burkina|bf\b)',
        'BOAC' => '(?i)\b(boa|bank of africa)[ -]+(ci\b|cote d\'ivoire)',
        'BOAM' => '(?i)\b(boa|bank of africa)[ -]+mali',
        'BOAN' => '(?i)\b(boa|bank of africa)[ -]+niger\b',
        'BOAS' => '(?i)\b(boa|bank of africa)[ -]+senegal',
        'CABC' => '(?i)\bsicable\b',
        'CBIBF' => '(?i)coris bank',
        'CFAC' => '(?i)\bcfao\b',
        'CIEC' => '\bCIE\b',
        'ECOC' => '(?i)ecobank[ -]+(ci\b|cote d\'ivoire)',
        'ETIT' => '\bETI\b|(?i)ecobank transnational|groupe ecobank',
        'FTSC' => '(?i)\bfiltisac\b',
        'LNBB' => '\bLNB\b|(?i)loterie nationale du benin',
        'NEIC' => '(?i)\bnei[ -]ceda\b',
        'NSBC' => '(?i)nsia banque',
        'NTLC' => '(?i)nestle[ -]+(ci\b|cote d\'ivoire)',
        'ONTBF' => '(?i)\bonatel\b',
        'ORAC' => '(?i)orange[ -]+(ci\b|cote d\'ivoire)',
        'ORGT' => '(?i)\b(oragroup|orabank)\b',
        'PALC' => '(?i)\bpalm[ -]?ci\b|palm cote d\'ivoire',
        'PRSC' => '(?i)\btractafric\b',
        'SAFC' => '(?i)\bsafca\b',
        'SCRC' => '(?i)\bsucrivoire\b',
        'SDCC' => '(?i)\bsodeci\b',
        'SDSC' => '(?i)africa global logistics|\bAGL[ -]+(CI\b|Cote d\'Ivoire)',
        'SEMC' => '(?i)\beviosys\b|\bSIEM\b',
        'SGBC' => '(?i)societe generale[ -]+(ci\b|cote d\'ivoire)|\bsgbci\b|\bSGCI\b',
        'SHEC' => '(?i)vivo energy',
        'SIBC' => '\bSIB\b|(?i)societe ivoirienne de banque',
        'SICC' => '(?i)\bsicor\b',
        'SIVC' => '(?i)\berium\b|air liquide[ -]+(ci\b|cote d\'ivoire)',
        'SLBC' => '(?i)\bsolibra\b',
        'SMBC' => '\bSMB\b',
        'SNTS' => '(?i)\bsonatel\b',
        'SOGC' => '\bSOGB\b',
        'SPHC' => '\bSAPH\b',
        'STAC' => '(?i)\bsetao\b',
        'STBC' => '(?i)\bsitab\b',
        'TTLC' => '(?i)total(energies)?( marketing)?[ -]+(ci\b|cote d\'ivoire)',
        'TTLS' => '(?i)total(energies)?( marketing)?[ -]+senegal',
        'UNLC' => '(?i)unilever[ -]+(ci\b|cote d\'ivoire)',
        'UNXC' => '(?i)\buniwax\b',
    ];

    private $crud;
    private $fetcher;

    public function __construct(DynamiqueCrud $crud, ?HttpFetcher $fetcher = null) {
        $this->crud = $crud;
        $this->fetcher = $fetcher ?: new HttpFetcher(30);
    }

    /** Fils généraux : deux requêtes, utilisable depuis l'interface. */
    public function syncFeeds(): array {
        $companies = $this->companies();
        $result = [];
        foreach (['sika_finance' => [self::SIKA_FEED, 'parseSikaFeed'], 'financial_afrik' => [self::FINANCIAL_AFRIK_FEED, 'parseRss']] as $source => $config) {
            $content = $this->fetcher->fetch($config[0]);
            if ($content === false) {
                $result[$source] = ['ok' => false, 'count' => 0, 'message' => 'Source injoignable'];
                continue;
            }
            $items = call_user_func([self::class, $config[1]], $content);
            $new = 0;
            foreach ($items as $item) {
                $symbols = self::matchCompanies($item['title'], array_keys($companies));
                if (!$symbols && !self::matchFactors($item['title']) && !preg_match(self::MARKET_PATTERN, self::stripAccents($item['title']))) {
                    continue;
                }
                $ids = array_map(function ($symbol) use ($companies) { return $companies[$symbol]['id']; }, $symbols);
                $new += $this->store($source, $item, $ids);
            }
            $result[$source] = ['ok' => count($items) > 0, 'count' => $new, 'message' => count($items) . " titres lus, $new nouveaux retenus"];
        }
        return $result;
    }

    /** Garde-fou du relevé complet de l'historique d'une valeur : pages de la liste « Actus » lues au plus. */
    public const HISTORY_MAX_PAGES = 60;

    /**
     * Pages Sika Finance de chaque titre : la liste « Actus » de la valeur (les
     * articles y sont déjà rattachés à la société par l'éditeur) et les
     * communiqués de la société (PDF) affichés sur sa page de cotation.
     * Deux requêtes par société, espacées d'une seconde.
     *
     * @param string[]|null $onlySymbols limite le passage à ces sociétés (le cron avance par petits lots)
     * @param int $historyPages pages de la liste « Actus » à lire : 1 = les plus récentes, davantage pour remonter l'historique
     */
    public function syncCompanyPages(?array $onlySymbols = null, int $historyPages = 1): array {
        $new = 0;
        $releases = 0;
        $failed = [];
        foreach ($this->companies() as $symbol => $company) {
            if ($onlySymbols !== null && !in_array($symbol, $onlySymbols, true)) {
                continue;
            }
            $code = $symbol . '.' . self::sikaSuffix($company['name']);
            $html = $this->fetcher->fetch(self::SIKA_BASE . '/marches/cotation_' . $code);
            if ($html === false) {
                $failed[] = $symbol;
            } else {
                foreach (self::parseSikaCompanyPage($html) as $item) {
                    $new += $this->store('sika_finance', $item, [$company['id']]);
                }
                foreach (self::parseSikaReleases($html) as $item) {
                    $releases += $this->store('sika_communique', $item, [$company['id']]);
                }
            }
            for ($page = 1; $page <= max(1, min(self::HISTORY_MAX_PAGES, $historyPages)); $page++) {
                sleep(1);
                $list = $this->fetcher->fetch(self::SIKA_BASE . '/marches/news_valeur?' . ($page > 1 ? "p=$page&" : '') . 's=' . $code);
                $items = $list === false ? [] : self::parseSikaNewsList($list);
                if (!$items) {
                    if ($page === 1 && $list === false && !in_array($symbol, $failed, true)) {
                        $failed[] = $symbol;
                    }
                    break;
                }
                foreach ($items as $item) {
                    $new += $this->store('sika_finance', $item, [$company['id']]);
                }
            }
            sleep(1);
        }
        return [
            'ok' => !$failed,
            'count' => $new + $releases,
            'message' => "$new nouveaux articles, $releases nouveaux communiqués" . ($failed ? ' ; pages injoignables : ' . implode(', ', $failed) : ''),
        ];
    }

    /** Symboles des sociétés suivies, triés : sert au cron pour avancer par lots. */
    public function companySymbols(): array {
        $symbols = array_keys($this->companies());
        sort($symbols);
        return $symbols;
    }

    /** Nombre d'essais avant d'abandonner le relevé du texte d'un article. */
    public const CONTENT_MAX_ATTEMPTS = 3;
    /** Délai entre deux essais sur un même article, en heures. */
    private const CONTENT_RETRY_HOURS = 6;
    /** En dessous, ce n'est pas un article mais une page d'erreur, un extrait ou un mur d'abonnement. */
    private const CONTENT_MIN_CHARS = 200;
    /**
     * Une société citée au moins ce nombre de fois dans le texte est rattachée à l'article.
     * Trois, pas deux : les comptes rendus de séance citent chaque jour les mêmes grandes
     * valeurs une fois dans le texte et une fois dans le palmarès, sans leur être consacrés.
     */
    private const CONTENT_MIN_MENTIONS = 3;
    private const SHARE_LINE = '/^-? ?(facebook|linkedin|twitter|x|email|e-mail|xing|telegram|whatsapp|pinterest|imprimer|partager|copier le lien)$/i';

    /**
     * Relève et enregistre le texte des articles qui ne l'ont pas encore :
     * un article peut disparaître du site qui l'a publié, le lien seul ne
     * suffit pas. Les plus récents d'abord. Une requête par article, espacées
     * d'une seconde ; $limit borne la durée d'un passage.
     *
     * Le texte sert aussi à mieux rattacher l'article : une société citée
     * plusieurs fois dans le corps y est liée, même absente du titre.
     */
    public function syncArticleContents(int $limit = 15): array {
        $limit = max(1, $limit);
        $pdo = $this->crud->getPdo();
        $this->repairUrls();
        $rows = $this->crud->executeCustomQuery(
            "SELECT id, source, title, url FROM market_news
             WHERE content_status = 'en_attente'
               AND (content_checked_at IS NULL OR content_checked_at < DATE_SUB(NOW(), INTERVAL " . self::CONTENT_RETRY_HOURS . " HOUR))
             ORDER BY COALESCE(published_at, fetched_at) DESC, id DESC LIMIT " . $limit
        ) ?: [];

        $companies = $this->companies();
        $stored = 0;
        $partial = 0;
        $failed = 0;
        $linked = 0;
        foreach ($rows as $index => $row) {
            if ($index > 0) {
                sleep(1);
            }
            $id = (int) $row['id'];
            list($text, $error) = $this->fetchText($row['url'], $row['source']);
            if ($error !== null) {
                $failed++;
                $pdo->prepare(
                    "UPDATE market_news
                     SET content_attempts = content_attempts + 1, content_error = ?, content_checked_at = NOW(),
                         content_status = IF(content_attempts + 1 >= " . self::CONTENT_MAX_ATTEMPTS . ", 'echec', 'en_attente')
                     WHERE id = ?"
                )->execute([$error, $id]);
                continue;
            }

            $pdo->prepare(
                'INSERT INTO market_news_contents (news_id, content, char_count, is_partial) VALUES (?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE content = VALUES(content), char_count = VALUES(char_count), is_partial = VALUES(is_partial), stored_at = CURRENT_TIMESTAMP'
            )->execute([$id, $text, mb_strlen($text), self::isPartial($text) ? 1 : 0]);
            $partial += self::isPartial($text) ? 1 : 0;
            $pdo->prepare(
                "UPDATE market_news SET content_status = 'ok', content_attempts = content_attempts + 1, content_error = NULL, content_checked_at = NOW() WHERE id = ?"
            )->execute([$id]);
            $stored++;

            $link = $pdo->prepare('INSERT IGNORE INTO market_news_companies (news_id, company_id) VALUES (?, ?)');
            // Un communiqué appartient à la société qui le publie : on ne le rattache pas à celles qu'il cite.
            foreach ($row['source'] === 'sika_communique' ? [] : self::companiesCitedIn($text, array_keys($companies), self::CONTENT_MIN_MENTIONS) as $symbol) {
                $link->execute([$id, $companies[$symbol]['id']]);
                $linked += $link->rowCount();
            }
        }

        $pending = $this->crud->executeCustomQuery("SELECT COUNT(*) AS n FROM market_news WHERE content_status = 'en_attente'") ?: [];
        $remaining = (int) ($pending[0]['n'] ?? 0);
        return [
            // Un article illisible n'est pas une panne du relevé : seul un passage où rien n'a pu être lu en est une.
            'ok' => count($rows) === 0 || $stored > 0,
            'count' => $stored,
            'remaining' => $remaining,
            'message' => count($rows) === 0
                ? 'aucun article en attente'
                : "$stored textes enregistrés" . ($partial ? " (dont $partial extraits d'articles réservés aux abonnés)" : '') . ", $failed illisibles, $linked rattachements ajoutés, $remaining encore en attente",
        ];
    }

    /**
     * Relève à nouveau le texte d'un article déjà connu, à la demande.
     * La copie existante n'est remplacée que si la page livre bien un article :
     * si le site l'a retiré entre-temps, on garde ce qu'on avait.
     * Un texte corrigé à la main n'est écrasé que si $overwriteManual est vrai.
     */
    public function refreshArticle(int $id, bool $overwriteManual = false): array {
        $pdo = $this->crud->getPdo();
        $rows = $this->crud->executeCustomQuery(
            'SELECT n.id, n.source, n.url, x.is_manual FROM market_news n LEFT JOIN market_news_contents x ON x.news_id = n.id WHERE n.id = ?',
            [$id]
        ) ?: [];
        if (!$rows) {
            throw new Exception('Article introuvable');
        }
        $row = $rows[0];
        if ((int) ($row['is_manual'] ?? 0) === 1 && !$overwriteManual) {
            return ['ok' => false, 'message' => 'Ce texte a été corrigé à la main : le nouveau relevé le remplacerait. Confirme pour continuer.', 'needs_confirmation' => true];
        }
        list($text, $error) = $this->fetchText($row['url'], $row['source']);
        if ($error !== null) {
            $pdo->prepare('UPDATE market_news SET content_checked_at = NOW(), content_error = ? WHERE id = ?')->execute([$error, $id]);
            return ['ok' => false, 'message' => $error . '. La copie déjà enregistrée est conservée.'];
        }
        $this->saveContent($id, $text, self::isPartial($text), false);
        return ['ok' => true, 'message' => mb_strlen($text) . ' caractères relevés' . (self::isPartial($text) ? ' (extrait : article réservé aux abonnés)' : '')];
    }

    /**
     * Texte d'un article (page du site) ou d'un communiqué (PDF).
     * @return array{0: string, 1: ?string} le texte, et la raison de l'échec s'il est inexploitable
     */
    private function fetchText(string $url, string $source): array {
        if (self::isPdfUrl($url)) {
            require_once __DIR__ . '/PdfTextExtractor.php';
            $file = tempnam(sys_get_temp_dir(), 'communique_');
            try {
                if (!$this->fetcher->download(self::fetchableUrl($url), $file) || filesize($file) < 5 || file_get_contents($file, false, null, 0, 5) !== '%PDF-') {
                    return ['', 'Document injoignable ou supprimé'];
                }
                $result = (new PdfTextExtractor())->extract($file);
                $text = $result['success'] ? self::normalizeText((string) $result['text']) : '';
            } finally {
                @unlink($file);
            }
            return mb_strlen($text) < self::CONTENT_MIN_CHARS ? ['', 'Aucun texte lisible dans le document'] : [$text, null];
        }
        $html = $this->fetcher->fetch(self::fetchableUrl($url));
        if ($html === false) {
            return ['', 'Page injoignable ou supprimée'];
        }
        $text = self::extractArticle($html, $source);
        return mb_strlen($text) < self::CONTENT_MIN_CHARS ? ['', 'Aucun texte d\'article trouvé dans la page'] : [$text, null];
    }

    public static function isPdfUrl(string $url): bool {
        return (bool) preg_match('~\.pdf(\?.*)?$~i', $url);
    }

    /**
     * Remplace le texte d'un article par celui que l'utilisateur fournit
     * (texte complet d'un article réservé aux abonnés, correction d'un relevé mal découpé).
     */
    public function updateArticle(int $id, string $text, bool $partial): void {
        if (!($this->crud->executeCustomQuery('SELECT id FROM market_news WHERE id = ?', [$id]) ?: [])) {
            throw new Exception('Article introuvable');
        }
        $text = self::normalizeText($text);
        if ($text === '') {
            throw new Exception('Le texte est vide');
        }
        $this->saveContent($id, $text, $partial, true);
    }

    /** Enregistre un texte, met l'article à l'état « ok » et le rattache aux sociétés que le texte cite assez souvent. */
    private function saveContent(int $id, string $text, bool $partial, bool $manual): void {
        $pdo = $this->crud->getPdo();
        $pdo->prepare(
            'INSERT INTO market_news_contents (news_id, content, char_count, is_partial, is_manual) VALUES (?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE content = VALUES(content), char_count = VALUES(char_count), is_partial = VALUES(is_partial),
                                     is_manual = VALUES(is_manual), updated_at = CURRENT_TIMESTAMP'
        )->execute([$id, $text, mb_strlen($text), $partial ? 1 : 0, $manual ? 1 : 0]);
        $pdo->prepare("UPDATE market_news SET content_status = 'ok', content_error = NULL, content_checked_at = NOW() WHERE id = ?")->execute([$id]);

        $companies = $this->companies();
        $link = $pdo->prepare('INSERT IGNORE INTO market_news_companies (news_id, company_id) VALUES (?, ?)');
        foreach (self::companiesCitedIn($text, array_keys($companies), self::CONTENT_MIN_MENTIONS) as $symbol) {
            $link->execute([$id, $companies[$symbol]['id']]);
        }
    }

    /**
     * Remplace la liste des sociétés rattachées à un article.
     *
     * @param string[] $symbols codes de cotation ; un code inconnu est refusé plutôt qu'ignoré
     */
    public function setArticleCompanies(int $id, array $symbols): void {
        $companies = $this->companies();
        $ids = [];
        foreach ($symbols as $symbol) {
            $symbol = strtoupper(trim((string) $symbol));
            if ($symbol === '') {
                continue;
            }
            if (!isset($companies[$symbol])) {
                throw new Exception("Société inconnue : $symbol");
            }
            $ids[$companies[$symbol]['id']] = true;
        }
        $pdo = $this->crud->getPdo();
        $pdo->beginTransaction();
        try {
            $pdo->prepare('DELETE FROM market_news_companies WHERE news_id = ?')->execute([$id]);
            $link = $pdo->prepare('INSERT INTO market_news_companies (news_id, company_id) VALUES (?, ?)');
            foreach (array_keys($ids) as $companyId) {
                $link->execute([$id, $companyId]);
            }
            $pdo->commit();
        } catch (Exception $e) {
            $pdo->rollBack();
            throw $e;
        }
    }

    /** Texte collé : fins de ligne unifiées, espaces superflus retirés, paragraphes séparés par une ligne vide. */
    public static function normalizeText(string $text): string {
        $text = str_replace(["\r\n", "\r"], "\n", $text);
        $lines = array_map(function ($line) { return self::collapse($line); }, explode("\n", $text));
        return trim(preg_replace("/\n{3,}/", "\n\n", implode("\n", $lines)));
    }

    /**
     * Adresses enregistrées avec des entités HTML (« &#xEB; » pour « ë ») : le
     * lien est alors faux, pour le relevé comme pour le lecteur. On les
     * remet en clair une fois pour toutes.
     */
    private function repairUrls(): void {
        $pdo = $this->crud->getPdo();
        foreach ($this->crud->executeCustomQuery("SELECT id, url FROM market_news WHERE url LIKE '%&%;%'") ?: [] as $row) {
            $clean = self::decodeUrl($row['url']);
            if ($clean === $row['url']) {
                continue;
            }
            try {
                $pdo->prepare('UPDATE market_news SET url = ?, url_hash = ? WHERE id = ?')->execute([$clean, md5($clean), (int) $row['id']]);
            } catch (PDOException $e) {
                // L'adresse en clair existe déjà : cet enregistrement est un doublon.
                $pdo->prepare('DELETE FROM market_news WHERE id = ?')->execute([(int) $row['id']]);
            }
        }
    }

    public static function decodeUrl(string $url): string {
        return trim(html_entity_decode($url, ENT_QUOTES | ENT_HTML5, 'UTF-8'));
    }

    /** Adresse telle qu'un serveur l'attend : entités décodées, caractères non ASCII et espaces encodés. */
    public static function fetchableUrl(string $url): string {
        return preg_replace_callback('/[^\x21-\x7E]/u', function ($m) { return rawurlencode($m[0]); }, self::decodeUrl($url));
    }

    /**
     * Texte d'un article à partir de sa page : les paragraphes, intertitres,
     * listes et tableaux du corps de l'article, sans menus, publicités ni
     * boutons de partage. Paragraphes séparés par une ligne vide.
     */
    public static function extractArticle(string $html, string $source = ''): string {
        if (trim($html) === '') {
            return '';
        }
        $previous = libxml_use_internal_errors(true);
        $document = new DOMDocument();
        // Sans cette indication, DOMDocument lit la page en ISO-8859-1 et abîme les accents.
        $loaded = $document->loadHTML('<?xml encoding="UTF-8">' . $html, LIBXML_NOWARNING | LIBXML_NOERROR);
        libxml_clear_errors();
        libxml_use_internal_errors($previous);
        if (!$loaded) {
            return '';
        }
        $xpath = new DOMXPath($document);
        foreach ($xpath->query('//script|//style|//noscript|//iframe|//form|//nav|//aside|//figure|//button|//svg') as $node) {
            $node->parentNode->removeChild($node);
        }

        // Du plus précis au plus général : le corps d'article propre à chaque site, puis les balisages courants.
        $queries = [
            'sika_finance' => ['//div[contains(concat(" ", normalize-space(@class), " "), " inarticle ")]//article', '//div[contains(concat(" ", normalize-space(@class), " "), " inarticle ")]'],
            'financial_afrik' => ['//div[contains(concat(" ", normalize-space(@class), " "), " entry-content ")]'],
        ];
        $candidates = array_merge($queries[$source] ?? [], [
            '//*[@itemprop="articleBody"]',
            '//div[contains(concat(" ", normalize-space(@class), " "), " entry-content ")]',
            '//div[contains(concat(" ", normalize-space(@class), " "), " post-content ")]',
            '//article',
        ]);
        foreach ($candidates as $query) {
            $best = '';
            foreach ($xpath->query($query) as $node) {
                $text = self::nodeText($xpath, $node);
                if (mb_strlen($text) > mb_strlen($best)) {
                    $best = $text;
                }
            }
            if (mb_strlen($best) >= self::CONTENT_MIN_CHARS) {
                return $best;
            }
        }
        return '';
    }

    private static function nodeText(DOMXPath $xpath, DOMNode $root): string {
        $parts = [];
        // Blocs de texte de premier niveau : un <p> dans un <li> ou un <td> est déjà compté avec son parent.
        $blocks = $xpath->query('.//p[not(ancestor::li) and not(ancestor::table) and not(ancestor::blockquote)]|.//h1|.//h2|.//h3|.//h4|.//li[not(ancestor::li)]|.//blockquote|.//tr'
            // Anciens articles : des <div> au lieu de <p>. On ne prend que ceux qui ne contiennent aucun autre bloc.
            . '|.//div[not(.//div) and not(.//p) and not(.//li) and not(.//table) and not(ancestor::li) and not(ancestor::table) and not(ancestor::blockquote) and not(ancestor::p)]', $root);
        foreach ($blocks as $block) {
            if ($block->nodeName === 'tr') {
                $cells = [];
                foreach ($xpath->query('./th|./td', $block) as $cell) {
                    $cells[] = self::collapse($cell->textContent);
                }
                $line = implode(' | ', $cells);
            } else {
                $line = self::collapse($block->textContent);
                if ($block->nodeName === 'li' && $line !== '') {
                    $line = '- ' . $line;
                }
            }
            // Boutons de partage rendus en liste : ce n'est pas du texte d'article.
            if ($line !== '' && $line !== '-' && !preg_match(self::SHARE_LINE, $line)) {
                $parts[] = $line;
            }
        }
        // Page sans balises de paragraphe : on prend le texte tel quel.
        if (!$parts) {
            $parts[] = self::collapse($root->textContent);
        }
        return trim(implode("\n\n", $parts));
    }

    /** Article réservé aux abonnés : la page ne donne que le début, suivi d'une invitation à s'abonner. */
    public static function isPartial(string $text): bool {
        return (bool) preg_match('/abonnez-vous|reserve aux abonnes|pour (lire|poursuivre) la (suite|lecture)/i', self::stripAccents(mb_substr($text, -400)));
    }

    private static function collapse(string $text): string {
        return trim(preg_replace('/[\s\x{00A0}]+/u', ' ', $text));
    }

    /**
     * Sociétés citées au moins $minMentions fois dans un texte long. Plus
     * strict que pour un titre : un article de marché nomme en passant une
     * dizaine de valeurs sans parler d'aucune.
     *
     * @param string[] $symbols sociétés cotées connues
     * @return string[]
     */
    public static function companiesCitedIn(string $text, array $symbols, int $minMentions = 2): array {
        $text = self::stripAccents($text);
        $found = [];
        foreach ($symbols as $symbol) {
            $patterns = ['/\b' . preg_quote($symbol, '/') . '\b/'];
            if (isset(self::ALIASES[$symbol])) {
                $patterns[] = '/' . str_replace('/', '\/', self::ALIASES[$symbol]) . '/';
            }
            $mentions = 0;
            foreach ($patterns as $pattern) {
                $mentions += (int) preg_match_all($pattern, $text);
            }
            if ($mentions >= $minMentions) {
                $found[] = $symbol;
            }
        }
        return $found;
    }

    /** Suffixe de pays des codes Sika Finance (SNTS.sn, BOABF.bf…), déduit du nom officiel. */
    public static function sikaSuffix(string $companyName): string {
        $name = strtoupper(self::stripAccents($companyName));
        foreach (['SENEGAL' => 'sn', 'BURKINA' => 'bf', 'BENIN' => 'bj', 'TOGO' => 'tg', 'MALI' => 'ml', 'NIGER' => 'ne'] as $country => $suffix) {
            if (preg_match('/\b' . $country . '\b/', $name)) {
                return $suffix;
            }
        }
        return 'ci';
    }

    /** @return array<int, array{title: string, url: string, published_at: ?string}> */
    public static function parseSikaFeed(string $html): array {
        $items = [];
        foreach (explode('<li class="news-item">', $html) as $i => $block) {
            if ($i === 0 || !preg_match('~<a class="news-title" href="([^"]+)"[^>]*>(.*?)</a>~s', $block, $m)) {
                continue;
            }
            $items[] = [
                'title' => self::cleanTitle($m[2]),
                'url' => self::decodeUrl(self::SIKA_BASE . $m[1]),
                'published_at' => preg_match('~datetime="(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})~', $block, $d) ? "$d[1] $d[2]" : null,
            ];
        }
        return $items;
    }

    /** @return array<int, array{title: string, url: string, published_at: ?string}> */
    public static function parseSikaCompanyPage(string $html): array {
        $items = [];
        if (preg_match_all('~<span class="sp1">\s*(\d{2})/(\d{2})/(\d{2})\s*</span>\s*<a class="lks" href="(/marches/[^"]+)"[^>]*>(.*?)</a>~s', $html, $matches, PREG_SET_ORDER)) {
            foreach ($matches as $m) {
                $items[] = [
                    'title' => self::cleanTitle($m[5]),
                    'url' => self::decodeUrl(self::SIKA_BASE . $m[4]),
                    'published_at' => "20$m[3]-$m[2]-$m[1] 00:00:00",
                ];
            }
        }
        return $items;
    }

    /**
     * Liste « Actus » d'une valeur (news_valeur) : date et heure, puis le titre.
     * Les articles réservés aux abonnés (/premium/) y figurent aussi : leur titre reste une information.
     * @return array<int, array{title: string, url: string, published_at: ?string}>
     */
    public static function parseSikaNewsList(string $html): array {
        $items = [];
        if (preg_match_all('~<span class="sp1">\s*(\d{2})/(\d{2})/(\d{2})\s+(\d{2}):(\d{2})\s*</span>\s*<a href="(/[^"]+)"[^>]*>(.*?)</a>~s', $html, $matches, PREG_SET_ORDER)) {
            foreach ($matches as $m) {
                $items[] = [
                    'title' => self::cleanTitle($m[7]),
                    'url' => self::decodeUrl(self::SIKA_BASE . $m[6]),
                    'published_at' => "20$m[3]-$m[2]-$m[1] $m[4]:$m[5]:00",
                ];
            }
        }
        return $items;
    }

    /**
     * Bloc « Communiqués » de la page de cotation : documents PDF publiés par la société.
     * @return array<int, array{title: string, url: string, published_at: ?string}>
     */
    public static function parseSikaReleases(string $html): array {
        $items = [];
        if (preg_match_all('~<span class="sp1">\s*(\d{2})/(\d{2})/(\d{4})\s*</span>\s*<a class="lks" href="(/docs/[^"]+)"[^>]*>(.*?)</a>~s', $html, $matches, PREG_SET_ORDER)) {
            foreach ($matches as $m) {
                $items[] = [
                    'title' => self::cleanTitle($m[5]),
                    'url' => self::decodeUrl(self::SIKA_BASE . $m[4]),
                    'published_at' => "$m[3]-$m[2]-$m[1] 00:00:00",
                ];
            }
        }
        return $items;
    }

    /** @return array<int, array{title: string, url: string, published_at: ?string}> */
    public static function parseRss(string $xml): array {
        $previous = libxml_use_internal_errors(true);
        $feed = simplexml_load_string($xml);
        libxml_use_internal_errors($previous);
        $items = [];
        if ($feed === false || !isset($feed->channel->item)) {
            return $items;
        }
        foreach ($feed->channel->item as $item) {
            $url = trim((string) $item->link);
            $title = self::cleanTitle((string) $item->title);
            if ($url === '' || $title === '') {
                continue;
            }
            $time = strtotime((string) $item->pubDate);
            $items[] = ['title' => $title, 'url' => $url, 'published_at' => $time ? gmdate('Y-m-d H:i:s', $time) : null];
        }
        return $items;
    }

    /**
     * @param string[] $symbols sociétés cotées connues
     * @return string[] symboles cités dans le titre
     */
    public static function matchCompanies(string $title, array $symbols): array {
        $text = self::stripAccents($title);
        $found = [];
        foreach ($symbols as $symbol) {
            $pattern = self::ALIASES[$symbol] ?? null;
            // Le code de cotation lui-même, en majuscules, vaut toujours citation.
            if (preg_match('/\b' . preg_quote($symbol, '/') . '\b/', $text) || ($pattern !== null && preg_match('/' . str_replace('/', '\/', $pattern) . '/', $text))) {
                $found[] = $symbol;
            }
        }
        return $found;
    }

    /** @return string[] codes des facteurs de marché dont parle le titre */
    public static function matchFactors(string $title): array {
        $text = self::stripAccents($title);
        $found = [];
        foreach (self::FACTOR_KEYWORDS as $code => $pattern) {
            if (preg_match('/' . $pattern . '/i', $text)) {
                $found[] = $code;
            }
        }
        return $found;
    }

    public static function stripAccents(string $text): string {
        return strtr($text, [
            'à' => 'a', 'â' => 'a', 'ä' => 'a', 'ç' => 'c', 'é' => 'e', 'è' => 'e', 'ê' => 'e', 'ë' => 'e', 'î' => 'i', 'ï' => 'i',
            'ô' => 'o', 'ö' => 'o', 'ù' => 'u', 'û' => 'u', 'ü' => 'u', 'À' => 'A', 'Â' => 'A', 'Ç' => 'C', 'É' => 'E', 'È' => 'E',
            'Ê' => 'E', 'Î' => 'I', 'Ô' => 'O', 'Û' => 'U', '’' => "'", '‘' => "'", "\xC2\xA0" => ' ',
        ]);
    }

    private static function cleanTitle(string $html): string {
        return trim(preg_replace('/\s+/u', ' ', html_entity_decode(strip_tags($html), ENT_QUOTES | ENT_HTML5, 'UTF-8')));
    }

    /** @return array<string, array{id: int, name: string}> symbole => société */
    private function companies(): array {
        $rows = $this->crud->executeCustomQuery('SELECT id, symbol, name FROM companies WHERE active = 1') ?: [];
        $result = [];
        foreach ($rows as $row) {
            $result[$row['symbol']] = ['id' => (int) $row['id'], 'name' => $row['name']];
        }
        return $result;
    }

    /** @return int 1 si l'article est nouveau */
    private function store(string $source, array $item, array $companyIds): int {
        $pdo = $this->crud->getPdo();
        $hash = md5($item['url']);
        $existing = $pdo->prepare('SELECT id FROM market_news WHERE url_hash = ?');
        $existing->execute([$hash]);
        $id = $existing->fetchColumn();
        $isNew = $id === false;
        if ($isNew) {
            $pdo->prepare('INSERT INTO market_news (source, title, url, url_hash, published_at) VALUES (?, ?, ?, ?, ?)')
                ->execute([$source, mb_substr($item['title'], 0, 500), mb_substr($item['url'], 0, 700), $hash, $item['published_at']]);
            $id = $pdo->lastInsertId();
        } elseif ($item['published_at'] !== null && substr($item['published_at'], 11) !== '00:00:00') {
            // Article déjà connu par sa date seule : la liste de la valeur en donne l'heure.
            $pdo->prepare("UPDATE market_news SET published_at = ? WHERE id = ? AND (published_at IS NULL OR (TIME(published_at) = '00:00:00' AND DATE(published_at) = DATE(?)))")
                ->execute([$item['published_at'], $id, $item['published_at']]);
        }
        $link = $pdo->prepare('INSERT IGNORE INTO market_news_companies (news_id, company_id) VALUES (?, ?)');
        foreach ($companyIds as $companyId) {
            $link->execute([$id, $companyId]);
        }
        return $isNew ? 1 : 0;
    }
}
