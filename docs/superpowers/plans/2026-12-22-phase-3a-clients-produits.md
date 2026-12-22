# Phase 3 — Lot A : clients et produits — Plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Objectif :** livrer les fiches clients (module `crm`) et le catalogue de produits et services (module `catalog`), base de la chaîne de vente du lot B.

**Architecture :**
- Quatre tables tenant, sous RLS forcée : `customer`, `customer_contact`, `product_category` et `product`.
- Les actions serveur passent par `ActionSpec` et `runAction` (statut → permission → Zod → transaction → module → traitement → audit), comme `src/modules/settings/warehouses/specs.ts`.
- Les écrans sont des pages serveur, avec des formulaires `ActionForm`.

**Stack :** Next.js 16.5 (App Router), Prisma 7.10 (`npx prisma generate` après chaque changement de schéma), PostgreSQL 18.7 local (`node scripts/pg-local.mjs`), Zod 4, next-intl 4, Vitest et Playwright.

**Références :**
- Cahier des charges : `docs/superpowers/specs/2026-12-21-erp-saas-maroc-design.md`, §6 « Tiers » et « Catalogue » et §8 « Phase 3 ».
- Plan d'ensemble validé par le client le 2026-12-22 : lot A = clients et produits.

## Contraintes globales

- Tout se fait en local (erp_dev et erp_test). Aucun déploiement, aucune action sur Railway ni sur la base PostgreSQL existante, aucun envoi sur GitHub sans l'accord explicite du client.
- Tout texte visible existe en fr, ar (RTL) et en. Le test `i18n-keys` doit rester vert. Aucune classe directionnelle physique (`ml-`, `pr-`, `left-`…) : on utilise `ms-`, `pe-`, `start-`, etc.
- Aucune donnée inventée, aucun bouton sans effet. Une entrée de navigation ne pointe que vers une route existante (test `nav-config`).
- Chaque nouvelle table à `tenant_id` : `ENABLE` et `FORCE ROW LEVEL SECURITY`, politique `tenant_isolation`, GRANT explicites à `erp_app`. Aucun privilège par défaut n'existe.
- Une clé étrangère vers une ligne tenant est relue via la RLS avant la liaison, sinon NOT_FOUND. La contrainte FK seule ne filtre pas par entreprise.
- Montants en MAD : `Decimal(14,2)`. La saisie accepte les chiffres arabes et la virgule décimale, normalisés avant le contrôle.
- La TVA vient du référentiel fiscal (`tax_rule`, kind `VAT`, codes `VAT_20`, `VAT_10`, `VAT_EXEMPT`). Le produit stocke le **code**, pas un taux recopié. Le lot B lira le taux en vigueur à la date du document.
- Commits signés `amineabida-png@users.noreply.github.com`, terminés par `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Contrôle d'écart Prisma vide après chaque migration : `PRISMA_MIGRATE_URL=<DATABASE_URL_OWNER_TEST> npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script` → « This is an empty migration. ».

## Points de vigilance (tests ajoutés aux tâches concernées)

1. ICE, téléphone, prix ou plafond saisis avec des chiffres arabes, des espaces ou une virgule sont acceptés et normalisés (Tâche 2 et Tâche 3).
2. Un ICE déjà utilisé par un autre client de l'entreprise, même archivé, donne CONFLICT sur le champ `ice`. Le même ICE reste permis dans une autre entreprise (Tâche 2).
3. Deux créations simultanées sans code donnent deux codes clients distincts et consécutifs (Tâche 2).
4. Une catégorie, un commercial ou un client d'une autre entreprise passé en identifiant donne NOT_FOUND, jamais une liaison (Tâche 2 et Tâche 3).
5. Une recherche contenant `%` ou `_` est traitée littéralement et ne renvoie pas toute la liste (Tâche 2).

---

### Tâche 1 : schéma, RLS, droits et modules

**Fichiers :**
- Modifier : `prisma/schema.prisma` (modèles `Customer`, `CustomerContact`, `ProductCategory`, `Product` ; enums `CustomerKind`, `ProductKind` ; relations inverses sur `Tenant` et `Membership`).
- Créer :
  - la migration `prisma/migrations/20261222100000_crm_catalog/migration.sql`, générée par `npx prisma migrate dev --create-only --name crm_catalog`, puis complétée en SQL par la RLS, les GRANT et les index partiels ;
  - la migration `prisma/migrations/20261222100100_crm_catalog_permissions/migration.sql`.
- Modifier :
  - `src/platform/permissions/catalog.ts` ;
  - `src/platform/permissions/default-roles.ts` ;
  - `src/platform/tenancy/modules.ts`.
- Tests : `tests/integration/rls.test.ts` et `tests/unit/default-roles.test.ts` (à créer s'il n'existe pas).

**Interfaces produites :**

*Modèle `Customer` (table `customer`) :*
- `id`, `tenantId` ;
- `code` : unique par entreprise ;
- `kind` (`COMPANY` | `INDIVIDUAL`), `name`, `tradeName?` ;
- identifiants : `ice?`, `ifNumber?`, `rcNumber?`, `rcCity?` ;
- coordonnées : `phone?`, `email?` ;
- adresses : `billingAddress?`, `billingCity?`, `deliveryAddress?`, `deliveryCity?` ;
- conditions : `paymentTermDays Int @default(0)`, `creditLimitMad Decimal(14,2)?` ;
- `salesRepId?` : FK `membership.id` ;
- `notes?`, `active @default(true)`, horodatages.

Index partiel unique `(tenant_id, ice) WHERE ice IS NOT NULL`, écrit en SQL dans la migration. Les clients archivés sont inclus.

*Modèle `CustomerContact` (table `customer_contact`) :*
- `id`, `tenantId` ;
- `customerId` : FK, `onDelete: Cascade` ;
- `name`, `jobTitle?`, `phone?`, `email?`, horodatages.

*Modèle `ProductCategory` (table `product_category`) :*
- `id`, `tenantId`, `code`, `name`, `active` ;
- `@@unique([tenantId, code])`.

*Modèle `Product` (table `product`) :*
- `id`, `tenantId`, `kind` (`STOCK` | `SERVICE`) ;
- `reference` : unique par entreprise ;
- `name`, `description?` ;
- `barcode?` : index partiel unique `(tenant_id, barcode) WHERE barcode IS NOT NULL` ;
- `categoryId?` : FK `product_category` ;
- `brand?` (texte libre), `unit` (texte, voir `UNITS` à la Tâche 3), `vatCode` (texte) ;
- `salePriceHt Decimal(14,2)`, `purchasePriceHt Decimal(14,2)?` ;
- `active`, horodatages.

*Catalogue des droits — ajouter :*

```ts
"crm.customers": ["view", "create", "update", "delete"],
"catalog.products": ["view", "create", "update", "delete"],
"catalog.categories": ["view", "create", "update", "delete"],
"catalog.costs": ["view"],
```

*Rôles par défaut (en plus de leurs droits actuels) :*
- `general_manager` : tous les `view` (déjà via `allViews`), plus `create` et `update` sur `crm.customers`, `catalog.products` et `catalog.categories` ;
- `sales_director` : `crm.customers.*`, `catalog.products.view`, `catalog.categories.view` ;
- `finance_manager` : `crm.customers.view`, `crm.customers.update`, `catalog.products.view`, `catalog.costs.view` ;
- `purchasing_manager` :
  - `catalog.products` : `view`, `create`, `update` ;
  - `catalog.categories` : `view`, `create`, `update` ;
  - `catalog.costs.view` ;
- `stock_manager` : `catalog.products.*`, `catalog.categories.*`, `catalog.costs.view` ;
- `sales_rep` : `crm.customers` (`view`, `create`, `update`), `catalog.products.view`, `catalog.categories.view` ;
- `cashier` : `crm.customers.view`, `catalog.products.view` ;
- `accountant` : `crm.customers.view`, `catalog.products.view`, `catalog.costs.view` ;
- `external_accountant` : `crm.customers.view`, `catalog.products.view`, `catalog.costs.view` ;
- `manager` : `crm.customers` (`view`, `update`), `catalog.products` (`view`, `update`), `catalog.categories.view` ;
- `basic_user` : `catalog.products.view`.

*Autres changements :*
- La migration de droits fait le même `INSERT … SELECT … ON CONFLICT DO NOTHING` que `20261221190000_subscription_permissions`, pour les rôles système existants (admin : toutes les nouvelles permissions).
- `MODULES` : `crm` et `catalog` passent à `implemented: true`.

- [ ] **Étape 1 : écrire les tests qui échouent.** Dans `rls.test.ts` :
  - `it("toute table publique ayant une colonne tenant_id a la RLS activée et forcée")` interroge `pg_class` / `information_schema.columns` (via `platformDb.$queryRaw`) et attend une liste vide de tables sans `relrowsecurity` ni `relforcerowsecurity`.
  - `it("le tenant A ne voit ni les clients ni les produits du tenant B")` insère une ligne par `platformDb` pour B, puis attend 0 ligne vue depuis `withTenant(A.ctx, …)`.

  Dans `default-roles.test.ts` :
  - `expect(resolveRolePermissions(role("sales_rep"))).toContain("crm.customers.create")` ;
  - `expect(resolveRolePermissions(role("sales_rep"))).not.toContain("catalog.costs.view")`.
- [ ] **Étape 2 : lancer les tests et vérifier l'échec.**
  - Commande : `npx vitest run tests/integration/rls.test.ts tests/unit/default-roles.test.ts`
  - Attendu : ÉCHEC (modèle `customer` inconnu, permission absente).
- [ ] **Étape 3 : implémenter.**
  - Écrire le schéma et la migration (RLS, GRANT `SELECT, INSERT, UPDATE, DELETE` à `erp_app` sur les 4 tables, index partiels).
  - Mettre à jour le catalogue, les rôles et les modules.
  - Lancer `npx prisma migrate dev` sur erp_dev puis `npx prisma generate`.
- [ ] **Étape 4 : relancer les tests et vérifier la réussite.**
  - Commande : la même que l'étape 2, plus `npx vitest run tests/integration/permission-matrix.test.ts tests/unit`.
  - Attendu : RÉUSSITE, et contrôle d'écart Prisma vide.
- [ ] **Étape 5 : commit.** `feat(crm,catalog): schéma, RLS, droits et modules clients et catalogue`.

### Tâche 2 : clients (actions serveur)

**Fichiers :**
- Créer : `src/modules/crm/customers/specs.ts`, `src/modules/crm/customers/actions.ts`, `src/lib/money.ts`.
- Test : `tests/integration/customers.test.ts`.

**Interfaces :**

*Consomme* (Tâche 1) :
- le modèle `customer` ;
- les permissions `crm.customers.*` ;
- le module `crm` ;
- de l'existant : `iceSchema`, `ifSchema`, `phoneMaSchema` et `normalizeDigits` de `@/lib/morocco/identifiers`, et `optionalText` de `@/modules/settings/shared`.

*Produit — validateur de montant :* `src/lib/money.ts` exporte `madAmountSchema(maxIntDigits = 12)`. C'est une chaîne Zod qui :
- normalise les chiffres arabes et retire les espaces ;
- remplace `,` par `.` ;
- vérifie `^\d{1,N}(\.\d{1,2})?$`, avec le message `errors.amount_format`.

*Produit — actions serveur*, toutes avec `module: "crm"` :

| Action | Permission | Entrée | Sortie |
|---|---|---|---|
| `listCustomersSpec` | `view` | `{ q?: string; status: "active" \| "archived" \| "all" = "active"; page: number = 1 }` | `{ rows: CustomerRow[]; total: number; pageSize: 30 }` |
| `getCustomerSpec` | `view` | `{ id }` | `CustomerDetail`, contacts compris |
| `listSalesRepOptionsSpec` | `view` | — | `{ id: string; name: string }[]`, membres ACTIVE de l'entreprise |
| `createCustomerSpec` | `create` | — | `{ id; code }` |
| `updateCustomerSpec` | `update` | — | `{ id }` |
| `archiveCustomerSpec` | `delete` | — | `{ id }` |
| `restoreCustomerSpec` | `delete` | — | `{ id }` |
| `addContactSpec` | `update` | — | `{ id }` |
| `updateContactSpec` | `update` | — | `{ id }` |
| `removeContactSpec` | `update` | — | `{ id }` |

La permission se lit `crm.customers.<colonne>`. `CustomerRow` contient `id`, `code`, `kind`, `name`, `ice`, `phone`, `city` (= `billingCity`) et `active`.

*Règles :*
- La recherche `q` (au plus 100 caractères) porte sur `code`, `name`, `tradeName`, `ice` et `phone`, sans tenir compte de la casse. Les caractères `%`, `_` et `\` sont échappés : passer par `$queryRaw` avec `ILIKE … ESCAPE '\'`, ou vérifier que Prisma `contains` les échappe ; le test tranche.
- Le code client est facultatif. S'il est vide, il est généré sous la forme `CLI-000001`, sous un verrou `SELECT id FROM tenant WHERE id=… FOR UPDATE`, à partir du plus grand suffixe numérique existant + 1. Des trous sont permis : ce n'est pas un document fiscal. Le format d'un code saisi est `^[A-Z0-9_-]{2,20}$`, en majuscules.
- `kind = COMPANY` rend `ice` obligatoire (`errors.ice_required` sur `ice`). `rcNumber` exige `rcCity`, comme pour la fiche entreprise.
- `paymentTermDays` est un entier de 0 à 365. `creditLimitMad` est facultatif et passe par `madAmountSchema`.
- `salesRepId` est relu par `tx.membership.findFirst({ where: { id, tenantId: ctx.tenantId, status: "ACTIVE" } })`, sinon NOT_FOUND. La RLS de `membership` laisse aussi lire les lignes de l'utilisateur lui-même : il faut filtrer explicitement par entreprise.
- Un ICE ou un code en double donne CONFLICT avec `errors.ice_taken` ou `errors.code_taken` sur le champ.
- Les actions de contacts relisent le client via la RLS.
- Audit : `customer.create`, `customer.update`, `customer.archive`, `customer.restore`, `customer.contact_add`, `customer.contact_update` et `customer.contact_remove`, avec l'état avant et après.

