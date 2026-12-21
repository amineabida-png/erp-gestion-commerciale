# Phase 1 — Socle multi-tenant : plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Livrer le socle SaaS : base PostgreSQL avec isolation RLS, inscription d'une entreprise marocaine, authentification, rôles et permissions, audit, séquences de numérotation, paramètres de l'entreprise (agences, entrepôts, exercices, modules), référentiel fiscal versionné, accès support contrôlé, interface fr/ar/en avec RTL et design system.

**Architecture:** Monolithe modulaire Next.js. Toute écriture métier passe par `defineAction` (session → permission → validation Zod → transaction `withTenant` qui fixe `app.tenant_id` pour la RLS → audit). L'application se connecte avec le rôle PostgreSQL `erp_app` (soumis à la RLS). Seul le code `src/platform/admin/**` utilise `erp_platform` (BYPASSRLS).

**Tech Stack:** Next.js 16 (App Router), TypeScript strict, PostgreSQL 17, Prisma 7.10.x (`@prisma/adapter-pg`, `prisma.config.ts`), Better Auth 1.7, Zod 4, next-intl 4, Tailwind CSS 4 + Radix, Vitest 5, Playwright 1.66, decimal.js.

**Spec:** `docs/superpowers/specs/2026-12-21-erp-saas-maroc-design.md`

## Global Constraints

- Marché : Maroc uniquement. Devise de tenue : MAD. Fuseau par défaut : `Africa/Casablanca`.
- Langues : `fr` (par défaut), `ar` (`dir="rtl"`), `en`. Aucun texte d'interface en dur : tout passe par next-intl.
- Toute table métier porte `tenant_id uuid NOT NULL` et a la RLS `ENABLE` + `FORCE` avec la politique `tenant_isolation`.
- Montants en `NUMERIC(18,2)` et quantités/prix unitaires en `NUMERIC(18,4)` ; jamais de `float` pour l'argent.
- Un document validé est immuable ; un numéro est attribué à la validation, sans trou ni doublon.
- Les permissions sont vérifiées côté serveur ; l'interface ne fait que masquer.
- Les règles fiscales sont des données avec `status` (`UNVERIFIED` | `VALIDATED` | `RETIRED`), `sourceRef`, `sourceUrl`, `verifiedAt`, `verifiedBy`. Aucune règle `UNVERIFIED` n'est présentée comme conforme.
- Aucun lien de navigation vers une page non implémentée. Aucune donnée fictive affichée comme réelle.
- Versions figées : `prisma@7.10.1`, `@prisma/client@7.10.1` (la 8.x est en RC).
- Commits en français, préfixes conventionnels (`feat:`, `test:`, `chore:`, `docs:`).

## Review Focus

1. **Requête sans contexte tenant** (oubli de `withTenant`) → doit renvoyer zéro ligne, jamais toutes les lignes. Test dans la tâche 2.
2. **Utilisateur membre de deux tenants** (expert-comptable externe) qui change de tenant actif → il ne voit que le tenant actif, et ses permissions sont celles de ce tenant. Test dans la tâche 4.
3. **Double clic / requêtes concurrentes sur la numérotation** → pas de doublon ni de trou. Test dans la tâche 6.
4. **Saisie d'ICE avec espaces, tirets ou 14 chiffres** → normalisée (espaces retirés) ou refusée avec un message traduit. Test dans la tâche 7.
5. **Accès support expiré ou révoqué pendant la session** → refus immédiat à la requête suivante. Test dans la tâche 13.

---

## Ordre d'exécution

1 → 2 → 3 → 6 → 4 → 5 → 10 → 7 → 8 → 9 → 11 → 12 → 13 → 14 (la tâche 6 ne dépend que de la tâche 2 ; l'inscription de la tâche 4 l'utilise).

## Structure des fichiers

```
prisma/schema.prisma                  modèles Prisma
prisma/migrations/                    migrations (dont SQL RLS)
prisma/seed.ts                        plans, modules, règles fiscales UNVERIFIED, super admin
prisma.config.ts
src/platform/db/client.ts             appDb (erp_app)
src/platform/db/tenant.ts             withTenant, withUser
src/platform/admin/db.ts              platformDb (erp_platform) — import interdit ailleurs (règle ESLint)
src/platform/auth/auth.ts             config Better Auth
src/platform/auth/context.ts          getRequestContext
src/platform/permissions/catalog.ts   catalogue des permissions
src/platform/permissions/default-roles.ts
src/platform/permissions/can.ts
src/platform/actions/define-action.ts
src/platform/audit/audit.ts
src/platform/sequences/sequences.ts
src/platform/tenancy/signup.ts        création d'un tenant
src/platform/tenancy/limits.ts        modules et limites du plan
src/platform/support/grants.ts
src/platform/i18n/                    config next-intl
src/modules/settings/                 profil entreprise, agences, entrepôts, exercices, séquences, modules
src/modules/users/                    membres, invitations, rôles
src/modules/fiscal/                   référentiel fiscal (lecture tenant, validation admin)
src/lib/morocco/identifiers.ts        ICE, IF, RC, TP, CNSS
src/components/ui/                    design system
src/components/shell/                 sidebar, header, sélecteurs
messages/{fr,ar,en}.json
tests/integration/  tests/unit/  e2e/
```

