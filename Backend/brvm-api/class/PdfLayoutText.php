<?php
/**
 * Texte d'un PDF avec ses colonnes, en PHP pur : remplace `pdftotext -layout`
 * là où l'hébergeur ne le propose pas (hébergement partagé). Prévu pour les
 * Bulletins Officiels de la Cote : texte numérique, non chiffré, compressé en
 * Flate. Un scan ou un PDF chiffré donne une exception, jamais un texte faux.
 *
 * Deux mots séparés par une espace ordinaire restent séparés par une espace ;
 * deux colonnes le sont par au moins deux, comme avec pdftotext : c'est ce que
 * lisent BulletinQuotesParser et BulletinOrderBookService.
 *
 * Compatible PHP 7.4. Nécessite zlib, présent partout.
 */
class PdfLayoutText {
    /** Largeur d'un caractère de la grille de sortie, en points. */
    private const CELL = 3.6;
    /** Écart, en part de la taille du texte, à partir duquel il y a une espace, puis une colonne. */
    private const SPACE_GAP = 0.13;
    private const COLUMN_GAP = 0.75;
    private const MAX_FORM_DEPTH = 6;

    /** @var array<int, string> numéro d'objet => contenu brut */
    private $objects = [];
    private $fonts = [];
    /** @var array<int, array{0: float, 1: float, 2: float, 3: float, 4: string}> x, y, largeur, taille, texte */
    private $pieces = [];

    public static function fromFile(string $path): string {
        $data = @file_get_contents($path);
        if ($data === false) {
            throw new RuntimeException('Fichier PDF illisible');
        }
        return self::fromString($data);
    }

    public static function fromString(string $data): string {
        $reader = new self();
        $reader->loadObjects($data);
        return $reader->text();
    }

    // ------------------------------------------------------------------
    // Structure du fichier
    // ------------------------------------------------------------------

    private function loadObjects(string $data): void {
        if (strncmp(ltrim($data), '%PDF-', 5) !== 0) {
            throw new RuntimeException('Ce fichier n’est pas un PDF');
        }
        $offset = 0;
        while (preg_match('/(?<!\d)(\d+)\s+\d+\s+obj\b/', $data, $m, PREG_OFFSET_CAPTURE, $offset)) {
            $start = $m[0][1] + strlen($m[0][0]);
            $end = strpos($data, 'endobj', $start);
            $stream = strpos($data, 'stream', $start);
            if ($stream !== false && ($end === false || $stream < $end)) {
                // « endobj » peut apparaître par hasard dans des données compressées : chercher après la fin du flux.
                $close = strpos($data, 'endstream', $stream);
                $end = $close === false ? false : strpos($data, 'endobj', $close);
            }
            if ($end === false) {
                $end = strlen($data);
            }
            $this->objects[(int) $m[1][0]] = substr($data, $start, $end - $start);
            $offset = min(strlen($data), $end);
        }
        if (preg_match('/\/Encrypt\s+\d+\s+\d+\s+R/', $data)) {
            throw new RuntimeException('PDF chiffré : lecture impossible');
        }
        // Objets regroupés et compressés (PDF 1.5 et plus).
        foreach ($this->objects as $object) {
            if (strpos(substr($object, 0, 300), '/ObjStm') === false) {
                continue;
            }
            $dict = $this->dictOf($object);
            $content = $this->streamOf($object);
            $first = (int) ($this->value($dict, 'First') ?? 0);
            $header = preg_split('/\s+/', trim(substr($content, 0, $first)));
            for ($i = 0; $i + 1 < count($header); $i += 2) {
                $next = isset($header[$i + 3]) ? $first + (int) $header[$i + 3] : strlen($content);
                $from = $first + (int) $header[$i + 1];
                $this->objects[(int) $header[$i]] = substr($content, $from, $next - $from);
            }
        }
    }

    private function dictOf(string $object): string {
        $stream = strpos($object, 'stream');
        return $stream === false ? $object : substr($object, 0, $stream);
    }

