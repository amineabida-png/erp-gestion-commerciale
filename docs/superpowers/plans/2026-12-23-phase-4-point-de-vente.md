# Phase 4 : point de vente (en ligne et hors connexion) — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** vendre au comptoir à des particuliers anonymes, depuis un écran tactile avec douchette, avec ticket 80 mm,
stock, caisse et écritures mis à jour, et un mode hors connexion choisi caisse par caisse.

**Architecture :** tables dédiées `pos_ticket*` dans le module « caisse » ; un seul service `recordTicket` appelé par
l'action serveur (caisse en ligne) et par la route `POST /api/pos/tickets` (poste hors connexion, idempotente) ; le
poste est une page installable (manifeste + service worker limité à `/pos`) avec catalogue et file des tickets dans
IndexedDB.

**Tech Stack :** Next.js 16.5 (App Router, `src/proxy.ts`), React 19, Prisma 7 (adapter-pg), PostgreSQL 18 + RLS,
Zod 4, next-intl 4, decimal.js, Vitest, Playwright.

**Spec :** `docs/superpowers/specs/2026-12-23-point-de-vente-design.md` (mère :
`docs/superpowers/specs/2026-12-21-erp-saas-maroc-design.md`).

## Global Constraints

- Aucune fonction factice, aucune donnée inventée, aucun bouton mort ; tout texte visible en fr, ar (RTL) et en.
- Montants en `Decimal` ; totaux par `computeTotals` (`src/modules/sales/totals.ts`) ; timbre par `cashStamp`
  (`src/modules/sales/payments/stamp.ts`), taux lu dans le référentiel (`STAMP_CASH`), exception de l'entreprise respectée.
- Toute table nouvelle : `tenant_id`, RLS `tenant_id = app_tenant_id()` (ENABLE + FORCE), droits `erp_app` et
  `erp_platform` ; aucune migration ne nomme le schéma `public`.
- Ticket : numéro `TK-{CODE CAISSE}-{AAAA}-{NNNNNN}`, série par caisse et exercice, continue, sans doublon.
- Un ticket ne change plus une fois enregistré, sauf passage à « annulé » (déclencheur en base).
- Écritures toujours générées dans la transaction (journal CA, comptes du spec) ; équilibrées.
- Specs de lecture nommées `get…`/`list…` ; `ActionSpec` importé de `@/platform/actions/define-action`.
- Chaque droit nouveau : catalogue + rôles par défaut + migration de données vérifiée par
  `tests/unit/permission-migrations.test.ts`.
- Rien n'est poussé ni déployé sans autorisation explicite du client.

## Review Focus

1. Deux envois simultanés du même ticket (double clic, nouvel essai réseau) → un seul ticket, un seul mouvement, une
   seule écriture (test dans la tâche 2).
2. Ticket hors connexion envoyé dans le désordre ou avec un numéro déjà pris par un autre identifiant → refus explicite,
   rien d'enregistré (tâche 4).
3. Vente d'une quantité supérieure au stock → vente gardée, manque noté, `stock_level` = somme des `stock_move`
   (tâche 2).
4. Espèces reçues inférieures à espèces + timbre, ou parts espèces + carte ≠ TTC → refus (tâche 2).
5. Facture tirée d'un ticket : pas de double chiffre d'affaires (tableau de bord, écritures), reste dû nul, avoir refusé
   (tâche 3).

---

### Task 1 : schéma, migration, droits

**Files :**
- Modify : `prisma/schema.prisma`
- Create : `prisma/migrations/20261227100000_point_de_vente/migration.sql`,
  `prisma/migrations/20261227100100_pos_permissions/migration.sql`
- Modify : `src/platform/permissions/catalog.ts`, `src/platform/permissions/default-roles.ts`,
  `messages/{fr,ar,en}.json` (libellés `roles.resources.pos_tickets`)
- Test : `tests/integration/pos-schema.test.ts`, `tests/unit/permission-migrations.test.ts`

**Interfaces — Produces :**
- `cash_register.offline_allowed BOOLEAN NOT NULL DEFAULT false` (`offlineAllowed`).
- `cash_session.pos_device_id UUID NULL` (`posDeviceId`).
- `CashMovementKind` + `POS_SALE`, `POS_REFUND` ; `StockMoveKind` + `POS_SALE`, `POS_CANCEL` ;
  `stock_move.pos_ticket_id UUID NULL` ; `cash_movement.pos_ticket_id UUID NULL`.
