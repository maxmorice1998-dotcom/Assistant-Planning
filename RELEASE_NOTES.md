# Assistant Planning 1.0.69 — préversion Windows transactionnelle

**Pilote téléchargeable uniquement.** Ne change ni la version stable ni le pointeur automatique du canal existant. Migration depuis 1.0.65–1.0.68, idéalement depuis le correctif de confidentialité 1.0.67 ou la préversion 1.0.68. Version 1.0.64 ou antérieure : passer d'abord par 1.0.67. Pas d'installation neuve directe de ce pilote.

- Correction du blocage des boutons Connecter AGATT et Dendreo : le verrou détenu par la connexion elle-même ne bloque plus l’ouverture du navigateur. Les synchronisations ou mises à jour concurrentes restent interdites.
- Résumés factuels de synchronisation : état de chaque service, prochaine action et détails disponibles à part. Notices compactes, adaptées à la taille du texte et du moniteur ; pas de défilement pour un message court, pas de 100 % en cours après interruption.
- Paramètres > Avancé : bouton Désinstaller, confirmation claire. Par défaut : conservation des réglages, connexions, historique et sauvegardes. Suppression des données locales et de la sauvegarde vérifiable uniquement par choix explicite séparé. Aucun changement dans les agendas Google et Dendreo.
- Déclaration du logiciel dans Applications installées de Windows, même confirmation native. Inscription après migration réussie et nouvelle tentative au prochain démarrage normal ; aucun écrasement de clé de registre étrangère. Une intégration inconnue ou une récupération active bloque la désinstallation.
- Désinstallation autorisée par un signal de confirmation atomique lié au nonce et au processus parent ; un dépassement de délai, une annulation ou une fermeture tardive sans feu vert ne peut déclencher de retrait. Vérification du chemin de quarantaine avant retrait des intégrations. 
- Inventaire SHA-256 des fichiers distribués, vérification des tâches/raccourcis/registre avant suppression, reprise prudente si un nettoyage échoue. Ne jamais supprimer manuellement les sauvegardes.
- Moteur de synchronisation inchangé, aucun ajout de collecte ou d'envoi développeur.
- Sur le poste de recette, hachage du package complet pouvant durer plusieurs minutes à 80 % avant validation finale ; ne pas fermer tant que le contrôle n'est pas terminé.

Windows uniquement, exécutable non signé. Pas de validation Mac. Vérification réelle des fichiers de programme et de la migration dans un profil de données synthétique ; registre, planificateur et raccourcis testés en simulation, pas sur un compte Windows jetable indépendant. Cette version demeure pilote.