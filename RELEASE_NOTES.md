# Assistant Planning 1.0.73 — candidat Windows, canal transactionnel

Cette version conserve les trois modes de synchronisation et tous les paramètres utilisateurs. Dendreo et Google restent indépendants lorsque le planning AGATT est confirmé ; aucune destination ne doit être modifiée à partir d'une source non vérifiée.

## Nouveautés
- Tableau de bord et réglages affinés, résumé de synchronisation plus court, détails complets accessibles, états AGATT temporaires distingués de l'expiration réellement constatée.
- Démarrage plus réactif lors de la restauration de l'activité locale ; vérification réseau asynchrone. Les performances réseau dépendent des services disponibles.
- Synchronisation renforcée : verrou de durée de vie du processus de travail, refus prudent des propriétaires indéterminés et actions bloquées lorsque le parent n'est plus confirmé.
- Mise à jour différentielle depuis 1.0.72 : paquet réduit et vérifié, repli vers paquet complet uniquement avant mutation en cas d'incompatibilité. Le contrôle de santé et la restauration transactionnelle demeurent obligatoires ; la réouverture de la version précédente est proposée seulement si sa santé a été vérifiée.
- Nouveau programme d'installation Windows graphique pour un poste vierge ; installateur de migration séparé pour anciennes versions 1.0.65 à 1.0.72. Les données utilisateur ne sont pas incluses dans les paquets.
- Protections de confidentialité : diagnostics non sollicités neutralisés, URLs d'authentification contraintes, informations sensibles exclues du paquet et des messages de diagnostic.

## Distribution
- Installation neuve : `Assistant-Planning-Install-Windows.exe`, nécessite le téléchargement du paquet officiel.
- Migration manuelle depuis une installation compatible : `Assistant Planning - Migration.exe`, fermer l'application et attendre la fin d'une synchronisation. Ne pas supprimer les données ou sauvegardes en cas d'incident.
- Canal transactionnel : `v1.0.73-transactional` pour les actifs immuables et `transactional-channel` pour le manifeste. Le canal historique général ne doit pas être modifié.

## Recette et limites
- Suite intégrée de 270 tests JavaScript : 270 réussis, zéro échec. Contrôles natifs d'interface sur fixtures synthétiques et compilation des trois binaires Windows 1.0.73.0 réussis.
- Installation neuve : le ZIP 1.0.73 exact a passé deux contrôles de santé natifs dans un profil Windows factice. La traversée du bootstrap C# vers le moteur PowerShell embarqué et masqué a été vérifiée sur paquet synthétique, en succès et en échec, avec conservation des données factices. Les intégrations Windows sont simulées, non testées sur un poste vierge réel.
- Les 5 632 fichiers du paquet sont contrôlés par empreinte et taille ; le delta contient 32 changements et sa taille est d'environ 1,06 Mo. Les scripts incorporés dans les installateurs et le paquet incorporé à la migration correspondent exactement aux sources et empreintes attendues.
- Aucun test de cette version n'a modifié une installation utilisateur, un agenda réel ou envoyé de mail réel. Une recette croisée du paquet exact sur profil Windows factice est requise avant décision de diffusion ; le résultat détaillé sera conservé avec les preuves de recette.
- Windows uniquement : pas de version Mac validée. Les exécutables ne sont pas signés Authenticode. Les tests de coupure et de manque de ressources sont des simulations contrôlées : ils ne garantissent pas la récupération sur tout matériel ni toute panne physique. En cas de restauration non confirmée, ne pas forcer de nouvelle mise à jour ; conserver les sauvegardes et demander de l'aide.
