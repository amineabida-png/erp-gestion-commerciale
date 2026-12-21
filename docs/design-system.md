# Design system

- **Jetons** : `replica/design/tokens.json` (clair) et `tokens.dark.json` (sombre), vérifiés WCAG AA (22 paires, 0 échec).
  Ils sont recopiés en variables CSS dans `src/app/globals.css` (`--c-*`) et exposés à Tailwind 4 via `@theme inline`
  (`bg-background`, `bg-surface`, `bg-surface-2`, `border-border`, `border-input`, `text-foreground`, `text-muted`,
  `accent`, `accent-hover`, `accent-subtle`, `on-accent`, `danger|success|warning|info` + `*-subtle`).
- **Thème** : clair par défaut, sombre via la classe `dark` (cookie `theme`), sinon préférence système.
- **Typographie** : IBM Plex Sans (latin) et IBM Plex Sans Arabic (arabe, appliquée en RTL), licences OFL.
- **Icônes** : Lucide (ISC).
- **RTL** : uniquement des propriétés logiques ; aucune classe physique `ml-/mr-/pl-/pr-/left-/right-` (contrôlé).
- **Composants** : voir `replica/design/components.md` ; aperçu sur `/design` en développement.
- **Navigation** : `src/components/shell/nav-config.ts` — une entrée n'est listée que si sa page existe (test unitaire)
  et n'est affichée que si l'utilisateur a la permission (et le module actif le cas échéant).
