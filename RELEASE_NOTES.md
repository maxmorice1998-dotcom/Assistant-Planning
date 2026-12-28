# Assistant Planning 1.0.65 — Windows

## Une synchronisation plus fiable
- AGATT est lu et vérifié une seule fois. Si Google Agenda ou Dendreo est indisponible, l'autre destination peut continuer ; si AGATT n'est pas fiable, aucune destination n'est modifiée.
- Résultat réussi, partiel ou interrompu, détail par service, actions de reconnexion et compteurs des écritures confirmées. La simulation ne masque plus la dernière vraie synchronisation.
- Protection des événements personnels, des dates non confirmées, des autres agents et des créneaux Dendreo conservés. Une relance relit les agendas pour ne pas créer de doublon après une interruption.
- Protection des paramètres et des opérations concurrentes, contrôle de version/taille/intégrité des mises à jour. Journal de récupération et possibilité de restauration manuelle pour les mises à jour exécutées avec ce nouveau moteur.

## Validation qualité et limites
161 tests JavaScript réussis en suite complète sur environnements synthétiques (aucun échec), six cas de mise à jour isolée (dont trois arrêts forcés, restauration et contrôle de l'intégrité de l'ancienne version), compilation Windows et interface vérifiées. Aucun compte réel, agenda, courrier ou formation n'a été modifié. Une recette sur de vrais comptes de test Dendreo et Google reste nécessaire ; aucune garantie absolue de reprise après coupure de courant.

La synchronisation automatique est configurée par défaut à 07:00. Elle nécessite le PC actif et une session Windows ouverte ; le mode ouverture de session n'est pas un lancement avant connexion. Rattrapage possible après indisponibilité, pas de réveil garanti. La restauration après interruption de mise à jour est manuelle ; elle ne protège pas rétroactivement l'updater déjà livré dans 1.0.64.

Version Windows x64, non signée Authenticode. macOS et autres organismes/SDIS non homologués. Les paramètres existants sont conservés.