---

### Task 1: Environnement, scaffold et base de test

**Files:**
- Create: `package.json`, `tsconfig.json`, `next.config.ts`, `prisma.config.ts`, `prisma/schema.prisma`, `.env.example`, `.env`, `vitest.config.ts`, `tests/setup/global-setup.ts`, `playwright.config.ts`, `eslint.config.mjs`, `scripts/db-bootstrap.sql`, `README.md`, `.gitignore`
- Test: `tests/integration/smoke.test.ts`

**Interfaces:**
- Produces: `npm run dev|build|test|test:e2e|db:migrate|db:seed|db:reset:test` ; variables `DATABASE_URL` (erp_app), `DATABASE_URL_OWNER` (erp_owner, migrations), `DATABASE_URL_PLATFORM` (erp_platform), `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `SMTP_URL` (vide = transport console), `APP_URL`. Même trio pour la base `erp_test` avec le suffixe `_TEST`.

- [ ] **Step 1:** Installer PostgreSQL 17 : `winget install -e --id PostgreSQL.PostgreSQL.17` puis vérifier `psql --version` → `17.x`.
- [ ] **Step 2:** Écrire `scripts/db-bootstrap.sql` : rôles `erp_owner` (LOGIN, propriétaire des bases), `erp_app` (LOGIN, NOBYPASSRLS), `erp_platform` (LOGIN, BYPASSRLS) ; bases `erp_dev` et `erp_test` appartenant à `erp_owner`. L'exécuter avec `psql -U postgres -f scripts/db-bootstrap.sql`.
- [ ] **Step 3:** Créer l'app : `npx create-next-app@16 . --ts --tailwind --eslint --app --src-dir --import-alias "@/*" --use-npm` ; ajouter `prisma@7.10.1 @prisma/client@7.10.1 @prisma/adapter-pg pg zod better-auth next-intl decimal.js` et en dev `vitest @playwright/test @types/pg dotenv-cli`.
- [ ] **Step 4:** Écrire `tests/integration/smoke.test.ts` : `it('se connecte à erp_test avec erp_app', ...)` → `SELECT current_user` vaut `'erp_app'`.
- [ ] **Step 5:** `npm test` → FAIL (pas de config). Configurer `vitest.config.ts` (env `_TEST`, `globalSetup` qui lance `prisma migrate reset --force --skip-seed` sur `erp_test` via `DATABASE_URL_OWNER_TEST`, exécution des fichiers d'intégration en série).
- [ ] **Step 6:** `npm test` → PASS. `npm run build` → OK.
- [ ] **Step 7:** Rédiger `README.md` (installation Windows pas à pas) et `.env.example` sans aucun secret. Commit `chore: initialisation du projet, PostgreSQL et outillage de test`.

### Task 2: Schéma du socle et isolation RLS

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/<ts>_socle/migration.sql` (généré) et `prisma/migrations/<ts>_rls/migration.sql` (SQL écrit à la main), `src/platform/db/client.ts`, `src/platform/db/tenant.ts`, `src/platform/admin/db.ts`
- Test: `tests/integration/rls.test.ts`