- [ ] **Étape 1 : écrire les tests qui échouent** dans `customers.test.ts`, avec les contextes `adminContext()` et `memberContext()` :
  - `"création d'une société : code CLI-000001 généré, ICE normalisé depuis « ٠٠١ ٥٢٣ ... »"` → `code === "CLI-000001"` et `ice` de 15 chiffres latins ;
  - `"société sans ICE → VALIDATION, fieldErrors.ice = errors.ice_required"` ;
  - `"particulier sans ICE accepté"` ;
  - `"ICE en double, même archivé → CONFLICT ice ; même ICE dans l'entreprise B → OK"` ;
  - `"deux créations simultanées → codes distincts consécutifs"`, avec `Promise.all` de deux `runAction` ;
  - `"plafond « 12 500,50 » enregistré 12500.50 ; délai 400 → VALIDATION"` ;
  - `"commercial d'une autre entreprise → NOT_FOUND"` ;
  - `"modifier ou archiver le client de B → NOT_FOUND"` ;
  - `"recherche « 50% » ne renvoie que le client dont le nom contient « 50% »"` ;
  - `"liste paginée par 30, filtre archivés"` ;
  - `"contacts : ajout, modification, suppression ; contact d'un client de B → NOT_FOUND"` ;
  - `"commercial (sales_rep) crée mais ne peut pas archiver → FORBIDDEN ; caissier ne peut pas créer → FORBIDDEN"` ;
  - `"module crm désactivé → MODULE_DISABLED"`.