- `pos_ticket_sequence (tenant_id, register_id, fiscal_year_id, next_value INT default 1)`, unique (register_id, fiscal_year_id).
- `pos_ticket` : `id` (UUID fourni par l'appelant), `tenant_id`, `register_id`, `session_id`, `fiscal_year_id`,
  `number` (unique par tenant), `seq INT`, `sold_at timestamptz`, `status PosTicketStatus (VALIDATED|CANCELLED)`,
  `total_ht/total_vat/total_ttc`, `cash_amount`, `card_amount`, `stamp_amount`, `stamp_rate`, `stamp_rule_status`,
  `cash_received`, `change_given` (DECIMAL 14,2), `card_reference TEXT NULL`, `offline BOOLEAN`, `device_id UUID NULL`,
  `seller_snapshot JSONB`, `cancel_reason`, `cancelled_at`, `cancelled_by_id`, `created_by_id`, `created_at`.
- `pos_ticket_line` : `ticket_id`, `position`, `product_id`, `reference`, `description`, `unit`, `quantity (14,3)`,
  `unit_price_ht`, `discount_percent`, `vat_code`, `vat_rate`, `vat_exemption_reason`, `line_ht`,
  `stock_shortage DECIMAL(14,3) default 0`, `shortage_resolved_at`, `shortage_resolved_by_id`.
- `pos_ticket_vat_total` : `ticket_id`, `vat_code`, `vat_rate`, `base_ht`, `vat_amount`.
- `sales_document.pos_ticket_id UUID NULL UNIQUE`.
- Déclencheurs : `pos_ticket` modifiable seulement de VALIDATED vers CANCELLED (colonnes d'annulation) et jamais
  supprimé ; `pos_ticket_line` seulement `shortage_resolved_*` ; `pos_ticket_vat_total` en ajout seul (`append_only()`).
- Droits : ressource `pos.tickets` : `view`, `create`, `cancel`, `invoice`. Rôles : `admin` (tout, par ALL),
  `general_manager` et `finance_manager` (les quatre), `cashier` (`view`, `create`), `accountant` et
  `external_accountant` (`view`), `manager` (`view`, `create`).

- [ ] **Step 1 : tests rouges.** `tests/integration/pos-schema.test.ts` :
  `it("RLS : l'entreprise B ne lit pas les tickets de A")` (insertion par `platformDb` d'un ticket du tenant A, lecture
  par `withTenant(B)` → 0 ligne) ; `it("un ticket validé ne se modifie pas et ne se supprime pas")`
  (`platformDb.posTicket.update({ data: { totalTtc: "1" } })` et `delete` → rejet) ; `it("un ticket passe une fois à annulé")`.
  Mettre à jour `permission-migrations.test.ts` pour attendre `20261227100100_pos_permissions`.
- [ ] **Step 2 :** `npx vitest run tests/integration/pos-schema.test.ts tests/unit/permission-migrations.test.ts`
  → FAIL (modèle `posTicket` absent, migration absente).
- [ ] **Step 3 :** modèles Prisma, migration SQL (RLS par la boucle utilisée en `20261225100000`, déclencheurs, index
  unique `pos_ticket(tenant_id, number)`, `pos_ticket(tenant_id, sold_at)`), droits, migration de données générée comme
  `20261225100100` ; `npx prisma migrate dev` sur la base locale de développement, `npx prisma generate`.
- [ ] **Step 4 :** mêmes tests → PASS ; écart Prisma vide (commande de contrôle habituelle).
- [ ] **Step 5 :** commit `feat(pos): schéma des tickets de caisse, RLS, déclencheurs et droits`.

### Task 2 : enregistrer un ticket

**Files :**
- Create : `src/modules/pos/compute.ts` (calcul pur), `src/modules/pos/record.ts` (transaction), `src/modules/pos/specs.ts`
- Modify : `src/modules/inventory/stock.ts` (`ENTRY_KINDS` + `POS_CANCEL`), `src/modules/cash/specs.ts`
  (`INFLOWS` + `POS_SALE`), `src/modules/accounting/posting.ts` (`postPosTicket`, `postPosTicketCancel`)
- Test : `tests/unit/pos-compute.test.ts`, `tests/integration/pos-tickets.test.ts`

**Interfaces — Produces :**
- `type TicketLineInput = { productId: string; quantity: string; discountPercent: string }` (le prix et la TVA viennent
  toujours du produit au serveur — jamais du poste, sauf ticket hors connexion : voir tâche 4).
- `computeTicketPayment(args: { totalTtc: string; cashAmount: string; cardAmount: string; cashReceived: string; stampRatePercent: string | null }) : { stampAmount: string; cashDue: string; changeGiven: string }`
  — erreurs `errors.pos_payment_mismatch` (espèces + carte ≠ TTC), `errors.pos_cash_received_short`
  (reçu < espèces + timbre), `errors.amount_positive` (montant négatif).
- `recordTicket(tx: Tx, ctx: Ctx, input: RecordTicketInput): Promise<{ id: string; number: string; replayed: boolean }>`
  avec `RecordTicketInput = { id: string; sessionId: string; soldAt: Date; lines: (TicketLineInput & { unitPriceHt?: string; vatCode?: string; vatRate?: string })[]; cashAmount: string; cardAmount: string; cashReceived: string; cardReference?: string; device?: { deviceId: string; seq: number } }`.
  Sans `device` : numéro pris au serveur (verrou sur la ligne `pos_ticket_sequence`). Ticket déjà connu (même `id`) →
  `replayed: true`, rien de rejoué.
- `postPosTicket(tx, tenantId, ticketId)` / `postPosTicketCancel(tx, tenantId, ticketId, date)` : écriture journal CA
  `5161` D (espèces + timbre), `5141` D (carte), `7111`/`7124` C (HT par nature), `4455` C (TVA), `4457` C (timbre) ;
  `sourceType` `POS_TICKET` / `POS_TICKET_CANCEL`.
- `createTicketSpec` (permission `pos.tickets.create`, module `cash`, audit `pos.ticket_create`).

- [ ] **Step 1 : tests unitaires rouges** (`pos-compute.test.ts`) :
  `computeTicketPayment({ totalTtc: "120.00", cashAmount: "120.00", cardAmount: "0", cashReceived: "200", stampRatePercent: "0.25" })`
  → `{ stampAmount: "0.30", cashDue: "120.30", changeGiven: "79.70" }` ; mixte `totalTtc "250.00"`, espèces `"50.00"`,
  carte `"200.00"`, reçu `"50.13"` → timbre `"0.13"`, rendu `"0.00"` ; `stampRatePercent: null` (exonéré) → timbre `"0.00"` ;
  espèces + carte ≠ TTC → `errors.pos_payment_mismatch` ; reçu `"120.29"` pour dû `"120.30"` → `errors.pos_cash_received_short`.
- [ ] **Step 2 : tests d'intégration rouges** (`pos-tickets.test.ts`, entreprise de `salesCompany()` avec stock suivi) :
  - `it("ticket en espèces : numéro TK-{CODE}-2026-000001, totaux, timbre, caisse, stock, écriture CA")` — produit à
    100 HT TVA 20 %, quantité 2 : TTC `"240.00"`, timbre `"0.60"`, mouvement `POS_SALE` `"240.60"`, solde attendu de la
    session augmenté d'autant, sortie de stock 2 au coût moyen, écriture `CA-2026-…` équilibrée (5161 D 240,60 ;
    7111 C 200,00 ; 4455 C 40,00 ; 4457 C 0,60) ; deuxième ticket `…-000002`.
  - `it("même identifiant envoyé deux fois en parallèle : un seul ticket")` — `Promise.all` de deux `runAction` avec le
    même `id` → un seul `pos_ticket`, un seul mouvement, une seule écriture ; le second renvoie le même numéro.
  - `it("stock insuffisant : vente gardée, manque noté, niveau = somme des mouvements")` — stock 1, vente 3 →
    `stock_shortage` `"2.000"`, quantité en stock `"0.000"`, somme des `stock_move` = `stock_level`.
  - `it("session fermée, caisse d'une autre entreprise, produit archivé → refus")` (`errors.cash_session_closed`,
    `errors.notFound`, `errors.pos_product_unavailable`).
  - `it("caissier : vend ; commercial : refusé")` (`FORBIDDEN`).
- [ ] **Step 3 :** `npx vitest run tests/unit/pos-compute.test.ts tests/integration/pos-tickets.test.ts` → FAIL.
- [ ] **Step 4 :** implémenter. Ordre dans la transaction : verrou `pos_ticket` par `pg_advisory_xact_lock(hashtext(id))`
  puis recherche de l'`id` (rejeu) ; verrou de la session ouverte (`lockOpenSession`) ; exercice de `soldAt` ; numéro ;
  totaux `computeTotals` ; paiement `computeTicketPayment` ; insertion ticket, lignes, TVA ; stock (sortie de
  `min(quantité, stock)` dans l'ordre des `productId`, manque sur la ligne) ; mouvement de caisse si espèces > 0 ;
  écriture. `seller_snapshot` = même instantané que les factures validées.
- [ ] **Step 5 :** mêmes tests → PASS ; `npx vitest run tests/integration/cash.test.ts tests/integration/stock.test.ts
  tests/integration/accounting.test.ts` → PASS.
- [ ] **Step 6 :** commit `feat(pos): enregistrement d'un ticket (totaux, timbre, rendu, stock, caisse, écriture)`.

### Task 3 : annulation, facture depuis un ticket, manques de stock, tableau de bord

**Files :**
- Modify : `src/modules/pos/specs.ts`, `src/modules/sales/payments/specs.ts` (`invoiceBalances`),
  `src/modules/sales/documents/transform.ts` ou `specs.ts` (refus d'avoir), `src/modules/dashboard/specs.ts`,
  `src/modules/inventory/specs.ts`
- Test : `tests/integration/pos-tickets.test.ts`, `tests/integration/dashboard.test.ts`

**Interfaces — Produces :**
- `cancelTicketSpec` (`pos.tickets.cancel`, entrée `{ id, reason (min 3) }`, audit `pos.ticket_cancel`) : refus
  `errors.pos_ticket_invoiced`, `errors.pos_already_cancelled`, `errors.pos_no_open_session` (aucune session ouverte
  sur la caisse du ticket), `errors.cash_insufficient` (espèces à rendre > solde attendu). Effets : `POS_REFUND`
  (espèces + timbre), entrées `POS_CANCEL` à la valeur de sortie, `postPosTicketCancel` daté du jour (Casablanca).
- `invoiceTicketSpec` (`pos.tickets.invoice`, entrée `{ id, customerId }`) → `{ invoiceId, number }` : facture validée
  FA, date du ticket, lignes et totaux identiques, `paymentMode` = « Espèces », « Carte » ou « Espèces et carte »,
  instantanés client et vendeur, `posTicketId` ; **aucune** écriture de vente ; refus `errors.pos_ticket_cancelled`,
  `errors.pos_already_invoiced`.
- `invoiceBalances` : une facture avec `posTicketId` a `paid = totalTtc`, statut `PAID`.
- Création d'un avoir depuis une facture avec `posTicketId` → `errors.pos_invoice_no_credit_note`.
- `listTicketsSpec` (`pos.tickets.view`, filtres `registerId?`, `from?`, `to?`, `page`) et `getTicketSpec`.
- `listStockShortagesSpec` (`inventory.stock.view`) et `resolveShortageSpec` (`inventory.stock.update`, `{ lineId }`).
- Tableau de bord : CA HT du mois, de l'exercice et des 12 mois = factures − avoirs **+ tickets validés**, factures
  `pos_ticket_id IS NOT NULL` exclues.

- [ ] **Step 1 : tests rouges** :
  - `it("annulation : remboursement, retour en stock à la valeur de sortie, contre-passation")` — solde attendu revenu
    au niveau d'avant la vente, stock et valeur d'avant, deux écritures dont la somme par compte est nulle.
  - `it("annulation refusée sans motif, deux fois, ou après facturation")`.
  - `it("facture depuis un ticket : FA validée, mêmes totaux, réglée, sans écriture VT, avoir refusé")`.
  - `it("manques : listés puis marqués régularisés")`.
  - Dans `dashboard.test.ts` : `it("les tickets comptent dans le CA, une facture tirée d'un ticket une seule fois")`.
- [ ] **Step 2 :** `npx vitest run tests/integration/pos-tickets.test.ts tests/integration/dashboard.test.ts` → FAIL.
- [ ] **Step 3 :** implémenter.
- [ ] **Step 4 :** mêmes tests + `tests/integration/payments.test.ts tests/integration/sales-transform.test.ts` → PASS.
- [ ] **Step 5 :** commit `feat(pos): annulation, facture depuis un ticket, manques de stock, CA des tickets`.

### Task 4 : poste de vente et réception des tickets hors connexion

**Files :**
- Modify : `src/modules/pos/specs.ts`, `src/modules/cash/specs.ts` (`updateRegisterSpec` : `offlineAllowed` ;
  `closeSessionSpec` : règle du poste lié)
- Create : `src/app/api/pos/bootstrap/route.ts`, `src/app/api/pos/tickets/route.ts`
- Test : `tests/integration/pos-device.test.ts`

**Interfaces — Produces :**
- `getPosBootstrapSpec` (`pos.tickets.create`, entrée `{ registerId, deviceId }`) →
  `{ register: { id, code, name, offlineAllowed }, session: { id, openedAt } | null, nextSeq: number | null, fiscalYear: { id, year }, products: PosProduct[], stamp: { ratePercent: string | null; status: string | null }, seller: SellerSnapshot }`
  avec `PosProduct = { id, reference, name, barcode, unit, kind, salePriceHt, vatCode, vatRate, vatExemptionReason, priceTtc }`.
  Caisse hors connexion autorisée et session ouverte : lie la session au `deviceId` si elle n'est liée à aucun poste,
  refuse `errors.pos_device_mismatch` si elle est liée à un autre ; `nextSeq` = valeur suivante de la série.
- `syncTicketSpec` (`pos.tickets.create`) : entrée = `RecordTicketInput` avec `device` obligatoire, prix et TVA des
  lignes fournis par le poste (instantané du catalogue téléchargé, la vente hors connexion garde le prix affiché),
  `offline: true` ; refus `errors.pos_device_mismatch`, `errors.pos_offline_not_allowed`,
  `errors.pos_sequence_gap` (seq ≠ attendu, avec `expected` dans la réponse), `errors.pos_sold_at_invalid`
  (`soldAt` avant l'ouverture de la session ou plus de 5 minutes dans le futur).
- `releaseDeviceSpec` (`cash.sessions.update`, `{ sessionId }`, audit `pos.device_release`) : `pos_device_id = NULL`.
- `closeSessionSpec` : session liée à un poste → la clôture exige `deviceId` égal au poste lié (clôture depuis le poste,
  après envoi de la file) ; sinon `errors.pos_close_from_device`.
- `updateRegisterSpec` accepte `offlineAllowed` ; passage à faux refusé si une session ouverte est liée à un poste
  (`errors.pos_register_bound`).
- Routes : `GET /api/pos/bootstrap?registerId&deviceId` et `POST /api/pos/tickets` (JSON) via `runAction` ; 401 sans
  session, 403 droit ou module, 409 conflit (corps `{ code, message, expected? }`), 200 `{ id, number, replayed }`.

- [ ] **Step 1 : tests rouges** (`pos-device.test.ts`) :
  - `it("liaison : premier poste lié, second refusé, libération auditée puis second accepté")`.
  - `it("série du poste : seq 1 puis 2 acceptés ; seq 4 refusé (attendu 3) ; même id rejoué → replayed")`.
  - `it("seq déjà prise par un autre identifiant → pos_sequence_gap, rien d'enregistré")`.
  - `it("caisse en ligne : envoi d'un poste refusé (pos_offline_not_allowed)")`.
  - `it("vente hors connexion au prix du catalogue téléchargé même si le prix a changé depuis")`.
  - `it("clôture : refusée hors du poste lié, acceptée depuis lui")`.
  - `it("soldAt invalide refusé")`.
- [ ] **Step 2 :** `npx vitest run tests/integration/pos-device.test.ts` → FAIL.
- [ ] **Step 3 :** implémenter (routes sur le modèle de `src/app/(app)/accounting/export/route.ts` ; exclure
  `api/` est déjà fait par le matcher du proxy).
- [ ] **Step 4 :** même test + `tests/integration/cash.test.ts` → PASS.
- [ ] **Step 5 :** commit `feat(pos): poste lié, catalogue de vente, réception idempotente des tickets hors connexion`.

### Task 5 : écrans (vente, ticket 80 mm, tickets, réglages), navigation, traductions

**Files :**
- Create : `src/app/(pos)/layout.tsx` (plein écran, sans barre latérale), `src/app/(pos)/pos/page.tsx`,
  `src/app/(pos)/pos/pos-screen.tsx` (client), `src/components/pos/ticket-receipt.tsx` (composant partagé),
  `src/app/(print)/print/pos/[id]/page.tsx`, `src/app/(app)/pos/tickets/page.tsx`,
  `src/app/(app)/pos/tickets/[id]/page.tsx` (+ formulaires annuler / facturer), `src/modules/pos/actions.ts`
- Modify : fiche caisse (case « Autoriser la vente hors connexion » + bouton « Libérer le poste »), `/inventory`
  (manques), nav-config (+ entrée « Point de vente » `/pos`, droit `pos.tickets.create` ; « Tickets » `/pos/tickets`),
  sidebar (icônes Lucide `ScanBarcode`, `Receipt`), `messages/{fr,ar,en}.json` (namespace `pos`, erreurs `errors.pos_*`)
- Test : `tests/unit/nav-config.test.ts`, `tests/unit/i18n-keys.test.ts` (existants), `e2e/pos.spec.ts`

**Interfaces — Consumes :** tâches 2 à 4. **Produces :** `TicketReceipt({ ticket: ReceiptData, locale })` avec
`ReceiptData = { number, soldAt, seller, lines: { description, quantity, unitPriceHt, lineHt, vatRate }[], vat: VatTotal[], totalHt, totalVat, totalTtc, cashAmount, cardAmount, stampAmount, cashReceived, changeGiven, status }`
— mentions a) à d) de l'art. 145-III + ICE, IF et TP du vendeur, mention « Droit de timbre » si > 0 ; largeur 80 mm (`@page { size: 80mm auto; margin: 0 }`).

Écran de vente : choix de la caisse (sessions ouvertes) ; champ de scan toujours focalisé (Entrée = code-barres exact,
sinon recherche par nom/référence) ; grille d'articles tactile (cibles ≥ 48 px) ; panier (quantité ±, remise %,
supprimer) ; total TTC en gros ; boutons « Espèces », « Carte », « Mixte » ; pavé de saisie du reçu et rendu affiché ;
« Valider » enregistre puis ouvre l'impression ; bandeau d'état (en ligne / hors connexion / n tickets à envoyer).

- [ ] **Step 1 : test e2e rouge** `e2e/pos.spec.ts` :
  `test("vente au comptoir en ligne : scan, espèces, rendu, ticket, annulation, facture")` — ouvre une session de
  caisse, `/pos`, saisit le code-barres d'un produit (fixture e2e) + Entrée deux fois, espèces reçues 300 → rendu
  affiché `59,40` pour TTC 240,00 et timbre 0,60 ; ticket `TK-…-000001` visible avec « Droit de timbre » ;
  `/pos/tickets` liste le ticket ; facture créée depuis un second ticket, statut « Payée » ; annulation du premier avec
  motif ; page en arabe : `dir="rtl"` et libellé « تذكرة ».
- [ ] **Step 2 :** `npx playwright test e2e/pos.spec.ts` → FAIL.
- [ ] **Step 3 :** implémenter (caisse en ligne : enregistrement par l'action serveur `createTicketAction`).
- [ ] **Step 4 :** `npx playwright test e2e/pos.spec.ts` → PASS ; `npx vitest run tests/unit` → PASS.
- [ ] **Step 5 :** commit `feat(pos): écran de vente tactile, ticket 80 mm, liste des tickets, réglages de caisse`.

### Task 6 : mode hors connexion (application installable, file locale, envoi)

**Files :**
- Create : `src/app/manifest.ts` (nom, `start_url: "/pos"`, `display: "standalone"`), `public/sw.js`,
  `src/components/pos/offline-store.ts` (IndexedDB : `catalog`, `queue`, `meta`), `src/components/pos/sync.ts`,
  `src/components/pos/register-sw.tsx`
- Modify : `src/proxy.ts` (matcher : exclure `sw.js` et `manifest.webmanifest`), `next.config.ts` (en-têtes
  `Service-Worker-Allowed: /pos` et `Cache-Control: no-cache` pour `/sw.js`), `pos-screen.tsx`
- Test : `tests/unit/pos-queue.test.ts` (logique de file, avec `fake-indexeddb` en dépendance de développement),
  `e2e/pos.spec.ts`

**Interfaces — Produces :**
- `offline-store.ts` : `saveCatalog(b: Bootstrap)`, `loadCatalog(registerId): Promise<Bootstrap | null>`,
  `enqueue(t: QueuedTicket)`, `pending(): Promise<QueuedTicket[]>` (ordre `seq`), `markSent(id)`,
  `nextLocalSeq(sessionId): Promise<number>` (max(file, `nextSeq` serveur)), `deviceId(): Promise<string>` (créé une fois).
- `sync.ts` : `flushQueue(fetcher = fetch): Promise<{ sent: number; failed: { id: string; code: string } | null }>` —
  envoie dans l'ordre, s'arrête au premier échec réseau (nouvel essai toutes les 15 s et à l'événement `online`) ; un
  409 `pos_sequence_gap` ou `pos_device_mismatch` arrête la file et s'affiche en rouge (jamais d'effacement automatique).
- Service worker : portée `/pos` ; navigation `/pos` en réseau d'abord, repli sur la dernière copie ;
  `/_next/static/*` en cache d'abord ; tout le reste (API, actions) jamais mis en cache.
- Caisse hors connexion autorisée : **toute** vente passe par la file (numéro local), puis envoi immédiat si possible.
  Caisse en ligne : sans réseau, « Valider » désactivé avec le message `pos.offline_blocked`.

- [ ] **Step 1 : tests rouges** — `pos-queue.test.ts` : `it("numérotation locale continue après rechargement")`,
  `it("flushQueue envoie dans l'ordre et s'arrête à la première erreur réseau")`,
  `it("409 pos_sequence_gap : file bloquée, ticket conservé")`, `it("rejeu (replayed) : marqué envoyé")`.
  `e2e/pos.spec.ts` : `test("caisse hors connexion : vente sans réseau, rechargement, envoi au retour")` — caisse avec
  « hors connexion » cochée, `/pos` chargé en ligne, `context.setOffline(true)`, vente → ticket `TK-…-000001` imprimé,
  bandeau « 1 ticket à envoyer », rechargement de la page hors ligne (servie par le service worker), seconde vente
  `…-000002`, `setOffline(false)` → bandeau « Tous les tickets sont envoyés », les deux tickets dans `/pos/tickets`
  avec la mention « hors connexion » ; `test("caisse en ligne : vente bloquée sans réseau")`.
- [ ] **Step 2 :** `npx vitest run tests/unit/pos-queue.test.ts` et `npx playwright test e2e/pos.spec.ts` → FAIL.
- [ ] **Step 3 :** implémenter.
- [ ] **Step 4 :** mêmes commandes → PASS.
- [ ] **Step 5 :** commit `feat(pos): mode hors connexion par caisse (application installable, file locale, envoi)`.

### Task 7 : documentation et vérification complète

**Files :** `docs/conformite/registre-reglementaire.md` (section « Point de vente » : art. 145-III dernier alinéa,
145-IX, 211, 252-I-B, 193 ; choix à valider), `docs/PROGRESS.md`, `README.md`.

- [ ] **Step 1 :** rédiger.
- [ ] **Step 2 :** chaîne complète : `npm run lint`, `npx tsc --noEmit` (après suppression de `.next/types` et
  `.next/dev/types`), `npx vitest run`, écart Prisma vide, `npm run build`, `npx playwright test`. Attendu : 0 erreur,
  tous verts.
- [ ] **Step 3 :** commit `docs(pos): registre, avancement et README du point de vente`.
