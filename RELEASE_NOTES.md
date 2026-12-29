# Assistant Planning 1.0.86

- Les portails de connexion AGATT et Dendreo suivent la taille réelle de la fenêtre Chromium, sans zone de test fixe. Fermez une ancienne fenêtre de connexion encore ouverte avant de la rouvrir.
- Changez de mode sans relancer les connexions déjà vérifiées. Un service récemment vérifié demeure disponible ; un service réactivé dont la vérification est ancienne est contrôlé séparément.
- Les vérifications de début de synchronisation restent obligatoires ; aucune modification des règles métier ni des données personnelles.
- Régression testée avec le véritable navigateur Chromium embarqué, mode à trois services et pannes partielles.