- [ ] **Étape 2 : lancer les tests et vérifier l'échec.**
  - Commande : `npx vitest run tests/integration/customers.test.ts`
  - Attendu : ÉCHEC (module introuvable).
- [ ] **Étape 3 : implémenter** les actions et `madAmountSchema`. Ajouter les clés d'erreur (`errors.ice_required`, `errors.ice_taken`, `errors.payment_term_range`) en fr, ar et en.
- [ ] **Étape 4 : relancer les tests et vérifier la réussite.**
  - Commande : la même que l'étape 2, plus `npx vitest run tests/integration/permission-matrix.test.ts`.
  - Attendu : RÉUSSITE.
- [ ] **Étape 5 : commit.** `feat(crm): fiches clients (ICE, conditions, commercial, contacts), recherche et archivage`.

### Tâche 3 : catégories et produits (actions serveur)

**Fichiers :**
- Créer :
  - `src/modules/catalog/categories/specs.ts` et `actions.ts` ;
  - `src/modules/catalog/products/specs.ts` et `actions.ts` ;
  - `src/modules/catalog/units.ts`.
- Test : `tests/integration/catalog.test.ts`.

**Interfaces :**

*Consomme :*
- les modèles et permissions de la Tâche 1 ;
- `madAmountSchema` de la Tâche 2 ;
- `getApplicableVatRates(tx, date)` et `casablancaToday()` de `@/platform/fiscal/rates`.

