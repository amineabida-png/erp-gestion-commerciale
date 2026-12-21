# Composants — spécification

Les composants n'utilisent que des rôles de couleur (`bg-surface`, `text-muted`, `border-input`…), jamais de couleurs brutes.
Les propriétés logiques (`ms-`, `ps-`, `start-`, `text-start`) assurent le RTL ; les icônes directionnelles portent `rtl-flip`.
Aperçu vivant : `/design` (développement uniquement).

Button (`src/components/ui/button.tsx`)
  variants  primary, secondary, ghost, danger
  sizes     sm 32px, md 40px, lg 48px, icon 36px
  states    default, hover, focus-visible (anneau 2px accent), disabled, loading (spinner + aria-busy, libellé conservé)
  tokens    bg accent / text on-accent, radius md, font sm/500
  a11y      vrai <button>, type="button" par défaut

Input / Select / Textarea / Checkbox (`form-field.tsx`)
  states    default, focus (bordure + anneau accent), disabled (bg surface-2), invalid (aria-invalid → bordure danger)
  tokens    border-input (≥ 3:1), bg background, placeholder text-muted
FormField
  structure label (astérisque si requis) + contrôle + aide OU erreur
  a11y      htmlFor/id, aria-describedby vers l'aide ou l'erreur, aria-invalid

Card / CardHeader / CardBody — surface background, bordure border, radius lg, shadow-card
Badge — tons neutral, accent, success, warning, danger, info (paires *-subtle / texte, contrôlées AA)
Table / Th / Td / Tr — en-tête surface, `scope="col"`, défilement horizontal sur mobile, alignement `text-start`
Dialog — Radix ; focus piégé, Échap ferme, titre et description reliés, bouton Fermer étiqueté
ConfirmAction — confirmation dans l'application (jamais de `window.confirm`), erreur serveur affichée dans la fenêtre
DropdownMenu — Radix ; navigation clavier, `data-highlighted`
Tabs — Radix ; onglet actif souligné accent
Toast — sonner ; sens et position suivent la langue (bas-gauche en arabe)
EmptyState — icône, titre, description, action optionnelle
PageHeader — h1 unique par page, description, actions
ActionForm — soumet un objet issu du FormData à une action serveur, affiche les erreurs par champ traduites, toast de succès, `router.refresh()`

Cadre (`src/components/shell/`)
  AppShell     barre latérale 256px (72px repliée, mémorisée), en-tête 56px collant, contenu max 1440px
  Sidebar      liens filtrés par `buildNav(permissions, modules)` ; `aria-current="page"` ; libellés en sr-only une fois repliée
  Mobile       < lg : tiroir Radix depuis le bord de début (droite en arabe), se ferme à la navigation
  TenantSwitcher  menu seulement s'il y a plusieurs entreprises
  ThemeToggle  classe `dark`/`light` sur <html> + cookie `theme` lu côté serveur (pas de flash)
