# ERP SaaS de gestion commerciale pour le Maroc — Cahier des charges et architecture

Date : 2026-12-21 · Statut : brouillon, en attente d'approbation

## 1. Intention

Un ERP de gestion commerciale vendu en SaaS (abonnements Starter / Professional / Enterprise)
à un grand nombre d'entreprises **marocaines** de tous secteurs : commerce, distribution, import-export,
industrie, services, BTP. Chaque entreprise ouvre son espace, gère ses utilisateurs, agences, magasins
et entrepôts, et n'active que les modules dont elle a besoin. Le produit doit pouvoir être vendu :
fiable, sécurisé, conforme aux règles marocaines et sans aucune fonctionnalité simulée.

## 2. Objectifs, non-objectifs, anti-objectifs

**Objectifs**
- Multi-tenant strict : aucune donnée d'une entreprise ne peut être lue par une autre, même en cas de bug applicatif.
- Interface fr / ar (RTL complet) / en, changement de langue à tout moment, documents PDF en arabe corrects.
- Règles fiscales et comptables marocaines (TVA, mentions de facture, CGNC, timbre sur espèces, délais de paiement)
  modélisées comme **données paramétrables et versionnées par date d'effet**, pas codées en dur.
- Chaîne commerciale complète et cohérente : client → produit → devis → commande → livraison → facture → paiement → stock → écritures.
- Espace Super Admin : tenants, plans, modules, limites, paiements d'abonnement, statistiques plateforme.

