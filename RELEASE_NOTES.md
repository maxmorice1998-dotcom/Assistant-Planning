# Assistant Planning 1.0.71 — correctifs Windows pilote

- Lors d’une mise à jour lancée depuis l’interface, une fenêtre dédiée prend le relais : étape réelle, pourcentage d’installation, temps écoulé et message d’erreur. La fenêtre principale se ferme uniquement après préparation de ce suivi.
- Résilience supplémentaire : les seuls conflits transitoires de partage Windows lors du remplacement atomique du journal déclenchent des tentatives bornées. Le journal et sa sauvegarde restent contrôlés ; un verrou persistant est refusé sans écriture de secours destructive.
- Après contrôle de démarrage, validation du journal et libération des verrous, Assistant Planning est rouvert une seule fois. Une mise à jour interrompue ou un journal incohérent ne peuvent pas déclencher de redémarrage automatique. Les tâches d’arrière-plan restent silencieuses.
- Cette amélioration concerne les mises à jour **lancées depuis 1.0.71 ou une version ultérieure**. Le passage 1.0.70 vers 1.0.71 est encore géré par l’ancien mécanisme : rouvrir manuellement l’application une fois le remplacement validé.
- Correction Google Agenda : passage d’une garde horaire à une journée entière sur la date de départ, avec le même identifiant et sans doublon. Les champs horaires incompatibles sont explicitement effacés ; les informations non gérées et l’ETag restent respectés. Pas de notification aux invités. Les gardes de 12 h et le filtrage TMJ restent inchangés.
- Les trois modes de synchronisation sont nommés clairement : AGATT → Google Agenda, AGATT → Dendreo, AGATT → Google Agenda et Dendreo. AGATT est requis dans les trois modes.

Le paquet Windows n’est pas signé Authenticode. Aucun binaire Mac n’est livré. Distribution pilote transactionnelle ; le canal stable n’est pas modifié par cette version.
