# Assistant Planning 1.0.66 - Windows

## Interface et ergonomie
- Tableau de bord et réglages harmonisés : lisibilité, espacement, couleurs, icônes et logo UDSP14 conservé.
- Sélecteur d'heure unifié au format HH:mm, valeurs précises et liste de créneaux, navigation clavier. Les heures impossibles (24:00, 25:80, 12:60, etc.) sont refusées sans les afficher.
- États et messages plus clairs (chargement, échec, connexion à renouveler ou expirée, synchronisation partielle, absence de données), confirmations et progression. Interface adaptable et contrôles natifs accessibles.
- Pas de changement du moteur de synchronisation, du mécanisme de mise à jour ni des règles métier de la 1.0.65. Les paramètres et modes existants sont conservés.

## Validation et limites
Recette Windows sur données et services simulés exclusivement. Synchronisation automatique via tâche Windows : session ouverte requise, mode d'alimentation/réveil dépendant de Windows ; aucune promesse de réveil du PC. Elle ne doit pas créer de fenêtre intrusive ni occuper la barre des tâches.

Windows x64, installateur non signé Authenticode. macOS, autres SDIS et véritables comptes de test Google/Dendreo non homologués. La future refonte transactionnelle et restauration automatique n'est pas incluse.