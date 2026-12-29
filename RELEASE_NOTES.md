# Assistant Planning 1.0.76 – Récapitulatif par courriel

- Compte rendu professionnel HTML et texte, adapté au mobile : bilan, états des services, accents, changements confirmés et dates de conflit sans doublons.
- Le calendrier Dendreo des 28 prochains jours réapparaît lorsqu’une synchronisation est partielle et qu’une nouvelle lecture vérifiée est possible. Les détails complets figurent sous la grille.
- La lecture complémentaire est uniquement en lecture : aucun onglet ouvert ou redirigé, aucune écriture Dendreo, pas de nettoyage en cas de conflit. Si la lecture échoue, le calendrier est annoncé indisponible, jamais remplacé par des données anciennes.
- Protection anti-doublon des courriels conservée. Un nouveau conflit à une date différente est distingué.
- Mise à jour différentielle depuis 1.0.74 et 1.0.75. Les autres fonctionnalités et paramètres sont conservés.

## Validation

- 290 tests JavaScript réussis, dont le parcours du mail partiel avec calendrier réel simulé, l’échec de lecture, la protection des comptes et des verrous, le dédoublonnage.
- 46 contrôles natifs d’interface, à quatre échelles, et parcours de démarrage, connexion expirée, synchronisation partielle / redémarrage validés.
- Rendu du véritable HTML inspecté à 390 et 800 pixels, aucun débordement horizontal, données fictives.
- Transitions exactes en environnement isolé : 1.0.74 → 1.0.76 en 48,30 s ; 1.0.75 → 1.0.76 en 48,51 s, hors téléchargement réel, deux contrôles de démarrage réels, quatre fichiers de paramètres fictifs préservés.
- Installation neuve du paquet exact avec deux contrôles natifs de démarrage, intégrations Windows simulées : 80,05 s hors téléchargement.
- Aucune synchronisation sur les comptes réels ni envoi de mail d’exemple avant publication. Le compte rendu réel sera vérifié lors du prochain passage normal.