    private function streamOf(string $object): string {
        $start = strpos($object, 'stream');
        if ($start === false) {
            return '';
        }
        $dict = substr($object, 0, $start);
        $start += 6;
        if (substr($object, $start, 2) === "\r\n") {
            $start += 2;
        } elseif (in_array($object[$start] ?? '', ["\n", "\r"], true)) {
            $start++;
        }
        $end = strrpos($object, 'endstream');
        $raw = substr($object, $start, ($end === false ? strlen($object) : $end) - $start);
        if (strpos($dict, '/FlateDecode') === false) {
            return $raw;
        }
        // Décompression par morceaux : tolère les octets qui suivent parfois la fin des données.
        $context = inflate_init(ZLIB_ENCODING_DEFLATE);
        $decoded = @inflate_add($context, $raw, ZLIB_SYNC_FLUSH);
        return $decoded === false ? '' : $decoded;
    }

    /** Valeur brute d'une clé au premier niveau d'un dictionnaire. */
    private function value(string $dict, string $key): ?string {
        $dict = trim($dict);
        $length = strlen($dict);
        $i = strncmp($dict, '<<', 2) === 0 ? 2 : 0;
        while ($i < $length) {
            $name = $this->token($dict, $i);
            if ($name === null || $name === '>>') {
                return null;
            }
            $value = $this->token($dict, $i);
            // « 12 0 R » : une référence tient en trois mots.
            if ($value !== null && ctype_digit($value) && preg_match('/\G\s+(\d+)\s+R\b/', $dict, $m, 0, $i)) {
                $i += strlen($m[0]);
                $value .= " {$m[1]} R";
            }
            if ($name === "/$key") {
                return $value;
            }
        }
        return null;
    }

    /** Élément suivant d'un dictionnaire ; les dictionnaires et tableaux imbriqués sont rendus entiers. */
    private function token(string $s, int &$i): ?string {
        $i += strspn($s, " \t\r\n\f\0", $i);
        if ($i >= strlen($s)) {
            return null;
        }
        $start = $i;
        $two = substr($s, $i, 2);
        if ($two === '<<' || $s[$i] === '[') {
            $close = $two === '<<' ? '>>' : ']';
            $i += $two === '<<' ? 2 : 1;
            while (($inner = $this->token($s, $i)) !== null && $inner !== $close);
            return substr($s, $start, $i - $start);
        }
        if ($two === '>>') {
            $i += 2;
            return '>>';
        }
        if ($s[$i] === ']') {
            $i++;
            return ']';
        }
        if ($s[$i] === '(') {
            for ($depth = 0; $i < strlen($s); $i++) {
                if ($s[$i] === '\\') {
                    $i++;
                } elseif ($s[$i] === '(') {
                    $depth++;
                } elseif ($s[$i] === ')' && --$depth === 0) {
                    $i++;
                    break;
                }
            }
            return substr($s, $start, $i - $start);
        }
        if ($s[$i] === '<') {
            $end = strpos($s, '>', $i);
            $i = $end === false ? strlen($s) : $end + 1;
            return substr($s, $start, $i - $start);
        }
        $i += max(1, 1 + strcspn($s, " \t\r\n\f\0/<>[]()", $i + 1));
        return substr($s, $start, $i - $start);
    }

    /** Suit une référence « 12 0 R » jusqu'à l'objet ; rend la valeur telle quelle sinon. */
    private function resolve(?string $value): ?string {
        for ($i = 0; $i < 10 && $value !== null && preg_match('/^\s*(\d+)\s+\d+\s+R\s*$/', $value, $m); $i++) {
            $value = $this->objects[(int) $m[1]] ?? null;
        }
        return $value;
    }

    private function get(string $dict, string $key): ?string {
        return $this->resolve($this->value($dict, $key));
    }

