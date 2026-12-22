# Offres, bons pour et comptes créés par le Super Admin — plan

**Demande du propriétaire (22/12/2026) :** trois formules illimitées aux mêmes options — Mensuelle 99 DH HT/mois,
Annuelle 990 DH HT/an, À vie 3 990 DH HT (15 premiers clients) ; **pas de facturation pour le moment** : tout ce qui
concerne la facturation d'abonnement et les données obligatoires pour facturer est retiré ; à la place, un **bon pour**
créé par le Super Admin (raison « ERP GESTION COMMERCIALE MAROC », nom du client, montant 99 / 990 / 3 990) ; essai de
**10 jours** ; **création de compte par le Super Admin** avec choix de la formule ; **activation et désactivation
manuelles** ; paiement validé par le Super Admin (virement, Wafacash, Cashplus ou autre).

## Décisions du constructeur

1. Les tables `subscription_invoice` et `subscription_payment` restent en base (aucune suppression de données) mais ne
   sont plus utilisées ; tout le code, les écrans, la commande `billing:run` et les emails de facturation sont retirés.
2. Les colonnes d'émetteur de facture de `platform_setting` deviennent facultatives ; l'écran des réglages ne garde que
   les **instructions de paiement** (RIB, bénéficiaire Wafacash / Cashplus…) et le contact, affichés au client.
3. Offres : `MENSUELLE` (MONTH), `ANNUELLE` (YEAR), `A_VIE` (LIFETIME, 15 places) ; limites `null` (illimité) ; tous
   les modules. Les anciennes offres (Starter, Professional, Enterprise) sont désactivées, pas supprimées.
4. Une place « à vie » est comptée à la **validation** du paiement ; la 16e validation est refusée.
5. Valider un bon : statut ACTIVE, offre du bon ; « payé jusqu'au » prolongé d'un mois ou d'un an à partir du plus
   tard entre aujourd'hui et l'échéance en cours ; à vie : sans échéance.
6. Fin d'essai : le compte passe en lecture seule (données conservées), comme aujourd'hui. Fin d'une période payée :
   rien d'automatique ; le compte apparaît « à renouveler » pour le Super Admin, qui désactive à la main.
7. Compte créé par le Super Admin : entreprise + responsable sans mot de passe ; un lien d'invitation est affiché au
   Super Admin (pas d'email), le client choisit son mot de passe ; un bon pour peut être créé en même temps.
8. Le bon pour est une page imprimable (le moteur PDF arrive au lot E).

## Tâches

1. Schéma + migration (période et places des offres, prix renommé, `payment_voucher` avec RLS en lecture pour
   l'entreprise, instructions de paiement), seed des 3 offres, essai 10 jours, statut sans factures.
2. Bons pour côté serveur (créer, valider, annuler, numéro `BP-AAAA-NNNNN`) + tests.
3. Création de compte et activation / désactivation par le Super Admin + tests.
4. Retrait de la facturation (code, écrans, script, tests) ; tableau de bord recalculé sur les bons pour.
5. Écrans Super Admin (bons pour, création de compte, fiche entreprise) et page Abonnement de l'entreprise ; fr/ar/en.
6. Vérification complète, e2e, documentation.
