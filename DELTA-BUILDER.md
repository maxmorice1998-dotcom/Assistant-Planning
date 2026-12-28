# Construction hors ligne des mises à jour différentielles

Le fichier applicatif complet reste la référence et le chemin de secours. Le constructeur ne contacte aucun serveur et n'installe rien. Il nécessite deux ZIP de publication exacts, dont les versions et SHA-256 sont connues, et un dossier de sortie distinct. Il refuse d'écraser un delta existant.

Exemple depuis la copie de développement :

    $delta = & .\Build-DeltaPackage.ps1 -BaseZip C:\archives\1.0.71\AssistantPlanning-app.zip -BaseVersion 1.0.71 -BaseSha256 $previousManifest.app.sha256 -TargetZip C:\archives\1.0.72\AssistantPlanning-app.zip -TargetVersion 1.0.72 -TargetSha256 $newManifest.app.sha256 -OutputPath C:\archives\1.0.72\AssistantPlanning-delta-1.0.71.zip
    $delta.descriptor | ConvertTo-Json -Compress

Le manifeste de canal peut transmettre le descripteur dans son tableau deltas en plus du champ app complet. Le descripteur contient fromVersion, url, sha256 et size réels.

Structure unique :

- delta-plan.json : schema 1, fromVersion, toVersion, base et target ; chacun des deux derniers est l'inventaire complet des fichiers de l'archive correspondante, trié ordinalement, sous la forme {path,size,sha256}.
- files/<path> : seulement les fichiers nouveaux ou dont taille/SHA-256 changent. Les fichiers supprimés sont uniquement ceux présents dans base et absents de target.
- Aucune autre entrée (ni lien, ni répertoire explicite), ni fichier inchangé dans le payload.

Le constructeur n'extrait aucun fichier, lit en flux borné et emploie UTF-8 sans BOM, dates d'entrée fixes au 1er janvier 1980 et ordre déterministe. Une seconde construction avec les mêmes entrées et le même runtime produit la même empreinte. Les chemins sont ASCII canoniques avec /, sans alias Windows, traversée, doublons, ambiguïté de casse ni données locales/privées connues. Les fichiers applicatifs racine sont explicitement autorisés ; examiner cet inventaire avant d'ajouter un nouveau fichier de distribution. Les répertoires publics assets, runtime et node_modules sont acceptés sous les mêmes contrôles de noms et d'attributs.

Les limites sont 20 000 entrées par archive, 512 Mio par fichier, 2 Gio compressés/décompressés par archive, 240 caractères relatifs et 16 Mio pour le plan. Le client doit vérifier indépendamment le SHA-256 du delta, son plan complet, les fichiers de base présents sur disque, chaque payload et le résultat reconstruit avant tout échange avec l'installation. En cas de divergence, il faut revenir au téléchargement complet vérifié. HTTPS + SHA-256 ne remplace pas une signature authentifiée ; ne pas prétendre le contraire.

Tests de construction hors ligne : tests/delta-builder.test.ps1 (exécuter dans une copie portant DEV_ONLY). Les ZIP synthétiques sont déposés dans des dossiers .delta-builder-test-* exclusivement locaux, jamais dans le package.
