# Phase 2 — Espace Super Admin : plan d'implémentation

> **Pour les agents :** sous-compétence requise : superpowers:executing-plans (mode natif choisi par le client en
> phase 1) ou superpowers:subagent-driven-development. Les étapes utilisent des cases à cocher (`- [ ]`).

**Objectif :** permettre à l'équipe de la plateforme de gérer les entreprises clientes, les abonnements et leurs
limites, d'émettre les factures d'abonnement en MAD, d'enregistrer et de valider les paiements par virement ou par chèque,
et de suivre des statistiques calculées sur les données réelles. Côté client : une page « Abonnement ».

**Architecture :** tout le code Super Admin vit dans `src/platform/admin/**` et `src/app/(admin)/**` (seuls endroits
autorisés à importer `platformDb`, rôle `erp_platform` BYPASSRLS). Les données de facturation propres à une entreprise
(`subscription_invoice`, `subscription_payment`) portent `tenant_id` et sont protégées par la RLS : le client les lit
avec `erp_app` et ne peut écrire qu'une déclaration de paiement. Le statut effectif d'une entreprise (essai expiré,
facture impayée) est calculé à la lecture par une fonction pure : aucune tâche planifiée n'est nécessaire.

**Pile :** celle de la phase 1 (Next.js 16.5, Prisma 7.10, PostgreSQL, Better Auth, Zod 4, next-intl, Tailwind 4,
Vitest, Playwright). PostgreSQL passe de 17 à **18.7** (version de la base Railway inspectée le 2026-12-21).

**Spécification :** `docs/superpowers/specs/2026-12-21-erp-saas-maroc-design.md` (§2, §6 « Plateforme », §8 Phase 2,
§9, §10 bis « Factures d'abonnement » et « Impayé ou fin d'essai »).

## Contraintes globales

- Aucune fonction factice, aucune donnée inventée, aucun bouton ou lien sans effet. Statistiques calculées en base.
- Montants en MAD, `Decimal(18,2)`, jamais de `number` flottant pour l'argent (calculs avec `Prisma.Decimal`).
- Taux de TVA des factures d'abonnement : lu dans le référentiel fiscal (`tax_rule` code `VAT_20` en vigueur à la date
  d'émission). Tant que la règle est `UNVERIFIED`, la facture affiche « Taux non validé par un expert-comptable ».
- Facture émise **jamais modifiable** (garanti par un trigger) ; correction uniquement par avoir. Numérotation sans trou
  ni doublon (verrou `FOR UPDATE`, comme `nextNumber`).
- Impayé ou fin d'essai : **lecture seule avec export**, jamais de suppression ni de blocage de la consultation.
- Toute action du Super Admin est auditée ; si elle touche une entreprise, la ligne d'audit porte son `tenant_id`
  (visible par le client dans son journal).
- Tout texte visible en fr / ar (RTL) / en ; clés de traduction avec underscores. Explications au client en français.
- Requêtes séquentielles dans une transaction (pas de `Promise.all` sur `tx`).
- Aucun déploiement, aucune modification de Railway ni de sa base, aucune migration de production.

## Décisions du constructeur (à relire par le client)

1. **Cycle de facturation mensuel** (prix `priceMonthlyMad` HT). L'annuel est reporté.
2. **Fin d'essai** : 30 jours (déjà en place). À la fin de l'essai, l'entreprise passe en lecture seule tant que la
   première facture n'est pas payée.
3. **Échéance** : 15 jours après l'émission (paramètre plateforme `invoiceDueDays`) ; **délai de grâce** de 7 jours
   (`graceDays`) ; au-delà, lecture seule automatique jusqu'au paiement validé.
4. **Émission** : le Super Admin lance « Émettre les factures dues » (bouton) ou le script `npm run billing:run`
   (à brancher plus tard sur une tâche Railway, avec votre accord). Les deux appellent la même fonction idempotente.
