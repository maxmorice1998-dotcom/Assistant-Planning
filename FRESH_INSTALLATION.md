
# Première installation Windows (candidat 1.0.73)

Ce programme d'installation est distinct de la migration et de la mise à jour. Il ne remplace jamais une installation présente.

## Distribution et build

1. Construire et valider le ZIP complet exact de la version cible avec le pipeline habituel.
2. Sur une copie de release autorisée (sans `DEV_ONLY`), construire le bootstrap natif à partir de ce ZIP final :

       powershell -NoProfile -File build-fresh-installer.ps1 -Package "<dossier>\AssistantPlanning-app.zip" -Version 1.0.73 -Output "<dossier>\Assistant-Planning-Install-Windows.exe"

   L'EXE incorpore le script de première installation et une empreinte SHA-256/taille/version/URL exactes du paquet complet. Ne pas modifier le ZIP après ce build. Le bootstrap télécharge uniquement l'actif officiel `v1.0.73-transactional/AssistantPlanning-app.zip`. Les fichiers du bootstrap ne sont pas dans le ZIP runtime.
3. Vérifier le bootstrap, les signatures (quand obtenues), le téléchargement et la première installation dans un compte Windows de recette propre. Vérifier également désinstallation/réinstallation avec conservation des données. Publier uniquement après validation explicite.
4. Si l'utilisateur possède déjà Assistant Planning, la mise à jour intégrée ou la migration officielle reste la voie normale. La migration reconnaît maintenant les versions historiques .65 à .72 selon la version cible, jamais la version cible elle-même, ni une version plus récente ou un programme absent.

Le lien utilisateur idéal est une page stable « Télécharger Assistant Planning » avec deux choix explicites : installer sur un nouveau PC ou mettre à jour un PC déjà équipé. La page affiche version, compatibilité Windows x64, taille, hash et statut de signature. Le navigateur ne doit jamais lancer automatiquement un EXE téléchargé. Aucun lien Mac opérationnel n'est promis.

## Garantie locale

Le moteur refuse un programme existant, un chemin reparse, un état local illisible, une restauration non terminale, un verrou de synchronisation, de mise à jour, d'envoi ou de worker actif/illisible et tout raccourci/tâche/registre déjà présent au nom attendu. Il n'essaie pas de les écraser.

Il vérifie le ZIP par SHA-256 et taille, refus des entrées dangereuses (traversée, collision, chemin privé, attribut de lien), espace disque, inventaire et version du programme. Il extrait dans un dossier de préparation neuf du même volume, contrôle réellement le démarrage avant et après le déplacement atomique, puis crée les raccourcis, la tâche du compte et l'entrée de désinstallation. Les paramètres existants sont lus uniquement pour validation, jamais réécrits ou purgés. Les secrets ne sont ni ouverts ni transférés.

En cas d'erreur gérée, il retire uniquement le nouveau programme vérifié et les éléments Windows créés par ce déroulement, en préservant les données. Un état incertain est laissé en place pour récupération manuelle : aucun nettoyage destructif de données, sauvegardes ou intégrations étrangères. Une coupure électrique/mort du processus réel pendant la création d'intégrations n'a pas été validée ; le verrou/présence d'installation peut exiger une vérification manuelle et il n'y a pas de restauration automatique de première installation interrompue.

Les scénarios de recette utilisent exclusivement des dossiers `.fresh-install-fixture-<id>` (ou le dossier de recette désinstallation correspondant) avec `DEV_ONLY` et `FIXTURE_ONLY`, et des objets Windows simulés. Le paramètre `-FixtureBuild` compile un EXE incapable de lancer une installation réelle. Les captures de prévisualisation sont limitées à son dossier fictif.

## Signature

Le bootstrap ne dépend plus d'un marqueur situé à la fin de l'EXE : Authenticode n'a donc pas de footer applicatif à déplacer. Ne pas considérer cela comme une signature. Il faut une identité éditeur vérifiée, un service/certificat de signature fiable, signer les binaires et horodater, puis recalculer le ZIP et le hash du bootstrap. Un test signé sur un vrai Windows propre reste indispensable avant distribution. Ne pas signer les anciens EXE autoextractibles sans adaptation de leur lecture de payload à la table de certificat.

## Recette
Tests synthétiques :

       powershell -NoProfile -ExecutionPolicy Bypass -File tests/fresh-install-fixture.test.ps1
       powershell -NoProfile -ExecutionPolicy Bypass -File tests/migration-version-range.test.ps1

Recette d'un ZIP officiel complet en fixture courte, avec contrôles santé natifs (aucun service réel ou intégration Windows réels) :

       powershell -NoProfile -ExecutionPolicy Bypass -File tests/fresh-install-fixture.test.ps1 -OfficialOnly -OfficialZip "<...>\AssistantPlanning-app.zip" -OfficialVersion 1.0.73

Employer un dossier de copie de recette suffisamment court (chemins Windows) avec le script, le test, le marqueur `DEV_ONLY` et un paquet officiel fourni. Les mesures de chaque étape sont des durées observées sur ce poste; ne pas les présenter comme un gain sans comparaison appariée.

### Si l'installation a été interrompue

- Laissez d'abord toute synchronisation ou migration en cours se terminer. Fermez l'application si elle est encore ouverte.
- Si l'installateur signale encore un verrou ou une installation déjà présente après une panne, ne relancez pas en boucle et ne supprimez ni verrou, dossier de données ni sauvegarde.
- Contactez le distributeur/référent UDSP14. Indiquez la version, le message et le code affiché. Ne transmettez aucun mot de passe, jeton, archive privée ni journal complet. Une récupération manuelle de l'intégration Windows peut être nécessaire ; les données doivent être conservées.
La recette rapide `-BootstrapOnly` construit un EXE exclusivement fictif. Elle exécute sa vraie entrée native de recette, vérifie la même méthode C# `RunEngine` que le parcours utilisateur (ressource PowerShell incluse, processus masqué, progression et JSON final), puis vérifie le succès sur ZIP/paramètres synthétiques et un échec d'intégration compensé. Elle contrôle également les quatre captures natives et interdit l'entrée de test dans un binaire de distribution. Elle ne télécharge rien et ne crée aucun raccourci, tâche ou registre Windows réel.