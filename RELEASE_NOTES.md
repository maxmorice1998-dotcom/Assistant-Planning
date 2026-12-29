# Assistant Planning 1.0.74 - interface et connexions

- Tableau de bord repensé, bandeau bleu marine, icônes de commande, cartes de services et activité structurée ; contraste et mise en page compacte testés.
- Se connecter uniquement lorsque le service n'est pas vérifié ; les connexions vérifiées n'affichent plus « Renouveler ». Identifiants Dendreo dans Paramètres > Avancé.
- Historique : bouton Voir le calendrier Dendreo, lecture sur demande des 28 prochains jours sous verrou, sans synchroniser ni modifier d'événement. Ouverture silencieuse uniquement si nécessaire, fermeture uniquement du navigateur lancé par cette lecture. Une fenêtre existante ne doit pas être redirigée.
- AGATT : lorsqu'une fenêtre de vérification invisible appartenant au logiciel ne charge pas le planning, une navigation supplémentaire vers le portail officiel est tentée. Pas de voyant vert sans vérification du planning et de l'identité, pas de soumission de mot de passe pendant le contrôle.
- Règles métier, protections contre doublons, mise à jour et sauvegarde héritées de 1.0.73, inchangées.

Recette avant assemblage : 277 tests JavaScript réussis en environnement fictif, 41 contrôles UI sur 4 échelles ; parcours natif fictif de démarrage, Dendreo expiré, AGATT temporaire, accès calendrier depuis Historique, synchronisation partielle et redémarrage réussi. Les comptes réels doivent être vérifiés après installation. Pas de promesse Mac ni de signature Authenticode.