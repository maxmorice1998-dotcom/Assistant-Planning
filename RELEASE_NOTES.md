# Assistant Planning 1.0.95

- Le compte Google réellement authentifié est comparé au compte enregistré avant de confirmer l’agenda ou de synchroniser.
- Un compte différent ou non confirmé est signalé clairement ; le courriel n’est jamais transmis à une autre identité.
- Un agenda dont les droits d’écriture ne sont pas confirmés ne peut plus être sélectionné ni dupliqué automatiquement.
- Dendreo continue de fonctionner lorsque Google doit être reconnecté. Inclut les améliorations de planification et d’historique de la 1.0.94.

# Assistant Planning 1.0.94

- Deux déclenchements automatiques rapprochés ne sont dédupliqués que lorsqu’ils concernent les mêmes comptes, agendas et paramètres de synchronisation.
- Un changement simultané de mode est relu sous verrou avant toute vérification : aucun service nouvellement désactivé n’est contacté.
- Un historique local illisible, incomplet ou contradictoire n’invente plus une réussite ni ne fait croire à l’absence de synchronisation.
- Les 30 derniers résultats réels restent triés par date, même si d’anciens enregistrements sont désordonnés.

# Assistant Planning 1.0.93

- En cas d’indisponibilité Dendreo, le compte rendu inclut le calendrier Google vérifié des occupations synchronisées, ou à défaut le planning AGATT vérifié.
- Les jours non vérifiés et les TMJ ignorées sont identifiés, sans présenter une absence d’occupation comme une disponibilité.
- Lorsque les deux agendas échouent, le courriel indique une synchronisation interrompue et les actions à entreprendre.
- Aucune lecture AGATT non vérifiée ne permet de présenter un calendrier comme actualisé.
- Inclut les protections de progression et de restauration de la 1.0.92.

# Assistant Planning 1.0.92

- Une tentative concurrente ou refusée avant le démarrage ne remplace plus le journal de progression d'une autre opération.
- Un journal de restauration illisible ou invalide bloque les écritures jusqu'à vérification.
- Un journal d'échec invalide ne déclenche plus de nouvelle tentative automatique.
- Une version installée non identifiable ne peut pas déclencher une mise à jour automatique.

# Assistant Planning 1.0.91

- Les horaires Google sont comparés dans le fuseau Europe/Paris : des heures UTC équivalentes ne provoquent plus de modification inutile, et un décalage erroné est détecté.
- Un événement Google annulé ne peut plus être considéré comme un remplacement vérifié.
- Les codes détaillés AGATT incompatibles avec la cellule affichée sont traités comme incertains, sans inventer ni supprimer d'occupation.
- La preuve de lecture AGATT est contrôlée pour chaque date et identifiant avant toute modification des agendas.
- Lorsque seules des gardes nocturnes sont confirmées et que le repos Dendreo est désactivé, les anciens repos générés et dont l'annulation est prouvée sont nettoyés. Une source vide ou incertaine reste protégée.