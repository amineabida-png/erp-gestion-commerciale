# Registre réglementaire — Maroc

Dernière mise à jour : 2026-12-22 (lecture des textes officiels avant le lot B de la phase 3).

> **Aucune règle n'est validée à ce jour.** Les règles ci-dessous sont saisies avec le statut `UNVERIFIED`
> à partir de **sources secondaires**, faute d'avoir pu consulter automatiquement les textes officiels
> (le portail de la DGI ne renvoie pas le contenu du CGI aux outils). L'application affiche
> « Taux non validés par un expert — à vérifier » tant qu'une règle utilisée n'est pas validée.
> **Un expert-comptable marocain doit valider ce référentiel avant toute mise en production.**

## Lecture des textes officiels — 22/12/2026

Textes lus en entier dans leur version officielle publiée par la DGI (téléchargés le 22/12/2026, texte extrait du PDF) :
- **CGI 2026** (version française) : https://tax.gov.ma/wps/wcm/connect/08712531-1e81-4e28-a38b-2bd9edf8e09e/CGI+2026+FR.pdf
- **Note circulaire n° 737** (mesures fiscales de la loi de finances n° 50-25 pour 2026, 27/02/2026) :
  https://www.tax.gov.ma/wps/wcm/connect/e48c5c9d-ae80-4b30-a1b3-80af7ec09be1/NC+737+LF+2026.pdf

