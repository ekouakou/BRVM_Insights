# Synchronisation automatique intrajournalière (launchd)

Ce document explique comment automatiser `cron_sync_brvm.php` sur macOS avec
**launchd** (pas un vrai `crontab`), et pourquoi.

Les cours sur `brvm.org/fr/cours-actions/0` évoluent en cours de séance : le
job se déclenche donc toutes les 15 minutes pendant les heures de marché
(08:30-16:00 + 1h de marge, lundi-vendredi), pas une seule fois par jour.
`cron_sync_brvm.php` filtre lui-même les déclenchements hors de cette fenêtre
(`isMarketOpen()`), donc le déclencheur peut se réveiller sans risque même en
dehors des heures de bourse (retour immédiat, aucune requête vers brvm.org).

## Pourquoi launchd et pas un simple crontab

- Un `crontab` classique ne se déclenche que si la machine est **allumée et
  réveillée** à l'heure prévue. Sur un laptop qu'on ferme le soir, c'est peu
  fiable.
- `launchd` (le système natif macOS) permet en plus de relancer la tâche
  **à l'ouverture de session** (`RunAtLoad`), en complément du déclenchement
  périodique — utile pour rattraper un passage manqué si la machine vient de
  s'allumer.
- MySQL (via MAMP) ne démarre pas tout seul au boot : il faut donc que le job
  sache démarrer MAMP lui-même si besoin, avant de lancer la synchro PHP.

## Principe : une seule "machine désignée"

Si tu travailles sur plusieurs machines, **ne mets ce cron que sur une seule**
(celle le plus souvent allumée pendant les heures de marché, ex: le poste du
bureau — une machine éteinte en journée ne peut pas capter les mouvements
intrajournaliers).
Chaque MAMP a sa propre base MySQL locale — répartir le cron sur plusieurs
machines fragmenterait l'historique au lieu de le compléter. Les autres
machines restent des environnements de dev/test avec une base locale qu'on
peut resynchroniser ponctuellement (dump SQL) si besoin.

## Fichiers concernés

| Fichier | Rôle |
|---|---|
| `cron_sync_brvm.php` | Script de synchro (cotations + indices + indicateurs techniques) |
| `class/DocumentHarvestService.php` | Appelé par `cron_sync_brvm.php`, y compris hors séance : repère sur brvm.org les nouveaux bulletins officiels (page relue toutes les 2 h) et les nouveaux rapports des sociétés (2 sociétés par passage, à tour de rôle), puis télécharge le PDF et en extrait le texte. Ne télécharge que les documents des 30 derniers jours ; un document en échec n'est pas retenté (bouton « Traiter » de l'écran). Réglages : constantes `BULLETINS_*` et `REPORTS_*` en tête de `cron_sync_brvm.php` |
| `class/SectorLeaderService.php` | Après chaque synchro des cours : compare les sociétés de chaque secteur (séance, 5, 21 et 63 séances, dividendes inclus), désigne la plus performante et note les changements de tête (tables `sector_rankings` et `sector_leader_changes`, écran « Leaders par secteur ») |
| `class/SectorLeaderHistory.php` | Juste après : enregistre la note de chaque société à cette séance (table `sector_score_history`, onglet « Historique »). Le premier passage reconstitue tout le passé à partir des cours ; ensuite seules les séances nouvelles ou corrigées sont calculées |
| `class/InvestorProfileService.php` | Juste après : choisit les sociétés adaptées à chaque profil d'investisseur (rente, rendement, croissance, bonnes affaires, trading, prudent) et note les entrées et sorties (tables `investor_profile_rankings` et `investor_profile_changes`, écran « Profils d'investisseur »). Règles et poids : `class/InvestorProfileRules.php` |
| `scripts/run_daily_sync.sh` | Wrapper : démarre MAMP si besoin puis lance la synchro, avec logs |
| `class/BulletinHistoryImporter.php` | Appelé par `cron_sync_brvm.php`, y compris hors séance : importe les chiffres du bulletin officiel (cours définitifs, dividendes nets, PER, rendement, indices, carnet, divisions, jours fériés). Attendu chaque soir de bourse après 19 h ; tant qu'il n'est pas publié, nouvel essai toutes les heures au plus. Après une interruption, rattrape 21 jours par passage. Sans IA et sans rien à installer : `pdftotext` est utilisé s'il existe, sinon `class/PdfLayoutText.php` lit le PDF en PHP. Suivi : lignes « Bulletin officiel » de `logs/sync_cron.log` |
| `scripts/import_bulletin_history.php` | Même import, à la main, pour reprendre une période : `--from=2026-01-01 --to=2026-06-30` |
| `cron_price_alerts.php` | Alertes de prix seules (voir « Alertes de prix » ci-dessous) |
| `~/Library/LaunchAgents/com.brvm-insights.daily-sync.plist` | Déclencheur planifié (launchd) |

