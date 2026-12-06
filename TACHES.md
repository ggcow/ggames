# Tâches

Suivi interne du développement. Les tâches du développeur ne passent pas par les issues : une branche = une
PR draft, et la PR porte l'objectif, le plan et l'état. Ce fichier donne seulement la vue d'ensemble.

## En cours

| Tâche                          | Branche                         | PR                                           | État       | Staging                          |
| ------------------------------ | ------------------------------- | -------------------------------------------- | ---------- | -------------------------------- |
| Production                     | `main`                          | —                                            | Production | https://ggames-cw2.pages.dev     |
| Pièces, diamants et animations | `feat/economie-pieces-diamants` | [#1](https://github.com/ggcow/ggames/pull/1) | En pause   | https://ggames-staging.pages.dev |

## Règles

- Pas d'issue pour une tâche interne : la PR draft est la fiche de la tâche.
- Un titre de PR dit ce que la branche doit livrer.
- La PR est créée tôt, même sans code, et mise à jour au fil du travail.
- `TACHES.md` est mis à jour dans la même PR quand une tâche commence, change d'état ou se termine.
- Une branche fusionnée est supprimée ; son historique reste dans `main`.
- Chaque push sur une branche autre que `main` déploie le staging. Le staging est partagé : la dernière branche
  poussée est celle qui s'affiche.
- Chaque push sur `main` crée une release et déploie la production.
