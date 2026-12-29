# Recette isolée : optimisation de la mise à jour et finition native

29 décembre 2026 — candidat local (base publiée 1.0.80), non installé, non publié.

## Mesures reproductibles
Même poste Windows, paquets réels 1.0.79 et 1.0.80, delta 971 779 octets, 5 633 fichiers, arbre source et cible contrôlés. Huit essais ABBA par deux séries, processus PowerShell séparés.
| Essai | Matérialisation séquentielle / deux travailleurs | Durée (s) | Arbre exact |
|---|---|---:|---|
| 1 | Séquentielle | 203,917 | Oui |
| 2 | Deux travailleurs | 18,412 | Oui |
| 3 | Deux travailleurs | 20,235 | Oui |
| 4 | Séquentielle | 24,416 | Oui |
| 5 | Séquentielle | 21,033 | Oui |
| 6 | Deux travailleurs | 18,553 | Oui |
| 7 | Deux travailleurs | 18,468 | Oui |
| 8 | Séquentielle | 23,116 | Oui |

Le premier essai est anormalement lent ; ne pas attribuer cette dispersion à l'optimisation. Sur les essais usuels, médiane séquentielle 23,116 s ; médiane deux travailleurs 18,511 s, gain 4,605 s (19,9 %) sur la reconstruction uniquement. Pas de conclusion comparative sur le temps complet. Tous les contrôles SHA-256, tailles, chemins, formes d'arbres et écritures durables Flush(true) conservés. Deux travailleurs bornés, buffers propres, ZIP lu séquentiellement, publication du progrès sur le seul thread propriétaire.

Deux transactions réelles isolées avec le nouvel outil sur les paquets officiels .79 -> .80 : 64,89 s puis 57,57 s (hors extraction initiale fixture et contrôle final externe). Les deux tests vérifient cible et sauvegarde exactes, deux contrôles de démarrage et quatre fichiers de données fictives inchangés ; aucune bascule vers le téléchargement complet. Le second contrôle rejoue la correction du progrès monotone : 1 % au commencement, nombre réel de fichiers et octets écrits, 75 % à la fin de la reconstruction, validation à 100 % seulement après santé. Interruption réelle pendant reconstruction : version source exacte préservée, aucun journal transactionnel prématuré, données fictives intactes.

## Recette
- Tests delta : chemins, version, SHA, fichier manquant/supplémentaire, corruption, fichier verrouillé, base modifiée, forme exacte, compteurs de progression sur chemin natif et de secours.
- Microtests natifs et propriétaire transactionnel : retour à la version précédente, refus d'une sauvegarde ou d'une version antérieure non saine, téléchargement complet uniquement avant mutation.
- 31 contrôles transaction/reprise : manque d'espace, verrou, processus concurrents, coupures réelles aux étapes durables, échec santé, journaux/sauvegarde corrompus et reprise après redémarrage simulé.
- 299/299 tests JavaScript (dépendances identiques, racine de données fictives dans DEV_ONLY).
- 16 états du résultat calendrier, 36 scénarios premium à 100/125/150/200 %, cinq contrôles fonctionnels supplémentaires, quatre contrôles des identifiants fictifs, contrôle du mouvement natif : tous réussis. Vérification des captures synthétiques succès, conflit, connexion bloquée.
- Finition sans refonte : transitions natives courtes au survol/pression, apparition discrète des panneaux, barre arrondie fondée sur le progrès réel, respect des préférences système. État de connexion bloquée : retours à la ligne corrects, aucun texte sélectionné au démarrage, aucune barre de défilement pour un texte court.

## Limites / étapes avant publication
Aucun installateur ni manifeste nouveau, aucun redémarrage de l'installation personnelle, aucune intervention sur AGATT, Google Agenda, Dendreo ni les données utilisateur réelles. La prochaine transition .80 -> nouvelle version sera encore opérée par l'ancien outil ; le gain s'appliquera aux mises à jour suivantes après installation du nouveau moteur. Réaliser les contrôles du paquet de publication exact et de la transition depuis .80 avant activation. Les mesures dépendent du disque et de la charge ; ne pas promettre un temps universel. Le refus serveur Dendreo en cas de conflit, déjà présent sur .80, n'est pas résolu par cette optimisation.