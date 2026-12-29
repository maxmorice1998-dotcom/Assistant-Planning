# Assistant Planning 1.0.72 — préversion transactionnelle Windows

- L’activité réelle, le prochain planning et l’historique sont restaurés dès l’ouverture, avant la vérification des connexions. Les sessions enregistrées des services requis sont vérifiées automatiquement et discrètement ; une session expirée demande une reconnexion explicite. Le tableau est actualisé avant le compte-rendu de synchronisation.
- Les mises à jour suivantes peuvent télécharger uniquement les fichiers modifiés si le manifeste fournit un delta adapté à la version installée exacte. Le logiciel vérifie SHA-256, chemins et inventaires, reconstitue un dossier neuf, puis conserve sauvegarde et double contrôle de santé. Si le delta ne convient pas, téléchargement intégral vérifié avant toute bascule.
- La première mise à jour automatique depuis 1.0.71 reste intégrale : son ancien client ne connaît pas les deltas ; le gain différentiel s’applique à partir de 1.0.72. L'installation/migration Windows reste une préversion contrôlée, Mac et Authenticode non validés.
- Aucune nouvelle collecte ni transmission développeur ; la synchronisation métier, les réglages et la désinstallation restent inchangés.
