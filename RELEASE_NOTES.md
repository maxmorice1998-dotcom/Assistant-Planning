# Assistant Planning 1.0.82

- Le retour à l'accueil après synchronisation n'effectue plus une deuxième vérification des connexions, même en cas de conflit ou d'erreur partielle.
- Les états des services viennent du résultat de synchronisation ; un service non vérifié n'est pas déclaré connecté.
- Les contrôles au démarrage et les vérifications manuelles sont conservés.