**Non-objectifs** (décision du client)
- Aucune fiscalité étrangère, aucune comptabilité multi-pays. Le MAD est la devise de tenue ; les devises
  étrangères ne servent qu'aux achats/ventes à l'international (taux de change à la date d'opération).

**Anti-objectifs** (échec même si « ça marche »)
- Un état comptable ou fiscal présenté comme conforme sans validation par un expert-comptable.
- Une facture validée modifiable, ou une numérotation avec trous ou doublons.
- Un écart entre le stock affiché et le journal des mouvements.
- Une sécurité qui repose sur le masquage d'un bouton.

## 3. Contraintes

- Poste de développement : Windows 11, Node 26, **ni Docker ni PostgreSQL installés** → installation locale
  de PostgreSQL 17 (winget) pour le développement et les tests (décision du constructeur).
- Loi 09-08 (CNDP) : un transfert de données personnelles hors du Maroc peut exiger une autorisation de la CNDP.
  → Hébergement de production **au Maroc** recommandé, et déclaration CNDP des traitements à prévoir avant la commercialisation.
  Le choix de l'hébergeur reste ouvert (voir §11).
- Facturation électronique DGI : annoncée, mais aucun décret d'application publié trouvé à la date de ce document.
  L'architecture prévoit un connecteur de transmission, sans l'implémenter tant que le format n'est pas officiel.

## 4. Approches envisagées

1. **Monolithe modulaire Next.js + TypeScript + PostgreSQL** (retenue). Un seul déploiement : interface et API
   (Server Actions + Route Handlers) au-dessus d'une couche « domaine » indépendante du framework. C'est la
   vitesse la plus élevée pour une petite équipe, avec un seul langage et un typage de bout en bout.
   Une API REST publique (`/api/v1`) est exposée sur la même couche domaine pour les intégrations et une future application mobile.
2. **API NestJS séparée + front Next.js.** Séparation plus nette, mais deux applications, deux déploiements
   et des contrats à synchroniser. Ce surcoût n'apporte rien tant qu'il n'y a pas d'équipe séparée.
   La couche domaine de l'approche 1 permet d'y migrer plus tard si besoin.
3. **Partir d'Odoo Community ou d'ERPNext et les adapter.** C'est la couverture fonctionnelle la plus rapide, mais
   la stack est Python, la licence et la marque sont contraintes, le multi-tenant SaaS est à reconstruire et l'on garde
   peu de contrôle sur l'UX. Cette approche est écartée parce que le client veut un produit à lui, vendable sous sa propre marque.

Le client a délégué les choix techniques ; l'approche 1 est le choix du constructeur.

## 5. Architecture technique (choix du constructeur, justifiés)

| Besoin | Choix | Raison |
|---|---|---|
| App + API | Next.js (App Router), TypeScript strict | Un seul langage, rendu serveur, Server Actions avec CSRF intégré |
| Base de données | PostgreSQL 17 | Transactions, verrous de ligne, **Row-Level Security**, JSONB, maturité |
| ORM | Prisma + SQL brut pour la RLS et les rapports | Migrations versionnées, typage ; SQL quand Prisma ne suffit pas |
| Isolation tenant | Schéma partagé + `tenant_id` partout + **RLS PostgreSQL** | Double barrière : filtre applicatif ET politique RLS (`app.tenant_id` fixé par transaction) |
| Auth | Better Auth (sessions en base, cookies httpOnly, argon2/scrypt, 2FA TOTP, rate limiting) | Bibliothèque auditée plutôt qu'un système maison |
| Permissions | RBAC maison : permission = `module.ressource.action` (view/create/update/delete/validate/export), rôles par tenant, portée par agence | Contrôlé côté serveur dans chaque service |
| Validation | Zod, schémas partagés client/serveur | Une seule source de vérité |
| UI | Tailwind CSS v4 + composants Radix (base shadcn/ui), propriétés logiques (`ms-`/`me-`) pour le RTL | Accessible, sans dépendance à un kit fermé |
| i18n | next-intl, messages fr/ar/en, `dir="rtl"` pour l'arabe, formats via `Intl` (fr-MA, ar-MA, en) | |
| Tableaux / graphiques | TanStack Table ; Apache ECharts (gère le RTL et les gros volumes) | |
| Montants | `NUMERIC(18,2)` pour les montants et `NUMERIC(18,4)` pour les quantités et prix unitaires, avec decimal.js ; jamais de `float` | Exactitude financière |
| PDF | HTML → PDF via Chromium headless (Playwright) dans un worker | Le seul moyen fiable d'avoir un arabe correctement formé et bidirectionnel |
| Tâches de fond | pg-boss (file d'attente dans PostgreSQL) | Pas de Redis à opérer ; alertes, emails, PDF, clôtures |
| Fichiers | Stockage compatible S3 (disque local en dev), URL signées, contrôle tenant | |
| Email | Adaptateur SMTP (fournisseur au choix) | |
| Tests | Vitest (unitaires + intégration sur une vraie base de test), Playwright (E2E) | Pas de mock de la base pour la logique financière |
| Observabilité | Logs JSON structurés, journal d'audit en base, Sentry optionnel | |

**Organisation du code** : `src/modules/<module>/{domain,services,actions,api,ui}`, plus `src/platform`
(tenant, auth, permissions, audit, séquences, i18n, fichiers, jobs). Un module ne lit pas les tables d'un autre :
il passe par les services de cet autre module.

**Règles transverses**
- Toute opération métier critique (validation de facture, paiement, mouvement de stock) s'exécute dans **une transaction**
  qui fixe `app.tenant_id`, vérifie la permission, écrit le document, le stock, les écritures et l'audit, ou n'écrit rien.
- **Numérotation** : une séquence par tenant, type de document et exercice, avec un format configurable
  (`FA-{YYYY}-{00000}`). Le numéro est attribué **à la validation**, sous verrou `SELECT … FOR UPDATE`, sans trou.
  Un brouillon n'a pas de numéro définitif.
- **Immutabilité** : un document validé ne se modifie pas. Une facture se corrige par un avoir, un mouvement de stock
  par un mouvement inverse. Les annulations sont tracées.
- **Audit** : qui, quand, quoi (avant/après), adresse IP, pour chaque création, modification, validation ou suppression.

## 6. Modèle de données (socle + première chaîne)

**Plateforme** : `plans` (limites : utilisateurs, agences, documents/mois, stockage ; modules inclus), `modules`,
`tenants` (statut, plan, essai), `subscriptions`, `subscription_invoices`, `subscription_payments`,
`platform_admins`, `platform_settings`.

**Identité** : `users` (globaux : un utilisateur peut appartenir à plusieurs tenants), `memberships` (user × tenant,
rôle, agences autorisées), `roles`, `role_permissions`, `sessions`, `password_reset_tokens`, `audit_logs`, `login_attempts`.

**Entreprise (tenant)** : `company_profile` (raison sociale, forme juridique, **ICE (15 chiffres), IF, RC + ville du tribunal,
TP, CNSS**, capital, adresse, logo), `branches` (agences / points de vente), `warehouses`, `fiscal_years`,
`document_sequences`, `tenant_modules` (modules activés), `tenant_settings` (langue, fuseau `Africa/Casablanca`, formats).

**Référentiel fiscal** (géré par le Super Admin, versionné) : `tax_rules` (code, taux, date d'effet début/fin,
référence du texte, **statut de validation**, validé par, date de validation), `invoice_mention_rules`,
`stamp_duty_rules` (timbre sur espèces), `chart_of_accounts_template` (CGNC).
Chaque tenant reçoit une copie de son plan comptable (`accounts`), qu'il peut enrichir de sous-comptes.

**Tiers** : `customers` / `suppliers` (personne physique ou morale, ICE obligatoire en B2B, IF, RC, adresses de facturation
et de livraison, conditions de paiement, plafond de crédit, commercial affecté, catégorie tarifaire), `contacts`.

**Catalogue** : `products` (type : stock / service / composé ; référence, code-barres, famille, marque, unité,
taux TVA, prix d'achat, suivi lot/série/péremption), `product_variants`, `price_lists`, `units`, `product_categories`, `brands`.

**Ventes** : `sales_documents` (type : devis / commande / livraison / facture / acompte / avoir ; statut ; tiers ;
agence ; totaux HT, TVA par taux, TTC, timbre ; `source_document_id`), `sales_document_lines`, `document_links`
(traçabilité devis → commande → BL → facture, quantités restantes pour les transformations partielles).

**Paiements** : `payment_methods` (espèces, chèque, effet/LCN, virement, carte), `payments`, `payment_allocations`
(un paiement sur plusieurs factures, une facture payée en plusieurs fois), `bank_accounts`, `cash_registers`, `cash_sessions`.

**Stock** : `stock_moves` (**journal immuable**, source de vérité : produit, entrepôt, quantité ±, coût unitaire,
lot/série, document d'origine), `stock_levels` (physique / réservé / disponible, maintenu dans la même transaction),
`stock_lots`, `stock_reservations`. Valorisation par **CMUP** d'abord ; FIFO ensuite via des couches de coût.

**Comptabilité** : `journals` (ventes, achats, banque, caisse, OD), `journal_entries` + `journal_entry_lines`
(équilibre débit = crédit garanti par une contrainte), `accounting_rules` (correspondance opération → comptes, paramétrable),
`periods` (ouverte / clôturée).

## 7. Fiscalité et comptabilité marocaines : ce qui est vérifié, ce qui ne l'est pas

Recherche du 2026-12-21. **Aucune source officielle (tax.gov.ma, sgg.gov.ma) n'a pu être consultée
automatiquement** : le portail de la DGI ne renvoie pas le contenu des sections CGI et notes circulaires aux outils.
Les points ci-dessous sont donc **NON VALIDÉS** ; ils seront saisis comme données avec le statut « à valider ».

| Règle | État des sources secondaires | Action requise |
|---|---|---|
| Taux de TVA 2026 | La majorité des sources indiquent 20 % et 10 % depuis le 01/01/2026 (convergence LF 2024 n° 55-23, loi-cadre 69-19) ; d'autres citent encore 7 % et 14 % | Lire les art. 98-100 du CGI 2026 et la note circulaire DGI n° 737 |
| Mentions de facture | Art. 145 CGI : identité, ICE, IF, TP, RC du vendeur ; ICE du client en B2B ; numérotation séquentielle ; TVA par taux | Lire l'art. 145 du CGI 2026 |
| Timbre sur paiement en espèces | 0,25 % (art. 252 CGI), exonérations (médicaments, carburants…) | Vérifier le taux et les exonérations en vigueur |
| Délais de paiement | Loi 69-21 (BO 7204, 15/06/2023) : 60 j par défaut, 120 j max par convention ; déclaration trimestrielle à la DGI ; amende de retard | Lire la loi et la note n° 734 ; le produit fournira un **rapport d'aide**, pas une déclaration |
| Facturation électronique | Aucun décret d'application publié trouvé (sources de septembre 2026) | Surveiller le BO ; connecteur prévu, non implémenté |
| CGNC | Plan à 8 classes (1-5 bilan, 6-7 CPC, 8 résultats) | Charger le plan à partir d'une source fiable et le faire valider par un expert-comptable |
| Retenue à la source TVA (LF 2024) | Citée par les sources, champ non vérifié | À étudier avant le module Achats |

**Processus de validation** : chaque règle porte la référence du texte, l'URL de la source, la date de vérification et
le nom du validateur. Le Super Admin ne peut publier une règle qu'avec ces champs remplis. Les états comptables affichent
« document de gestion, à valider par votre expert-comptable » tant que les règles qu'ils utilisent ne sont pas validées.
**Il faut un expert-comptable marocain pour valider le référentiel avant la mise en production.**

## 8. Phasage

- **Phase 1 — Socle** : projet, base, RLS, auth (inscription d'entreprise, connexion, mot de passe oublié, sessions,
  limitation des tentatives), membres et invitations, rôles et permissions, audit, design system + shell de l'application
  (sidebar, recherche, thème clair/sombre), i18n fr/ar/en avec RTL, profil d'entreprise marocaine (ICE/IF/RC/TP validés),
  agences et entrepôts, exercices, séquences, modules activables, référentiel fiscal (structure + écran de validation).
- **Phase 2 — Super Admin** : tenants, plans et limites appliqués côté serveur, modules, statistiques réelles de la plateforme,
  factures d'abonnement en MAD, paiements par virement ou chèque avec validation manuelle. La passerelle carte (CMI) n'est
  intégrée qu'une fois le contrat marchand obtenu.
- **Phase 3 — Première chaîne commerciale** : clients, produits, devis → commande → BL → facture (transformations
  totales ou partielles), avoirs, paiements (multi-modes, partiels, timbre sur espèces), caisse, mouvements de stock (CMUP),
  écritures comptables générées, PDF fr/ar, tableau de bord calculé sur les données réelles.
- **Phases suivantes** : achats, stocks avancés (transferts, inventaires, lots, séries, FIFO), dépenses, comptabilité complète
  (grand livre, balance, bilan, CPC, déclarations TVA, clôtures), commerciaux et commissions, rapports et exports,
  notifications, gestion documentaire, imports Excel et CSV, API publique.

Un fichier `docs/PROGRESS.md` tient l'état d'avancement à jour, avec les tâches restantes.

## 9. Critères d'acceptation (socle et première chaîne)

- Un test automatisé prouve qu'un utilisateur du tenant A ne lit ni ne modifie aucune donnée du tenant B, **même en
  appelant directement l'API avec un identifiant du tenant B**, et que la RLS bloque une requête sans `app.tenant_id`.
- Chaque action serveur refuse l'accès sans la permission correspondante, ce qui est testé pour chaque rôle par défaut.
- Cent validations de factures concurrentes produisent cent numéros consécutifs sans trou ni doublon.
- Facture : les totaux HT, TVA par taux, TTC et le timbre sont exacts au centime selon des cas de test calculés à la main.
- Après n'importe quelle séquence BL / retour / avoir, `stock_levels` est égal à la somme des `stock_moves` (test de propriété).
- Chaque écriture comptable est équilibrée, ce que garantit une contrainte en base.
- Le PDF d'une facture en arabe affiche les mentions requises dans le bon sens d'écriture (vérification visuelle et test).
- Une limite de plan (par exemple le nombre d'utilisateurs) est bloquée côté serveur.
- Toute l'interface est utilisable en arabe RTL, sans texte non traduit.

## 10. Design (Replica)

Il n'y a pas d'application de référence fournie. On suit les standards du marché des ERP et CRM SaaS : sidebar repliable
par module, en-tête avec recherche globale (Ctrl+K), sélecteur d'agence et de langue, listes denses avec filtres
enregistrables, fiches à onglets, formulaires en sections, statuts colorés et accessibles.
Le design system (jetons de couleur, typographie compatible avec l'arabe comme IBM Plex Sans Arabic ou Noto,
espacements, composants et leurs états) est produit avec la compétence `replica-design`, avec vérification des contrastes WCAG AA.

## 10 bis. Décisions du constructeur (à relire par le client)

- **Un tenant = une entité juridique (un ICE).** Un groupe de sociétés ouvre plusieurs tenants ; un même utilisateur
  passe de l'un à l'autre avec un seul compte (`memberships`).
- **Séries de numérotation** : clé = tenant + type de document + exercice + **agence (optionnelle)**, pour permettre
  `FA-CAS-…` / `FA-RAB-…` dès la phase 1 sans migration ultérieure.
- **Timbre sur espèces** : calculé **au moment de l'encaissement en espèces**, porté sur le reçu de paiement et
  comptabilisé séparément. Le total de la facture validée ne change jamais. À confirmer par l'expert-comptable.
- **Arrondi TVA** : prix saisis HT par défaut (TTC possible par liste de prix) ; TVA calculée **par taux sur le total
  des lignes**, arrondie au centime (arrondi commercial). Méthode paramétrable par tenant, à confirmer par l'expert-comptable.
- **Factures d'abonnement** : la plateforme a son propre profil d'émetteur (ICE, IF, RC, TP, séquence, TVA), saisi par le Super Admin.
- **Impayé ou fin d'essai** : passage en **lecture seule avec export complet** (jamais de suppression ni de blocage de
  l'accès aux factures) ; conservation 10 ans ; suppression uniquement sur demande explicite du client et après export.

## 10 ter. Décisions du client (2026-12-21)

- **Caisse** : la phase 3 livre la gestion de caisse (ouverture/fermeture, encaissements, écarts). Le **point de vente**
  (écran tactile, codes-barres, tickets anonymes) fait l'objet d'une phase dédiée juste après ; le type de document
  `ticket` et sa séquence existent dès le socle.
- **Comptabilité** : les écritures sont **toujours générées** (dans la transaction de l'opération), même si le module
  Comptabilité est désactivé ; le module ne fait qu'afficher les états et gérer les clôtures. Export toujours disponible.
  Rôle **« expert-comptable externe »** dès la phase 1 : un utilisateur rattaché à plusieurs tenants clients.
- **Accès du support** : possible uniquement sur **autorisation explicite du client**, limité dans le temps (24 h par défaut),
  entièrement audité et visible par le client. Mis en œuvre par une `support_grant` vérifiée côté serveur ; la RLS n'a
  aucun contournement en dehors de ce mécanisme.

Statut : **approuvé par le client** le 2026-12-21.

## 11. Laissé au constructeur, ou à décider plus tard

- Le constructeur décide : les noms exacts des tables, la librairie d'icônes (Lucide), la palette exacte et le découpage fin des tâches.
- À décider par le client avant la production : l'hébergeur au Maroc, le fournisseur d'email, le contrat CMI,
  le nom et la marque du produit, et l'expert-comptable validateur.
