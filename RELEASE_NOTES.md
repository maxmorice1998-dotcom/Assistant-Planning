# Assistant Planning 1.0.70 — correctifs pilote Windows

Cette préversion corrige les retours du pilote 1.0.69. Elle ne modifie pas les paramètres personnels ni les règles de Dendreo.

- Les fenêtres de connexion AGATT, Google et Dendreo tiennent compte de la taille utile de l'écran du parent et du DPI Windows.
- Le texte « Connexions nécessaires vérifiées » est vert si, et seulement si, les connexions requises sont vérifiées. Attente en gris, état incomplet en orange, erreur réelle en rouge.
- Les journées AGATT TMJ (Taux Moyen Journalier) sont explicitement ignorées. Aucune garde ni indisponibilité n'est inventée. Les événements existants et les blocs chevauchant les dates protégées sont conservés. Une autre occupation incertaine continue d'être signalée.
- Une garde de 24 h est de nouveau affichée dans Google Agenda en journée entière uniquement le jour de son départ, comme dans l'ancienne version. Les horaires AGATT exacts restent dans les métadonnées. Les gardes de 12 h et les règles Dendreo restent inchangées.
- Les dates de conflits Dendreo confirmés sont affichées clairement, sans déclarer une synchronisation réussie à tort.

Le correctif se distribue comme version pilote transactionnelle Windows, avec restauration sécurisée de la version précédente. Il ne faut pas utiliser la migration EXE sur une installation active ou pendant une synchronisation. Les paramètres et données restent sur le poste. Le canal stable n'est pas modifié par cette version ; aucun package macOS n'est fourni. Le paquet Windows n'est pas signé Authenticode.

L'éditeur doit vérifier les résultats de la recette avant toute mise à disposition automatique et garder la possibilité de repasser au canal précédent.