*Produit — unités :* `UNITS = ["UNIT","KG","G","T","L","ML","M","M2","M3","HOUR","DAY","PACKAGE"] as const`, `type Unit`. Les libellés sont traduits sous `units.<KEY>`.

*Produit — catégories*, toutes avec `module: "catalog"` :

| Action | Permission |
|---|---|
| `listCategoriesSpec` | `catalog.categories.view` |
| `createCategorySpec` | `catalog.categories.create` |
| `updateCategorySpec` | `catalog.categories.update` |
| `archiveCategorySpec` | `catalog.categories.delete` |

Le code suit `codeSchema` de `settings/shared`. Un code en double donne CONFLICT.

*Produit — produits*, toutes avec `module: "catalog"` :

| Action | Permission | Entrée | Sortie |
|---|---|---|---|
| `listProductsSpec` | `catalog.products.view` | `{ q?, categoryId?, kind?, status, page }` | `{ rows: ProductRow[]; total; pageSize: 30 }` |
| `getProductSpec` | `catalog.products.view` | — | — |
| `listVatOptionsSpec` | `catalog.products.view` | — | `{ code; label; ratePercent; status }[]`, issu de `getApplicableVatRates(tx, casablancaToday())` |
| `createProductSpec` | `catalog.products.create` | — | `{ id }` |
| `updateProductSpec` | `catalog.products.update` | — | `{ id }` |
| `archiveProductSpec` | `catalog.products.delete` | — | `{ id }` |
| `restoreProductSpec` | `catalog.products.delete` | — | `{ id }` |

