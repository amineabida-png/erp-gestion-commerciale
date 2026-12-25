# Déploiement — Railway (projet PRACTICAL-GRACE)

> Le propriétaire a autorisé le 22/12/2026 la mise en ligne de pré-production : schéma dédié `erp_gestion` et rôles
> `erp_*` dans la base partagée, nouveau service dans PRACTICAL-GRACE, sans toucher aux autres applications.
> Toute autre action (autre base, autres services, variables existantes) reste soumise à son accord explicite.

## Installation dans un schéma dédié (procédure suivie)

L'instance est partagée par d'autres applications : l'ERP s'installe dans le schéma `erp_gestion`, jamais dans `public`.

1. `node .superpowers/deploy/setup-schema.mjs "<URL superutilisateur>" <secrets.json> --dry-run`, puis sans `--dry-run` :
   crée `erp_owner`, `erp_app` (NOBYPASSRLS) et `erp_platform` (BYPASSRLS) avec `search_path = erp_gestion` dans
   cette base seulement, le schéma `erp_gestion` (propriétaire `erp_owner`, fermé à PUBLIC) et `btree_gist` dans ce
   schéma. Le script s'arrête si `btree_gist` existe déjà dans un autre schéma.
2. Migrations : `PRISMA_MIGRATE_URL="<URL erp_owner>?schema=erp_gestion" npx prisma migrate deploy`. Les migrations ne
   nomment jamais `public` (test `tests/unit/migrations-schema.test.ts`).
3. Service web : `DATABASE_SCHEMA=erp_gestion` en plus des URL `erp_app` et `erp_platform`.
4. Répétition faite le 22/12/2026 sur une base locale contenant une application « témoin » dans `public` : migrations,
   seed, inscription, client, produit et Super Admin fonctionnent ; l'application témoin est intacte ; les trois
   rôles ERP se voient refuser la lecture de `public`.
