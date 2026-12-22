# Phase 3 lot B — Documents de vente : plan d'implémentation

> **Pour les agents :** sous-compétence requise : superpowers:executing-plans (ou subagent-driven-development). Étapes à cocher (`- [ ]`).

**Objectif :** devis → commande → bon de livraison → facture, en totalité ou en partie, et avoirs, avec un numéro sans
trou attribué à la validation, des documents validés immuables et des totaux exacts au centime.

**Architecture :** une table `sales_document` (type, statut, numéro, client figé à la validation, totaux) et une table
`sales_document_line` (produit facultatif, quantités, prix, TVA figée, lien vers la ligne d'origine). Les totaux sont
calculés par une fonction pure partagée par le serveur et l'écran. L'immuabilité et l'unicité des numéros sont garanties
par la base (déclencheur + index), pas seulement par le code. Toutes les écritures passent par `runAction`.

**Pile :** Next.js 16 (App Router), Prisma 7 + adapter-pg, PostgreSQL 18 (RLS), Zod 4, next-intl 4, Vitest, Playwright.

**Spécification :** `docs/superpowers/specs/2026-12-21-erp-saas-maroc-design.md` (§8 ventes, §10 ter) ; plan d'ensemble
validé le 22/12/2026 ; textes officiels lus le 22/12/2026 : `docs/conformite/registre-reglementaire.md`.

## Contraintes globales

- Taux de TVA : uniquement ceux du référentiel (`getApplicableVatRates(date du document)`) — CGI 2026 art. 99 : 20 % et 10 %, plus l'exonération.
- Facture : série continue sans trou (CGI art. 145-III) ; mentions art. 145-III 1° à 7° et 145-VIII présentes dans les données du document.
- Exonération : la facture porte le motif à la place du montant de TVA (art. 145-III-6°).
- Un document validé n'est jamais modifié ni supprimé (conservation 10 ans, art. 145-VI) ; une facture ne s'annule que par un avoir.
- Montants en `Decimal` (jamais de `number` flottant) ; arrondi au centime, demi vers le haut.
- TVA calculée **par taux sur le total HT de ce taux** (décision du registre), pas ligne par ligne.
- RLS forcée sur chaque nouvelle table ; clés étrangères relues via la RLS avant liaison.
- Interface fr / ar (RTL) / en, clair et sombre ; aucun bouton sans effet ; aucune donnée inventée.
- Hors lot : paiements, timbre et caisse (lot C) ; stock et écritures (lot D) ; PDF (lot E) ; factures d'acompte ; listes de prix ; pénalités de retard (loi 69-21 non lue).

## Points de vigilance pour la relecture

1. Deux validations simultanées du même brouillon → un seul numéro consommé, la seconde échoue proprement.
2. Facturer plus que la quantité restante d'une commande, ou créditer plus que la quantité facturée (y compris par deux avoirs successifs) → refusé.
3. Taux de TVA retiré entre la création du brouillon et sa validation → validation refusée avec un message, jamais un ancien taux appliqué en silence.
4. Profil de l'entreprise incomplet (ICE, IF, taxe professionnelle) ou client société sans ICE → validation de la facture refusée.
5. Remise de 100 %, quantités décimales (1,5 kg), ligne à 0 MAD, 200 lignes → totaux exacts et cohérents entre écran et serveur.

---

### Task 1 : Schéma, RLS, immuabilité, droits et module

**Fichiers :** `prisma/schema.prisma` ; `prisma/migrations/20261223100000_sales_documents/migration.sql` ;
`prisma/migrations/20261223100100_sales_permissions/migration.sql` (générée depuis `default-roles.ts`, comme au lot A) ;
`src/platform/permissions/catalog.ts`, `default-roles.ts` ; `src/platform/tenancy/modules.ts` (`sales` → `implemented: true`) ;
tests `tests/integration/rls.test.ts`, `tests/integration/sales-immutability.test.ts`, `tests/unit/permissions.test.ts`, `tests/unit/permission-migrations.test.ts`.

**Interfaces produites :**
- `enum SalesDocType { QUOTE SALES_ORDER DELIVERY INVOICE CREDIT_NOTE }`, `enum SalesDocStatus { DRAFT VALIDATED CANCELLED }`.
- `SalesDocument` : `id, tenantId, type, status, number?, date, validUntil? (devis), dueDate? (facture), customerId,
  customerSnapshot Json? (raison sociale, ICE, IF, RC, adresse — rempli à la validation), sellerSnapshot Json? (profil entreprise à la validation),
  sourceDocumentId?, paymentMode? (texte libre ou code : ESPECES, CHEQUE, EFFET, VIREMENT, CARTE), notes?, totalHt, totalVat, totalTtc (Decimal 14,2),
  createdById, validatedById?, validatedAt?, cancelledAt?`. Unique partiel `(tenant_id, type, number) WHERE number IS NOT NULL`.
- `SalesDocumentLine` : `id, tenantId, documentId, position, productId?, description, unit, quantity Decimal(14,3), unitPriceHt Decimal(14,2),
  discountPercent Decimal(5,2) default 0, vatCode, vatRate Decimal(5,2), vatExemptionReason?, lineHt Decimal(14,2), sourceLineId?`.
- `SalesDocumentVatTotal` : `documentId, vatCode, vatRate, baseHt, vatAmount` (une ligne par taux).
- Droits : `sales.quotes`, `sales.orders`, `sales.deliveries`, `sales.invoices`, `sales.credit_notes`, chacun `[view, create, update, validate, cancel]`
  (pas de `cancel` pour factures et avoirs). Répartition : admin et directeur général tout ; commercial devis et commandes complets, factures `view` et `create` ;
  comptable factures et avoirs complets ; magasinier livraisons ; basic_user aucun.

- [ ] **Étape 1 : tests d'abord.** `rls.test.ts` : le contrôle générique couvre les 3 tables ; isolation de deux entreprises sur `sales_document`.
  `sales-immutability.test.ts` (connexion `erp_app`, entreprise A) : un document `VALIDATED` → `UPDATE ... SET notes='x'` lève
  « document de vente validé : modification interdite » ; `DELETE` lève une erreur ; une ligne d'un document validé ne peut être ni modifiée, ni ajoutée, ni supprimée ;
  la transition `VALIDATED → CANCELLED` est permise pour `QUOTE` et `SALES_ORDER` et refusée pour `INVOICE` et `CREDIT_NOTE` ; deux documents de même type ne peuvent avoir le même numéro.
- [ ] **Étape 2 :** `npx vitest run tests/integration/sales-immutability.test.ts` → échec (tables absentes).
- [ ] **Étape 3 :** schéma + migration SQL : tables, index partiel, boucle RLS du lot A, déclencheurs `sales_document_immutable` (BEFORE UPDATE OR DELETE :
  si `OLD.status <> 'DRAFT'`, seule la transition de statut ci-dessus est permise) et `sales_line_immutable` (BEFORE INSERT/UPDATE/DELETE sur les lignes et totaux par taux :
  refus si le document parent n'est pas `DRAFT`), en `SET search_path FROM CURRENT` (jamais `public`). Droits, rôles, module, migration des droits générée.
- [ ] **Étape 4 :** `npx prisma generate && npm test` → vert ; écart Prisma vide.
- [ ] **Étape 5 :** commit `feat(sales): schéma des documents de vente, RLS, immuabilité garantie par la base, droits`.

### Task 2 : Calcul des totaux

**Fichiers :** `src/modules/sales/totals.ts` ; test `tests/unit/sales-totals.test.ts`.

**Interface produite :** `computeTotals(lines: { quantity: string; unitPriceHt: string; discountPercent: string; vatCode: string; vatRate: string }[])
: { lines: { lineHt: string }[]; vat: { vatCode: string; vatRate: string; baseHt: string; vatAmount: string }[]; totalHt: string; totalVat: string; totalTtc: string }`
(chaînes décimales à 2 chiffres, `Prisma.Decimal` à l'intérieur, arrondi `ROUND_HALF_UP`).

- [ ] **Étape 1 : tests.** `3 × 100,00 à 20 %` → HT 300.00, TVA 60.00, TTC 360.00 ; `1,5 × 33,33 remise 10 %` → ligne 44.99 ;
  deux lignes à 20 % de 0.125 HT chacune → TVA calculée sur 0.26 (somme des lignes arrondies) = 0.05, pas 0.02+0.02 ; mélange 20 %, 10 % et exonéré → trois totaux par taux, exonéré à 0.00 ;
  remise 100 % → ligne 0.00 ; aucune ligne → tout à 0.00 ; propriété (200 jeux aléatoires) : `totalHt = Σ lineHt`, `totalVat = Σ vatAmount`, `totalTtc = totalHt + totalVat`.
- [ ] **Étape 2 :** exécuter → échec (module absent). **Étape 3 :** implémenter. **Étape 4 :** vert.
- [ ] **Étape 5 :** commit `feat(sales): calcul des totaux HT, TVA par taux et TTC au centime`.

### Task 3 : Brouillons (création, modification, suppression)

**Fichiers :** `src/modules/sales/documents/specs.ts`, `actions.ts`, `schemas.ts` ; test `tests/integration/sales-drafts.test.ts`.

**Interfaces produites :** `listSalesDocumentsSpec({ type, q?, status?, customerId?, page })`, `getSalesDocumentSpec({ id })`,
`createSalesDraftSpec({ type, customerId, date, validUntil?, paymentMode?, notes?, lines[] })`, `updateSalesDraftSpec({ id, ...même champs })`,
`deleteSalesDraftSpec({ id })`. Permission `sales.<type>.create|update` selon le type ; les totaux sont **recalculés par le serveur** (ceux du client sont ignorés).

- [ ] **Étape 1 : tests.** Brouillon créé sans numéro, totaux calculés ; client d'une autre entreprise → NOT_FOUND ; client archivé → refusé ;
  produit archivé ou d'une autre entreprise → refusé ; code TVA hors référentiel à la date → VALIDATION ; ligne sans produit (texte libre) acceptée ;
  quantité ≤ 0 refusée ; 201 lignes refusées (limite 200) ; prix d'achat jamais renvoyé ; modification et suppression d'un document validé → refusées (message, pas d'erreur SQL brute) ;
  commercial sans droit sur les factures → FORBIDDEN pour `type: INVOICE` en modification ; recherche par numéro ou client.
- [ ] **Étapes 2-4 :** échec → implémentation → vert.
- [ ] **Étape 5 :** commit `feat(sales): brouillons de documents de vente`.

### Task 4 : Validation, numérotation et annulation

**Fichiers :** `src/modules/sales/documents/validate.ts` (+ specs) ; test `tests/integration/sales-validate.test.ts`.

**Interfaces produites :** `validateSalesDocumentSpec({ id })` → `{ number }` ; `cancelSalesDocumentSpec({ id })` (devis et commandes validés uniquement).

Règles : exercice ouvert contenant la date (sinon erreur `fiscal_year_closed`) ; numéro via `nextNumber(tx, { docType, fiscalYearId, branchId: null, date })` dans la même transaction ;
taux recontrôlés à la date (sinon `vat_rate_not_applicable`) ; pour une facture ou un avoir : profil entreprise avec raison sociale, ICE, IF et taxe professionnelle
(sinon `seller_profile_incomplete`), client société avec ICE (sinon `customer_ice_required`), au moins une ligne (`empty_document`) ;
échéance de facture = date + délai de paiement du client ; instantanés client et vendeur figés ; audit `sales.document.validated`.

- [ ] **Étape 1 : tests.** Validation → numéro `FA-2026-00001`, puis `00002` ; deux validations concurrentes du même brouillon → une réussit, l'autre `already_validated`, compteur avancé d'une seule unité ;
  20 validations concurrentes de brouillons distincts → numéros 1 à 20 sans trou ; échec de validation (profil incomplet) → aucun numéro consommé ;
  taux retiré entre-temps → refus ; instantané client inchangé après modification ultérieure de la fiche client ; annulation d'une commande validée → `CANCELLED`, d'une facture → refusée ;
  exercice clos → refus.
- [ ] **Étapes 2-4 :** échec → implémentation → vert.
- [ ] **Étape 5 :** commit `feat(sales): validation avec numéro sans trou, contrôles légaux et annulation`.

### Task 5 : Transformations partielles et avoirs

**Fichiers :** `src/modules/sales/documents/transform.ts` (+ specs) ; test `tests/integration/sales-transform.test.ts`.

**Interfaces produites :** `remainingQuantities(tx, sourceDocumentId, targetType)` → `Map<lineId, Decimal>` ;
`transformSalesDocumentSpec({ sourceId, targetType, lines?: { sourceLineId, quantity }[] })` → brouillon cible.
Chaînes permises : devis → commande ; commande → livraison ; commande ou livraison → facture ; facture → avoir. Source validée et non annulée exigée.
Reste = quantité source − somme des quantités des documents cibles **validés** du même type liés à cette ligne ; contrôle refait à la validation de la cible (verrou sur la source).
Avoir : quantités ≤ facturé − déjà crédité ; mêmes prix, remises et taux que la facture ; total négatif interdit en saisie, l'avoir porte des montants positifs et son type indique le sens.

- [ ] **Étape 1 : tests.** Commande de 10 → livraison de 4 → reste 6 → facture de 6 depuis la commande refusée au-delà du reste ; deux brouillons de 6 chacun : le premier validé, le second refusé à la validation ;
  devis annulé → transformation refusée ; avoir de 3 puis avoir de 8 sur une facture de 10 → le second refusé ; l'avoir reprend prix et TVA de la facture même si le produit a changé de prix ;
  transformation vers un type non permis (devis → avoir) → VALIDATION.
- [ ] **Étapes 2-4 :** échec → implémentation → vert.
- [ ] **Étape 5 :** commit `feat(sales): transformations partielles et avoirs bornés`.

### Task 6 : Écrans

**Fichiers :** `src/app/(app)/sales/[type]/page.tsx` (liste), `new/page.tsx`, `[id]/page.tsx` (fiche : lecture seule si validé, mentions légales visibles,
bouton Valider, Annuler, Transformer selon droits), `document-editor.tsx` (client : lignes, produit ou texte libre, totaux en direct via `computeTotals`),
`transform-dialog.tsx` (quantités restantes) ; `nav-config.ts` (section Ventes : devis, commandes, livraisons, factures, avoirs, avec module `sales`) ; `messages/{fr,ar,en}.json` ;
test `tests/unit/nav-config.test.ts`.

- [ ] **Étape 1 :** test de navigation (entrées visibles selon droits et module) → échec → implémentation → vert.
- [ ] **Étape 2 :** écrans ; les codes d'erreur des tâches 3 à 5 ont chacun un message traduit ; l'avertissement « Taux non validés par un expert » s'affiche si un taux utilisé est `UNVERIFIED`.
- [ ] **Étape 3 :** `npm run lint && npm run typecheck && npm run build` → vert ; captures fr, ar (RTL) et sombre vérifiées à l'œil.
- [ ] **Étape 4 :** commit `feat(sales): écrans des documents de vente`.

### Task 7 : Bout en bout, documentation

**Fichiers :** `e2e/sales.spec.ts` ; `docs/PROGRESS.md` ; `README.md`.

- [ ] **Étape 1 :** e2e : devis de 2 lignes (20 % et 10 %) → validé → commande → livraison partielle → facture du livré → totaux affichés égaux au calcul ; avoir partiel ;
  numéro absent sur un brouillon ; bouton Modifier absent sur un document validé.
- [ ] **Étape 2 :** chaîne complète `lint && typecheck && test && build && test:e2e` → code 0 ; écart Prisma vide.
- [ ] **Étape 3 :** PROGRESS.md (lot B, chiffres réels), README (routes) ; commit `docs: phase 3 lot B — avancement`.
