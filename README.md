# ERP SaaS Maroc — gestion commerciale multi-entreprises

ERP de gestion commerciale vendu en SaaS aux entreprises marocaines (fr / ar RTL / en, MAD,
règles fiscales marocaines paramétrables et versionnées).

- Cahier des charges et architecture : `docs/superpowers/specs/2026-12-21-erp-saas-maroc-design.md`
- Plan de la phase en cours : `docs/superpowers/plans/2026-12-22-phase-3b-documents-vente.md`
- État d'avancement : `docs/PROGRESS.md`
- Registre réglementaire (règles fiscales, sources, statut) : `docs/conformite/registre-reglementaire.md`
- Design system : `docs/design-system.md` (aperçu des composants sur `/design` en développement)

## Stack

Next.js 16 (App Router) · TypeScript · PostgreSQL 18.7 (Row-Level Security) · Prisma 7 ·
Better Auth · Zod · next-intl · Tailwind CSS 4 · Vitest · Playwright.

## Installation locale (Windows, macOS, Linux)

Prérequis : Node.js ≥ 22 et npm ≥ 10. Docker et PostgreSQL ne sont **pas** nécessaires
en local : `npm run db:start` lance un vrai PostgreSQL 18.7, même version que la production (binaires `embedded-postgres`) dans `.pgdata/`.

```bash
npm install                     # installe aussi le client Prisma
cp .env.example .env            # puis remplacer chaque "change-me" par un secret aléatoire
npm run db:start                # terminal 1 : PostgreSQL local (port 5433), laisser tourner
npm run db:bootstrap            # terminal 2 : crée les rôles erp_owner / erp_app / erp_platform et les bases erp_dev, erp_test
npm run db:migrate              # applique les migrations sur erp_dev
npm run db:seed                 # plans, référentiel fiscal (statut « à valider »), Super Admin si SEED_ADMIN_* est rempli
npm run dev                     # http://localhost:3000
```

Pour générer un secret : `node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"`.

### Rôles PostgreSQL

| Rôle | Usage | RLS |
|---|---|---|
| `erp_owner` | propriétaire du schéma, **migrations uniquement** | — |
| `erp_app` | exécution de l'application | soumis (NOBYPASSRLS) |
| `erp_platform` | espace Super Admin uniquement (`src/platform/admin`) | contourne (BYPASSRLS) |

## Espaces de l'application

- `/signup`, `/login` : inscription d'une entreprise, connexion.
- `/` et `/settings/*` : espace de l'entreprise (menus filtrés selon le rôle).
- `/customers` : clients (fiche, identifiants marocains, conditions de paiement, contacts) — module « Clients ».
- `/products` et `/products/categories` : catalogue des produits et services, catégories — module « Catalogue ».
- `/sales/quotes`, `/sales/orders`, `/sales/deliveries`, `/sales/invoices`, `/sales/credit-notes` : devis, commandes,
  bons de livraison, factures et avoirs (brouillon, validation numérotée, transformations partielles) — module « Ventes ».
- `/settings/subscription` : abonnement de l'entreprise (factures, paiements, déclaration d'un virement ou d'un chèque).
- `/admin` : espace Super Admin — tableau de bord, entreprises, facturation, profil de la plateforme, abonnements,
  référentiel fiscal, sessions support — réservé aux comptes de `platform_admin`.

`npm run billing:run` émet les factures d'abonnement dues (même traitement que le bouton de `/admin/billing`).

## Tests

```bash
npm test             # unitaires + intégration sur la base erp_test (réinitialisée à chaque exécution)
npm run test:e2e     # parcours navigateur (Playwright) sur erp_test, port 3100
npm run lint && npm run typecheck
```

Les tests refusent de s'exécuter si les variables `*_TEST` ne visent pas la base `erp_test`.

## Déploiement

Voir `docs/deploiement.md` (préparé, **aucun déploiement sans validation explicite du propriétaire**)
et `docs/github.md` (branches, protection, CI de vérification sans déploiement).
