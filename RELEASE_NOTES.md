# Assistant Planning 1.0.77 - Clarification du compte rendu

- Dendreo est indique comme verifie lorsqu'un conflit de planning est la seule raison de la synchronisation partielle. Les autres erreurs restent signalees.
- Seuls les conflits effectivement detectes par le moteur de synchronisation sont affiches dans le mail et le calendrier. Les jours feries, les vacances scolaires et les conges superposes ne sont plus assimiles a des conflits par la presentation.
- Les indisponibilites existantes restent protegees et les regles metier ne changent pas.
- 291 tests JavaScript reussis, y compris le nouveau cas de regression.