**Interfaces:**
- Produces :
  - `appDb: PrismaClient`
  - `type Tx = Prisma.TransactionClient`
  - `withTenant<T>(ctx: { tenantId: string; userId: string | null }, fn: (tx: Tx) => Promise<T>): Promise<T>` — transaction qui exécute `set_config('app.tenant_id', tenantId, true)` et `set_config('app.user_id', userId ?? '', true)`.
  - `withUser<T>(userId: string, fn: (tx: Tx) => Promise<T>)` — fixe seulement `app.user_id` (liste des tenants d'un utilisateur).
  - `platformDb: PrismaClient`.
- Modèles (clé `id uuid default gen_random_uuid()`, `createdAt`, `updatedAt`) :
  - Plateforme : `Plan(code, name, limits Json{maxUsers,maxBranches,maxWarehouses: number|null}, modules String[], priceMonthlyMad Decimal(18,2), active)`, `Tenant(name, slug unique, status TRIAL|ACTIVE|READ_ONLY|SUSPENDED, planId, trialEndsAt)`, `PlatformAdmin(userId unique)`, `TaxRule`, `InvoiceMentionRule`, `StampDutyRule` (tâche 12).
  - Tenant : `Membership(tenantId, userId, roleId, branchScope ALL|LIST, status ACTIVE|INVITED|DISABLED)` (unique `tenantId+userId`), `MembershipBranch`, `Role(tenantId, key, name Json{fr,ar,en}, system Boolean)`, `RolePermission(tenantId, roleId, permission)`, `CompanyProfile(tenantId unique, legalName, tradeName, legalForm, ice, ifNumber, rcNumber, rcCity, tpNumber, cnssNumber, capitalMad, address, city, phone, email, website, logoFileKey)`, `Branch(tenantId, code, name, address, city, managerUserId?, active)`, `Warehouse(tenantId, branchId?, code, name, active)`, `FiscalYear(tenantId, code, startDate, endDate, status OPEN|CLOSED)`, `DocumentSequence(tenantId, docType, fiscalYearId, branchId?, format, nextValue Int)` (unique `tenantId+docType+fiscalYearId+branchId`, avec `NULLS NOT DISTINCT`), `TenantModule(tenantId, moduleKey, enabled)`, `TenantSettings(tenantId unique, defaultLocale, timezone, dateFormat)`, `TenantTaxRate(tenantId, taxRuleId?, code, label Json, ratePercent Decimal(5,2), active)`, `AuditLog(tenantId?, userId?, action, entity, entityId, before Json?, after Json?, ip, userAgent, at)`, `SupportGrant(tenantId, grantedByUserId, expiresAt, revokedAt?)`.
  - Tables Better Auth (`user`, `session` + `activeTenantId`, `account`, `verification`, `rateLimit`) : générées par `npx @better-auth/cli generate`, sans RLS.
- Migration RLS : pour chaque table à `tenant_id` : `ENABLE`/`FORCE ROW LEVEL SECURITY` ; politique `tenant_isolation` `USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)` + même `WITH CHECK`. Exceptions :
  - `Membership` : `USING (tenant_id = <app.tenant_id> OR user_id = <app.user_id>)` ;
  - `Tenant` : `USING (id = <app.tenant_id> OR id IN (SELECT tenant_id FROM membership WHERE user_id = <app.user_id>))`, `WITH CHECK (id = <app.tenant_id>)` ;
  - `AuditLog` : `erp_app` n'a que `INSERT, SELECT`.
  Les tables de plateforme (`Plan`, `TaxRule`…) sont en `SELECT` seul pour `erp_app`. `GRANT … TO erp_app` + `ALTER DEFAULT PRIVILEGES`.

- [ ] **Step 1: Écrire les tests qui échouent** — `tests/integration/rls.test.ts` :
  - `'sans app.tenant_id, aucune ligne de branch n'est visible'` → `appDb.branch.findMany()` hors `withTenant` renvoie `[]` alors que deux tenants ont des agences ;
  - `'le tenant A ne voit pas les agences du tenant B'` ;
  - `'insérer une ligne avec le tenant_id de B depuis le contexte de A échoue'` (erreur RLS `new row violates row-level security policy`) ;
  - `'un update ciblant l'id d'une agence de B depuis A modifie 0 ligne'` ;
  - `'erp_app ne peut pas supprimer de audit_log'` ;
  - `'withUser liste les memberships de l'utilisateur dans tous ses tenants'`.
- [ ] **Step 2:** `npm test -- rls` → FAIL.
- [ ] **Step 3:** Écrire le schéma, générer la migration, écrire la migration RLS, `client.ts`, `tenant.ts`, `admin/db.ts` ; règle ESLint `no-restricted-imports` interdisant `@/platform/admin/db` hors de `src/platform/admin/**` et `src/app/(admin)/**`.
- [ ] **Step 4:** `npm test -- rls` → PASS ; `npm run lint` → OK.
- [ ] **Step 5:** Commit `feat: schéma du socle et isolation des tenants par RLS`.

### Task 3: Catalogue des permissions et rôles par défaut

**Files:**
- Create: `src/platform/permissions/catalog.ts`, `default-roles.ts`, `can.ts`
- Test: `tests/unit/permissions.test.ts`

**Interfaces:**
- Produces :
  - `type Action = 'view'|'create'|'update'|'delete'|'validate'|'export'` ;
  - `PERMISSIONS: readonly Permission[]`, où `Permission` est un template literal `${resource}.${Action}` sur les ressources `settings.company`, `settings.branches`, `settings.warehouses`, `settings.fiscal_years`, `settings.sequences`, `settings.modules`, `settings.taxes`, `users.members`, `users.roles`, `audit.logs`, `support.grants` (seules les combinaisons pertinentes sont déclarées) ;
  - `DEFAULT_ROLES: { key: RoleKey; name: {fr,ar,en}; permissions: Permission[] | 'ALL' }[]` avec `RoleKey` = `admin`, `general_manager`, `sales_director`, `finance_manager`, `purchasing_manager`, `stock_manager`, `sales_rep`, `cashier`, `accountant`, `external_accountant`, `manager`, `basic_user` ;
  - `can(perms: ReadonlySet<string>, p: Permission): boolean`.
- Les phases suivantes ajoutent leurs ressources au catalogue ; `admin` reçoit `'ALL'`, c'est-à-dire tout le catalogue à la date de création, et les nouvelles permissions sont ajoutées à `admin` par migration de données.

- [ ] **Step 1:** Tests :
  - chaque permission des `DEFAULT_ROLES` existe dans `PERMISSIONS` ;
  - `admin` a toutes les permissions ;
  - `basic_user` n'a aucune permission `delete`, `validate` ni `users.*` ;
  - `external_accountant` a `audit.logs.view` et `settings.fiscal_years.view` mais pas `users.members.create` ;
  - chaque rôle a un nom dans les 3 langues.
- [ ] **Step 2:** FAIL → implémenter → PASS.
- [ ] **Step 3:** Commit `feat: catalogue des permissions et rôles par défaut`.

### Task 4: Authentification et inscription d'une entreprise

**Files:**
- Create: `src/platform/auth/auth.ts`, `src/platform/auth/auth-client.ts`, `src/app/api/auth/[...all]/route.ts`, `src/platform/auth/context.ts`, `src/platform/tenancy/signup.ts`, `src/platform/mail/mailer.ts`, `src/app/(auth)/{login,signup,forgot-password,reset-password,select-company}/page.tsx`, `src/middleware.ts`
- Test: `tests/integration/signup.test.ts`, `tests/integration/context.test.ts`, `e2e/auth.spec.ts`

**Interfaces:**
- Consumes: `withTenant`, `withUser` (T2), `DEFAULT_ROLES` (T3).
- Produces :
  - `auth` (Better Auth : `emailAndPassword` avec `minPasswordLength: 10` et `sendResetPassword` via `mailer`, `rateLimit: { enabled: true, storage: 'database', customRules: { '/sign-in/email': { window: 900, max: 5 } } }`, `session.additionalFields.activeTenantId`, cookies `httpOnly`, `secure` en production, `sameSite: 'lax'`) ;
  - `sendMail({ to, subject, html }): Promise<void>` (SMTP si `SMTP_URL`, sinon journalisation dans la console avec le lien) ;
  - `createTenantWithOwner(input: SignupInput): Promise<{ tenantId: string; userId: string }>`, avec `SignupInput = { legalName, ice, city, ownerName, email, password, locale }` : une transaction crée l'utilisateur, le tenant (plan Starter, `TRIAL` 30 jours), `CompanyProfile`, `TenantSettings`, les 12 rôles et leurs permissions, la membership `admin`, l'exercice de l'année civile en cours, les séquences par défaut (`seedDefaultSequences`, T6) et une ligne `TenantModule` activée pour chaque module de `plan.modules` ;
  - `getRequestContext(): Promise<RequestContext>`, avec `RequestContext = { userId; tenantId; membershipId; roleKey; permissions: ReadonlySet<string>; branchScope: 'ALL' | string[]; locale; isSupportSession: boolean; ip; userAgent }`. Lève `UnauthenticatedError` ou `NoActiveTenantError`.
  - `switchActiveTenant(tenantId)` vérifie qu'une membership `ACTIVE` existe.

- [ ] **Step 1:** Tests d'intégration :
  - `'createTenantWithOwner crée tenant, profil, 12 rôles, membership admin, exercice'` ;
  - `'l'échec d'une étape annule tout'` (ICE invalide → aucune ligne créée) ;
  - `'getRequestContext d'un membre de deux tenants ne renvoie que les permissions du tenant actif'` ;
  - `'switchActiveTenant vers un tenant sans membership est refusé'` ;
  - `'membership DISABLED → NoActiveTenantError'`.
- [ ] **Step 2:** FAIL → implémenter → PASS.
- [ ] **Step 3:** E2E `e2e/auth.spec.ts` :
  1. inscription → arrivée sur `/` (tableau de bord vide, sans chiffres inventés) ;
  2. déconnexion, puis reconnexion ;
  3. « mot de passe oublié » → lien affiché dans la console → réinitialisation → connexion avec le nouveau mot de passe ;
  4. 6 tentatives erronées → la 6e est refusée (429).
- [ ] **Step 4:** `npm run test:e2e -- auth` → PASS.
- [ ] **Step 5:** Commit `feat: authentification et inscription d'entreprise`.

### Task 5: `defineAction` et journal d'audit

**Files:**
- Create: `src/platform/actions/define-action.ts`, `src/platform/actions/errors.ts`, `src/platform/audit/audit.ts`, `src/platform/tenancy/modules.ts`
- Test: `tests/integration/define-action.test.ts`

**Interfaces:**
- Consumes: `getRequestContext` (T4), `withTenant` (T2), `can` (T3).
- Produces :
  - `defineAction<I, O>({ permission: Permission; input: ZodType<I>; audit?: { action: string; entity: string }; module?: ModuleKey; handler: (args: { ctx: RequestContext; input: I; tx: Tx }) => Promise<O> }): (raw: unknown) => Promise<ActionResult<O>>` ;
  - `type ActionResult<O> = { ok: true; data: O } | { ok: false; error: { code: 'UNAUTHENTICATED'|'FORBIDDEN'|'VALIDATION'|'MODULE_DISABLED'|'LIMIT_REACHED'|'READ_ONLY'|'CONFLICT'|'NOT_FOUND'|'INTERNAL'; messageKey: string; fieldErrors?: Record<string,string[]> } }` ;
  - `recordAudit(tx, ctx, { action, entity, entityId, before?, after? })` ;
  - dans `src/platform/tenancy/modules.ts` : `MODULES` et `ModuleKey` (définis en tâche 10), `isModuleEnabled(tx, key)` et `assertModuleEnabled(tx, key)` (lit `TenantModule`).
- Ordre : contexte → tenant `READ_ONLY`/`SUSPENDED` (seules les actions `.view`/`.export` passent) → permission → module (T10) → validation Zod → transaction → handler → audit dans la même transaction. Les erreurs internes sont journalisées côté serveur et renvoyées en `INTERNAL`, sans détail.

- [ ] **Step 1:** Tests :
  - permission absente → `FORBIDDEN` et aucune écriture ;
  - entrée invalide → `VALIDATION` avec `fieldErrors` ;
  - handler qui lève une exception → rollback complet (y compris l'audit) ;
  - succès → une ligne d'audit avec `before`/`after`, `ip`, `userId` ;
  - tenant `READ_ONLY` → `READ_ONLY` sur une action `.update`, succès sur `.view`.
- [ ] **Step 2:** FAIL → implémenter → PASS. Commit `feat: actions serveur sécurisées et journal d'audit`.

### Task 6: Séquences de numérotation

**Files:**
- Create: `src/platform/sequences/sequences.ts`, `src/platform/sequences/format.ts`
- Test: `tests/unit/sequence-format.test.ts`, `tests/integration/sequences.test.ts`

**Interfaces:**
- Produces :
  - `type DocType = 'QUOTE'|'SALES_ORDER'|'DELIVERY'|'INVOICE'|'DOWN_PAYMENT'|'CREDIT_NOTE'|'TICKET'|'PAYMENT_RECEIPT'` ;
  - `DEFAULT_SEQUENCE_FORMATS: Record<DocType, string>` (`DV-{YYYY}-{SEQ:5}`, `BC-…`, `BL-…`, `FA-…`, `FAC-…`, `AV-…`, `TK-…`, `RG-…`) ;
  - `formatNumber(format: string, v: { seq: number; date: Date; branchCode?: string }): string` (jetons `{YYYY}`, `{YY}`, `{MM}`, `{BRANCH}`, `{SEQ:n}`) ;
  - `nextNumber(tx: Tx, { docType, fiscalYearId, branchId?: string | null, date: Date }): Promise<string>`, qui verrouille la ligne avec `SELECT … FOR UPDATE`, incrémente `nextValue` et renvoie le numéro formaté ;
  - `seedDefaultSequences(tx, tenantId, fiscalYearId)`.
- Un format sans `{SEQ` est refusé à l'enregistrement.

- [ ] **Step 1:** Tests :
  - `formatNumber('FA-{BRANCH}-{YYYY}-{SEQ:5}', {seq: 42, date: 2026-03-01, branchCode: 'CAS'})` = `'FA-CAS-2026-00042'` ;
  - **100 appels concurrents** de `nextNumber` (chacun dans sa transaction) → 100 numéros distincts, de 1 à 100, sans trou ;
  - une transaction annulée après `nextNumber` ne consomme pas le numéro ;
  - les séries par agence sont indépendantes.
- [ ] **Step 2:** FAIL → implémenter → PASS. Commit `feat: séquences de numérotation sans trou`.

### Task 7: Identifiants marocains et profil d'entreprise

**Files:**
- Create: `src/lib/morocco/identifiers.ts`, `src/modules/settings/company/{schema.ts,actions.ts,page.tsx,form.tsx}`
- Test: `tests/unit/identifiers.test.ts`, `tests/integration/company-profile.test.ts`

**Interfaces:**
- Produces :
  - `normalizeDigits(s: string): string` (retire espaces, points et tirets ; convertit les chiffres arabes-indiens `٠-٩` en `0-9`) ;
  - Zod `iceSchema` (exactement 15 chiffres après normalisation), `ifSchema` (1 à 10 chiffres), `rcSchema` (`{ number: 1-10 chiffres, city: string non vide }`), `tpSchema` (1 à 10 chiffres), `cnssSchema` (1 à 10 chiffres, optionnel), `phoneMaSchema` (`+212` ou `0` suivi de 9 chiffres, normalisé en `+212…`) ;
  - `companyProfileSchema` ; actions `updateCompanyProfile` (`settings.company.update`) et `getCompanyProfile` (`settings.company.view`) ; upload du logo PNG/JPG/SVG ≤ 1 Mo vers le stockage de fichiers local `storage/<tenantId>/`, servi par une route qui vérifie le tenant.
- Pas de contrôle de clé de l'ICE : l'algorithme n'est pas vérifié sur une source officielle. Seul le format est contrôlé.

- [ ] **Step 1:** Tests unitaires :
  - `'001 525 362 000 088'` → `'001525362000088'` valide ;
  - 14 chiffres → erreur `errors.ice.length` ;
  - `'٠٠١٥٢٥٣٦٢٠٠٠٠٨٨'` → normalisé et valide ;
  - `'0612345678'` → `'+212612345678'`.
- [ ] **Step 2:** Test d'intégration : la mise à jour par `admin` réussit et est auditée ; `basic_user` → `FORBIDDEN` ; un logo de 2 Mo est refusé ; le logo du tenant B n'est pas lisible depuis A (404).
- [ ] **Step 3:** FAIL → implémenter → PASS. Commit `feat: profil d'entreprise et identifiants marocains`.

### Task 8: Agences, entrepôts, exercices, paramètres des séquences

**Files:**
- Create: `src/modules/settings/{branches,warehouses,fiscal-years,sequences}/{schema.ts,actions.ts,page.tsx}`
- Test: `tests/integration/settings-structure.test.ts`

**Interfaces:**
- Consumes: `defineAction` (T5), `assertWithinLimit` (T10), `seedDefaultSequences` (T6).
- Produces : `createBranch`, `updateBranch`, `archiveBranch`, `createWarehouse`, `updateWarehouse`, `archiveWarehouse`, `createFiscalYear` (crée ses séquences), `closeFiscalYear`, `updateSequenceFormat`.
- Règles :
  - codes uniques par tenant ;
  - pas de suppression physique d'une agence ou d'un entrepôt, seulement l'archivage ;
  - les exercices ne se chevauchent pas (vérifié en base par une contrainte d'exclusion `daterange` avec `btree_gist`) ;
  - pas de clôture si un exercice antérieur est ouvert ;
  - le format d'une séquence ne change pas si `nextValue > 1`.

- [ ] **Step 1:** Tests :
  - code d'agence en double → `CONFLICT` ;
  - exercice qui chevauche → `CONFLICT` ;
  - clôture hors ordre → `CONFLICT` ;
  - un format modifié après usage → `CONFLICT` ;
  - plan Starter (`maxBranches: 1`) : la 2e agence → `LIMIT_REACHED` ;
  - un membre limité à l'agence X ne voit que X dans la liste des agences.
- [ ] **Step 2:** FAIL → implémenter → PASS. Commit `feat: agences, entrepôts, exercices et séquences`.

### Task 9: Membres, invitations, rôles

**Files:**
- Create: `src/modules/users/{members,roles}/{schema.ts,actions.ts,page.tsx}`, `src/app/(auth)/invitation/[token]/page.tsx`
- Test: `tests/integration/members.test.ts`, `e2e/members.spec.ts`

**Interfaces:**
- Produces :
  - `inviteMember({ email, roleId, branchScope, branchIds })`, qui crée une `Membership INVITED` et un jeton (`verification`, 7 jours, usage unique), puis envoie l'email ;
  - `acceptInvitation(token, { name?, password? })`, qui fonctionne si l'email a déjà un compte (expert-comptable multi-clients) ;
  - `updateMemberRole`, `disableMember`, `createRole`, `updateRolePermissions`, `deleteRole` (les rôles `system` et les rôles utilisés ne sont pas supprimables).
- Règles :
  - le dernier `admin` actif ne peut être ni désactivé ni rétrogradé ;
  - un membre ne peut pas s'attribuer une permission qu'il n'a pas ;
  - un membre désactivé perd l'accès à sa requête suivante.

- [ ] **Step 1:** Tests :
  - désactiver le dernier admin → `CONFLICT` ;
  - invitation acceptée par un utilisateur existant d'un autre tenant → il obtient 2 memberships ;
  - jeton réutilisé ou expiré → refus ;
  - `manager` sans `users.roles.update` → `FORBIDDEN` ;
  - limite `maxUsers` atteinte → `LIMIT_REACHED`.
- [ ] **Step 2:** E2E : l'admin invite un comptable, qui accepte et ne voit que les menus autorisés par son rôle.
- [ ] **Step 3:** FAIL → implémenter → PASS. Commit `feat: membres, invitations et rôles`.

### Task 10: Modules activables et limites du plan

**Files:**
- Create: `src/platform/tenancy/limits.ts`, `src/modules/settings/modules/{actions.ts,page.tsx}`
- Modify: `src/platform/tenancy/modules.ts` (créé en tâche 5)
- Test: `tests/integration/limits.test.ts`

**Interfaces:**
- Produces :
  - (déjà en tâche 5, contenu figé ici) `MODULES: readonly { key: ModuleKey; implemented: boolean; requires?: ModuleKey[] }[]`, avec `ModuleKey` = `crm`, `catalog`, `sales`, `purchases`, `inventory`, `cash`, `expenses`, `accounting`, `sales_team`, `reports`, `documents`, `pos` ;
  - `assertWithinLimit(tx, tenantId, 'maxUsers'|'maxBranches'|'maxWarehouses')` (lève `LIMIT_REACHED`, `null` = illimité) ;
  - `setTenantModule({ key, enabled })` (`settings.modules.update`), refusé si le module n'est pas dans le plan ou si un module actif en dépend.
- L'écran n'affiche que les modules `implemented: true`. Les autres apparaissent « bientôt disponible », désactivés, sans lien.
- Seed des plans (valeurs modifiables ensuite par le Super Admin) :
  - Starter : 3 utilisateurs, 1 agence, 1 entrepôt ; `crm, catalog, sales, cash, inventory` ;
  - Professional : 15, 5, 5 ; ajoute `purchases, expenses, accounting, reports, documents, sales_team` ;
  - Enterprise : illimité, tous les modules.

- [ ] **Step 1:** Tests :
  - activer `accounting` en Starter → refus ;
  - une action avec `module: 'sales'` sur un tenant où `sales` est désactivé → `MODULE_DISABLED` ;
  - désactiver `catalog` alors que `sales` est actif → `CONFLICT` ;
  - `assertWithinLimit` à la limite → `LIMIT_REACHED`, et `null` → OK.
- [ ] **Step 2:** FAIL → implémenter → PASS. Commit `feat: modules activables et limites d'abonnement`.

### Task 11: i18n fr/ar/en et RTL

**Files:**
- Create: `src/platform/i18n/{config.ts,request.ts,actions.ts}`, `messages/{fr,ar,en}.json`, `scripts/check-i18n.ts`
- Modify: `src/app/layout.tsx`
- Test: `tests/unit/i18n-keys.test.ts`, `e2e/i18n.spec.ts`

**Interfaces:**
- Produces :
  - `locales = ['fr','ar','en'] as const`, `defaultLocale = 'fr'`, `isRtl(locale)` ;
  - `setLocale(locale)`, qui écrit le cookie `NEXT_LOCALE` (1 an) et `user.locale` ;
  - `formatMoney(value: Decimal|string, locale)` → MAD via `Intl.NumberFormat` (`fr-MA`, `ar-MA` avec chiffres latins `nu-latn`, `en-MA`) ;
  - `formatDate(d, locale, tz = 'Africa/Casablanca')`.
- Locale sans préfixe d'URL (cookie). `<html lang={locale} dir={isRtl ? 'rtl' : 'ltr'}>`.
- Polices : IBM Plex Sans + IBM Plex Sans Arabic (licence OFL) via `next/font`.
- La traduction arabe des écrans du socle est fournie dans `messages/ar.json`. Les termes fiscaux (ICE, IF, RC, TP, TVA) restent identiques dans les trois langues.

- [ ] **Step 1:** Test unitaire : les trois fichiers ont exactement le même ensemble de clés et aucune valeur vide.
- [ ] **Step 2:** E2E : passer en arabe → `html[dir=rtl]`, la sidebar est à droite, `formatMoney(1234.5,'ar')` affiche `1,234.50` et `د.م.` ; retour en français sans rechargement manuel.
- [ ] **Step 3:** FAIL → implémenter → PASS. Commit `feat: interface multilingue fr/ar/en avec RTL`.

### Task 12: Design system et shell de l'application

**Files:**
- Create: `src/app/globals.css` (jetons `@theme`), `src/components/ui/{button,input,select,textarea,checkbox,dialog,dropdown-menu,toast,table,badge,card,tabs,form-field,empty-state,page-header}.tsx`, `src/components/shell/{app-shell,sidebar,header,tenant-switcher,locale-switcher,theme-toggle,nav-config}.tsx`, `docs/design-system.md`
- Test: `tests/unit/nav-config.test.ts`, `e2e/shell.spec.ts`

**Interfaces:**
- Consumes: `RequestContext` (T4), `isModuleEnabled` (T10), `can` (T3).
- Produces : `buildNav(ctx, enabledModules): NavItem[]`, avec `NavItem = { key; href; icon; labelKey; permission: Permission; module?: ModuleKey }`. Seules les routes existantes y figurent.
- Lancer la compétence `replica-design` pour produire les jetons (couleurs de rôle en clair et sombre, échelle typographique, espacements, rayons, ombres) et les états des composants. Le contraste WCAG AA doit être vérifié avec son outil. Uniquement des propriétés logiques (`ms-*`, `me-*`, `start-*`, `end-*`, `text-start`). Icônes Lucide, avec retournement des chevrons en RTL.

- [ ] **Step 1:** Tests :
  - `buildNav` pour `basic_user` ne contient aucun élément `settings.*` ;
  - aucune entrée n'a un `href` hors de la liste des routes de l'application (le test lit `src/app/**/page.tsx`).
- [ ] **Step 2:** E2E : le thème sombre persiste après rechargement ; sidebar repliable ; mobile 375 px → sidebar en tiroir ; le sélecteur d'entreprise apparaît seulement quand il y a plus d'une membership.
- [ ] **Step 3:** FAIL → implémenter → PASS ; `npm run lint` → aucune classe `ml-`/`mr-`/`pl-`/`pr-`/`left-`/`right-` (règle ESLint ou test grep). Commit `feat: design system et shell de l'application`.

### Task 13: Référentiel fiscal, espace Super Admin minimal, accès support

**Files:**
- Create: `src/platform/admin/{guard.ts,fiscal-actions.ts,support-actions.ts}`, `src/app/(admin)/admin/{layout.tsx,fiscal/page.tsx}`, `src/modules/fiscal/{tenant-taxes.ts,page.tsx}`, `src/platform/support/grants.ts`, `src/modules/settings/support/page.tsx`, `prisma/seed.ts`
- Test: `tests/integration/fiscal-rules.test.ts`, `tests/integration/support-grants.test.ts`

**Interfaces:**
- Produces :
  - `TaxRule(code, kind 'VAT', ratePercent Decimal(5,2), label Json, effectiveFrom Date, effectiveTo Date?, status, sourceRef, sourceUrl, verifiedAt?, verifiedBy?, notes)` ;
  - `StampDutyRule(code, ratePercent, appliesTo 'CASH_PAYMENT', effectiveFrom, effectiveTo?, status, source…)` ;
  - `InvoiceMentionRule(key, labelKey, appliesTo 'SELLER'|'BUYER_B2B'|'DOCUMENT', required Boolean, status, source…)` ;
  - `requirePlatformAdmin()` ;
  - `validateRule(id, { sourceRef, sourceUrl, verifiedBy })`, refusé si un champ de source est vide ;
  - `getApplicableVatRates(tx, date): TenantTaxRate[]` ;
  - `grantSupportAccess({ hours: 1..72 = 24 })` (`support.grants.create`), `revokeSupportAccess(id)` ;
  - `startSupportSession(tenantId)` (Super Admin), qui exige une `SupportGrant` active ; le contexte porte `isSupportSession: true` et chaque action est auditée avec `support:true`.
- Seed (statut `UNVERIFIED`, `sourceUrl` = sources secondaires notées dans la spec §7) : TVA 20 %, TVA 10 % et exonéré 0 % ; timbre 0,25 % sur les espèces ; mentions de l'art. 145 listées dans la spec. Aucun seed de 7 % ni de 14 % : ces taux ne sont ajoutés qu'après vérification, avec leurs dates d'effet. Le seed du compte Super Admin lit `SEED_ADMIN_EMAIL` et `SEED_ADMIN_PASSWORD` dans l'environnement. Aucune valeur n'est en dur.
- Interface tenant : bandeau « Taux non validés par un expert — à vérifier » sur l'écran des taxes tant qu'une règle utilisée est `UNVERIFIED`.

- [ ] **Step 1:** Tests :
  - `validateRule` sans `sourceUrl` → `VALIDATION` ;
  - un utilisateur non admin de plateforme sur `/admin` → 403 ;
  - `getApplicableVatRates(2026-06-01)` ne renvoie que les règles en vigueur à cette date ;
  - `startSupportSession` sans grant → `FORBIDDEN` ;
  - une grant expirée → refus à la requête suivante ;
  - une grant révoquée pendant la session → refus ;
  - l'audit d'une action support porte `support: true` et est visible par l'admin du tenant.
- [ ] **Step 2:** FAIL → implémenter → PASS. Commit `feat: référentiel fiscal versionné et accès support contrôlé`.

### Task 14: Vérification de bout en bout et état d'avancement

**Files:**
- Create: `e2e/phase1-flow.spec.ts`, `docs/PROGRESS.md`, `docs/conformite/registre-reglementaire.md`
- Modify: `README.md`

- [ ] **Step 1:** E2E complet en fr puis en ar : inscription → profil (ICE) → agence 1 → entrepôt → invitation d'un comptable → acceptation → changement de langue → le comptable ne peut pas modifier le profil (bouton absent ET action refusée par appel direct) → l'admin accorde un accès support → le Super Admin l'utilise → l'audit le montre.
- [ ] **Step 2:** `npm run lint && npm test && npm run build && npm run test:e2e` → tout passe ; consigner la sortie réelle dans `docs/PROGRESS.md`.
- [ ] **Step 3:** `registre-reglementaire.md` : chaque règle fiscale avec son statut, sa source et ce qui reste à vérifier. `PROGRESS.md` : fait / reste à faire / prochain plan (phase 2 Super Admin, puis phase 3 chaîne commerciale).
- [ ] **Step 4:** Commit `docs: état d'avancement et registre réglementaire de la phase 1`.
