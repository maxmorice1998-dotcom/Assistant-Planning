# Assistant Planning 1.0.90

- Les réglages et connexions manuelles attendent la fin d'un contrôle passif déjà lancé, sans interrompre une synchronisation ou une mise à jour.
- La reconnexion Google retrouve un calendrier accessible en écriture même si l'ancien calendrier a été supprimé ou appartient à un autre compte.
- Une reconnexion explicite requiert des autorisations durables propres au compte actuellement choisi. Les anciens jetons ne sont pas mélangés aux nouveaux.
- La sélection du calendrier refuse les listes ambiguës, les calendriers en lecture seule et la pagination invalide.
- Les calendriers masqués restent retrouvables et les accès en lecture seule ne sont plus considérés comme prêts à synchroniser.