`cron_sync_brvm.php` refuse tout seul de tourner le week-end ou en dehors des
heures de marché (08:30-16:00 + 1h de marge, configurable dans
`system_config`), donc le wrapper peut se déclencher aussi souvent que voulu
sans risque de dupliquer/corrompre des données (la table `stock_quotes` fait
un *upsert* par entreprise+jour) — chaque nouveau passage dans la journée
écrase simplement la ligne du jour avec le cours le plus récent, il n'y a pas
d'historique intrajournalier conservé, seulement une valeur par jour tenue à
jour plus fréquemment.

## Alertes de prix

`cron_sync_brvm.php` calcule les alertes de prix de toutes les sociétés après
chaque synchronisation des cours (`class/PriceAlertService.php`) : rien à
planifier de plus pendant la séance. Les nouvelles alertes du jour partent en
une seule notification OneSignal ; chacune n'est notifiée qu'une fois.

Le calcul est refait dès que le bulletin officiel a fixé les cours définitifs,
toujours par `cron_sync_brvm.php`. `cron_price_alerts.php` fait ce même calcul
seul ; il n'est utile que si tu veux l'heure exacte du passage du soir :

```
30 19 * * 1-5  php /chemin/vers/cron_price_alerts.php >> /chemin/vers/logs/price_alerts.log 2>&1
```

Options : `--no-push` (aucune notification), `--sessions=N` (recalcule les N
dernières séances, 5 par défaut). Prérequis : `php scripts/migrate.php`
(migration 052). Les seuils se règlent dans l'écran Alertes de prix.

## Mise en place, étape par étape

### 1. Configurer PHP_BIN pour cette machine

`PROJECT_DIR` se déduit automatiquement de l'emplacement du script (pas besoin
d'y toucher). En revanche `PHP_BIN` (version de PHP choisie dans MAMP) diffère
souvent d'une machine de dev à l'autre — ne le modifie **pas** directement dans
`scripts/run_daily_sync.sh` (fichier suivi par git, partagé entre machines).
MySQL n'a rien à régler : le script teste la connexion de l'application.

Crée plutôt un fichier local, ignoré par git, à côté du script :

```bash
cp scripts/run_daily_sync.local.sh.example scripts/run_daily_sync.local.sh
```

Puis édite `scripts/run_daily_sync.local.sh` avec la valeur de **cette**
machine :

```bash
PHP_BIN="/Applications/MAMP/bin/php/php8.3.30/bin/php"
```

Pour retrouver le binaire PHP fourni par MAMP :

```bash
ls /Applications/MAMP/bin/php/
```

Répète cette étape (fichier `.local.sh` avec ses propres valeurs) sur chaque
machine de dev — c'est justement ce qui évite les conflits git entre elles.

### 2. Rendre le script exécutable

```bash
chmod +x /Applications/MAMP/htdocs/BRVM_Insights/Backend/brvm-api/scripts/run_daily_sync.sh
```

### 3. Tester le script manuellement

Avant d'automatiser quoi que ce soit, vérifie qu'il fonctionne à la main :

```bash
/Applications/MAMP/htdocs/BRVM_Insights/Backend/brvm-api/scripts/run_daily_sync.sh
echo "code de sortie: $?"
tail -30 /Applications/MAMP/htdocs/BRVM_Insights/Backend/brvm-api/logs/launchd_sync.log
```

Un code de sortie `0` et un log se terminant par `SYNCHRONISATION TERMINÉE
AVEC SUCCÈS` confirment que tout est correctement branché (MAMP, MySQL, scraper).

### 4. Créer le fichier LaunchAgent

Crée `~/Library/LaunchAgents/com.brvm-insights.daily-sync.plist` :

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>com.brvm-insights.daily-sync</string>

    <key>ProgramArguments</key>
    <array>
        <string>/Applications/MAMP/htdocs/BRVM_Insights/Backend/brvm-api/scripts/run_daily_sync.sh</string>
    </array>

    <!-- Déclenchement toutes les 15 minutes (900s), 7j/7 et 24h/24 : c'est
         cron_sync_brvm.php (isMarketOpen()) qui filtre les jours/heures hors
         marché, donc pas besoin de restreindre le déclencheur lui-même. -->
    <key>StartInterval</key>
    <integer>900</integer>

    <!-- Rattrapage à l'ouverture de session (ex: machine allumée seulement en journée) -->
    <key>RunAtLoad</key>
    <true/>

    <key>StandardOutPath</key>
    <string>/Applications/MAMP/htdocs/BRVM_Insights/Backend/brvm-api/logs/launchd_stdout.log</string>
    <key>StandardErrorPath</key>
    <string>/Applications/MAMP/htdocs/BRVM_Insights/Backend/brvm-api/logs/launchd_stderr.log</string>