*Règles :*
- `ProductRow` contient `id`, `reference`, `name`, `kind`, `categoryName`, `unit`, `vatCode`, `salePriceHt` (chaîne à 2 décimales) et `active`.
- `purchasePriceHt` n'apparaît dans `ProductRow` et `getProductSpec` que si `ctx.permissions` contient `catalog.costs.view`. Dans le cas contraire, le champ est absent de l'objet renvoyé.
- La référence est obligatoire, en majuscules, au format `^[A-Z0-9._/-]{1,40}$`. Le code-barres est facultatif, au format `^[0-9A-Za-z-]{4,64}$`, sans contrôle de clé EAN (le contrôle viendra avec le point de vente).
- `vatCode` doit figurer parmi les codes renvoyés par `getApplicableVatRates(tx, casablancaToday())`, sinon VALIDATION `errors.vat_code_invalid` sur `vatCode`.
- `categoryId` est relu via la RLS et doit être actif, sinon NOT_FOUND.
- Une modification de `purchasePriceHt` sans `catalog.costs.view` est refusée : FORBIDDEN, pour qu'un rôle qui ne voit pas le coût ne l'écrase pas.
- Une référence ou un code-barres en double donne CONFLICT sur le champ.
- Audit : `product.*` et `category.*`, avec l'état avant et après.

