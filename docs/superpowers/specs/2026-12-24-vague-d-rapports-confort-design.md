# Vague D — Rapports, confort et options (conception)

Plan validé : vagues A à D (`plan-for-review.md`). Mise en ligne soumise à l'accord explicite du propriétaire.

## D1 — Délais de paiement (loi 69-21) et pièces jointes

Décision du propriétaire (24/12/2026) : délai **plafonné à 60 jours** ; au-delà (90 ou 120 jours) seulement si
l'utilisateur signale une **convention**, jamais plus de **120 jours** (Code de commerce art. 78-1 s., loi 69-21).
La convention est soit **scannée et jointe** (statut « à vérifier » jusqu'à sa validation par un membre ayant le droit
`validate` sur les clients ou fournisseurs), soit **déclarée** par l'utilisateur qui en **prend la responsabilité**
(case à cocher obligatoire, nom et date conservés, journal d'audit).

- Colonnes ajoutées sur `customer` et `supplier` : mode (`LEGAL`, `DOCUMENT`, `DECLARED`), statut (`PENDING`,
  `VALIDATED`, `REJECTED`), pièce jointe, déclarant et date, décideur et date. Aucune donnée existante modifiée.
- Délai appliqué aux échéances : le délai saisi s'il est ≤ 60 jours, ou s'il est couvert par une convention déclarée
  ou validée ; sinon 60 jours. Les fiches existantes au-delà de 60 jours sans convention l'affichent en alerte.
- Pièces jointes : table `attachment` (contenu en base, pas de disque : le disque Railway n'est pas persistant),
  PDF, PNG ou JPEG reconnus par leurs premiers octets, 5 Mo au plus, sur clients, fournisseurs, produits, documents de
  vente et d'achat, encaissements, paiements fournisseurs, dépenses, écritures, transferts. Droits : ceux de l'objet
  (voir pour lire, modifier pour joindre ou retirer).

## D2 — Rapports
CA HT par client, produit, famille, vendeur et période (factures validées moins avoirs) ; marge (CA HT − coût des
sorties de stock des BL) ; créances clients et dettes fournisseurs par ancienneté (non échu, 1-30, 31-60, 61-90,
> 90 jours). Export Excel (.xlsx sans dépendance externe) et PDF (page imprimable).

## D3 — Export comptable
Fichier des écritures d'une période (CSV UTF-8 « ; » et .xlsx) : journal, numéro, date, compte, libellé du compte,
tiers, libellé, débit, crédit, lettrage.

## D4 — Import
Clients, fournisseurs, produits, stocks d'ouverture depuis CSV ou .xlsx : aperçu, erreurs ligne par ligne, rien
n'est enregistré tant qu'il reste une erreur ; import dans une seule transaction.

## D5 — Relances et tarifs
Relances : liste des factures échues par client, lettre imprimable en français, arabe et anglais, relance notée.
Tarifs : prix HT par client ou par catégorie de clients, proposés à la saisie des devis, commandes, BL et factures.

## D6 — API publique en lecture
Clés par entreprise (affichées une seule fois, stockées hachées), droits limités (lecture de clients, produits,
stock, factures), chaque appel journalisé. Paiement CMI : non développé sans contrat signé.
