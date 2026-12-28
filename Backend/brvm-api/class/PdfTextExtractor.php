<?php
/**
 * Extraction de texte depuis un PDF.
 *
 * Méthodes essayées dans l'ordre :
 *   1. `pdftotext` (poppler) — instantané, mais ne lit que la couche de texte
 *      numérique d'un PDF (rien pour un scan papier).
 *   2. API OCR Python (Backend/ocr-service) — relit la page scannée avec sa
 *      mise en page (titres, tableaux) plutôt qu'un bloc de texte plat ; bien
 *      meilleure sur les rapports financiers scannés que le tesseract brut
 *      ci-dessous. Silencieuse pour l'appelant : si le service n'est pas
 *      démarré, on bascule sur l'étape suivante sans qu'il s'en aperçoive.
 *   3. OCR local via `tesseract` (+ `pdftoppm` pour rasteriser les pages) —
 *      filet de sécurité si le service Python est absent de la machine.
 *
 * Installation (macOS): `brew install poppler tesseract tesseract-lang`
 */
class PdfTextExtractor {
    // Au-dessous, un texte natif est traité comme absent (voir extractNativeText).
    const MIN_NATIVE_TEXT_CHARS = 150;
    // Au-dessous, une page est considérée comme scannée (numéro de page, tampon...).
    const MIN_PAGE_CHARS = 50;

    private $pdftotextPath;
    private $pdftoppmPath;
    private $tesseractPath;
    private $ocrLanguage;
    private $ocrDpi;
    private $ocrServiceUrl;

    public function __construct($ocrLanguage = 'fra', $ocrDpi = 200) {
        $this->pdftotextPath = $this->detectBinary('pdftotext');
        $this->pdftoppmPath = $this->detectBinary('pdftoppm');
        $this->tesseractPath = $this->detectBinary('tesseract');
        $this->ocrLanguage = $ocrLanguage;
        $this->ocrDpi = $ocrDpi;
        $this->ocrServiceUrl = rtrim((string) (getenv('OCR_SERVICE_URL') ?: 'http://127.0.0.1:8077'), '/');
    }

    public function isAvailable() {
        return $this->pdftotextPath !== null;
    }

    public function isOcrAvailable() {
        return $this->pdftoppmPath !== null && $this->tesseractPath !== null;
    }

    /**
     * Extrait le texte d'un PDF local : texte natif d'abord, puis repli OCR
     * si le PDF n'a pas de couche de texte exploitable (scan/image).
     *
     * @return array{success: bool, text: ?string, error: ?string, method: ?string}
     */
    public function extract($pdfPath) {
        if (!is_file($pdfPath)) {
            return ['success' => false, 'text' => null, 'error' => "Fichier introuvable: $pdfPath", 'method' => null];
        }

        if ($this->isAvailable()) {
            $native = $this->extractNativeText($pdfPath);
            if ($native['success']) {
                $completed = $this->readScannedPages($pdfPath, $native['pages']);
                unset($native['pages']);
                return $completed !== null
                    ? ['success' => true, 'text' => $completed, 'error' => null, 'method' => 'ocr']
                    : array_merge($native, ['method' => 'text']);
            }
        } else {
            $native = ['error' => "pdftotext introuvable (installer poppler: brew install poppler)"];
        }

        // Tenté même sans tesseract/pdftoppm en local : le service Python
        // (extractWithOcr) peut très bien tourner seul sur cette machine.
        $ocr = $this->extractWithOcr($pdfPath);
        if ($ocr['success']) {
            return array_merge($ocr, ['method' => 'ocr']);
        }

        return [
            'success' => false,
            'text' => null,
            'error' => "Texte natif: {$native['error']} | OCR: {$ocr['error']}",
            'method' => null,
        ];
    }

    /**
     * Texte natif via pdftotext (rapide, mais rien sur un PDF scanné)
     */
    private function extractNativeText($pdfPath) {
        $tmpTxt = tempnam(sys_get_temp_dir(), 'brvm_pdf_') . '.txt';

        $cmd = escapeshellcmd($this->pdftotextPath) . ' -layout ' . escapeshellarg($pdfPath) . ' ' . escapeshellarg($tmpTxt) . ' 2>&1';

        $output = [];
        $exitCode = 0;
        exec($cmd, $output, $exitCode);

        if ($exitCode !== 0 || !is_file($tmpTxt)) {
            @unlink($tmpTxt);
            return ['success' => false, 'text' => null, 'error' => "pdftotext a échoué (code $exitCode): " . implode(' ', $output)];
        }

        $text = file_get_contents($tmpTxt);
        @unlink($tmpTxt);
        $pages = explode("\f", $text);
        array_pop($pages); // pdftotext termine chaque page par un \f

        // pdftotext insère un saut de page (\f) même quand une page ne contient
        // aucun texte (cas des PDF scannés) : un résultat composé uniquement de
        // \f/espaces n'est PAS un texte exploitable, même si non vide.
        $text = str_replace("\f", "\n\n", trim($text));

        // Seuil volontairement plus strict que isMeaningful() (20 car.) : un
        // PDF scanné porte souvent un tampon/mention légale ("Classification:
        // Internal", 24 car. utiles) capté par pdftotext — ce n'est pas un
        // texte exploitable mais ça passait le seuil de 20, ce qui empêchait
        // l'OCR de se déclencher et stockait ce tampon comme contenu du
        // rapport (cas constaté : rapport BICI CI 1er trimestre 2022).
        $meaningfulLength = strlen(trim(preg_replace('/\s+/u', '', $text)));
        if ($meaningfulLength < self::MIN_NATIVE_TEXT_CHARS) {
            return ['success' => false, 'text' => null, 'error' => "Aucun texte natif exploitable (PDF probablement scanné/image, ou page de garde)"];
        }

        return ['success' => true, 'text' => $text, 'error' => null, 'pages' => $pages];
    }