    /** @return string[] éléments d'un tableau, références non suivies */
    private function items(?string $array): array {
        if ($array === null) {
            return [];
        }
        if (preg_match('/^\s*\d+\s+\d+\s+R\s*$/', $array)) {
            return [$array];
        }
        $array = trim($array);
        $items = [];
        $i = 1;
        while (($token = $this->token($array, $i)) !== null && $token !== ']') {
            if ($token === 'R' && count($items) >= 2) {
                $generation = array_pop($items);
                $token = array_pop($items) . " $generation R";
            }
            $items[] = $token;
        }
        return $items;
    }

    /** @return array<int, array{dict: string, resources: string, rotate: int}> pages dans l'ordre */
    private function pages(string $node, string $resources, int $rotate, int $depth = 0): array {
        $resources = $this->get($node, 'Resources') ?? $resources;
        $rotate = (int) ($this->get($node, 'Rotate') ?? $rotate);
        $kids = $this->get($node, 'Kids');
        if ($kids === null || $depth > 20) {
            return [['dict' => $node, 'resources' => $resources, 'rotate' => $rotate]];
        }
        $pages = [];
        foreach ($this->items($kids) as $kid) {
            $child = $this->resolve($kid);
            if ($child !== null) {
                $pages = array_merge($pages, $this->pages($child, $resources, $rotate, $depth + 1));
            }
        }
        return $pages;
    }

    private function text(): string {
        $root = null;
        foreach ($this->objects as $object) {
            if (preg_match('/\/Type\s*\/Catalog\b/', substr($object, 0, 2000))) {
                $root = $this->get($object, 'Pages');
            }
        }
        if ($root === null) {
            throw new RuntimeException('Structure du PDF non reconnue');
        }
        $output = [];
        foreach ($this->pages($root, '<<>>', 0) as $page) {
            $this->pieces = [];
            $content = '';
            $contents = $this->value($page['dict'], 'Contents');
            $resolved = $this->resolve($contents);
            foreach ($resolved !== null && ltrim($resolved)[0] === '[' ? $this->items($resolved) : [$contents] as $part) {
                $content .= $this->streamOf((string) $this->resolve($part)) . "\n";
            }
            $this->run($content, $page['resources'], [1, 0, 0, 1, 0, 0]);
            $output[] = $this->layout((($page['rotate'] % 360) + 360) % 360);
        }
        $text = implode("\f", $output) . "\f";
        if (trim($text, " \t\r\n\f") === '') {
            throw new RuntimeException('Aucun texte dans ce PDF (document scanné ?)');
        }
        return $text;
    }

    // ------------------------------------------------------------------
    // Contenu des pages
    // ------------------------------------------------------------------

    private static function multiply(array $a, array $b): array {
        return [
            $a[0] * $b[0] + $a[1] * $b[2], $a[0] * $b[1] + $a[1] * $b[3],
            $a[2] * $b[0] + $a[3] * $b[2], $a[2] * $b[1] + $a[3] * $b[3],
            $a[4] * $b[0] + $a[5] * $b[2] + $b[4], $a[4] * $b[1] + $a[5] * $b[3] + $b[5],
        ];
    }