- [ ] **Étape 1 : écrire les tests qui échouent** dans `catalog.test.ts` :
  - `"catégorie : création, code en double → CONFLICT, même code dans B → OK"` ;
  - `"produit stocké : prix « ١٢٠,٥ » → 120.50, référence en majuscules, TVA VAT_20"` ;
  - `"service sans prix d'achat accepté"` ;
  - `"code TVA inconnu ou retiré → VALIDATION vatCode"` : retirer `VAT_10` par `platformDb` dans le test, puis le restaurer ;
  - `"référence ou code-barres en double → CONFLICT sur le champ"` ;
  - `"catégorie de l'entreprise B ou archivée → NOT_FOUND"` ;
  - `"le commercial ne voit pas purchasePriceHt ; le responsable des stocks le voit"` : `expect("purchasePriceHt" in row).toBe(false)` ;
  - `"commercial : modifier purchasePriceHt → FORBIDDEN"` ;
  - `"liste : recherche par référence, filtre par catégorie et par type, pagination 30"` ;
  - `"module catalog désactivé → MODULE_DISABLED"`.
- [ ] **Étape 2 : lancer les tests et vérifier l'échec.**
  - Commande : `npx vitest run tests/integration/catalog.test.ts`
  - Attendu : ÉCHEC.
- [ ] **Étape 3 : implémenter.** Clés d'erreur `errors.vat_code_invalid`, `errors.reference_taken`, `errors.barcode_taken` et `errors.reference_format`, en fr, ar et en.
- [ ] **Étape 4 : relancer les tests et vérifier la réussite.**
  - Commande : la même que l'étape 2, plus `permission-matrix`.
  - Attendu : RÉUSSITE.
- [ ] **Étape 5 : commit.** `feat(catalog): catégories et produits (TVA du référentiel, coût protégé, recherche)`.

### Tâche 4 : écrans Clients

**Fichiers :**
- Créer :
  - `src/app/(app)/customers/page.tsx` : liste, recherche, filtre de statut, pagination ;
  - `src/app/(app)/customers/new/page.tsx` ;
  - `src/app/(app)/customers/[id]/page.tsx` : fiche avec contacts ;
  - `src/app/(app)/customers/[id]/edit/page.tsx` ;
  - `src/app/(app)/customers/customer-form.tsx` ;
  - `src/app/(app)/customers/contact-forms.tsx`.
- Modifier :
  - `src/components/layout/nav-config.ts` (chemin réel à confirmer avec `find src -name nav-config.ts`) : entrée `customers`, `/customers`, section `main`, permission `crm.customers.view`, module `crm` ;
  - l'icône dans `sidebar.tsx` : `Users` de lucide ;
  - `messages/{fr,ar,en}.json` : espaces `customers`, `nav.customers`.
- Test : `e2e/crm-catalog.spec.ts`, partie clients.

**Interfaces :**
- *Consomme* les actions de la Tâche 2, `loadForPage` et `pageContext` de `@/platform/actions/page`, et les composants de `src/components/ui/*`.
- *Formulaire :* le champ ICE n'est requis visuellement que si le type est Société. Le contrôle reste côté serveur dans tous les cas.
- *Boutons :* chaque bouton Modifier, Archiver ou Restaurer n'est rendu que si l'utilisateur a la permission correspondante.
- *Valeurs :* les codes, l'ICE et le téléphone sont affichés en `dir="ltr"`.

- [ ] **Étape 1 : écrire l'e2e qui échoue.** `test("clients : création société, recherche, fiche, contact, archivage")` :
  - inscription (helper `e2e/helpers`) puis menu « Clients » ;
  - « Nouveau client » : Société, nom « Atlas Négoce », ICE `001523456000078` ;
  - le code `CLI-000001` est visible ;
  - ajout d'un contact ;
  - retour à la liste, recherche « atlas » : 1 ligne ;
  - archivage : la ligne disparaît du filtre « Actifs ».

  `test("clients : page en arabe sans clé manquante")` : la page `/customers` en `ar` a `dir="rtl"` et aucun texte `customers.`.
- [ ] **Étape 2 : lancer l'e2e et vérifier l'échec.**
  - Commande : `npx playwright test e2e/crm-catalog.spec.ts -g clients`
  - Attendu : ÉCHEC (404).
- [ ] **Étape 3 : implémenter** les écrans, la navigation et les traductions.
- [ ] **Étape 4 : relancer et vérifier la réussite.**
  - Commande : la même que l'étape 2, plus `npx vitest run tests/unit`.
  - Attendu : RÉUSSITE, `nav-config` et `i18n-keys` compris.
