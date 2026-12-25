# État d'avancement

## Loi 69-21 complète (PR #19, en ligne le 24/12/2026)

Texte lu : BO n° 7204 du 15/06/2023 (version arabe). Règles, choix et sources : `docs/conformite/registre-reglementaire.md`,
section « Délais de paiement ».

### Fait

- Champ d'application (art. 78-1) : chiffre d'affaires HT du dernier exercice dans *Paramètres › Entreprise* ; à
  2 000 000 DH ou moins, entreprise non soumise et aucune amende. Plafond 60/120 jours maintenu pour tous (choix du
  propriétaire).
- Départ du délai (art. 78-2) : date de livraison sur la facture (par défaut celle du BL ou de la réception) ; facture
  émise après la fin du mois de livraison : départ à la fin de ce mois ; facturation périodique (case sur les fiches
  client et fournisseur) : départ le 1er du mois suivant ; établissement public : départ au constat du service fait,
  saisi sur la facture validée.
- Décret sectoriel : délai jusqu'à 180 jours, déclaré sous la responsabilité de l'utilisateur ; contrôle en base aligné.
- Facture en litige devant le tribunal (vente et achat) : marquage journalisé, seule modification permise sur une
  facture validée avec le constat du service fait.
- Amende (art. 78-3) sur les factures fournisseurs : taux directeur de Bank Al-Maghrib + 0,85 % par mois commencé,
  dispositions transitoires appliquées ; taux 2023 à 2026 ajoutés au référentiel fiscal, « non vérifiés ».
- Déclaration trimestrielle (art. 78-4) : *Rapports › Délais de paiement*, écran, Excel et CSV, date limite, visa
  requis et sanction encourue.

### Vérification — sortie réelle du 24/12/2026

tsc et eslint sans erreur ; Vitest 560/560 ; build OK ; Playwright 40/40 sur GitHub. Migration
`20270102100000_loi_69_21_complete` appliquée en production : 0 changement hors du schéma erp_gestion.

### Reste à faire

- Super Admin : valider les taux de Bank Al-Maghrib sur bkam.ma (*Référentiel fiscal*).
- Chaque entreprise : saisir son chiffre d'affaires.
- Expert-comptable : confirmer les choix d'interprétation listés dans le registre.
- Paiement CMI : après signature d'un contrat.

## Bons de livraison et réceptions sans stock (PR #18, en ligne le 24/12/2026)

Les menus Livraisons et Réceptions restent visibles quand le stock est désactivé (sociétés de services) ; seul le menu
Stock est masqué.

## Vague D — Rapports et confort (branche `feat/vague-d-rapports-confort`, 24/12/2026)

Règles et choix : `docs/conformite/registre-reglementaire.md`, section « Rapports, délais de paiement et confort ».

### Fait

- Délais de paiement (loi 69-21, décision du propriétaire du 24/12/2026) : 60 jours au plus sans convention ; de 61 à
  120 jours, convention scannée et jointe (60 jours appliqués jusqu'à sa validation par un membre habilité) ou
  déclarée par l'utilisateur sous sa responsabilité ; jamais plus de 120 jours. Contrôlé par l'application et par un
  déclencheur en base limité à la saisie du délai (une fiche ancienne reste archivable).
- Pièces jointes (PDF, PNG, JPEG, 5 Mo) sur les clients, fournisseurs, produits, documents de vente et d'achat,
  encaissements, paiements, dépenses et transferts ; conservées en base ; ouverture protégée.
- Rapports : chiffre d'affaires et marge par client, produit, famille, commercial ou mois (marge visible avec le
  droit sur les coûts), ancienneté des créances clients et des dettes fournisseurs ; export Excel et CSV.
- Export comptable des écritures en CSV ou Excel (tiers et lettrage inclus).
- Import de clients, fournisseurs et produits depuis Excel ou CSV : modèle téléchargeable, aperçu ligne par ligne,
  rien n'est enregistré s'il reste une erreur, 2 000 lignes au plus.
- Tarifs : catégories de clients, prix fixe ou remise par client ou par catégorie, appliqués à la saisie des
  documents de vente.
- Relances : impayés échus par client, lettres de niveau 1 à 3 en français, arabe ou anglais, imprimables,
  historique non modifiable.
- API publique en lecture : clés par entreprise (affichées une fois, empreinte seule conservée, données lisibles
  choisies, révocables), `/api/v1/{customers,products,stock,invoices}`, 120 appels par minute, appels journalisés.
