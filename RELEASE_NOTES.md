# Assistant Planning 1.0.98

- Option volontaire dans Paramètres → Services pour lire le statut mensuel AGATT et l’indiquer dans les indisponibilités Dendreo. Elle est désactivée par défaut. Seul le libellé de statut est extrait du planning collectif, pas les gardes des collègues.
- Les gardes gérées par Assistant Planning conservent leur identifiant, leurs dates, horaires, type et description lorsque leur statut confirmé change. Aucun remplacement par suppression/recréation. Un statut inconnu ne déclenche pas de changement de titre.
- Aucun changement des règles de garde, des connexions existantes ni des événements personnels. En l’absence d’option activée, le fonctionnement reste inchangé.
- Validation : 380 tests automatisés réussis, interface Windows vérifiée à quatre échelles, lecture des statuts réels AGATT confirmée. Changements de titre Dendreo testés sur des données fictives ; contrôle réel après installation prévu.