5. **Abonnement à 0 MAD** : aucune facture ; la période est prolongée.
6. **Paiement** : le client déclare son virement ou son chèque (référence, date, montant) ; le Super Admin valide ou
   refuse avec un motif. Le Super Admin peut aussi saisir directement un paiement reçu.
7. **Facture imprimable** : page HTML optimisée pour l'impression (fr/ar/en). Le PDF arrive en phase 3 avec le moteur
   PDF des factures commerciales.
8. **Limite « documents par mois »** du cahier des charges : ajoutée en phase 3, quand les documents existeront.
9. **Gestion des comptes Super Admin** (ajout et retrait) : reste par le script de seed ; écran reporté.
10. Pas de table `subscriptions` séparée : `tenant.plan_id` + `tenant.paid_until` suffisent pour un cycle mensuel.

## Points d'attention pour la relecture

1. Deux validations simultanées d'un même paiement, ou deux paiements qui soldent la même facture : la facture passe
   PAYÉE une seule fois, la période n'est prolongée qu'une fois.
2. Changement vers un abonnement inférieur alors que l'entreprise dépasse ses limites : refusé avec la liste des
   dépassements, rien n'est modifié.
3. Émission lancée deux fois (bouton + script) : aucune facture en double (contrainte unique tenant + période).
4. Un client qui appelle directement l'action de déclaration avec la facture d'une autre entreprise : NOT_FOUND (RLS).
5. Statistiques sans aucune donnée : zéros affichés, pas d'erreur ni de division par zéro.

---

### Tâche 1 : PostgreSQL 18.7 en local et en CI

**Fichiers :** `package.json` (embedded-postgres `18.7.0-beta.19` **épinglé sans `^`**, binaire Windows correspondant),
`scripts/pg-local.mjs`, `.github/workflows/ci.yml` (`postgres:18.7`), `README.md`, `docs/deploiement.md`.

- [ ] Arrêter le PostgreSQL local lancé par la session, sauvegarder `.pgdata` sous `.pgdata-17-backup`, initialiser
  `.pgdata` en 18.7, relancer `npm run db:bootstrap`, réappliquer les migrations sur `erp_dev` (autorisé le 2026-12-21)
  et `erp_test`, relancer le seed.
- [ ] Vérifier : `node -e` qui affiche `select version()` → `PostgreSQL 18.7`.
- [ ] Lancer la chaîne complète. Attendu : 166/166 tests, 17/17 e2e.
- [ ] Commit `chore: PostgreSQL 18.7 en local et en CI (version de production)`.

### Tâche 2 : schéma de facturation, RLS et immutabilité

**Fichiers :** `prisma/schema.prisma`, migration `..._billing`, `scripts/db-bootstrap.mjs` (droits),
`tests/integration/billing-rls.test.ts`.

**Interfaces produites :**
- `PlatformSetting` (ligne unique `id = 1`) : `legalName`, `ice`, `taxId` (IF), `rc`, `rcCity`, `tp`, `address`,
  `city`, `email`, `phone`, `bankName`, `rib` (24 chiffres), `invoiceDueDays` (déf. 15), `graceDays` (déf. 7),
  `updatedAt`. `erp_app` : `SELECT` uniquement (instructions de paiement), `erp_platform` : tout.