    /** Exécute les seules instructions qui déplacent ou écrivent du texte. */
    private function run(string $content, string $resources, array $matrix, int $depth = 0): void {
        $fontDict = $this->get($resources, 'Font') ?? '<<>>';
        $forms = $this->get($resources, 'XObject') ?? '<<>>';
        $state = ['ctm' => $matrix, 'font' => null, 'size' => 0.0, 'char' => 0.0, 'word' => 0.0, 'scale' => 1.0, 'leading' => 0.0];
        $stack = [];
        $text = $line = [1, 0, 0, 1, 0, 0];
        $args = [];
        $i = 0;
        while (($token = $this->token($content, $i)) !== null) {
            $first = $token[0];
            if ($first === '/' || $first === '(' || $first === '[' || $first === '<' || $first === '+' || $first === '-' || $first === '.' || ctype_digit($first)) {
                $args[] = $token;
                continue;
            }
            $n = count($args);
            $move = null;
            $shown = null;
            switch ($token) {
                case 'q': $stack[] = $state; break;
                case 'Q': $state = array_pop($stack) ?? $state; break;
                case 'cm': if ($n >= 6) $state['ctm'] = self::multiply(array_map('floatval', array_slice($args, -6)), $state['ctm']); break;
                case 'BT': $text = $line = [1, 0, 0, 1, 0, 0]; break;
                case 'Tf':
                    if ($n >= 2) {
                        $state['font'] = $this->font($fontDict, substr($args[$n - 2], 1));
                        $state['size'] = (float) $args[$n - 1];
                    }
                    break;
                case 'Tc': $state['char'] = (float) ($args[$n - 1] ?? 0); break;
                case 'Tw': $state['word'] = (float) ($args[$n - 1] ?? 0); break;
                case 'Tz': $state['scale'] = (float) ($args[$n - 1] ?? 100) / 100; break;
                case 'TL': $state['leading'] = (float) ($args[$n - 1] ?? 0); break;
                case 'TD': $state['leading'] = -(float) ($args[$n - 1] ?? 0); // puis comme Td
                case 'Td': if ($n >= 2) $move = [(float) $args[$n - 2], (float) $args[$n - 1]]; break;
                case 'T*': $move = [0, -$state['leading']]; break;
                case 'Tm': if ($n >= 6) $text = $line = array_map('floatval', array_slice($args, -6)); break;
                case 'Tj': $shown = $args[$n - 1] ?? null; break;
                case "'": case '"': $move = [0, -$state['leading']]; $shown = $args[$n - 1] ?? null; break;
                case 'TJ': $shown = $args[$n - 1] ?? null; break;
                case 'Do':
                    $form = $depth < self::MAX_FORM_DEPTH && $n ? $this->get($forms, substr($args[$n - 1], 1)) : null;
                    if ($form !== null && preg_match('/\/Subtype\s*\/Form\b/', $this->dictOf($form))) {
                        $dict = $this->dictOf($form);
                        $own = $this->items($this->get($dict, 'Matrix'));
                        $this->run($this->streamOf($form), $this->get($dict, 'Resources') ?? $resources, count($own) === 6 ? self::multiply(array_map('floatval', $own), $state['ctm']) : $state['ctm'], $depth + 1);
                    }
                    break;
                case 'BI':
                    // Image dans le contenu : ses octets ne sont pas des instructions.
                    $end = preg_match('/\sEI\s/', $content, $m, PREG_OFFSET_CAPTURE, $i) ? $m[0][1] + 3 : strlen($content);
                    $i = $end;
                    break;
            }
            if ($move !== null) {
                $text = $line = self::multiply([1, 0, 0, 1, $move[0], $move[1]], $line);
            }
            if ($shown !== null && $state['font'] !== null) {
                $text = $this->show($shown, $state, $text);
            }
            $args = [];
        }
    }

    /** Écrit une chaîne (Tj) ou une suite de chaînes et de décalages (TJ) ; rend la position après le texte. */
    private function show(string $shown, array $state, array $text): array {
        foreach ($shown[0] === '[' ? $this->items($shown) : [$shown] as $item) {
            if ($item[0] !== '(' && $item[0] !== '<') {
                $text = self::multiply([1, 0, 0, 1, -(float) $item / 1000 * $state['size'] * $state['scale'], 0], $text);
                continue;
            }
            $bytes = $item[0] === '(' ? self::literal($item) : (string) @hex2bin(str_pad($hex = preg_replace('/[^0-9A-Fa-f]/', '', $item), strlen($hex) + strlen($hex) % 2, '0'));
            foreach (str_split($bytes, $state['font']['bytes']) as $code) {
                if ($code === '') {
                    continue;
                }
                $number = $state['font']['bytes'] === 2 ? (strlen($code) === 2 ? unpack('n', $code)[1] : ord($code)) : ord($code);
                $char = $state['font']['map'][$number] ?? '';
                $width = ($state['font']['widths'][$number] ?? $state['font']['default']) / 1000 * $state['size'];
                $place = self::multiply($text, $state['ctm']);
                $advance = ($width + $state['char'] + ($state['font']['bytes'] === 1 && $number === 32 ? $state['word'] : 0)) * $state['scale'];
                if (trim($char, " \u{00A0}") !== '') {
                    // Vecteur d'avance dans la page : donne le sens d'écriture et la largeur réelle.
                    $this->pieces[] = [$place[4], $place[5], $width * $state['scale'] * $place[0], $width * $state['scale'] * $place[1], $state['size'] * hypot($place[2], $place[3]), $char];
                }
                $text = self::multiply([1, 0, 0, 1, $advance, 0], $text);
            }
        }
        return $text;
    }

