# Assistant Planning 1.0.100

Cette version regroupe les corrections préparées depuis la 1.0.98.

- Statut mensuel AGATT : reconnaissance du titre réel ajouté par Dendreo, lecture volontaire limitée au statut ; comparaison du formulaire, du même identifiant et des créneaux avant/après. Aucune suppression et recréation pour modifier un titre.
- Indisponibilités Dendreo : un créneau existant avec des horaires ou une couverture incorrects est désormais signalé et conservé. Le contrôle final exige les mêmes dates et horaires, pas simplement la présence d'un bloc. Le calendrier montre le créneau AGATT non confirmé et le créneau Dendreo conservé, y compris le repos optionnel après garde de nuit.
- Interface : passage au calendrier sans réapparition du tableau de bord, retour stable et sélection des jours à vérifier ; titres compacts, statut mensuel dans le détail, zone de détail adaptative sans défilement superflu. Réduction des libellés de progression répétés.
- Mise à jour : estimation visuelle de la progression basée sur le nombre de fichiers et les octets traités, tout en conservant les compteurs exacts et l'intégralité des protections. Cette amélioration s'applique aux mises à jour lancées depuis cette version ; elle ne prétend pas raccourcir la durée d'installation.
- Validation isolée : 390 tests JavaScript réussis, contrôle natif à quatre échelles, tests de régression horaires et calendrier, tests différentiels et restauration après panne. Les écritures de titres réels restent à confirmer après déploiement autorisé.