# État d'avancement

## Phase 1 — Socle (branche `feat/phase-1-socle`)

Plan : `docs/superpowers/plans/2026-12-21-phase-1-socle.md` — 14 tâches, toutes réalisées.

### Fait

| Domaine | Contenu | Preuve |
|---|---|---|
| Base et isolation | PostgreSQL 18.7 (version de production depuis la phase 2), 3 rôles (`erp_owner` migrations, `erp_app` soumis à la RLS, `erp_platform` Super Admin), RLS forcée sur toutes les tables à `tenant_id`, aucune ligne visible sans `app.tenant_id` ; identifiants étrangers relus via la RLS avant liaison | `tests/integration/rls.test.ts`, `settings-structure.test.ts` |
| Authentification | Inscription d'entreprise en une transaction (tenant, profil, 12 rôles, exercice, séquences, modules), connexion, déconnexion, mot de passe oublié (lien 1 h, sessions révoquées), limitation des tentatives (5 / 15 min), sélection d'entreprise | `signup`, `context`, `e2e/auth.spec.ts` |
| Permissions | Catalogue ressource × action, 12 rôles par défaut (dont expert-comptable externe), rôles personnalisés, on ne peut accorder que ce qu'on possède, dernier admin protégé | `permissions`, `members`, `e2e/shell.spec.ts` |
| Actions serveur | Chaîne unique : statut du tenant → permission → Zod → transaction RLS → module → traitement → audit | `define-action.test.ts` |
| Entreprise marocaine | ICE (15 chiffres), IF, RC + ville, TP, CNSS, téléphone normalisé, chiffres arabes acceptés, logo (PNG/JPEG/WebP ≤ 1 Mo, contrôle par signature) | `identifiers`, `company-profile` |
| Structure | Agences, entrepôts, exercices (sans chevauchement, clôture définitive), numérotation sans trou (100 validations concurrentes → 100 numéros consécutifs), modules activables selon le plan, limites du plan côté serveur | `sequences`, `limits`, `settings-structure` |
| Membres | Invitation par email (jeton haché, usage unique), acceptation, changement de rôle et d'agences, désactivation | `members`, `e2e/phase1-flow.spec.ts` |
| Langues | fr / ar (RTL complet) / en, choix mémorisé, formats CLDR MAD et dates jj/mm/aaaa, fuseau Africa/Casablanca, aucune clé manquante (test statique) | `i18n-keys`, `i18n-usage`, `format`, `e2e/i18n.spec.ts` |
| Design system et cadre | Jetons clair/sombre contrôlés WCAG AA, composants, barre latérale repliable, tiroir mobile, navigation filtrée par droits et modules, aucun lien mort (test), aucune classe directionnelle physique | `nav-config`, `e2e/shell.spec.ts`, `docs/design-system.md` |
| Écrans de paramétrage | Entreprise, agences, entrepôts, exercices, numérotation, modules, utilisateurs, rôles et droits, taxes, journal d'audit (pagination, export CSV protégé contre l'injection de formules), accès support | e2e |
| Référentiel fiscal | Règles versionnées TVA / timbre / mentions, toutes `UNVERIFIED` avec leur source ; validation Super Admin exigeant référence + URL https + validateur ; bandeau « Taux non validés » | `fiscal-rules`, `fiscal-seed`, `e2e/fiscal-support.spec.ts`, `docs/conformite/registre-reglementaire.md` |
| Accès support | Autorisation explicite du client (1-72 h, 24 h par défaut), révocable, revérifiée à chaque requête, lecture seule, chaque accès audité `support:true` et visible par le client | `support-grants`, e2e |
| Infrastructure préparée (non exécutée) | `docs/deploiement.md` (Railway, rôles, migrations, volume, sauvegardes), `docs/github.md`, `.github/workflows/ci.yml` (vérification seulement) | — |

### Vérification complète — sortie réelle du 2026-12-21

`npm run lint && npm run typecheck && npm test && npm run build && npm run test:e2e` → code de sortie 0

```
> erp-saas-maroc@0.1.0 lint          (aucune erreur)
> erp-saas-maroc@0.1.0 typecheck     (aucune erreur)
> erp-saas-maroc@0.1.0 test
 Test Files  24 passed (24)
      Tests  166 passed (166)
> erp-saas-maroc@0.1.0 build
✓ Compiled successfully in 3.7s      (0 avertissement)
> erp-saas-maroc@0.1.0 test:e2e
  17 passed (1.4m)
```

(Sortie après la passe de corrections de la relecture finale : matrice permissions × 12 rôles, hiérarchie et portée des
membres, verrou du dernier administrateur, réinvitation, IP de confiance, traçabilité complète du support, logo > 1 Mo,
contrôle des variables de production.)

Contrôle d'écart Prisma (schéma ↔ migrations, sur erp_test) : « This is an empty migration ».

### Points ouverts

- **Adresse IP du client** : lue dans `x-real-ip` puis dans le **dernier** élément de `x-forwarded-for`. Le comportement
  exact du proxy Railway reste à vérifier sur un déploiement de préproduction (avec votre accord).
- **Sauvegardes** : `pg_dump` exige un rôle `erp_backup` BYPASSRLS en lecture seule (voir `docs/deploiement.md` §5), à
  créer avec votre accord.
- **Avertissement `pg`** : le moteur de Prisma 7.10.1 lance en parallèle les requêtes de relations (`include`) d'une même
  transaction ; `pg` 8.23.1 les met en file et affiche une dépréciation. Sans effet aujourd'hui ; à vérifier avant tout
  passage à `pg` 9.
- **Base erp_dev locale** désynchronisée (une migration vide y a été appliquée avant d'être remplie) : à réinitialiser,
  avec l'accord du propriétaire.
- **Référentiel fiscal** : aucune règle validée ; un expert-comptable marocain doit le valider (voir le registre).
- **Recherche globale** du cadre : reportée à la phase 3 (rien à chercher en phase 1).
- **Mineurs reportés** de la relecture finale : voir la liste dans le rapport de fin de phase 1.
- Rien n'est poussé sur GitHub ni déployé sur Railway ; la base PostgreSQL existante n'a pas été consultée.

### Reste à faire — prochains plans

1. **Phase 2 — Super Admin** : tenants, plans et limites, modules, statistiques réelles de la plateforme, factures
   d'abonnement en MAD, paiements par virement ou chèque avec validation manuelle (CMI après contrat marchand).
2. **Phase 3 — Première chaîne commerciale** : clients, produits, devis → commande → BL → facture (totales ou partielles),
   avoirs, paiements multi-modes avec timbre sur espèces, caisse, mouvements de stock (CMUP), écritures comptables
   générées, PDF fr/ar, tableau de bord calculé sur les données réelles.
3. Phase dédiée au point de vente, puis achats, stocks avancés, dépenses, comptabilité complète, commerciaux, rapports.