Ce qui est **confirmé par le texte** (les règles restent `UNVERIFIED` dans l'application tant que l'expert-comptable ne
les a pas validées dans l'espace Super Admin, ce que ce relevé lui permet de faire avec la source officielle) :

| Règle | Texte officiel | Ce que dit le texte | Effet sur le référentiel |
|---|---|---|---|
| Taux de TVA | CGI 2026 art. 99 (rédaction LF 2024 n° 55-23, art. 6) | « Le taux de la TVA est fixé à : A.- 20 % ; B.- 10 % » (1° avec droit à déduction, 2° sans droit à déduction pour les prestations listées) ; art. 98 et 100 abrogés | `VAT_20` et `VAT_10` conformes ; **les taux de 7 % et 14 % n'existent plus** en 2026 |
| Exonérations | CGI 2026 art. 145-III-6° ; art. 91, 92, 94 | Sur la facture, la mention de la taxe « est remplacée par l'indication de l'exonération ou du régime suspensif » | `VAT_EXEMPT` conforme ; la facture doit afficher le motif d'exonération |
| Nouveauté 2026 | NC 737 § III-1 | Pâtes alimentaires courtes non cuites et non farcies exonérées (art. 91-I-A-1°) ; les autres restent à 10 % | Concerne le choix du taux par produit, pas le référentiel |
| Mentions de la facture | CGI 2026 art. 145-III | Factures pré-numérotées d'une série continue ou éditées par un système informatique selon une série continue, avec : 1° identité du vendeur ; 2° IF et numéro de taxe professionnelle ; 3° date de l'opération ; 4° nom ou raison sociale, adresse **et ICE** du client ; 5° prix, quantité et nature ; 6° montant de TVA distinct (ou mention de l'exonération) ; 7° **références et mode de paiement** ; 8° autres mentions légales | Mentions saisies conformes ; le mode de paiement doit figurer sur la facture |
| ICE du vendeur | CGI 2026 art. 145-VIII | ICE sur les factures et documents en tenant lieu | Conforme |
| Ticket de caisse | CGI 2026 art. 145-III, dernier alinéa | Vente à des particuliers : le ticket peut tenir lieu de facture (date, vendeur, désignation, quantité, prix, TVA le cas échéant) | Pour la phase point de vente |
| Conservation | CGI 2026 art. 145-VI-1° | Doubles des factures conservés dix ans | Aucune suppression de document validé |
| Système de facturation | CGI 2026 art. 145-IX | Système informatique de facturation répondant aux critères techniques fixés par l'administration ; modalités fixées par voie réglementaire | **Aucun texte réglementaire lu** : connecteur non implémenté, à surveiller |
| Timbre sur les espèces | CGI 2026 art. 252-I-B | 0,25 % sur les quittances au pied des factures, tickets de caisse, reçus « réglés en espèce » ; ne s'applique pas aux non-commerçants, aux professionnels hors résultat net réel, aux stations-service (carburant) ni aux débitants de tabac | **Implémenté (lot C, 22/12/2026)** : timbre = montant encaissé × 0,25 %, arrondi au centime (demi vers le haut, choix de l'éditeur : le texte ne fixe pas d'arrondi), payé en plus du montant affecté aux factures et entré en caisse ; exception déclarée par l'entreprise (Paramètres › Entreprise : non-commerçant, hors RNR, carburant au détail, tabac) ; taux et statut de la règle figés sur chaque encaissement |
| Règlement en espèces ≥ 20 000 DH | CGI 2026 art. 193 | Amende de 6 % pour le vendeur si une transaction ≥ 20 000 DH entre professionnels est réglée autrement que par chèque barré, effet, carte, virement, dépôt, procédé électronique ou compensation | **Implémenté (lot C, 22/12/2026)** : client « entreprise » + espèces + facture affectée ≥ 20 000 DH TTC → l'encaissement est refusé tant que l'utilisateur ne confirme pas avoir lu la règle ; la confirmation est enregistrée sur l'encaissement et dans le journal d'audit. Le seuil est apprécié sur le TTC de la facture (transaction), pas sur le seul montant encaissé : à valider par un expert-comptable |
| Adresse électronique | NC 737 § VII ; CGI art. 145-X | Tout contribuable doit détenir une adresse électronique de son choix | Sans effet sur les documents |

Toujours **non vérifié sur texte officiel** : loi 69-21 sur les délais de paiement (mentions éventuelles sur la facture,
pénalités de retard) et plan comptable CGNC. Ils seront lus avant les lots qui les utilisent ; en attendant, le lot B
n'affiche aucune pénalité de retard et ne génère aucune écriture comptable.

## Processus de validation

1. Lire le texte officiel en vigueur (CGI de l'année, loi de finances, note circulaire DGI, Bulletin officiel).
2. Dans l'espace Super Admin → *Référentiel fiscal*, cliquer **Valider** sur la règle et saisir :
   la référence du texte, l'adresse **https** de la source officielle, le nom du validateur.
   La validation est refusée si l'un de ces trois champs manque (testé).
3. La date de validation est enregistrée automatiquement et l'opération est tracée dans le journal d'audit de la plateforme.
4. Un changement de taux se fait en **ajoutant** une règle avec une nouvelle date d'effet (les règles sont versionnées,
   `effective_from` / `effective_to`) : les documents passés gardent le taux de leur date.

## Règles saisies

| Code | Règle | Valeur saisie | Effet | Statut | Source consultée (secondaire) | Reste à vérifier |
|---|---|---|---|---|---|---|
| `VAT_20` | TVA taux normal | 20 % | 01/01/2026 | UNVERIFIED | nexora-expertise.ma — TVA Maroc 2026 | CGI 2026 art. 98-100 ; note circulaire DGI n° 737 |
| `VAT_10` | TVA taux réduit | 10 % | 01/01/2026 | UNVERIFIED | idem | Liste des opérations à 10 % ; convergence LF 2024 n° 55-23 |
| `VAT_EXEMPT` | Exonération | 0 % | 01/01/2026 | UNVERIFIED | idem | CGI art. 91-92 ; exonérations avec ou sans droit à déduction |
| `STAMP_CASH` | Droit de timbre sur paiement en espèces | 0,25 % | 01/01/2026 | UNVERIFIED | leseco.ma — « La nouvelle vie du timbre de 0,25 % » | CGI art. 250 et 252 : taux, assiette, exonérations (médicaments, carburants…) |
| mentions (12) | Mentions obligatoires de la facture : identité, ICE, IF, RC, TP du vendeur ; identité et ICE du client B2B ; numéro séquentiel ; date ; détail des lignes ; TVA par taux ; délai de paiement | obligatoires | — | UNVERIFIED | facturio.ma — mentions obligatoires, art. 145 CGI | CGI 2026 art. 145-III ; loi 69-21 (délais de paiement) |

Adresses complètes des sources secondaires (dans la base, champ `source_url`) :
- https://nexora-expertise.ma/articles/tva-maroc-2026-taux-regimes-declaration-remboursement
- https://leseco.ma/maroc/la-nouvelle-vie-du-timbre-de-0-25.html
- https://facturio.ma/blog/mentions-obligatoires-facture-maroc-article-145-cgi

Source officielle à consulter : https://www.tax.gov.ma/ (CGI, notes circulaires).

## Volontairement non saisi

| Sujet | Raison | Action |
|---|---|---|
| TVA 7 % et 14 % | **Supprimés** : le CGI 2026 (art. 99) ne prévoit que 20 % et 10 % | Ne pas ajouter |
| Facturation électronique | Aucun décret d'application publié trouvé (sources de septembre 2026) | Surveiller le Bulletin officiel ; connecteur prévu, non implémenté |
| Délais de paiement (loi 69-21) | Rapport d'aide prévu en phase 3, pas de déclaration automatique | Lire la loi (BO 7204) et la note DGI n° 734 |
| Retenue à la source TVA (LF 2024) | Champ non vérifié | Étudier avant le module Achats |
| Plan comptable CGNC | Module Comptabilité ultérieur | Charger depuis une source fiable, validation par un expert-comptable |
| Protection des données (loi 09-08, CNDP) | Hors référentiel fiscal | Déclaration CNDP et mentions légales à préparer avant la production |

## Décisions d'implémentation liées

- Un tenant = un ICE ; le profil d'entreprise valide ICE (15 chiffres), IF, RC (+ ville), TP, CNSS.
- Numérotation séquentielle sans trou par type de document, exercice et agence (testé : 100 numérotations concurrentes).
- Le timbre est calculé au moment de l'encaissement en espèces (lot C) ; la TVA par taux sur le total HT (lot B).
