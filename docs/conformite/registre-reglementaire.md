# Registre réglementaire — Maroc

Dernière mise à jour : 2026-12-21 (fin de la phase 1).

> **Aucune règle n'est validée à ce jour.** Les règles ci-dessous sont saisies avec le statut `UNVERIFIED`
> à partir de **sources secondaires**, faute d'avoir pu consulter automatiquement les textes officiels
> (le portail de la DGI ne renvoie pas le contenu du CGI aux outils). L'application affiche
> « Taux non validés par un expert — à vérifier » tant qu'une règle utilisée n'est pas validée.
> **Un expert-comptable marocain doit valider ce référentiel avant toute mise en production.**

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
| TVA 7 % et 14 % | Contestés par les sources secondaires (supprimés ou fusionnés selon la convergence 2024-2026) | Ajouter seulement après lecture du CGI 2026, avec les dates d'effet exactes |
| Facturation électronique | Aucun décret d'application publié trouvé (sources de septembre 2026) | Surveiller le Bulletin officiel ; connecteur prévu, non implémenté |
| Délais de paiement (loi 69-21) | Rapport d'aide prévu en phase 3, pas de déclaration automatique | Lire la loi (BO 7204) et la note DGI n° 734 |
| Retenue à la source TVA (LF 2024) | Champ non vérifié | Étudier avant le module Achats |
| Plan comptable CGNC | Module Comptabilité ultérieur | Charger depuis une source fiable, validation par un expert-comptable |
| Protection des données (loi 09-08, CNDP) | Hors référentiel fiscal | Déclaration CNDP et mentions légales à préparer avant la production |

## Décisions d'implémentation liées

- Un tenant = un ICE ; le profil d'entreprise valide ICE (15 chiffres), IF, RC (+ ville), TP, CNSS.
- Numérotation séquentielle sans trou par type de document, exercice et agence (testé : 100 numérotations concurrentes).
- Le timbre sera calculé au moment de l'encaissement en espèces ; la TVA par taux sur le total HT (phase 3).