    private static function literal(string $token): string {
        $escapes = ['n' => "\n", 'r' => "\r", 't' => "\t", 'b' => "\x08", 'f' => "\f"];
        return preg_replace_callback('/\\\\(\r\n|[0-7]{1,3}|.)/s', function ($m) use ($escapes) {
            if (ctype_digit($m[1])) {
                return chr(octdec($m[1]) & 255);
            }
            return $m[1] === "\n" || $m[1] === "\r" || $m[1] === "\r\n" ? '' : ($escapes[$m[1]] ?? $m[1]);
        }, substr($token, 1, -1));
    }

    // ------------------------------------------------------------------
    // Polices
    // ------------------------------------------------------------------

    /** @return array{bytes: int, map: array<int, string>, widths: array<int, float>, default: float}|null */
    private function font(string $fontDict, string $name): ?array {
        $reference = $this->value($fontDict, $name);
        if ($reference === null) {
            return null;
        }
        if (isset($this->fonts[$reference])) {
            return $this->fonts[$reference];
        }
        $dict = (string) $this->resolve($reference);
        $composite = $this->get($dict, 'Subtype') === '/Type0';
        $widths = [];
        $default = 500.0;
        if ($composite) {
            $descendant = (string) $this->resolve($this->items($this->get($dict, 'DescendantFonts'))[0] ?? null);
            $default = (float) ($this->get($descendant, 'DW') ?? 1000);
            $list = $this->items($this->get($descendant, 'W'));
            for ($i = 0; $i + 1 < count($list);) {
                $from = (int) $list[$i];
                $next = trim((string) $this->resolve($list[$i + 1]));
                if ($next !== '' && $next[0] === '[') {
                    foreach ($this->items($next) as $k => $width) {
                        $widths[$from + $k] = (float) $width;
                    }
                    $i += 2;
                } else {
                    for ($code = $from; $code <= min((int) $next, $from + 65535); $code++) {
                        $widths[$code] = (float) ($list[$i + 2] ?? $default);
                    }
                    $i += 3;
                }
            }
        } else {
            $firstChar = (int) ($this->get($dict, 'FirstChar') ?? 0);
            foreach ($this->items($this->get($dict, 'Widths')) as $k => $width) {
                $widths[$firstChar + $k] = (float) $this->resolve($width);
            }
        }

        $map = [];
        if (!$composite) {
            $encoding = (string) $this->get($dict, 'Encoding');
            $charset = strpos($encoding, 'MacRoman') !== false ? 'MACINTOSH' : 'CP1252';
            for ($code = 32; $code < 256; $code++) {
                $map[$code] = (string) @iconv($charset, 'UTF-8', chr($code));
            }
        }
        $unicode = $this->get($dict, 'ToUnicode');
        if ($unicode !== null) {
            $map = self::unicodeMap($this->streamOf($unicode)) + $map;
        }
        return $this->fonts[$reference] = ['bytes' => $composite ? 2 : 1, 'map' => $map, 'widths' => $widths, 'default' => $default];
    }