</dict>
</plist>
```

Change `StartInterval` (en secondes) si tu préfères une autre fréquence —
`900` = 15 min, `300` = 5 min, `1800` = 30 min. La fenêtre effective
(marché ouvert + 1h de marge après clôture) est contrôlée côté PHP dans
`isMarketOpen()`, pas ici.

### Si tu as déjà l'ancien plist (1x/jour à 16h35)

Édite simplement le fichier existant pour remplacer le bloc
`StartCalendarInterval` par le bloc `StartInterval` ci-dessus, puis recharge-le
(étape 5 ci-dessous) — pas besoin de renommer le fichier ni le `Label`.

### 5. Charger le job

```bash
launchctl unload ~/Library/LaunchAgents/com.brvm-insights.daily-sync.plist 2>/dev/null
launchctl load ~/Library/LaunchAgents/com.brvm-insights.daily-sync.plist
```

`RunAtLoad` déclenche immédiatement une première synchro au chargement — c'est
normal, ça sert aussi de test.

### 6. Vérifier que c'est actif

```bash
launchctl list | grep brvm-insights
```

Une ligne doit apparaître (le 2ᵉ champ est le dernier code de sortie observé,
`0` = succès, `-` = pas encore lancé).

## Déclencher une synchro manuellement (sans attendre le prochain passage)

Trois façons, du plus complet au plus direct :

**1. Via launchd** (passe par le wrapper complet : démarre MAMP si besoin,
écrit dans les mêmes logs que le déclenchement automatique) :

```bash
launchctl kickstart -p "gui/$(id -u)/com.brvm-insights.daily-sync"
```

Compte 20-30 secondes avant que le job démarre réellement (launchd ne
l'exécute pas instantanément). `-p` affiche le PID lancé.

**2. Le script directement**, sans passer par launchd (le plus rapide, pratique
pour tester une modif) :

```bash
/Applications/MAMP/htdocs/BRVM_Insights/Backend/brvm-api/scripts/run_daily_sync.sh
```

**3. Depuis le dashboard** (`dashboard.html`), bouton "Synchroniser
maintenant" — appelle directement `api_brvm_sync.php?action=sync_now` sans
passer par le wrapper, donc ne démarre pas MAMP tout seul si MySQL est déjà
arrêté.

Dans tous les cas, vérifie le résultat dans `logs/launchd_sync.log` (pour 1 et
2) ou dans la table `sync_logs`.

## Dépannage

| Symptôme | À vérifier |
|---|---|
| Rien dans `logs/launchd_sync.log` | Le plist est-il bien chargé (`launchctl list \| grep brvm-insights`) ? Chemins corrects dans `ProgramArguments` ? |
| `MySQL toujours injoignable après 60s` | 1) MAMP est-il configuré pour démarrer Apache+MySQL automatiquement à l'ouverture (pas juste ouvrir la fenêtre) ? Teste `open -a MAMP` puis vérifie `ps aux \| grep mysqld`. 2) Les accès MySQL de `.env` sont-ils corrects ? Teste `php -r 'require "class/DbConnect.php"; new DbConnect();'` depuis `Backend/brvm-api`. |
| `PHP_BIN: No such file or directory` | Une mise à jour de MAMP peut retirer l'ancienne version de PHP embarquée. Vérifie `ls /Applications/MAMP/bin/php/` et mets à jour `PHP_BIN` dans `scripts/run_daily_sync.local.sh` |
| Erreurs PHP dans `logs/launchd_stderr.log` | Lance `php -l cron_sync_brvm.php` avec le binaire PHP de MAMP pour vérifier la syntaxe |
| « division d'actions probable » dans les erreurs | La synchro s'était arrêtée plus d'une semaine. Lance `scripts/import_bulletin_history.php`, puis resynchronise |
| « Le site affiche encore la séance précédente » | Comportement voulu : jour férié ou séance non commencée, rien n'est enregistré |
| Pas de synchro le week-end | Comportement voulu (`isMarketOpen()` bloque samedi/dimanche) |
| Synchro qui tourne mais aucune nouvelle donnée un jour donné | Vérifie que le site brvm.org était bien accessible : `curl -I https://www.brvm.org/fr/cours-actions/0` |

Les logs de synchro détaillés (par exécution, avec stats insérés/mis à jour/échoués)
sont aussi dans la table `sync_logs` de la base de données.

## Désactiver / désinstaller

```bash
launchctl unload ~/Library/LaunchAgents/com.brvm-insights.daily-sync.plist
rm ~/Library/LaunchAgents/com.brvm-insights.daily-sync.plist
```

## Reproduire sur une autre machine

Si tu changes un jour de "machine désignée" :

1. Répète les étapes 1 à 6 ci-dessus sur la nouvelle machine.
2. Désinstalle le job sur l'ancienne machine (section précédente) pour éviter
   d'avoir deux machines qui écrivent chacune dans leur propre base sans se
   synchroniser entre elles.
3. Pense à exporter/importer un dump SQL (`mysqldump`) si tu veux transférer
   l'historique déjà accumulé plutôt que repartir de zéro.
