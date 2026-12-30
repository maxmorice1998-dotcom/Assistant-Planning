# Assistant Planning 1.0.100

Cette version regroupe les corrections préparées depuis la 1.0.98.

## Planning et synchronisation
- Statut mensuel AGATT : reconnaissance de la présentation du titre par Dendreo. La modification d'un titre géré exige la confirmation du même identifiant et des mêmes horaires. Aucun remplacement destructif pour modifier le statut.
- Indisponibilités Dendreo : un créneau géré dont les horaires sont incorrects est signalé et conservé. Le contrôle final exige les mêmes dates et horaires. Le calendrier montre le créneau AGATT non confirmé et le créneau Dendreo conservé, y compris le repos optionnel après garde de nuit.
- L'accès au statut mensuel reste facultatif et limité à ce statut. Le conflit éventuel refusé par Dendreo reste à traiter dans Dendreo.

## Interface et compte rendu
- Passage au calendrier sans réapparition des contrôles du tableau de bord ; retour stable, titres compacts, statut mensuel dans le détail, sélection du jour à vérifier et zone adaptative.
- Le compte rendu ne présente plus Google Agenda comme inchangé lorsque ce service est désactivé ou en échec. Les créneaux AGATT non confirmés sont identifiés en orange, le repos optionnel est nommé correctement. Rendu mobile vérifié à 320, 390 et 780 px.
- La progression des futures mises à jour tient compte des fichiers et des octets traités : les compteurs restent exacts et les protections intactes.

## Installation Windows
- Vérifications SHA-256 accélérées, sans en supprimer. Sur quatre installations neuves successives en recette isolée, médiane de 3 min 36 s avant et 3 min 19 s après (environ 8 %). La durée réelle dépend du poste. Ce gain concerne l'installation neuve, pas nécessairement les mises à jour.
- Message plus précis si le chemin Windows est trop long. Aucun contournement du garde-fou.

## Validation
- 394 tests JavaScript réussis ; contrôles natifs à quatre échelles, tests différentiels et restauration, 40 contrôles de recette du nouvel installateur.
- Migration exacte de 1.0.98 vers 1.0.100 réussie en environnement isolé en 1 min 59 s environ, via le différentiel d'environ 1 Mo, avec double contrôle de démarrage et paramètres fictifs préservés.
- Les intégrations Windows de la recette sont simulées, les binaires et contrôles de santé sont réels. Les modifications de titre sur le compte Dendreo réel restent à confirmer après déploiement. La compatibilité macOS n'est pas validée.