    /**
     * Beaucoup de rapports mêlent une page de garde ou un communiqué en texte
     * et des états financiers scannés : on lit par OCR les seules pages sans
     * texte et on les remet à leur place. Null si rien n'a été ajouté.
     */
    private function readScannedPages($pdfPath, array $pages) {
        if (!$this->isOcrAvailable()) {
            return null;
        }
        $added = false;
        foreach ($pages as $i => $page) {
            if (strlen(preg_replace('/\s+/', '', $page)) >= self::MIN_PAGE_CHARS) {
                continue;
            }
            $tmpDir = sys_get_temp_dir() . '/brvm_ocr_' . uniqid('', true);
            mkdir($tmpDir, 0755, true);
            $number = $i + 1;
            exec(escapeshellcmd($this->pdftoppmPath) . ' -r ' . (int) $this->ocrDpi . " -f $number -l $number -png "
                . escapeshellarg($pdfPath) . ' ' . escapeshellarg("$tmpDir/page") . ' 2>&1');
            $image = (glob("$tmpDir/page*.png") ?: [null])[0];
            $text = $image !== null ? trim((string) $this->ocrImage($image)) : '';
            $this->cleanupDir($tmpDir);
            if ($this->isMeaningful($text)) {
                $pages[$i] = trim($page) === '' ? $text : rtrim($page) . "\n\n" . $text;
                $added = true;
            }
        }
        return $added ? trim(implode("\n\n", $pages)) : null;
    }

    /**
     * OCR : API Python d'abord (meilleure qualité), repli local sinon.
     *
     * @return array{success: bool, text: ?string, error: ?string}
     */
    private function extractWithOcr($pdfPath) {
        $python = $this->extractWithPythonService($pdfPath);
        if ($python !== null && $python['success']) {
            return $python;
        }

        $local = $this->isOcrAvailable()
            ? $this->extractWithLocalOcr($pdfPath)
            : ['success' => false, 'text' => null, 'error' => "tesseract/pdftoppm absents localement (installer: brew install tesseract tesseract-lang poppler)"];

        if ($local['success']) {
            return $local;
        }

        $pythonError = $python !== null ? $python['error'] : "service injoignable ({$this->ocrServiceUrl})";
        return [
            'success' => false,
            'text' => null,
            'error' => "OCR Python: $pythonError | OCR local: {$local['error']}",
        ];
    }