- `Tenant.paidUntil DateTime?` (fin de la période payée ; `null` pendant l'essai).
- `SubscriptionInvoice` : `id`, `tenantId`, `number` (unique), `kind` `INVOICE|CREDIT_NOTE`, `creditedInvoiceId?`,
  `planCode`, `planName Json`, `periodStart`, `periodEnd` (dates), `issuedAt`, `dueAt`, `amountHt`, `vatRate`
  (`Decimal(5,2)`), `vatAmount`, `amountTtc`, `vatRuleId`, `vatRuleStatus` (copie au moment de l'émission),
  `issuer Json` (copie du profil plateforme), `customer Json` (copie raison sociale/ICE/IF/RC/adresse du client),
  `status` `ISSUED|PAID|CANCELLED`, `paidAt?`. Unique `(tenant_id, kind, period_start)` pour `INVOICE`.
- `SubscriptionPayment` : `id`, `tenantId`, `invoiceId`, `method` `TRANSFER|CHEQUE`, `reference`, `paidOn` (date),
  `amount`, `status` `DECLARED|VALIDATED|REJECTED`, `declaredBy?` (user), `recordedByAdmin` (bool), `decidedBy?`,
  `decidedAt?`, `rejectionReason?`, `createdAt`.
- `PlatformSequence` : `key` (`INVOICE-2026`, `CREDIT-2026`), `nextValue`.

**RLS et droits :**
- `subscription_invoice` : RLS `tenant_id = app_tenant_id()` ; `erp_app` `SELECT` seulement.
- `subscription_payment` : RLS ; `erp_app` `SELECT` + `INSERT` avec `WITH CHECK (tenant_id = app_tenant_id() AND
  status = 'DECLARED' AND recorded_by_admin = false AND decided_by IS NULL)`.
- Trigger `subscription_invoice_immutable` : `UPDATE` refusé si une colonne autre que `status`, `paid_at` change,
  et transitions autorisées seulement `ISSUED→PAID`, `ISSUED→CANCELLED`. `DELETE` refusé.

- [ ] **Test (rouge)** `billing-rls.test.ts` :
  - le client A ne lit aucune facture ni aucun paiement de B (`findMany` → 0 ligne de B) ;
  - `erp_app` ne peut pas insérer de facture (erreur de permission) ;
  - `erp_app` ne peut pas insérer un paiement `VALIDATED`, ni pour l'entreprise B (violation RLS) ;
  - `erp_platform` : `UPDATE ... SET amount_ttc = 0` sur une facture émise → erreur du trigger ; `ISSUED→PAID` accepté ;
    `PAID→ISSUED` refusé ; `DELETE` refusé.
- [ ] Migration, droits, `prisma generate`. Contrôle d'écart Prisma vide sur `erp_test`.
- [ ] Test vert, suite complète verte, commit `feat(billing): schéma, RLS et immutabilité des factures d'abonnement`.

### Tâche 3 : statut effectif d'une entreprise

**Fichiers :** `src/platform/tenancy/status.ts`, `src/platform/auth/context.ts`, `tests/unit/tenant-status.test.ts`,
`tests/integration/tenant-status.test.ts`.

**Interfaces produites :**
```ts
export type EffectiveStatus = "TRIAL" | "ACTIVE" | "READ_ONLY" | "SUSPENDED";
export type StatusReason = "trial_expired" | "invoice_overdue" | "suspended" | null;
export function effectiveTenantStatus(t: {
  status: TenantStatus; trialEndsAt: Date | null; oldestUnpaidDueAt: Date | null;
}, now: Date, graceDays: number): { status: EffectiveStatus; reason: StatusReason };
```
Règles : `SUSPENDED` stocké → `SUSPENDED`/`suspended` ; `READ_ONLY` stocké → `READ_ONLY` ; `TRIAL` avec
`trialEndsAt <= now` → `READ_ONLY`/`trial_expired` ; facture `ISSUED` dont `dueAt + graceDays <= now` →
`READ_ONLY`/`invoice_overdue` ; sinon le statut stocké.
`resolveContext` utilise ce statut (`ctx.tenantStatus`) et expose `ctx.statusReason`.

- [ ] **Tests (rouge)** unitaires : essai le 30e jour à 23:59 → `TRIAL` ; au-delà → `READ_ONLY` ; échéance + 7 j moins
  1 s → `ACTIVE` ; + 7 j → `READ_ONLY`/`invoice_overdue` ; `SUSPENDED` prioritaire.
  Intégration : une entreprise à l'essai expiré lit ses paramètres (OK) mais `createBranchSpec` → `READ_ONLY`.
- [ ] Implémenter ; bandeau dans `(app)/layout.tsx` : motif + lien vers « Abonnement » (si permission) ; textes 3 langues.
- [ ] Vert, suite verte, commit.

### Tâche 4 : profil émetteur de la plateforme

**Fichiers :** `src/platform/admin/settings.ts`, `src/app/(admin)/admin/settings/{page,settings-form}.tsx`,
`tests/integration/platform-settings.test.ts`.

**Interfaces produites :** `getPlatformSettings(): Promise<PlatformSetting | null>` ;
`updatePlatformSettings(adminUserId, raw): Promise<ActionResult<{ ok: true }>>` (Zod : ICE 15 chiffres, RIB 24 chiffres,
réutiliser `src/lib/morocco/identifiers.ts` ; `invoiceDueDays` 1–90 ; `graceDays` 0–60) ; audit
`platform_settings.update` avec avant/après.

- [ ] **Test (rouge)** : non-admin → FORBIDDEN ; ICE de 14 chiffres → VALIDATION `ice` ; RIB invalide → VALIDATION ;
  valeurs valides → enregistrées et ligne d'audit `tenant_id NULL`.
- [ ] Implémenter, page avec formulaire (`ActionForm`), vert, commit.

### Tâche 5 : gestion des abonnements (plans)

**Fichiers :** `src/platform/admin/plans.ts`, `src/app/(admin)/admin/plans/**`, `tests/integration/admin-plans.test.ts`.

**Interfaces produites :** `listPlans()` (avec nombre d'entreprises par plan) ; `createPlan(adminUserId, raw)` ;
`updatePlan(adminUserId, raw)`. Schéma : `code` `^[A-Z][A-Z0-9_]{2,30}$` (non modifiable), `name {fr,ar,en}`,
`priceMonthlyMad` ≥ 0 (2 décimales), `limits` (entier ≥ 1 ou `null` = illimité), `modules` ⊂ `MODULES` et fermé par
`requires`, `active`.
Effet d'un retrait de module d'un plan : les `tenant_module` de ses entreprises pour ce module passent `enabled=false`
dans la même transaction, avec une ligne d'audit par entreprise touchée.

- [ ] **Test (rouge)** : prix négatif → VALIDATION ; module `pos` sans `sales` → VALIDATION `modules` ; retrait de
  `cash` d'un plan → module désactivé chez une entreprise de ce plan, audit présent ; code dupliqué → CONFLICT.
- [ ] Implémenter, pages liste + édition, vert, commit.

### Tâche 6 : gestion des entreprises

**Fichiers :** `src/platform/admin/tenants.ts`, `src/app/(admin)/admin/tenants/{page,[id]/page,...}.tsx`,
`tests/integration/admin-tenants.test.ts`.

**Interfaces produites :**
- `listTenants({ q?, status?, page })` : 25 par page ; recherche sur nom, ICE, email de l'administrateur.
- `getTenantDetail(id)` : profil, plan, statut stocké et effectif + motif, usage vs limites (`currentUsage` de la phase 1),
  nombre de membres actifs, dernière connexion d'un membre, factures et paiements.
- `changeTenantPlan(adminUserId, { tenantId, planCode })` : refus `LIMIT_REACHED` avec `fieldErrors.plan` listant chaque
  dépassement (`maxUsers: 7 > 3`) ; modules hors du nouveau plan désactivés ; audit `platform.plan_change` (tenant_id).
- `extendTrial(adminUserId, { tenantId, days })` 1–90, seulement si `TRIAL` ; audit.
- `setTenantSuspended(adminUserId, { tenantId, suspended, reason })` motif obligatoire (5–500) ; réactivation →
  `ACTIVE` si `paidUntil` futur, sinon `TRIAL`/`READ_ONLY` selon l'essai ; audit. Aucune suppression possible.

- [ ] **Test (rouge)** : passage à STARTER d'une entreprise à 5 membres → `LIMIT_REACHED` et plan inchangé ;
  suspension sans motif → VALIDATION ; suspension → `resolveContext` renvoie `SUSPENDED` et les écritures sont refusées ;
  `extendTrial` sur une entreprise ACTIVE → CONFLICT ; recherche par ICE trouve l'entreprise.
- [ ] Implémenter, pages, vert, commit.

### Tâche 7 : émission des factures et avoirs

**Fichiers :** `src/platform/admin/billing/{amounts,numbering,issue}.ts`, `scripts/billing-run.ts` (+ script npm
`billing:run`), `tests/unit/billing-amounts.test.ts`, `tests/integration/billing-issue.test.ts`.

**Interfaces produites :**
```ts
export function computeInvoiceAmounts(priceHt: Prisma.Decimal, vatRatePercent: Prisma.Decimal):
  { amountHt: Prisma.Decimal; vatAmount: Prisma.Decimal; amountTtc: Prisma.Decimal }; // arrondi commercial au centime
export async function nextPlatformNumber(tx, kind: "INVOICE" | "CREDIT", year: number): Promise<string>;
  // "ABO-2026-00001" / "AV-ABO-2026-00001", verrou FOR UPDATE, aucun trou
export async function issueDueInvoices(adminUserId: string | null, now: Date): Promise<{ issued: number; skipped: number }>;
export async function cancelInvoice(adminUserId: string, { invoiceId, reason }): Promise<ActionResult<{ creditNoteId: string }>>;
```
Période due : `periodStart = paidUntil ?? date de fin d'essai` ; émise si `periodStart <= now + 7 jours` ;
`periodEnd = periodStart + 1 mois` (calendrier, fuseau `Africa/Casablanca`). Plan à 0 MAD → pas de facture, `paidUntil`
prolongé. Profil plateforme absent → aucune émission, erreur `PLATFORM_SETTINGS_MISSING` affichée.
Email aux administrateurs de l'entreprise à chaque émission (montant, échéance, lien vers la page Abonnement).

- [ ] **Tests (rouge)** :
  - montants : 299,00 HT à 20 % → 59,80 / 358,80 ; 199,99 → 40,00 / 239,99 ; 0,05 → 0,01 / 0,06 ;
  - 50 émissions concurrentes pour 50 entreprises → numéros `00001` à `00050` sans trou ni doublon ;
  - `issueDueInvoices` lancé deux fois → une seule facture par période ;
  - la facture copie l'émetteur, le client et `vatRuleStatus = UNVERIFIED` ;
  - avoir : montants opposés, facture `CANCELLED`, impossible d'annuler une facture `PAID` (CONFLICT).
- [ ] Implémenter, bouton « Émettre les factures dues » sur la page Facturation, vert, commit.

### Tâche 8 : paiements (déclaration et validation)

**Fichiers :** `src/modules/billing/specs.ts` (côté client, via `runAction`), `src/platform/admin/billing/payments.ts`,
`tests/integration/billing-payments.test.ts`.

**Interfaces produites :**
- Client : `declarePaymentSpec` (permission `settings.subscription.update`) : `{ invoiceId, method, reference (3–100),
  paidOn (≤ aujourd'hui), amount > 0 }` ; facture relue via RLS (sinon NOT_FOUND) et `ISSUED` (sinon CONFLICT).
- Admin : `recordPayment(adminUserId, raw)` (paiement reçu, directement `VALIDATED`) ; `decidePayment(adminUserId,
  { paymentId, decision: "VALIDATE" | "REJECT", reason? })` (motif obligatoire au refus).
- Validation dans une transaction avec `SELECT ... FOR UPDATE` sur la facture : si la somme validée ≥ TTC → facture
  `PAID`, `tenant.paidUntil = max(paidUntil, periodEnd)`, statut `ACTIVE` (sauf `SUSPENDED`). Email au client.
- Permissions ajoutées au catalogue : `settings.subscription.view`, `settings.subscription.update` ; accordées à
  `admin` (ALL), `general_manager` et `finance_manager` (view + update), `accountant` et `external_accountant` (view).
  Migration de données qui ajoute ces permissions aux rôles existants.

- [ ] **Tests (rouge)** : déclaration sur une facture de B → NOT_FOUND ; deux validations concurrentes du même
  paiement → une seule passe, période prolongée une seule fois ; paiement partiel → facture reste `ISSUED` ;
  le complément la solde → `PAID` et entreprise `ACTIVE` ; refus sans motif → VALIDATION ; la matrice permissions ×
  rôles de la phase 1 couvre automatiquement les nouvelles actions.
- [ ] Implémenter, vert, commit.

### Tâche 9 : écrans Facturation (admin) et Abonnement (client), facture imprimable

**Fichiers :** `src/app/(admin)/admin/billing/**`, `src/app/(app)/settings/subscription/**`,
`src/components/billing/invoice-document.tsx` (partagé), `src/components/shell/nav-config.ts`, traductions,
`e2e/billing.spec.ts`.

- Admin : liste des factures (filtres statut, entreprise, période), paiements à valider en tête, actions
  valider / refuser / saisir un paiement / annuler (avoir).
- Client : abonnement et statut, jauges d'usage vs limites, factures, instructions de paiement (RIB du profil
  plateforme), formulaire de déclaration, historique des paiements avec leur état et le motif de refus.
- Facture imprimable `/settings/subscription/invoices/[id]` et `/admin/billing/invoices/[id]` : mentions
  (ICE, IF, RC, TP de l'émetteur et du client, numéro, dates, période, HT, TVA par taux, TTC), bandeau « Taux non validé » si `vatRuleStatus = UNVERIFIED`, `@media print`, RTL correct en arabe.

- [ ] **Test e2e (rouge)** `billing.spec.ts` : le Super Admin renseigne le profil plateforme, fixe STARTER à 299 MAD,
  avance la fin d'essai d'une entreprise de test (fixture), émet les factures ; le client voit sa facture et le bandeau
  lecture seule après l'échéance de grâce (fixture de date en base), déclare un virement ; le Super Admin le valide ;
  le client n'a plus le bandeau et peut créer une agence. La facture imprimable en arabe a `dir="rtl"`.
- [ ] Implémenter, vert, commit.

### Tâche 10 : statistiques de la plateforme

**Fichiers :** `src/platform/admin/stats.ts`, `src/app/(admin)/admin/page.tsx` (tableau de bord),
`tests/integration/admin-stats.test.ts`.

**Interface produite :** `getPlatformStats(now: Date)` →
`{ tenantsByStatus: Record<EffectiveStatus, number>; mrrHt: Decimal; activeUsers30d: number;
   invoicedThisMonthTtc: Decimal; collectedThisMonth: Decimal; overdueTtc: Decimal;
   signupsByMonth: { month: string; count: number }[] /* 12 derniers mois, mois vides à 0 */ }`.
MRR = somme des prix HT des plans des entreprises au statut effectif `ACTIVE`.

- [ ] **Test (rouge)** : base vide de données métier → tous les compteurs à 0 et 12 mois à 0 ; jeu de fixtures connu
  (3 entreprises, 2 factures, 1 paiement validé) → valeurs exactes calculées à la main.
- [ ] Implémenter (graphique des inscriptions en barres simples, accessibles, avec le tableau des valeurs) ; vert ; commit.

### Tâche 11 : documentation, vérification complète, relecture

- [ ] `docs/PROGRESS.md` (phase 2, sortie réelle de la chaîne), `docs/deploiement.md` (script `billing:run`,
  paramètres), `README.md`.
- [ ] Chaîne complète `lint && typecheck && test && build && test:e2e` → code 0, sortie consignée.
- [ ] Relecture indépendante de la branche (accent : RLS de la facturation, concurrence des paiements, immutabilité,
  montants), puis une passe de corrections en TDD.
- [ ] **Point de contrôle** : rapport au client, aucune fusion ni déploiement sans son accord.
