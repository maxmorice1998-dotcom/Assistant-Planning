# Assistant Planning 1.0.68 — préversion pilote Windows

**Ce n’est pas une mise à jour générale.** Pour une installation existante 1.0.65, 1.0.66 ou 1.0.67. Fermez Assistant Planning et ses fenêtres de connexion, attendez la fin de toute synchronisation, puis ouvrez `Assistant Planning - Migration.exe`. Cliquez sur Migrer. Aucune commande ni nouvelle installation. Les paramètres, sessions et identifiants restent sur le poste, hors du dossier remplacé. L’outil vérifie l’archive, sauvegarde les fichiers, puis contrôle le démarrage local deux fois, sans synchroniser les services réels. Ouvrez ensuite l’application sur votre propre initiative. En cas d’interruption, relancez cet outil pour restaurer si indiqué ; ne supprimez aucun fichier. Une seule restauration automatique est tentée. Une récupération manuelle peut rester nécessaire ; la sauvegarde reste sur disque. Un retour à 1.0.65/66 nécessite le correctif confidentialité avant utilisation.

Bêta Windows, fichier non signé Authenticode : Windows peut afficher un avertissement. Pas de première installation neuve ni Mac. Aucun test de réseau AGATT/Google/Dendreo réel, de panne électrique matérielle ou sur un second poste. Valider sur un second PC pilote avant diffusion générale. Ne pas contourner les avertissements ou protections de sécurité.

## Distribution GitHub (réservée au responsable de publication)

- Préversion `v1.0.68-transactional`, jamais latest : joindre `AssistantPlanning-app.zip` et `Assistant Planning - Migration.exe` exacts.
- Préversion `transactional-channel`, jamais latest : joindre `update-manifest.json`, qui pointe sur le ZIP immuable du tag précédent. Ne jamais republier un binaire différent sous le même tag. Le manifeste ne mentionne pas d'installateur legacy. Les clients migrés seuls consultent ce canal, sans fallback.
- Vérifier via API GitHub GET `/repos/maxmorice1998-dotcom/Assistant-Planning/releases/latest` que `tag_name` reste `v1.0.67`, `prerelease=false`. Vérifier les deux tags `prerelease=true`, l'URL de téléchargement du manifeste, l'URL du ZIP et les tailles/SHA-256 (retélécharger si nécessaire). Ne pas modifier le canal legacy latest ni déclencher la première migration automatiquement.

ZIP 253603425 octets, SHA256 c323564ac33ef4054d749d67a33ff27c7a1bb9d4725df45af46bc3586a80dff0.
EXE 253749873 octets, SHA256 36ce4699867a2e203a8733a0e035dfcee515cf41b4105045aff26d8d4bbac05f.

Recette isolée : 174 JS, 30 PowerShell, 26 aperçus/UI ; migration exacte 1.0.67 → 1.0.68 puis restauration 1.0.67, 5628 fichiers de chaque version vérifiés, fixtures personnelles inchangées. Vérification du démarrage local ne prouve pas une synchronisation réelle. Aucune garantie absolue de récupération matérielle.