- Modes de paiement (décision du propriétaire du 24/12/2026) : virement, chèque, effet et espèces seulement ; la
  carte n'est plus proposée (ni en caisse) tant qu'aucun contrat CMI n'est signé. Anciens enregistrements lisibles.
- Paramètres de l'entreprise, carte « Activité » : type d'activité (services, commerce, industrie, BTP, autre) et
  gestion avec ou sans stock. Sans stock : menu Stock masqué (Livraisons et Réceptions restent visibles depuis
  la PR #18), pas de marge dans les rapports. Société de services : nouveaux produits proposés en « Service ».
- Migrations additives : `20270101100500_activite_entreprise`, `20270101100000_pieces_jointes_delais`, `20270101100100_payment_term_permissions`,
  `20270101100200_rapports_tarifs_relances_api`, `20270101100300_api_key_lookup`,
  `20270101100400_payment_term_trigger`. Aucune donnée existante modifiée ni supprimée.

### Reste

- Paiement en ligne CMI : non développé tant qu'aucun contrat n'est signé.
- Loi 69-21 : confirmer sur le texte du Bulletin officiel (sources secondaires seulement à ce jour).
- Mise en ligne : sur autorisation explicite uniquement.

## Vague C — Stock avancé et commerciaux (branche `feat/vague-c-stock-commerciaux`, 24/12/2026)

Conception : `docs/superpowers/specs/2026-12-24-vague-c-stock-commerciaux-design.md`. Règles et choix :
`docs/conformite/registre-reglementaire.md`, section « Stock avancé et commerciaux ».

### Fait

- Plusieurs entrepôts : entrepôt choisi à chaque entrée, inventaire, BL (sortie) et BR (réception) ; l'entrepôt suivi
  reste le choix par défaut. État du stock filtrable par entrepôt ou tous entrepôts, valorisation par entrepôt (coût
  moyen pondéré de chacun), mouvements avec entrepôt et lot.
- Transferts TR- : brouillon → expédié (sortie au coût du départ) → reçu (entrée au même coût), ou expédié → annulé
  (retour au départ). Sans écriture comptable.
- Stock minimum sur la fiche produit : bandeau d'alerte et filtre « Sous le minimum » (total de tous les entrepôts).
- Lots et numéros de série (suivi modifiable seulement à stock nul) avec date d'expiration : saisie aux entrées et
  inventaires, aux réceptions fournisseurs, sortie en FEFO proposée et modifiable aux BL, transferts et point de vente
  (FEFO automatique en caisse), page « Lots et séries » (statut d'expiration à 30 jours, quantités par entrepôt,
  traçabilité par lot).
- Commerciaux : commercial du client figé sur la facture à sa validation ; taux par commercial, par famille ou les
  deux (le plus précis s'applique) ; objectif mensuel sur le CA HT facturé (avoirs déduits) avec taux de réalisation ;
  commission sur le HT encaissé ; relevé mensuel imprimable ; « Marquer payée » (mois terminé, montant figé, une
  seule fois). Un commercial sans droit de gestion ne voit que ses propres chiffres.
- Droits `inventory.transfers.*` et `sales.commissions.*` par rôle ; sous-menu du stock ; entrée « Commissions » ;
  libellés en français, arabe et anglais.
- Migrations : `20261231100000_stock_avance_commerciaux` (7 tables avec isolation par entreprise, colonnes nullables
  ou avec valeur par défaut, 3 valeurs d'enum, séquence TR- pour les exercices existants ; aucune donnée modifiée ni
  supprimée) et `20261231100100_stock_sales_reps_permissions`.

### Vérification complète — sortie réelle du 2026-12-24

- `npx eslint .` : propre ; `npx tsc --noEmit` : propre.
- `npx vitest run` : 65 fichiers, 493 tests sur 493 réussis (dont 11 tests du stock avancé et 7 des commissions).
- `npx next build` : réussi.
- `npx playwright test` : 36 tests sur 36 réussis (dont le parcours lots → minimum → transfert → BL en FEFO →
  commissions, et les écrans en arabe).
- Limite : les tests du stock avancé et des commissions ont été écrits après le code, pas avant.

## Vague B — Comptabilité complète et TVA (branche `feat/vague-b-comptabilite-tva`, 23/12/2026)

Plan validé : vagues A à D. Textes et choix : `docs/conformite/registre-reglementaire.md`, section « Comptabilité
complète et TVA ». Tous les états portent la mention « à valider par votre expert-comptable ».

### Fait

- Plan comptable CGNC : 830 comptes des classes 1 à 7, consultation avec recherche par numéro ou libellé et par classe.
- Saisie manuelle d'écritures (journaux OD, BQ, CA, VT, HA) : équilibre contrôlé, comptes de quatre chiffres ou plus,
  client ou fournisseur sur les comptes de tiers, numérotation sans trou ; contre-passation (une seule) depuis le
  journal ; nouveau journal AN des à-nouveaux.
- Grand livre : par compte ou par rubrique, solde au début de la période, solde progressif, filtre par tiers, lettre
  affichée.
- Lettrage des comptes 3421 et 4411 par tiers : manuel (débits = crédits) et automatique (tiers soldés), délettrage.
- Rapprochement bancaire du compte 5141 : import d'un relevé CSV (colonnes reconnues par leur titre, séparateurs,
  dates et montants marocains, UTF-8 ou Windows-1252), pointage automatique (même montant à 7 jours près) et manuel,
  état de rapprochement à la date du relevé comparé au solde saisi.
- Bilan (actif brut / amortissements / net, passif avant répartition) et CPC en cascade (I à XIII), avec l'exercice
  précédent, imprimables.
- Clôture d'exercice : à-nouveaux (journal AN) au premier jour de l'exercice suivant, créé s'il n'existe pas ;
  résultat en 1191 ou 1199 ; exercice verrouillé. Réouverture réservée à l'administrateur ; nouvelle clôture : seuls
  les écarts sont repris.
- TVA : réglages (mensuel ou trimestriel, encaissement ou débits, prorata), calcul de la période (collectée par taux,
  déductible services / achats / immobilisations, exclusions art. 106, prorata, crédit reporté), relevé des
  déductions au format XML SIMPL de la DGI (zippé), enregistrement de la déclaration déposée avec son écriture OD.
- Sous-menu de la comptabilité, entrée « TVA » dans le menu, droits par rôle (`accounting.entries.create`,
  `accounting.lettering.*`, `accounting.bank.*`, `accounting.vat.*`, `settings.fiscal_years.cancel`), libellés en
  français, arabe et anglais.
- Migrations : `20261230100000_comptabilite_tva` (5 tables avec isolation par entreprise, colonnes avec valeur par
  défaut, valeur d'enum AN, 830 comptes ajoutés sans toucher aux existants ; aucune donnée modifiée ni supprimée) et
  `20261230100100_accounting_vat_permissions`.

### Vérification complète — sortie réelle du 2026-12-23

- `npm run lint` : propre ; `npx tsc --noEmit` : propre.
- `npx vitest run` : 63 fichiers, 474 tests sur 474 réussis (dont 20 tests d'intégration de la comptabilité et de la TVA).
- `npm run build` : réussi.
- `E2E=1 npx playwright test` : 34 tests sur 34 réussis (dont le parcours comptable : saisie, contre-passation, grand
  livre, plan comptable, relevé bancaire, états, TVA en français et en arabe).

### Points ouverts

- Comptes propres à une entreprise (sous-comptes) : non faits, le plan comptable reste commun.
- Pas de déclaration rectificative ; pas de module d'immobilisations (ligne « immobilisations » toujours à zéro) ;
  plafond mensuel de 50 000 DH en espèces non contrôlé.
- États de synthèse : colonnes « exercice » et « exercice précédent » seulement ; ESG, tableau de financement et ETIC
  non produits ; variation de stock par écriture d'inventaire manuelle.
- Libellés arabes et anglais des comptes : repris du français.

## Vague A — Achats et dépenses (23/12/2026, en ligne : PR #13 fusionnée et migrations appliquées en production le 23/12/2026)

Plan validé : vagues A à D (`plan-for-review.md` de la session). Comptes et règles : voir
`docs/conformite/registre-reglementaire.md`, section « Achats et dépenses ».

### Fait

- Fournisseurs : fiche (code FRS-000001 automatique, ICE unique, IF, RC, contact, banque et RIB de 24 chiffres, délai de
  paiement), archivage, factures restant à payer sur la fiche.
- Chaîne d'achat : demande de prix (DP-) → bon de commande fournisseur (CF-) → bon de réception (BR-) → facture
  fournisseur (FF-) → avoir fournisseur (AF-), avec transformations partielles (quantités restantes, facture plafonnée
  sur la commande, directement ou par ses réceptions).
- Réception validée : entrée en stock au coût d'achat (coût moyen pondéré recalculé) ; annulation : sortie du stock,
  refusée si la réception est facturée.
- Facture fournisseur : numéro du fournisseur obligatoire et contrôlé contre les doublons, échéance calculée, écriture au
  nouveau journal des achats (HA) ; avoir : écriture inverse.
- Paiements fournisseurs (RF-) : virement, chèque, effet, carte ou espèces, répartis sur les factures ; espèces sorties
  d'une caisse ouverte ; confirmation au-delà de 5 000 DH par jour et par fournisseur ; annulation avec motif.
- Dépenses (DE-) : 14 catégories reliées aux comptes du CGNC, TVA récupérable ou non, paiement immédiat, mêmes règles
  d'espèces ; annulation avec motif.
- Impression de la demande de prix et du bon de commande fournisseur (fr, ar, en).
- Menu, droits par rôle, libellés en français, arabe et anglais.
- Corrigé au passage : libellés manquants des mouvements de caisse et de stock du point de vente, sens des
  remboursements au comptoir sur l'écran de session de caisse.
- Migrations : `20261229100000_achats_depenses` (7 tables, colonnes ajoutées, comptes et séquences pour les exercices
  existants, aucune donnée modifiée ni supprimée) et `20261229100100_purchases_permissions`. Appliquées en
  production le 23/12/2026 (PR #13 ; aucun changement hors du schéma de l'ERP).

### Vérification complète — sortie réelle du 2026-12-23

- `npm run lint` : propre ; `npx tsc --noEmit` : propre.
- `npx vitest run` : 62 fichiers, 452 tests sur 452 réussis (dont 19 tests d'intégration des achats).
- `npm run build` : réussi.
- `E2E=1 npx playwright test` : 33 tests sur 33 réussis (dont le parcours complet des achats et les écrans arabes).
- Planche de validation : photos des vrais écrans sur données fictives « spécimen ».

### Points ouverts

- Pièces jointes (justificatifs de dépense, facture fournisseur scannée) : prévues à la vague D ; les colonnes existent
  mais aucun envoi n'est proposé à l'écran.
- Plafond mensuel de 50 000 DH en espèces et délais de paiement de la loi 69-21 : non contrôlés.

## Mode de paiement : espèces limitées à 5 000 DH TTC (23/12/2026)

- Devis, commande, facture : virement, chèque, effet, carte au choix ; « Espèces » et « Espèces et carte » grisés au-delà
  de 5 000 DH TTC et refusés à la validation (CGI art. 11-II et 106-II, choix du propriétaire : tous clients). Les
  encaissements réels restent régis par l'art. 193 (confirmation au-delà de 20 000 DH entre professionnels).

## Documents : RIB, signatures, message du ticket (23/12/2026)

- Paramètres → Entreprise : banque et RIB (24 chiffres : banque, localité, compte, clé ; espaces retirés), message de
  fin du ticket de caisse (120 caractères ; vide → « Merci de votre visite » traduit). Figés dans l'instantané vendeur à
  la validation, comme les identifiants fiscaux.
- RIB imprimé sur le devis, le bon de commande et la facture ; zone « Bon pour accord » du client sur le devis, zone
  « Signature et cachet du vendeur » sur tous les documents A4.
- Migration `20261228100000_rib_message_ticket` (3 colonnes facultatives sur `company_profile`, aucune donnée modifiée) :
  appliquée en production le 23/12/2026 (PR #11).

## Documents imprimés : montant en lettres et impression (23/12/2026)

- Montant TTC en toutes lettres sur le devis, le bon de commande, la facture et l'avoir, et montant reçu sur le reçu,
  dans la langue du document : français (orthographe traditionnelle : vingt et un, quatre-vingts, deux cents, un
  million de dirhams), arabe (accord du nom compté : درهمان، ثلاثة دراهم، عشرون درهمًا، مائتا درهم) et anglais.
  Non exigé par l'art. 145 du CGI ; ajouté à la demande du propriétaire (usage courant au Maroc).
- Pages imprimables adaptées au téléphone (blocs empilés, tableau défilant dans son cadre) ; impression A4 (ISO 216)
  avec marges de 12 à 16 mm, numéro de page « n / total », en-têtes de tableau répétés, totaux et montant en lettres
  jamais séparés par un saut de page, couleurs de fond imprimées.
- Planche de validation des documents (photos des vraies pages, données fictives) remise au propriétaire.

## Phase 4 — Point de vente (branche `feat/phase-4-point-de-vente`, 23/12/2026, locale, non poussée)

Plan : `docs/superpowers/plans/2026-12-23-phase-4-point-de-vente.md` ; conception :
`docs/superpowers/specs/2026-12-23-point-de-vente-design.md`. Textes relus (CGI 2026 art. 145-III et IX, 211, 252-I-B,
193) : voir `docs/conformite/registre-reglementaire.md`.

### Fait

- Écran de vente plein écran `/pos`, tactile : scan du code-barres (douchette = clavier) ou recherche, panier avec
  quantités et remises, espèces (montant reçu, rendu, timbre 0,25 %), carte ou paiement mixte.
- Ticket 80 mm en français, arabe (RTL) ou anglais, avec les mentions de l'art. 145-III ; réimpression
  `/print/pos/{id}?lang=` ; numéro `TK-{caisse}-{exercice}-{6 chiffres}` sans trou.
- Ticket enregistré en une transaction : stock (sortie au coût moyen, vente au-delà du stock signalée), caisse,
  écriture CA ; jamais modifié ni supprimé (déclencheurs en base).
- `/pos/tickets` : liste filtrée (caisse, dates), détail, annulation motivée (espèces rendues, stock remis,
  contre-passation), facture sur demande pour un client nommé (numéro de facture, réglée par le ticket).
- Tableau de bord : le CA inclut les tickets (sans compter deux fois une facture tirée d'un ticket).
- Choix **par caisse** (« Autoriser la vente hors connexion » dans `/cash`) :
  - caisse en ligne : sans réseau, la vente est bloquée avec un message ;
  - caisse hors connexion : le poste garde le catalogue (IndexedDB) et la page (service worker, application
    installable), numérote ses tickets, les envoie dans l'ordre au retour du réseau ; la session se lie au premier poste,
    se clôture depuis ce poste (tickets envoyés d'abord) ; un responsable peut « Libérer le poste » perdu ou en panne.
- Droits : `pos.tickets` (voir, créer, annuler, facturer) ajoutés aux rôles par défaut (caissier : voir et créer).

### Points ouverts

- **Art. 145-IX** (système informatique de facturation, critères techniques de l'administration) : texte d'application
  non trouvé ; à vérifier avant d'annoncer une conformité.
- Choix comptables du point de vente à valider par un expert-comptable (voir le registre).
- Mis en ligne le 23/12/2026 (PR #9, 2 migrations appliquées au schéma `erp_gestion`, aucun changement ailleurs).
- La page de vente mise en cache sur un poste hors connexion y reste après déconnexion (servie seulement sans réseau) :
  un poste de caisse ne doit pas être partagé entre entreprises.

## Phase 3 — Lots C, D et E (branche `feat/phase-3c-encaissements`, 22/12/2026)

Plan : `docs/superpowers/plans/2026-12-23-phase-3cde-encaissements-stock-pdf.md`.

- **Lot C** : page « Mon compte » ; encaissements multi-modes et partiels affectés aux factures, reçus numérotés,
  annulation motivée ; timbre sur les paiements en espèces (0,25 %, exonérations du référentiel) ; plafond de 20 000 DH
  en espèces (art. 193) ; caisses et sessions avec solde attendu et écart à la clôture.
- **Lot D** : stock au coût moyen pondéré après chaque entrée (CGNC), sortie automatique au BL validé, retour à
  l'annulation, ajustements d'inventaire ; écritures comptables toujours générées (factures, avoirs, encaissements,
  annulations, caisse) aux journaux VT, CA, BQ, équilibrées et immuables en base ; journal, balance, export CSV.
- **Lot E** : feuilles A4 imprimables / PDF des devis, commandes, BL, factures, avoirs et reçus en français, arabe (RTL)
  et anglais, avec les mentions de l'art. 145-III ; tableau de bord calculé sur les données réelles (CA du mois et de
  l'exercice, encaissé, reste dû, factures échues, stock valorisé, CA des 12 derniers mois).

Choix technique des PDF : le navigateur de l'utilisateur produit le PDF (« Enregistrer au format PDF ») à partir d'une
page A4 rendue par le serveur. La spécification prévoyait Chromium côté serveur ; cela demande d'ajouter Chromium à
l'image Railway (environ 300 Mo et beaucoup de mémoire par PDF). À décider plus tard si l'envoi de PDF par email ou en
pièce jointe devient nécessaire.

## Phase 3 — Lot B : documents de vente (branche `feat/phase-3b-documents-vente`, locale, non poussée)

Plan : `docs/superpowers/plans/2026-12-22-phase-3b-documents-vente.md`. Textes officiels lus le 22/12/2026 (CGI 2026,
art. 99, 145, 193, 252) : voir `docs/conformite/registre-reglementaire.md`.

### Fait

- Devis, commandes, bons de livraison, factures et avoirs : brouillon sans numéro, validation qui attribue le numéro de
  la série (exercice ouvert obligatoire), annulation des devis, commandes et livraisons validés uniquement.
- Totaux en décimal exact : HT par ligne arrondi au centime, TVA par taux sur la somme des lignes (20 % et 10 % ;
  exonéré avec motif obligatoire sur facture).
- Une facture ou un avoir validé ne peut plus être modifié ni supprimé, y compris en SQL direct (déclencheurs).
- Mentions de l'art. 145-III figées à la validation : identité du vendeur (raison sociale, ICE, IF, TP, RC), client
  (ICE obligatoire pour une société), mode de paiement, échéance = date + délai de paiement du client.
- Transformations devis → commande → livraison(s) / facture(s) → avoir(s), totales ou partielles ; les quantités restantes
  sont recontrôlées à la validation (une facture est plafonnée par la ligne de commande d'origine).
- Droits : action « annuler » ajoutée ; 5 ressources réparties sur les 12 rôles ; module « Ventes » activé.
- Relecture finale indépendante : un document déjà suivi d'un document validé ne s'annule plus ; facture depuis une
  livraison verrouille aussi la commande ; client et liens de lignes d'un document dérivé non modifiables ; facture
  refusée sans mode de paiement ni adresse du client (art. 145-III-4° et 7°).
- Écrans fr / ar / en, clair et sombre : listes filtrables, éditeur de lignes avec totaux en direct, fiche avec
  avertissement « taux non validés », fenêtres de transformation.

### Vérification complète — sortie réelle du 2026-12-22

```
> erp-saas-maroc@0.1.0 lint          (aucune erreur)
> erp-saas-maroc@0.1.0 typecheck     (aucune erreur)
> erp-saas-maroc@0.1.0 test
 Test Files  48 passed (48)
      Tests  312 passed (312)
> erp-saas-maroc@0.1.0 build
✓ Compiled successfully in 5.7s
> erp-saas-maroc@0.1.0 test:e2e
  26 passed (3.4m)
```

Contrôle d'écart Prisma (schéma ↔ migrations, sur erp_test) : « This is an empty migration ».

### Points ouverts

- **Paiements, timbre sur espèces (art. 252), caisse, stock, écritures comptables et PDF** : lots suivants de la phase 3.
- **Délai de paiement** : le client accepte 0 à 365 jours ; la loi 69-21 plafonne à 120 jours (texte non encore lu).
- **Taux de TVA** : référentiel toujours « à valider » par un expert-comptable ; la fiche l'affiche en avertissement.

## Phase 3 — Lot A : clients et produits (fusionné dans `main`, PR #3, le 2026-12-22)

Plan : `docs/superpowers/plans/2026-12-22-phase-3a-clients-produits.md`. Rien n'est déployé ; la base Railway n'est pas touchée.

### Fait

- **Clients** (`/customers`, module `crm`) : société ou particulier, ICE obligatoire pour une société et unique dans
  l'entreprise (clients archivés compris), IF, RC + ville, téléphone et email, adresses de facturation et de livraison,
  délai de paiement (0 à 365 jours), plafond de crédit, commercial affecté, notes, contacts. Code automatique
  `CLI-000001` (ou code saisi), recherche (nom, code, ICE, téléphone ; `%` et `_` cherchés tels quels), filtre et
  pagination par 30, archivage et restauration, audit avant/après.
- **Catalogue** (`/products`, module `catalog`) : produits stockés et services, référence et code-barres uniques,
  catégorie, marque, unité (liste traduite), TVA choisie dans le référentiel fiscal (le produit garde le **code**, le
  taux sera lu à la date du document), prix de vente HT. Le **prix d'achat** n'est visible et modifiable qu'avec le droit
  `catalog.costs.view`. Catégories (`/products/categories`). Montants saisis avec virgule ou chiffres arabes acceptés.
- **Droits** : `crm.customers.*`, `catalog.products.*`, `catalog.categories.*`, `catalog.costs.view`, répartis entre
  les 12 rôles par défaut et accordés aux rôles système des entreprises existantes par migration.
- **Cloisonnement** : RLS forcée sur les 4 nouvelles tables ; un test vérifie désormais que **toute** table ayant une
  colonne `tenant_id` a la RLS activée et forcée.
- Fiche introuvable (404) pour un identifiant mal formé ou un module désactivé, au lieu d'une erreur.

### Vérification complète — sortie réelle du 2026-12-22

```
npm run lint && npm run typecheck && npm test && npm run build && npm run test:e2e   → code 0
 Test Files  39 passed (39)
      Tests  250 passed (250)
✓ Compiled successfully
  23 passed (e2e, dont crm-catalog.spec : clients, produits, catégories, pages en arabe)
```

Contrôle d'écart Prisma (schéma ↔ migrations, sur erp_test) : « This is an empty migration ».

### Points ouverts

- **Rôles personnalisés existants** : le rôle « Utilisateur simple » reçoit `catalog.products.view`. Un rôle
  personnalisé qui n'a pas ce droit ne peut plus inviter d'« Utilisateur simple » (règle : on n'accorde que ce qu'on
  possède) ; il suffit d'ajouter le droit à ce rôle.
- Relecture indépendante : migration des droits corrigée (le directeur général était oublié ; un test compare
  désormais la migration aux rôles par défaut) ; un commercial désactivé reste affecté au client. Points mineurs
  reportés : nom de contrainte lu dans le message d'erreur en cas de course ; code saisi « CLI-999999999 » qui bloque
  la numérotation automatique ; liste des commerciaux lisible avec le seul droit de consultation des clients ; page
  au-delà de la dernière sans lien de retour ; catégorie effacée par un rôle personnalisé sans droit sur les
  catégories ; filtre de catégorie mal formé → 404 ; modification d'un client archivé acceptée côté serveur.
- **À trancher avec l'expert-comptable** : le délai de paiement accepte 0 à 365 jours, alors que la loi 69-21 encadre
  les délais conventionnels (120 jours au plus).
- Reportés : listes de prix et catégorie tarifaire du client, produits composés, variantes, suivi par lot et série,
  fournisseurs (phase Achats), import Excel/CSV, contrôle de clé des codes-barres EAN (avec le point de vente).

## Phase 2 — Espace Super Admin (fusionnée dans `main`, PR #2, le 2026-12-22)

Plan : `docs/superpowers/plans/2026-12-21-phase-2-super-admin.md`. Rien n'est déployé ; la base Railway n'est pas touchée.

### Fait

- **PostgreSQL 18.7** en local (embedded-postgres, UTF-8, locale C) et en CI (`postgres:18.7`), même version que Railway.
- **Profil de la plateforme** (`/admin/settings`) : raison sociale, ICE, IF, RC, adresse, banque et RIB (24 chiffres),
  échéance des factures (15 jours) et délai de grâce (7 jours). Chaque modification est auditée.
- **Abonnements** (`/admin/plans`) : prix HT mensuel, limites (utilisateurs, agences, entrepôts), modules ; un module
  retiré d'une offre est désactivé chez les entreprises concernées, avec une ligne d'audit par entreprise.
- **Entreprises** (`/admin/tenants`) : recherche, filtre par statut, fiche avec utilisation réelle, changement
  d'abonnement (refusé avec la liste des dépassements si l'entreprise dépasse les nouvelles limites), prolongation de
  l'essai (1 à 90 jours), suspension et réactivation avec motif obligatoire.
- **Statut effectif** calculé à chaque requête : essai expiré ou facture échue depuis plus du délai de grâce → lecture
  seule (consultation et export, jamais de suppression) ; bandeau explicatif avec lien vers la page Abonnement.
- **Factures d'abonnement en MAD** : émission mensuelle (bouton « Émettre les factures dues » ou `npm run billing:run`),
  numérotation sans trou `ABO-AAAA-00001`, TVA lue dans le référentiel fiscal (statut de validation recopié sur la
  facture), copie figée de l'émetteur et du client, facture immuable en base (trigger), avoirs `AV-ABO-AAAA-00001`,
  abonnement à 0 MAD sans facture, aucune facture en double (index unique par période).
- **Paiements** par virement ou chèque : déclaration par le client (possible en lecture seule), validation ou refus
  motivé par la plateforme, saisie directe d'un paiement reçu, paiements partiels ; la facture passe réglée quand les
  paiements validés atteignent le TTC, la période payée est prolongée et l'entreprise redevient active. Emails au client.
- **Page Abonnement** du client (`/settings/subscription`) : offre, utilisation, factures, paiements, coordonnées
  bancaires ; facture imprimable (fr/ar/en, RTL). Permissions `settings.subscription.view/update` (administrateur,
  directeur général, responsable financier ; consultation pour comptable et expert-comptable externe).
- **Tableau de bord Super Admin** : revenu mensuel récurrent HT, facturé, encaissé, impayés échus, entreprises par
  statut, utilisateurs actifs sur 30 jours, inscriptions des 12 derniers mois (barres + tableau des valeurs).

### Vérification complète — sortie réelle du 2026-12-21

```
npm run lint && npm run typecheck && npm test && npm run build && npm run test:e2e   → code 0
 Test Files  36 passed (36)
      Tests  217 passed (217)
✓ Compiled successfully
  18 passed (e2e, dont billing.spec : essai expiré → facture → paiement déclaré → validé)
```

Contrôle d'écart Prisma (schéma ↔ migrations, sur erp_test) : « This is an empty migration ».
(Sortie après la passe de corrections de la relecture indépendante : garde Super Admin sur chaque page, dépassements
affichés lors d'un changement d'offre refusé, prolongation d'essai bloquée par une facture ouverte, validation refusée
sur une facture déjà réglée, RLS liant la facture déclarée à l'entreprise, ordre des verrous.)

### Points ouverts

- **Taux de TVA** des factures d'abonnement : lu dans le référentiel fiscal, encore « non validé » ; la facture
  l'indique tant qu'un expert-comptable ne l'a pas validé.
- **PDF** des factures : page imprimable en phase 2, génération PDF en phase 3 (avec les documents commerciaux).
- **Paiement en ligne (CMI)** : après signature d'un contrat marchand.
- **Remboursement** d'une facture déjà payée : hors application en phase 2 (l'avoir n'est possible que sans paiement
  validé).
- **Limite « documents par mois »** : en phase 3, quand les documents existeront.
- **Émission automatique** : `npm run billing:run` est prêt ; sa planification sur Railway (cron) se fera avec votre accord.

## Phase 1 — Socle (fusionnée dans `main`, PR #1)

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

- ~~Adresse IP du client~~ : vérifiée en production le 25/12/2026. Une connexion envoyant de faux `X-Real-IP` et
  `X-Forwarded-For` a enregistré la vraie adresse du visiteur : le proxy Railway remplace `X-Real-IP`.
- ~~Sauvegardes~~ : rôle `erp_backup` créé, sauvegarde quotidienne programmée et restauration testée le 25/12/2026
  (voir `docs/deploiement.md` §5).
- **Avertissement `pg`** : le moteur de Prisma 7.10.1 lance en parallèle les requêtes de relations (`include`) d'une même
  transaction ; `pg` 8.23.1 les met en file et affiche une dépréciation. Sans effet aujourd'hui ; à vérifier avant tout
  passage à `pg` 9.
- **Base erp_dev locale** désynchronisée (une migration vide y a été appliquée avant d'être remplie) : à réinitialiser,
  avec l'accord du propriétaire.
- **Référentiel fiscal** : aucune règle validée ; un expert-comptable marocain doit le valider (voir le registre).
- **Recherche globale** du cadre : reportée à la phase 3 (rien à chercher en phase 1).
- **Mineurs reportés** de la relecture finale : voir la liste dans le rapport de fin de phase 1.
- Rien n'est poussé sur GitHub ni déployé sur Railway ; la base PostgreSQL existante n'a pas été consultée.

### Offres et bons pour (22/12/2026)

Décision du propriétaire : trois formules HT illimitées avec les mêmes modules (Mensuelle 99 DH, Annuelle 990 DH, À vie
3 990 DH pour les 15 premiers clients), essai de 10 jours, **aucune facturation d'abonnement pour le moment**.

- Facturation d'abonnement retirée du code (émission, paiements déclarés, avoirs, page `/admin/billing`, `billing:run`) ;
  ses tables restent en base. Les coordonnées de la plateforme se réduisent aux instructions de paiement et au contact.
- Bons pour (`payment_voucher`, numéro `BP-AAAA-NNNNN`, RLS : l'entreprise ne lit que les siens) : création, page
  imprimable, validation (virement, Wafacash, Cashplus, autre) qui active le compte, annulation. Les places « à vie »
  sont comptées à la validation, sous verrou (deux validations simultanées de la dernière place : une seule passe).
- Création de compte par le Super Admin (lien d'activation), activation et désactivation manuelles tracées, alertes
  « essai terminé » et « à renouveler », tableau de bord sur les bons (encaissé du mois, en attente, places vendues).
- Formules : périodicité (mois, an, à vie) et nombre de places modifiables dans `/admin/plans`.
- Vérifications : lint, typage, 303 tests sur 303, compilation, e2e 26 sur 26, écart Prisma vide.

### Reste à faire — prochains plans

1. ~~Phase 2 — Super Admin~~ : faite (voir ci-dessus).
2. **Phase 3 — Première chaîne commerciale** : clients, produits, devis → commande → BL → facture (totales ou partielles),
   avoirs, paiements multi-modes avec timbre sur espèces, caisse, mouvements de stock (CMUP), écritures comptables
   générées, PDF fr/ar, tableau de bord calculé sur les données réelles.
3. ~~Phase dédiée au point de vente~~ : faite (phase 4). Puis achats, stocks avancés, dépenses, comptabilité complète, commerciaux, rapports.
