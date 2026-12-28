#!/bin/bash
#
# Synchronisation quotidienne BRVM — pensé pour être lancé par launchd sur une
# machine "désignée" qui n'est pas forcément allumée pendant les heures de
# marché. Démarre MAMP si besoin (MySQL ne tourne pas tout seul par défaut),
# puis lance la synchro PHP (cotations + indices + indicateurs techniques).
#
# cron_sync_brvm.php refuse tout seul de tourner le week-end ou avant
# l'ouverture du marché (voir isMarketOpen()) — ce script n'a pas besoin de
# revérifier ces conditions, juste de s'assurer que MySQL est disponible.
#
# PHP_BIN dépend de l'installation MAMP locale (version PHP choisie) et diffère typiquement d'une machine de dev à
# l'autre. La valeur ci-dessous est une valeur par défaut ; pour
# l'adapter sans la modifier ici (et éviter les conflits git entre machines),
# crée un fichier "run_daily_sync.local.sh" à côté de ce script (voir
# run_daily_sync.local.sh.example) — il est ignoré par git et prioritaire.

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PHP_BIN="/Applications/MAMP/bin/php/php8.3.30/bin/php"

LOCAL_CONFIG="$(dirname "${BASH_SOURCE[0]}")/run_daily_sync.local.sh"
if [ -f "$LOCAL_CONFIG" ]; then
    source "$LOCAL_CONFIG"
fi

LOG_FILE="$PROJECT_DIR/logs/launchd_sync.log"

mkdir -p "$PROJECT_DIR/logs"

log() {
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1" >> "$LOG_FILE"
}

# Teste la connexion exacte de l'application (socket ou port, voir config.php) :
# tester un port saisi à la main a déjà arrêté la synchro sans qu'on le voie.
mysql_ready() {
    (cd "$PROJECT_DIR" && "$PHP_BIN" -r 'require "class/DbConnect.php"; new DbConnect();') >/dev/null 2>&1
}

log "=== Démarrage run_daily_sync.sh ==="

if ! mysql_ready; then
    log "MySQL injoignable, démarrage de MAMP..."
    open -a MAMP

    for i in $(seq 1 30); do
        sleep 2
        if mysql_ready; then
            log "MySQL prêt après $((i * 2))s"
            break
        fi
    done
fi

if ! mysql_ready; then
    log "ERREUR: MySQL toujours injoignable après 60s, abandon"
    exit 1
fi

# Bulletin officiel : cours définitifs, dividendes, PER, divisions et jours
# fériés. Une fois par séance, le soir, ou le lendemain si la machine était
# éteinte. Passe avant la synchro : après une interruption, lui seul connaît la
# vraie date d'une division d'actions.
BULLETIN_MARK="$PROJECT_DIR/logs/last_bulletin_import"
TARGET_DATE="$(date +%Y-%m-%d)"
[ "$(date +%H)" -ge 19 ] || TARGET_DATE="$(date -v-1d +%Y-%m-%d 2>/dev/null || date -d yesterday +%Y-%m-%d)"
if [ "$(cat "$BULLETIN_MARK" 2>/dev/null)" != "$TARGET_DATE" ]; then
    log "Import des bulletins officiels"
    if "$PHP_BIN" "$PROJECT_DIR/scripts/import_bulletin_history.php" >> "$LOG_FILE" 2>&1; then
        echo "$TARGET_DATE" > "$BULLETIN_MARK"
    else
        log "ERREUR: import des bulletins échoué, nouvel essai au prochain passage"
    fi
fi

"$PHP_BIN" "$PROJECT_DIR/cron_sync_brvm.php" >> "$LOG_FILE" 2>&1
EXIT_CODE=$?

log "=== Fin run_daily_sync.sh (code $EXIT_CODE) ==="
exit $EXIT_CODE
