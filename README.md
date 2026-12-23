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
- `/sales/payments` : encaissements (espèces avec timbre, chèque, effet, virement, carte ; partiels ; reçus) — `/cash` :
  caisses et sessions (ouverture, mouvements, clôture avec écart) — module « Caisse ».
- `/pos` : point de vente plein écran (scan, espèces avec rendu et timbre, carte, ticket 80 mm) ; chaque caisse est
  en ligne ou autorisée hors connexion (application installable, tickets envoyés au retour du réseau) — `/pos/tickets` :
  tickets de caisse (annulation motivée, facture sur demande) — module « Caisse ».
- `/inventory` et `/inventory/moves` : stock au coût moyen pondéré, entrées, ajustements, sorties au BL — module « Stock ».
- `/accounting` et `/accounting/balance` : journal des écritures générées, balance, export CSV — module « Comptabilité ».
- `/print/...?lang=fr|ar|en` : feuille A4 d'un document ou d'un reçu, à imprimer ou à enregistrer en PDF.
- `/account` : mon compte (nom, mot de passe).
- `/settings/subscription` : formule de l'entreprise, échéance, bons pour à payer et instructions de paiement.
- `/admin` : espace Super Admin — tableau de bord, entreprises (création de compte, activation et désactivation
  manuelles), bons pour, coordonnées de paiement, formules, référentiel fiscal, sessions support — réservé aux comptes
  de `platform_admin`.

Formules (HT, toutes illimitées avec les mêmes modules) : Mensuelle 99 DH, Annuelle 990 DH, À vie 3 990 DH (15 places).
Essai gratuit de 10 jours. Pas de facture d'abonnement pour le moment : le Super Admin émet un « bon pour » (raison
« ERP GESTION COMMERCIALE MAROC », nom du client, montant) et valide le paiement reçu (virement, Wafacash, Cashplus ou
autre), ce qui active le compte pour 1 mois, 1 an ou à vie.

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
