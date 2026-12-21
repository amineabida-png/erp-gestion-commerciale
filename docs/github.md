# Dépôt GitHub — organisation proposée (rien n'a été poussé)

- `main` : branche protégée, toujours déployable. Protection : PR obligatoire, CI verte obligatoire
  (`CI / verify`), au moins 1 relecture, pas de push forcé, pas de suppression.
- `feat/<sujet>` : une branche par phase ou fonctionnalité (ex. `feat/phase-1-socle`), fusionnée par PR.
- `fix/<sujet>` : corrections.
- Secrets : uniquement dans les « Secrets » GitHub ou Railway, jamais dans le dépôt (`.env` est ignoré ;
  `.env.example` ne contient que des valeurs `change-me`).
- La CI (`.github/workflows/ci.yml`) exécute lint, typecheck, tests unitaires et d'intégration, build et Playwright
  sur un PostgreSQL éphémère. Elle **ne déploie rien**.
