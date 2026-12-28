Fabriquer l’installateur avec `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\build-installer.ps1`.

`INSTALLER Assistant Planning.exe` installe l'application pour le compte Windows courant dans `%LOCALAPPDATA%\Assistant Planning`. La tâche `Assistant Planning - Synchronisation automatique` utilise par défaut 07:00 heure locale. Dans Paramètres, choisir tous les jours (heure personnalisable), à l'ouverture de session Windows, les deux, ou manuellement uniquement. Aucun déclenchement au déverrouillage ou à la sortie de veille. Les choix sont conservés pour ce compte Windows lors des mises à jour et des réinstallations. Les exécutions concurrentes sont ignorées et, dans le mode combiné, une synchronisation réussie depuis moins de cinq minutes évite un doublon automatique. Aucun privilège administrateur ni mot de passe Windows n'est requis.

La session AGATT est sauvegardée avec le chiffrement Windows du compte courant et restaurée automatiquement si nécessaire. Lors d’une connexion manuelle réussie depuis l’assistant, les identifiants saisis sont également chiffrés pour rétablir la connexion après expiration de la session. Si AGATT demande une validation supplémentaire ou refuse les identifiants, une connexion manuelle reste nécessaire.

La tâche lance l’exécutable installé avec `--background-sync`. Cette option lance uniquement le moteur existant, sans interface ni console. Les navigateurs nécessaires sont ouverts en mode headless ; ceux ouverts par cette synchronisation sont fermés à la fin. Les profils, identifiants et configurations restent dans `%LOCALAPPDATA%\SDIS-Bot-Collegues`.

Le journal existant `assistant-planning.log` reçoit les lignes `[AUTO]` de démarrage, succès ou erreur. Les erreurs de synchronisation utilisent uniquement l’envoi existant de `send-combined-alerts.js` ; aucun deuxième envoi n’est ajouté pour cette exécution. Si Internet ou l’autorisation Gmail empêche l’envoi, le statut d’envoi et l’erreur restent enregistrés dans les fichiers existants. Les connexions initiales doivent déjà avoir été configurées dans l’application.

Une mise à jour et une réinstallation créent ou remplacent la tâche avec le chemin réel de destination. Les instances concurrentes sont ignorées par Windows et protégées par le verrou existant du moteur.

Publier les artefacts compilés avec `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\publish.ps1`, après avoir poussé le commit correspondant sur GitHub. Le script utilise l’identifiant GitHub déjà enregistré, téléverse les fichiers dans une release brouillon, vérifie leurs tailles et empreintes, puis rend la release publique et vérifie le manifest du canal stable.
## En cas d'interruption de mise à jour (moteur 1.0.65 ou ultérieur)

L'application enregistre un journal update-recovery.json et copie recover-update.ps1 dans %LOCALAPPDATA%\SDIS-Bot-Collegues avant tout déplacement de l'ancienne version. Si l'installation est indisponible, ne supprimez pas les dossiers de programme ou de sauvegarde. Attendez l'arrêt du processus de mise à jour, fermez Assistant Planning et demandez une intervention si nécessaire. La restauration manuelle vérifie le journal et l'empreinte de l'ancien exécutable avant de le remettre à sa place. Cette procédure ne couvre pas rétroactivement les mises à jour exécutées par 1.0.64.

Le mode « démarrage » correspond à l'ouverture de session Windows. Une session ouverte mais verrouillée est utilisable ; un PC éteint, en veille ou sans utilisateur connecté ne garantit pas une exécution. Le rattrapage après indisponibilité est possible, mais la tâche ne force pas le réveil.

Validation 1.0.65 : tests synthétiques sur Windows uniquement ; pas de compte Dendreo/Google réel de recette validé, macOS non homologué, installateur non signé.