    /**
     * Interroge l'API OCR Python (Backend/ocr-service). Renvoie null quand le
     * service n'est tout simplement pas joignable (non démarré) — ce cas doit
     * rester silencieux, c'est le signal pour basculer sur le repli local sans
     * remonter d'erreur bruyante à l'appelant.
     *
     * @return array{success: bool, text: ?string, error: ?string}|null
     */
    private function extractWithPythonService($pdfPath) {
        if (!function_exists('curl_init')) {
            return null;
        }

        $ch = curl_init($this->ocrServiceUrl . '/extract');
        curl_setopt($ch, CURLOPT_POST, true);
        curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
        curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 2);
        curl_setopt($ch, CURLOPT_TIMEOUT, 30);
        curl_setopt($ch, CURLOPT_POSTFIELDS, [
            'file' => new CURLFile($pdfPath, 'application/pdf', basename($pdfPath)),
            'lang' => $this->ocrLanguage,
        ]);
        $response = curl_exec($ch);
        $errno = curl_errno($ch);
        $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);

        // Service non démarré / inaccessible : repli silencieux, pas une erreur.
        if ($errno !== 0) {
            return null;
        }
        if ($httpCode !== 200) {
            return ['success' => false, 'text' => null, 'error' => "service OCR Python: HTTP $httpCode"];
        }

        $data = json_decode((string) $response, true);
        if (!is_array($data)) {
            return ['success' => false, 'text' => null, 'error' => "service OCR Python: réponse invalide"];
        }

        if (isset($data['mode']) && $data['mode'] === 'asynchrone' && !empty($data['job_id'])) {
            return $this->pollPythonJob($data['job_id']);
        }

        $text = isset($data['text']) ? trim((string) $data['text']) : '';
        if (!$this->isMeaningful($text)) {
            return ['success' => false, 'text' => null, 'error' => "service OCR Python: aucun texte exploitable"];
        }
        return ['success' => true, 'text' => $text, 'error' => null];
    }

    /**
     * Attend la fin d'une tâche OCR asynchrone (rapports de plus de 3 pages).
     * Le polling bloque la requête HTTP en cours, comme le faisait déjà l'OCR
     * local avant cette intégration : ces appels sont de toute façon lents.
     */
    private function pollPythonJob($jobId) {
        $deadline = time() + 240;
        while (time() < $deadline) {
            sleep(2);

            $ch = curl_init($this->ocrServiceUrl . '/jobs/' . rawurlencode($jobId));
            curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
            curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 2);
            curl_setopt($ch, CURLOPT_TIMEOUT, 10);
            $response = curl_exec($ch);
            $errno = curl_errno($ch);
            curl_close($ch);

            if ($errno !== 0 || $response === false) {
                return ['success' => false, 'text' => null, 'error' => "service OCR Python: perdu pendant le suivi de la tâche"];
            }

            $job = json_decode((string) $response, true);
            if (!is_array($job) || !isset($job['status'])) {
                continue;
            }

            if ($job['status'] === 'termine') {
                $text = isset($job['result']['text']) ? trim((string) $job['result']['text']) : '';
                if (!$this->isMeaningful($text)) {
                    return ['success' => false, 'text' => null, 'error' => "service OCR Python: tâche terminée sans texte exploitable"];
                }
                return ['success' => true, 'text' => $text, 'error' => null];
            }

            if ($job['status'] === 'echec' || $job['status'] === 'annule') {
                $detail = isset($job['error']) && $job['error'] ? $job['error'] : $job['status'];
                return ['success' => false, 'text' => null, 'error' => "service OCR Python: tache $detail"];
            }
            // 'en_attente' / 'en_cours' : on continue d'attendre.
        }

        return ['success' => false, 'text' => null, 'error' => "service OCR Python: delai de suivi depasse (4 min)"];
    }

    /**
     * Repli local : rasterise chaque page en image (pdftoppm) puis la fait lire par tesseract
     */
    private function extractWithLocalOcr($pdfPath) {
        $tmpDir = sys_get_temp_dir() . '/brvm_ocr_' . uniqid();
        mkdir($tmpDir, 0755, true);
        $prefix = $tmpDir . '/page';

        $rasterCmd = escapeshellcmd($this->pdftoppmPath)
            . ' -r ' . (int) $this->ocrDpi
            . ' -png '
            . escapeshellarg($pdfPath) . ' '
            . escapeshellarg($prefix) . ' 2>&1';

        $output = [];
        $exitCode = 0;
        exec($rasterCmd, $output, $exitCode);

        $pages = glob($tmpDir . '/page-*.png');
        sort($pages, SORT_NATURAL);

        if ($exitCode !== 0 || empty($pages)) {
            $this->cleanupDir($tmpDir);
            return ['success' => false, 'text' => null, 'error' => "pdftoppm a échoué (code $exitCode): " . implode(' ', $output)];
        }

        $pageTexts = [];
        foreach ($pages as $pageImage) {
            $ocrText = $this->ocrImage($pageImage);
            if ($ocrText !== null) {
                $pageTexts[] = trim($ocrText);
            }
        }

        $this->cleanupDir($tmpDir);

        $text = trim(implode("\n\n", array_filter($pageTexts)));

        if (!$this->isMeaningful($text)) {
            return ['success' => false, 'text' => null, 'error' => "OCR n'a détecté aucun texte exploitable sur " . count($pages) . " page(s)"];
        }

        return ['success' => true, 'text' => $text, 'error' => null];
    }

    private function ocrImage($imagePath) {
        // tesseract ajoute lui-même ".txt" au nom de sortie qu'on lui donne
        $outBase = tempnam(sys_get_temp_dir(), 'brvm_ocr_out_');
        @unlink($outBase);

        $cmd = escapeshellcmd($this->tesseractPath) . ' '
            . escapeshellarg($imagePath) . ' '
            . escapeshellarg($outBase) . ' '
            . '-l ' . escapeshellarg($this->ocrLanguage) . ' '
            . '--psm 3 2>&1';

        exec($cmd, $output, $exitCode);

        $outFile = $outBase . '.txt';
        $text = is_file($outFile) ? file_get_contents($outFile) : null;
        @unlink($outFile);

        return $text;
    }

    private function isMeaningful($text) {
        $meaningfulLength = strlen(trim(preg_replace('/\s+/u', '', $text)));
        return $meaningfulLength >= 20;
    }

    private function cleanupDir($dir) {
        foreach (glob($dir . '/*') ?: [] as $file) {
            @unlink($file);
        }
        @rmdir($dir);
    }

    private function detectBinary($name) {
        $candidates = ["/opt/homebrew/bin/$name", "/usr/local/bin/$name", "/usr/bin/$name"];

        foreach ($candidates as $path) {
            if (is_executable($path)) {
                return $path;
            }
        }

        $which = trim((string) shell_exec("command -v $name 2>/dev/null"));
        return $which !== '' ? $which : null;
    }
}