5. Sauvegardes : ne pas accorder `pg_read_all_data` (il ouvrirait la lecture de **tous** les schémas de l'instance) ;
   utiliser `pg_dump --schema=erp_gestion` avec `erp_platform` (BYPASSRLS), ou un rôle de sauvegarde limité à ce schéma.

## 0. Avant toute chose (lecture seule)

1. Inspecter la base PostgreSQL existante **en lecture seule** (après autorisation) : version, extensions,
   schémas et tables présents, taille, rôles. Commande type : `psql "$URL" -c '\dn' -c '\dt *.*' -c 'select version()'`.
2. Décider avec le propriétaire : schéma dédié dans la base existante, ou base dédiée sur la même instance.
   Ne jamais écrire dans un schéma qui contient déjà des données.

## 1. Rôles PostgreSQL de production

Créés une seule fois par un administrateur de la base, avec des mots de passe générés et gardés dans Railway :

```sql
CREATE ROLE erp_owner    LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '…';  -- migrations uniquement
CREATE ROLE erp_app      LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '…';  -- application (RLS)
CREATE ROLE erp_platform LOGIN NOSUPERUSER BYPASSRLS   PASSWORD '…';  -- Super Admin uniquement
GRANT CONNECT ON DATABASE <base> TO erp_owner, erp_app, erp_platform;
```

L'extension `btree_gist` est créée par la première migration (elle est « trusted » depuis PostgreSQL 13).

## 2. Variables d'environnement du service (Railway → Variables)

| Variable | Valeur |
|---|---|
| `DATABASE_URL` | URL avec `erp_app` |
| `DATABASE_URL_PLATFORM` | URL avec `erp_platform` |
| `DATABASE_URL_OWNER` | URL avec `erp_owner` — **uniquement** dans l'étape de migration, pas dans le service web |
| `BETTER_AUTH_SECRET` | 32 octets aléatoires |
| `BETTER_AUTH_URL`, `APP_URL` | URL publique https |
| `SMTP_URL`, `MAIL_FROM` | fournisseur d'email, **facultatif** : sans SMTP, l'application démarre ; « mot de passe oublié » est masqué, l'invitation affiche un lien à transmettre soi-même, les emails d'abonnement ne partent pas (factures visibles dans l'application) |
| `STORAGE_DIR` | point de montage du **volume persistant** (logos et fichiers) |
| `NODE_ENV` | `production` |
| `DATABASE_SCHEMA` | `erp_gestion` (instance partagée ; vide en local) |

## 3. Migrations (après accord explicite)

```bash
DATABASE_URL_OWNER=… npx prisma migrate deploy   # n'exécute que les migrations versionnées, jamais de reset
DATABASE_URL_PLATFORM=… SEED_ADMIN_EMAIL=… SEED_ADMIN_PASSWORD=… npx tsx prisma/seed.ts
```

Le seed est idempotent : il crée les formules MENSUELLE, ANNUELLE et A_VIE si elles manquent (sans modifier une formule
existante), retire de la vente les anciennes offres STARTER, PROFESSIONAL et ENTERPRISE (`active = false`, les
entreprises qui y sont restent dessus) et ne touche à aucune règle fiscale déjà validée.
Ne jamais utiliser `migrate dev` ni `migrate reset` en production.

### Après la première mise en production (phase 2)

1. Se connecter en Super Admin, ouvrir **Coordonnées de paiement** et saisir les instructions (RIB pour un virement,
   bénéficiaire Wafacash / Cashplus…) et un contact : elles sont imprimées sur chaque bon pour.
2. Vérifier les prix et périodicités dans **Formules**.

### Bons pour et activation (pas de facturation d'abonnement pour le moment)

- `/admin/tenants` → **Créer un compte** : formule, essai de 10 jours ou actif tout de suite, bon pour en option ; le
  lien d'activation affiché est à transmettre au client (il est aussi envoyé par email si SMTP est configuré).
- `/admin/vouchers` : imprimer un bon pour, **Valider le paiement** (mode et référence) dès réception de l'argent, ou
  l'annuler. La validation passe le compte en actif et prolonge l'échéance (1 mois ou 1 an, rien pour la formule à vie).
- La fin d'un essai met le compte en lecture seule automatiquement. La fin d'une période payée ne bloque rien : le
  compte apparaît « À renouveler » et le Super Admin l'active ou le désactive à la main.
- Les tables `subscription_invoice` et `subscription_payment` des versions précédentes restent en base (non utilisées).

## 4. Service web

- Build : `npm ci && npm run build` ; démarrage : `npm start`.
- Volume persistant monté sur `STORAGE_DIR`.
- **Désactiver le déploiement automatique** sur push avant de relier le dépôt GitHub (décision du propriétaire).
- Adresse IP du client : l'application doit lire l'IP ajoutée par le proxy Railway, pas celle fournie par le client
  (voir `docs/PROGRESS.md`, point de sécurité).

## 5. Sauvegardes et restauration

- **Rôle de sauvegarde `erp_backup`** (créé le 25/12/2026 avec l'accord du propriétaire) : `erp_owner` est soumis à
  FORCE RLS, donc `pg_dump` échoue avec lui. `erp_backup` : LOGIN, BYPASSRLS, NOINHERIT, 3 connexions au plus,
  `default_transaction_read_only = on`, `USAGE` sur le schéma `erp_gestion` et `SELECT` sur ses tables et séquences
  (y compris les futures, par `ALTER DEFAULT PRIVILEGES FOR ROLE erp_owner`). **Pas** de `pg_read_all_data` : ce rôle
  aurait lu les autres applications. Vérifié : lecture de l'ERP OK, écriture refusée, autre schéma refusé
  (« permission denied for schema »). Photo du catalogue avant/après : 0 changement. Son URL n'existe que dans
  `.superpowers/deploy/railway.env.json` (clé `BACKUP`, ignoré par git).
- **Sauvegarde quotidienne** : `node .superpowers/deploy/backup.mjs` (local, ignoré par git) lance
  `pg_dump --format=custom --no-owner --schema=erp_gestion --extension=btree_gist` (l'extension `btree_gist`, installée
  dans `erp_gestion`, sert à la contrainte `fiscal_year_no_overlap` et n'est pas incluse sans `--extension`), contrôle le
  fichier avec `pg_restore --list`, l'écrit dans `C:\Users\HP\Documents\ERP-SAUVEGARDES` et garde 30 sauvegardes
  quotidiennes + la première de chaque mois sur 12 mois. Tâche Windows « ERP Gestion - sauvegarde quotidienne », chaque
  jour à 13 h (lancée au démarrage suivant si le PC était éteint). Les pièces jointes sont en base : elles sont incluses.
- **Restauration testée le 25/12/2026** sur une base locale vide : `pg_restore --no-owner --no-privileges --exit-on-error
  --dbname <base vide> erp-gestion-AAAA-MM-JJ.dump` → 0 erreur, 77 tables, 35 migrations, 70 politiques RLS, et le même
  nombre de lignes que la production sur les 77 tables (914 lignes, 0 écart). Après une vraie restauration, recréer les
  rôles et les droits (`GRANT …` de la migration RLS).
- Les journaux d'audit ne sont jamais supprimés (conservation 10 ans, spec §10 bis).

## 7. Constat de l'inspection en lecture seule de PRACTICAL-GRACE (2026-12-21)

Inspection autorisée par le propriétaire, connexion en transaction `READ ONLY`, aucune modification.

- Service `Postgres` : image `postgres-ssl:18`, **PostgreSQL 18.7**, volume 319 Mo utilisés sur 5 000 Mo,
  `max_connections` 500 (11 connexions actives), UTF8, `row_security` actif, extension `pgcrypto` disponible.
- L'instance est **partagée** : une seule base `railway` (43 Mo) où chaque application a **son propre schéma**
  (27 schémas). Le schéma `public` est déjà occupé par une autre application (aucun nom en conflit avec l'ERP, mais
  il ne faut pas s'y installer).
- Aucun rôle `erp_*` n'existe encore.

**Conséquences pour le déploiement (à valider avant toute action) :**
1. Installer l'ERP dans un **schéma dédié** (`erp_gestion`) de la base `railway`, comme les autres applications, au lieu
   de `public` : les migrations ne nomment aucun schéma, il suffit de `?schema=erp_gestion` dans les URL et d'un
   `search_path` fixé sur les rôles `erp_*`.
2. Créer les rôles `erp_owner`, `erp_app` (NOBYPASSRLS), `erp_platform` et `erp_backup` avec des droits limités à ce
   schéma : les autres schémas restent inaccessibles à l'ERP.
3. Aligner le développement et la CI sur PostgreSQL 18 (aujourd'hui 17) avant la mise en ligne.
4. Sauvegardes : un `pg_dump --schema=erp_gestion` ne touche que les données de l'ERP.