- [ ] **Étape 5 : commit.** `feat(crm): écrans clients (liste, fiche, contacts, archivage)`.

### Tâche 5 : écrans Produits et catégories

**Fichiers :**
- Créer :
  - `src/app/(app)/products/page.tsx` ;
  - `src/app/(app)/products/new/page.tsx` ;
  - `src/app/(app)/products/[id]/edit/page.tsx` ;
  - `src/app/(app)/products/product-form.tsx` ;
  - `src/app/(app)/products/categories/page.tsx` et `category-forms.tsx`.
- Modifier :
  - la navigation : `products` (`/products`, `catalog.products.view`, module `catalog`, icône `Package`) et `categories` (`/products/categories`, `catalog.categories.view`, module `catalog`, icône `Tags`) ;
  - les traductions `products`, `categories`, `units` et `nav.*`.
- Test : `e2e/crm-catalog.spec.ts`, partie produits.

**Interfaces :**
- *Consomme* les actions de la Tâche 3.
- *Liste des TVA :* chaque option du menu de TVA affiche le libellé localisé, plus la mention « non validé » si `status === "UNVERIFIED"`, avec la même clé que le bandeau fiscal de la phase 1.
- *Prix :* formatés avec le formateur MAD existant de `@/platform/i18n/format`.
- *Prix d'achat :* colonne et champ rendus seulement avec `catalog.costs.view`.

- [ ] **Étape 1 : écrire l'e2e qui échoue.** `test("produits : catégorie, produit stocké, service, recherche, archivage")` :
  - création de la catégorie `QUINC` ;
  - création du produit `VIS-4X40` « Vis 4x40 » : unité Pièce, TVA 20 %, prix 1,50 ;
  - création du service `POSE` : unité Heure, prix 150 ;
  - recherche « vis » : 1 ligne affichant « 1,50 » ;
  - archivage du service.
- [ ] **Étape 2 : lancer l'e2e et vérifier l'échec.**
  - Commande : `npx playwright test e2e/crm-catalog.spec.ts -g produits`
  - Attendu : ÉCHEC.
- [ ] **Étape 3 : implémenter.**
- [ ] **Étape 4 : relancer et vérifier la réussite.**
  - Commande : la même que l'étape 2, plus `npx vitest run tests/unit`.
  - Attendu : RÉUSSITE.
- [ ] **Étape 5 : commit.** `feat(catalog): écrans produits et catégories`.

### Tâche 6 : documentation et vérification complète

**Fichiers :**
- Modifier :
  - `docs/PROGRESS.md` : la phase 2 devient « fusionnée dans main (PR #2) » ; ajout d'une section « Phase 3 — lot A » avec la sortie réelle des vérifications et les points ouverts (listes de prix, produits composés, variantes, lots et séries, fournisseurs, import) ;
  - `README.md` : nouvelles routes.

- [ ] **Étape 1 : lancer la chaîne complète.**
  - Commande : `npm run lint && npm run typecheck && npm test && npm run build && npm run test:e2e`
  - Attendu : code 0, et contrôle d'écart Prisma vide.
- [ ] **Étape 2 : renseigner PROGRESS.md** avec les nombres réels (fichiers, tests, e2e) recopiés de la sortie.
- [ ] **Étape 3 : commit.** `docs: phase 3 lot A — avancement`.

## Décisions de conception (à relire par le client)

- **Produits composés, variantes, listes de prix, catégorie tarifaire du client, suivi par lot et série :** reportés. Les listes de prix et la catégorie tarifaire viennent avec le lot B ou les phases suivantes, le reste avec les stocks avancés. Lot A : un prix de vente HT par produit.
- **Unités :** liste fixe et traduite (pièce, kg, g, t, L, mL, m, m², m³, heure, jour, forfait), sans table. Une table modifiable viendra si un client en exprime le besoin.
- **Marque :** texte libre. **Familles :** une table `product_category` à un seul niveau.
- **Prix d'achat :** visible et modifiable seulement avec le droit `catalog.costs.view`.
- **Fournisseurs :** phase Achats.