    /** @return array<int, string> code => caractère(s) */
    private static function unicodeMap(string $cmap): array {
        $utf8 = function (string $hex): string { return (string) @iconv('UTF-16BE', 'UTF-8', (string) @hex2bin($hex)); };
        $map = [];
        preg_match_all('/beginbfchar(.*?)endbfchar/s', $cmap, $blocks);
        foreach ($blocks[1] as $block) {
            preg_match_all('/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/', $block, $pairs, PREG_SET_ORDER);
            foreach ($pairs as $p) {
                $map[hexdec($p[1])] = $utf8($p[2]);
            }
        }
        preg_match_all('/beginbfrange(.*?)endbfrange/s', $cmap, $blocks);
        foreach ($blocks[1] as $block) {
            preg_match_all('/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(?:<([0-9A-Fa-f]+)>|\[(.*?)\])/s', $block, $ranges, PREG_SET_ORDER);
            foreach ($ranges as $r) {
                $from = hexdec($r[1]);
                $to = min(hexdec($r[2]), $from + 65535);
                if (isset($r[4])) {
                    preg_match_all('/<([0-9A-Fa-f]+)>/', $r[4], $list);
                    foreach ($list[1] as $k => $hex) {
                        $map[$from + $k] = $utf8($hex);
                    }
                    continue;
                }
                $prefix = substr($r[3], 0, -4);
                $start = hexdec(substr($r[3], -4));
                for ($code = $from; $code <= $to; $code++) {
                    $map[$code] = $utf8($prefix . sprintf('%04X', $start + $code - $from));
                }
            }
        }
        return $map;
    }

    // ------------------------------------------------------------------
    // Mise en page
    // ------------------------------------------------------------------

    /** Remet les caractères en lignes, de haut en bas, avec leurs colonnes. */
    private function layout(int $rotate): string {
        $chars = [];
        foreach ($this->pieces as $piece) {
            list($x, $y, $dx, $dy, $size, $char) = $piece;
            // Page tournée à l'affichage : on se place dans le sens de lecture.
            if ($rotate === 90) {
                list($x, $y, $dx, $dy) = [$y, -$x, $dy, -$dx];
            } elseif ($rotate === 180) {
                list($x, $y, $dx, $dy) = [-$x, -$y, -$dx, -$dy];
            } elseif ($rotate === 270) {
                list($x, $y, $dx, $dy) = [-$y, $x, -$dy, $dx];
            }
            // Texte vertical ou oblique : hors des tableaux.
            if ($dx <= 0 || abs($dy) > $dx * 0.2) {
                continue;
            }
            $chars[] = [$x, $y, $dx, $size, $char];
        }
        if (!$chars) {
            return '';
        }
        usort($chars, function ($a, $b) { return $b[1] <=> $a[1]; });
        $lines = [];
        foreach ($chars as $c) {
            $last = count($lines) - 1;
            if ($last >= 0 && $lines[$last]['y'] - $c[1] < max(0.6, min($lines[$last]['size'], $c[3]) * 0.35)) {
                $lines[$last]['chars'][] = $c;
            } else {
                $lines[] = ['y' => $c[1], 'size' => $c[3], 'chars' => [$c]];
            }
        }

        $left = min(array_column($chars, 0));
        $output = [];
        foreach ($lines as $line) {
            usort($line['chars'], function ($a, $b) { return $a[0] <=> $b[0]; });
            $text = '';
            $length = 0;
            $end = null;
            $previous = null;
            foreach ($line['chars'] as $c) {
                // Faux gras : le même caractère écrit deux fois presque au même endroit.
                if ($previous !== null && $previous[4] === $c[4] && $c[0] - $previous[0] < $c[2] * 0.3) {
                    continue;
                }
                $spaces = 0;
                if ($end === null || $c[0] - $end > $c[3] * self::COLUMN_GAP) {
                    $spaces = max($end === null ? 0 : 2, (int) round(($c[0] - $left) / self::CELL) - $length);
                } elseif ($c[0] - $end > $c[3] * self::SPACE_GAP) {
                    $spaces = 1;
                }
                $text .= str_repeat(' ', $spaces) . $c[4];
                $length += $spaces + mb_strlen($c[4], 'UTF-8');
                $end = $c[0] + $c[2];
                $previous = $c;
            }
            $output[] = $text;
        }
        return implode("\n", $output) . "\n";
    }
}
