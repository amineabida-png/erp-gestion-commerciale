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
| Mode de paiement « espèces » limité à 5 000 DH TTC | CGI 2026 art. 11-II (charges payées en espèces déductibles dans la limite de 5 000 DH par jour et par fournisseur, 50 000 DH par mois) ; art. 106-II (TVA non déductible au-delà de 5 000 DH par jour et par fournisseur hors chèque barré, effet, moyen magnétique ou virement) | Règle de l'acheteur professionnel ; sources consultées le 23/12/2026 : upsilon-consulting.com (« Paiement en espèces et compensation : limites Art. 11-II »), challenge.ma (« Le cash fait de la résistance au Maroc »). Texte officiel du CGI 2026 non relu : à confirmer par un expert-comptable | **Implémenté (23/12/2026), choix du propriétaire** : sur tout document de vente (devis, commande, facture), les modes « Espèces » et « Espèces et carte » sont grisés dès que le total dépasse 5 000 DH TTC et refusés à la validation ; appliqué à tous les clients, particuliers compris |
| Règlement en espèces ≥ 20 000 DH | CGI 2026 art. 193 | Amende de 6 % pour le vendeur si une transaction ≥ 20 000 DH entre professionnels est réglée autrement que par chèque barré, effet, carte, virement, dépôt, procédé électronique ou compensation | **Implémenté (lot C, 22/12/2026)** : client « entreprise » + espèces + facture affectée ≥ 20 000 DH TTC → l'encaissement est refusé tant que l'utilisateur ne confirme pas avoir lu la règle ; la confirmation est enregistrée sur l'encaissement et dans le journal d'audit. Le seuil est apprécié sur le TTC de la facture (transaction), pas sur le seul montant encaissé : à valider par un expert-comptable |
| Adresse électronique | NC 737 § VII ; CGI art. 145-X | Tout contribuable doit détenir une adresse électronique de son choix | Sans effet sur les documents |

Toujours **non vérifié sur texte officiel** : loi 69-21 sur les délais de paiement (texte du BO 7204 lu le 24/12/2026, voir la section vague D ; reste à vérifier : mentions éventuelles sur la facture ;
l'amende de retard est désormais connue, art. 78-3, et n'est pas calculée) et plan comptable CGNC. Ils seront lus avant les lots qui les utilisent ; en attendant, le lot B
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
| Délais de paiement (loi 69-21) | Rapport d'aide prévu en phase 3, pas de déclaration automatique | Loi lue sur le BO 7204 le 24/12/2026 (section vague D) ; note DGI n° 734 non lue |
| Retenue à la source TVA (LF 2024) | Champ non vérifié | Étudier avant le module Achats |
| Protection des données (loi 09-08, CNDP) | Hors référentiel fiscal | Déclaration CNDP et mentions légales à préparer avant la production |

## Décisions d'implémentation liées

- Un tenant = un ICE ; le profil d'entreprise valide ICE (15 chiffres), IF, RC (+ ville), TP, CNSS.
- Numérotation séquentielle sans trou par type de document, exercice et agence (testé : 100 numérotations concurrentes).
- Le timbre est calculé au moment de l'encaissement en espèces (lot C) ; la TVA par taux sur le total HT (lot B).

## Stock et comptabilité (phase 3 lot D, lu le 22/12/2026)

Source officielle : *Code général de la normalisation comptable*, tomes I et II, publication du ministère des Finances
(https://www.finances.gov.ma/Publication/depp/2010/7004_recettes_priv_annee25_11_210.pdf, lien donné par la page
« Normes adoptées par le CNC » du ministère). Document scanné de 626 pages, lu page par page. Il reproduit la loi
n° 9-88 relative aux obligations comptables des commerçants (dahir n° 1-92-138 du 25/12/1992, B.O. n° 4183 bis du
30/12/1992) et le décret n° 2-89-61 du 10/11/1989 (B.O. n° 4023 du 6/12/1989), qui annexe le CGNC.

| Règle | Texte | Implémentation |
|---|---|---|
| Partie double | Loi 9-88 art. 1 et 2 : « Toute écriture affecte au moins deux comptes dont l'un est débité et l'autre est crédité d'une somme identique » | Déclencheur différé en base : une écriture a au moins deux lignes et autant de débit que de crédit, sinon la transaction est annulée ; une ligne porte un débit ou un crédit, jamais les deux |
| Journaux auxiliaires | Loi 9-88 art. 3 : livre-journal et grand-livre détaillés en « journaux auxiliaires » | Journaux VT (ventes), CA (caisse), BQ (banque), OD (réservé) ; numérotation continue par journal et exercice (VT-2026-00001) |
| Sans blanc ni altération | Loi 9-88 art. 22 | Écritures et lignes jamais modifiées ni supprimées (déclencheurs) ; une annulation d'encaissement passe une contre-passation datée du jour |
| Évaluation des biens fongibles | Loi 9-88 art. 14 : « soit à leur coût moyen d'acquisition ou de production, soit en considérant que le premier bien sorti est le premier bien entré » | Coût moyen pondéré |
| Coût moyen pondéré après chaque entrée | CGNC p. 214-215 : « Ce calcul est opéré à chaque nouvelle entrée ; le coût unitaire ainsi déterminé étant utilisé pour valoriser les sorties jusqu'à l'entrée suivante » | Coût = (valeur du stock + valeur entrée) / (quantité + quantité entrée), à 4 décimales ; sorties au coût en vigueur, au centime ; la dernière unité sortie emporte le reste de valeur (stock vide = valeur nulle) ; sortie supérieure au stock refusée |

Comptes utilisés (liste officielle des comptes du CGNC, p. 49 à 80) : 3421 Clients ; 3425 Clients - effets à recevoir ;
3497 Comptes transitoires ou d'attente - débiteurs ; 4455 Etat, TVA facturée ; 4457 Etat, impôts et taxes à payer ;
4497 Comptes transitoires ou d'attente - créditeurs ; 5111 Chèques à encaisser ou à l'encaissement ; 5141 Banques
(soldes débiteurs) ; 5161 Caisses ; 7111 Ventes de marchandises au Maroc ; 7124 Ventes de services produits au Maroc.

| Opération | Écriture générée |
|---|---|
| Facture | VT : 3421 au débit (TTC) ; 7111 (produits stockés) et 7124 (services et lignes libres) au crédit (HT) ; 4455 au crédit (TVA) |
| Avoir | VT : écriture inverse |
| Encaissement | Espèces → CA : 5161 au débit (montant + timbre), 3421 et 4457 (timbre) au crédit. Chèque → BQ, 5111 ; effet → BQ, 3425 ; virement et carte → BQ, 5141 |
| Annulation d'encaissement | Contre-passation dans le même journal, datée du jour de l'annulation |
| Versement en banque | CA : 5141 / 5161 |
| Apport et dépense de caisse | CA : 5161 / 4497 et 3497 / 5161 — comptes d'attente, à reclasser par le comptable (le compte définitif dépend de la nature de l'opération) |
| Mouvement de stock | Aucune écriture : inventaire intermittent, la variation de stock (6114) est passée à la clôture |

Choix de l'éditeur, **à valider par un expert-comptable** : lignes libres (sans produit) en 7124 ; timbre encaissé en
4457 ; effets et chèques au journal de banque ; comptes d'attente pour les apports et dépenses de caisse ; les factures
et encaissements validés avant cette version n'ont pas d'écriture (pas de reprise automatique).

## Documents imprimés (phase 3 lot E)

Les feuilles imprimables reprennent les mentions de l'art. 145-III du CGI déjà contrôlées à la validation (lot B) :
identité, ICE, IF, RC (et ville), TP et CNSS du vendeur figés à la validation ; nom, adresse et ICE du client ; numéro
et date ; désignation, quantité, prix unitaire HT, remise et taux de TVA par ligne ; total HT, TVA par taux, total TTC ;
mode de paiement et échéance ; motif d'exonération éventuel. Un brouillon porte la mention « sans valeur » et aucun
numéro. Les chiffres restent en chiffres latins dans la version arabe, comme sur les documents commerciaux marocains.

## Point de vente (phase 4, lu le 23/12/2026)

Source : Code général des impôts 2026 publié par la DGI (même copie que la lecture du 22/12/2026), articles relus le
23/12/2026.

| Règle | Texte officiel | Application |
|---|---|---|
| Ticket au lieu d'une facture | Art. 145-III, dernier alinéa : « Lorsqu'il s'agit de vente de produits ou de marchandises par les entreprises à des particuliers, le ticket de caisse peut tenir lieu de facture. » | Vente au comptoir sans client nommé ; facture sur demande à partir du ticket (une seule, réglée par le ticket, sans avoir possible, le ticket n'est plus annulable ensuite) |
| Mentions minimales du ticket | Art. 145-III : « a) la date de l'opération ; b) l'identification du vendeur ou du prestataire de services ; c) la désignation du produit ou du service ; d) la quantité et le prix de vente avec mention, le cas échéant, de la taxe sur la valeur ajoutée. » | Ticket 80 mm : date et heure, raison sociale, adresse, ICE, IF, TP (et RC) figés à la vente, désignation, quantité, prix, remise, taux de TVA par ligne, total HT, TVA par taux, total TTC, paiement, numéro `TK-{caisse}-{exercice}-{6 chiffres}` sans trou par caisse et par exercice |
| Système informatique de facturation | Art. 145-IX : système « qui répond aux critères techniques déterminés par l'administration » ; « modalités d'application [...] fixées par voie réglementaire selon les activités de chaque secteur » | **Point ouvert** : aucun texte d'application trouvé dans la copie lue ; à vérifier avant d'annoncer une conformité. En attendant : tickets jamais modifiés ni supprimés (déclencheurs), annulation tracée avec motif, numérotation continue |
| Conservation | Art. 211 : conserver « pendant dix (10) ans [...] les doubles des factures de vente ou des tickets de caisse » | Tickets, lignes et TVA gardés en base sans suppression ; réimpression possible à tout moment (`/print/pos/{id}`) |
| Timbre sur ticket payé en espèces | Art. 252-I-B : taux de 0,25 % sur « les quittances pures et simples ou acquits donnés au pied des factures et mémoires, tickets de caisse, tels que définis à l'article 145-III ci-dessus, [...] réglés en espèce » | Timbre calculé sur la part payée en espèces (règle du référentiel, exonération de l'entreprise respectée), ajouté au montant dû, encaissé en caisse et porté en 4457 |
| Plafond des paiements en espèces | Art. 193 : vise les transactions entre professionnels | Non appliqué aux tickets (ventes à des particuliers) ; reste appliqué aux encaissements de factures |

Écritures (journal CA, une écriture par ticket) : 5161 au débit (espèces + timbre), 5141 au débit (carte) ; 7111
(produits stockés) ou 7124 (services) au crédit (HT), 4455 (TVA) et 4457 (timbre) au crédit. Annulation : contre-passation
datée du jour, espèces rendues depuis la caisse ouverte, stock remis à la valeur de sortie.

Choix de l'éditeur, **à valider par un expert-comptable** :

- carte bancaire passée directement en 5141 le jour de la vente (pas de compte d'attente pour la remise en banque) ;
- vente au-delà du stock acceptée (le client est déjà servi), manque signalé dans « Stock » pour régularisation ;
- facture tirée d'un ticket sans écriture de vente (l'écriture du ticket suffit) et sans avoir possible ;
- mode hors connexion par caisse : tickets numérotés par le poste dans la suite de la caisse, envoyés dans l'ordre, refusés
  par le serveur en cas de trou ; heure de vente du poste acceptée de « ouverture de la session − 1 minute » à
  « maintenant + 5 minutes ».

## Achats et dépenses (vague A, lu le 23/12/2026)

Source des comptes : plan comptable général marocain (CGNC), liste des comptes publiée par Upsilon Consulting (PDF de 32
pages), texte extrait et relu le 23/12/2026. Libellés vérifiés mot pour mot :

| Compte | Libellé CGNC | Utilisation |
|---|---|---|
| 6111 | Achats de marchandises | Facture fournisseur : lignes de produits stockés (HT) |
| 6125 | Achats non stockés de matières et fournitures | Dépenses : eau et électricité, carburant, fournitures de bureau, autres |
| 6126 | Achats de travaux, études et prestations de service | Facture fournisseur : prestations et lignes libres ; dépense « prestations » |
| 6131 | Locations et charges locatives | Dépense « loyer » |
| 6133 | Entretien et réparations | Dépense « entretien » |
| 6134 | Primes d'assurances | Dépense « assurances » |
| 6136 | Rémunérations d'intermédiaires et honoraires | Dépense « honoraires » |
| 6142 | Transports | Dépense « transport » |
| 6143 | Déplacements, missions et réceptions | Dépense « déplacements » |
| 6144 | Publicité, publications et relations publiques | Dépense « publicité » |
| 6145 | Frais postaux et frais de télécommunications (sous-comptes 61451, 61455) | Dépense « téléphone, internet et poste » |
| 6147 | Services bancaires | Dépense « frais bancaires » |
| 6167 | Impôts, taxes et droits assimilés | Dépense « impôts et taxes » |
| 34552 | Etat - TVA récupérable sur charges | TVA des factures fournisseurs et des dépenses (si récupérable) |
| 4411 | Fournisseurs | Facture (crédit), avoir et paiement (débit), avec le fournisseur sur la ligne |
| 4415 | Fournisseurs - effets à payer | Paiement par effet |

Écritures :

- facture fournisseur (journal HA) : 6111 et/ou 6126 au débit (HT), 34552 au débit (TVA), 4411 au crédit (TTC) ;
  avoir fournisseur : l'inverse ;
- paiement fournisseur : 4411 au débit ; au crédit 5161 (espèces, journal CA), 5141 (virement, chèque émis, carte,
  journal BQ) ou 4415 (effet, journal BQ) ; annulation : contre-passation datée du jour ;
- dépense payée : compte de charge au débit (HT, ou TTC si la TVA n'est pas récupérable), 34552 au débit (TVA
  récupérable), 5161 ou 5141 au crédit ; annulation : contre-passation datée du jour, espèces rendues à la caisse.

| Règle | Texte | Application |
|---|---|---|
| Paiements en espèces aux fournisseurs | CGI 2026 art. 11-II et 106-II (voir la ligne « Mode de paiement espèces » ci-dessus, mêmes sources et même réserve) : au-delà de 5 000 DH par jour et par fournisseur payés en espèces, charge non déductible et TVA non récupérable | **Implémenté (vague A)** : paiements fournisseurs et dépenses en espèces du même jour au même fournisseur additionnés ; au-delà de 5 000 DH, enregistrement refusé tant que l'utilisateur ne confirme pas ; la confirmation est gardée sur le paiement ou la dépense et dans le journal d'audit. Le plafond mensuel de 50 000 DH n'est pas contrôlé |
| Échéance des factures fournisseurs | Délai convenu avec le fournisseur | Date de la facture + délai de paiement de la fiche fournisseur. Le plafond légal des délais de paiement (loi 69-21) n'est **pas** appliqué : prévu à la vague D, seulement après confirmation du propriétaire |

Choix de l'éditeur, **à valider par un expert-comptable** :

- chèque émis passé directement en 5141 (pas de compte d'attente jusqu'à l'encaissement par le fournisseur) ;
- réception valorisée au coût d'achat HT après remise ; le prix d'achat de la fiche produit devient le dernier coût reçu ;
- pas d'écriture à la réception (pas de compte de factures non parvenues) : la charge est constatée à la facture ;
- numéro de la facture du fournisseur obligatoire et unique par fournisseur (sans tenir compte des majuscules), pour
  éviter de saisir deux fois la même facture ;
- facture et avoir fournisseurs validés jamais annulés (une erreur se corrige par un avoir), comme pour les ventes.

## Comptabilité complète et TVA (vague B, lu le 23/12/2026)

### Sources lues

- **Code général des impôts 2026** (texte officiel de la DGI, copie locale relue le 23/12/2026) : art. 95 (fait
  générateur à l'encaissement, option pour les débits), art. 101 (imputation globale ; 2° crédit reporté sur le mois
  ou le trimestre suivant ; 3° droit à déduction dans le mois du paiement), art. 102 (immobilisations), art. 104 et 113
  (prorata), art. 106-I-6° (frais de mission, de réception et de représentation exclus), art. 106-II (TVA non
  déductible au-delà de 5 000 DH par jour et par fournisseur, dans la limite de 50 000 DH par mois, réglés autrement
  que par chèque barré, effet, moyen magnétique, virement ou compensation), art. 108 (mensuel obligatoire à partir de
  1 000 000 DH de chiffre d'affaires de l'année écoulée, trimestriel sinon), art. 110 et 111 (dépôt avant le 20 ou
  avant la fin du mois par voie électronique), art. 112-I (contenu de la déclaration) et 112-II (contenu du relevé des
  déductions : référence de la facture, fournisseur, IF, ICE, désignation, HT, TVA, mode et références du paiement).
- **Guide de télédéclaration de la TVA** de la DGI :
  https://www.tax.gov.ma/wps/wcm/connect/647d98f0-d163-4b78-b351-aef38e1f8f7a/NOUVEAU+GUIDE+DE+LA+TVA.pdf — relevé
  des déductions déposé en fichier XML zippé par « Envoi EDI ».
- **Cahier des charges EDI du relevé des déductions**, version 2.0 du 30/11/2017, avec l'annexe 1 « Correspondance
  balises RD v4.0 » et l'exemple XML de l'annexe 2 (portail de la DGI, page Téléservices Simpl-TVA) :
  https://portail.tax.gov.ma/wps/wcm/connect/c350922d-102e-4f22-bfca-55b499caedec/CAHIER+DES+CHARGES+EDI+ANNEXES.zip —
  balises `DeclarationReleveDeduction`, `identifiantFiscal`, `annee`, `periode`, `regime` (1 mensuel, 2 trimestriel),
  `rd` (`ord`, `num`, `des`, `mht`, `tva`, `ttc`, `refF` avec `if`, `nom`, `ice`, `tx`, `prorata` facultatif,
  `mp/id` : 1 espèces, 2 chèque, 3 prélèvement, 4 virement, 5 effet, 6 compensation, 7 autres, `dpai`, `dfac`) ;
  décimaux avec un point, dates AAAA-MM-JJ, archive zip de 1 Mo au plus. L'archive ne contient pas de schéma XSD.
- **Code général de normalisation comptable** (texte officiel, version scannée) : p. 160 (modèle normal : bilan, CPC,
  ESG, tableau de financement, ETIC), p. 161-162 (« Les masses, les rubriques et les postes qui composent le Bilan sont
  respectivement codifiés par un, deux ou trois chiffres dans les classes 1 à 5 »), p. 163-164 (passif en neuf
  rubriques et trois masses, présenté avant répartition), p. 165-166 (CPC en cascade : exploitation, financier,
  courant, non courant, avant impôts, net).
- **Liste des comptes du CGNC**, édition 2026 publiée par Upsilon Consulting (source secondaire) : 830 comptes des
  classes 1 à 7 chargés dans le plan comptable (migration `20261230100000_comptabilite_tva`, libellés en français ;
  l'arabe et l'anglais reprennent le français pour ces comptes). Les rubriques 18, 24, 25, 46, 48, 49 et 77 absentes
  de l'extraction ; « 24/25 Immobilisations financières » est libellé dans l'application.

### Règles saisies

| Règle | Texte | Application |
|---|---|---|
| Régime de déclaration | CGI art. 108 | Réglage par entreprise : trimestriel par défaut, mensuel au choix ; l'obligation du mensuel (1 000 000 DH) est rappelée, pas calculée |
| Fait générateur | CGI art. 95 | Encaissement par défaut : TVA collectée = part TVA des encaissements validés de la période (au prorata des taux de la facture) + tickets de caisse ; débits sur option : factures moins avoirs de la période + tickets. Annulations comptées en moins dans la période de leur date d'annulation |
| Droit à déduction | CGI art. 101-3° | TVA déductible = part TVA des paiements fournisseurs de la période (au prorata des taux de la facture) + dépenses à TVA récupérable de la période |
| Exclusions | CGI art. 106-I-6° et 106-II | Dépenses de la catégorie « déplacements, missions et réceptions » et paiements en espèces confirmés au-delà du plafond : listés comme non déductibles. Le plafond de 50 000 DH par mois n'est pas contrôlé |
| Prorata | CGI art. 104 | Pourcentage saisi par l'entreprise, appliqué à la TVA déductible ; reporté dans la balise `prorata` du relevé quand il diffère de 100 |
| Crédit de TVA | CGI art. 101-2° | Crédit de la dernière déclaration enregistrée, imputé sur la période suivante |
| Relevé des déductions | CGI art. 112-II, cahier des charges EDI v2.0 | Une ligne par paiement, facture et taux (part payée) ; fichier XML zippé téléchargeable ; IF de l'entreprise obligatoire |

### Écritures

- **Saisie manuelle** (journaux OD, BQ, CA, VT, HA) : équilibre obligatoire, comptes de quatre chiffres ou plus, client
  sur 342x et fournisseur sur 441x ; jamais modifiée ni supprimée, corrigée par une contre-passation (une seule).
- **Déclaration de TVA enregistrée** (journal OD, au dernier jour de la période) : 4455 au débit (TVA collectée),
  34552 au crédit (TVA déductible après prorata), 3456 au crédit (crédit antérieur), 4456 au crédit (TVA due) ou 3456
  au débit (nouveau crédit). Comptes CGNC : 4455 « Etat, TVA facturée », 4456 « Etat, TVA due (suivant
  déclarations) », 3456 « Etat - crédit de TVA (suivant déclaration) », 34552 « Etat - TVA récupérable sur charges ».
- **Clôture** : journal AN au premier jour de l'exercice suivant ; soldes des classes 1 à 5 (par client et par
  fournisseur pour 3421 et 4411) et résultat en 1191 (bénéfice) ou 1199 (perte) ; exercice verrouillé. Réouverture
  réservée à l'administrateur ; une nouvelle clôture ne reprend que les écarts (à-nouveaux complémentaires).

### Choix de l'éditeur, à valider par un expert-comptable

- plan comptable commun à toutes les entreprises (pas de sous-compte propre à une entreprise dans cette version) ;
- TVA collectée sur les encaissements répartie au prorata des taux de la facture ; avoirs non remboursés sans effet en
  régime d'encaissement ;
- ventilation de la TVA déductible : produit stocké ou compte 611x/612x (hors 6126) = achats, le reste = services ;
  immobilisations toujours à zéro (pas de module d'immobilisations) ;
- TVA non déductible (réception, espèces au-delà du plafond, part hors prorata) laissée en 34552 par les écritures
  d'origine : à reclasser en charge par l'expert-comptable ;
- pas de déclaration rectificative : une erreur se régularise sur une période suivante, avec l'expert-comptable ;
- bilan et CPC calculés directement sur les écritures de l'exercice, avec les colonnes « exercice » et « exercice
  précédent » seulement ; la variation de stock se passe par une écriture d'inventaire manuelle avant la clôture ;
- rapprochement bancaire du seul compte 5141 ; pointage automatique sur un montant identique à 7 jours près.

## Stock avancé et commerciaux (vague C, 24/12/2026)

### Textes appliqués (déjà lus, voir « Ventes et stock » plus haut)

| Règle | Texte | Application |
|---|---|---|
| Évaluation des biens fongibles | Loi 9-88 art. 14 (coût moyen ou premier entré, premier sorti) | Coût moyen pondéré inchangé, calculé par produit **et par entrepôt** |
| Coût moyen après chaque entrée | CGNC p. 214-215 | Un transfert sort au coût moyen de l'entrepôt de départ et entre à ce même coût dans l'entrepôt d'arrivée, qui recalcule son coût moyen ; une annulation de transfert fait revenir la marchandise au même coût |
| Pas d'écriture pour les mouvements | Inventaire intermittent (section « Ventes et stock ») | Transferts, entrées et sorties de lots sans écriture comptable ; la valeur totale du stock de l'entreprise ne change pas avec un transfert |

Aucun texte nouveau n'a été lu pour cette vague : elle n'introduit ni taux, ni seuil, ni écriture réglementaire.

### Choix de l'éditeur (pas d'obligation légale générale)

- **Lots et numéros de série** : outil de traçabilité ; le coût reste celui de l'entrepôt (pas de coût par lot). Les
  règles propres à certains secteurs (médicament, denrées alimentaires, etc.) ne sont pas couvertes par cette version.
- **FEFO** (le lot qui expire en premier sort en premier, puis le plus ancien) : proposition à la sortie, modifiable ;
  ce n'est pas une méthode d'évaluation et elle n'a pas d'effet sur le coût.
- **Stock minimum** : alerte quand le total de tous les entrepôts passe sous le seuil saisi sur le produit.
- **Commissions** : calculées sur le HT encaissé (encaissement × HT / TTC de la facture, taux par ligne selon le
  commercial et la famille du produit) ; un encaissement annulé est déduit le mois de son annulation ; le commercial
  est celui du client à la validation de la facture. « Marquer payée » fige le montant **sans écriture comptable** :
  le paiement (salaire, prime ou honoraires) et ses charges sociales et fiscales restent à traiter par la paie ou par
  l'expert-comptable.

## Rapports, délais de paiement et confort (vague D, 24/12/2026)

### Délais de paiement — loi n° 69-21 (texte officiel lu le 24/12/2026)

Source : **Bulletin officiel n° 7204 du 26 doul qiada 1444 (15 juin 2023), pages 5158 à 5162, édition arabe**. Le dahir
n° 1-23-40 du 25 mai 2023 promulgue la loi n° 69-21 modifiant la loi n° 15-95 formant Code de commerce (articles 78-1
à 78-10). Copie PDF fournie par le propriétaire, lue en entier le 24/12/2026. Ce texte remplace les sources
secondaires citées auparavant, dont une se trompait sur le point de départ du délai (voir ci-dessous).

| Article | Ce que dit le texte | Application |
|---|---|---|
| 78-1 | S'applique aux transactions **entre commerçants** ayant leur siège, leur domicile fiscal ou un établissement au Maroc, ainsi qu'aux délégataires de service public et aux établissements publics exerçant une activité commerciale. **Ne s'applique pas** aux personnes dont le chiffre d'affaires annuel est inférieur ou égal à 2 000 000 DH HT. Les conditions de paiement sont communiquées à tout commerçant qui les demande, par un moyen qui prouve la réception. | Le chiffre d'affaires HT du dernier exercice clos se saisit dans *Paramètres › Entreprise* : à 2 000 000 DH ou moins, l'entreprise est indiquée non soumise et aucune amende n'est calculée. Le plafond 60/120 jours reste appliqué à tous les clients et fournisseurs (choix du propriétaire du 24/12/2026) : plus strict que la loi, jamais moins |
| 78-2, al. 1 et 2 | **60 jours à compter de la date d'émission de la facture** à défaut d'accord ; délai convenu : **120 jours au plus** à compter de la date d'émission de la facture | Conforme : l'échéance est égale à la date de la facture plus le délai retenu, 60 jours sans convention, 120 jours au plus avec convention (contrôle en base). Les sources secondaires parlaient de la date de livraison : c'est inexact |
| 78-2, al. 3 | Pour les établissements publics, les délais courent à compter de la constatation du service fait | Case « Établissement public » sur la fiche client. Sur la facture validée, la date du constat du service fait se saisit et recalcule le départ du délai et l'échéance (journalisé). Tant qu'elle manque, l'échéance est provisoire et part de la date de la facture |
| 78-2, al. 4 | La facture est émise au plus tard le dernier jour du mois de la livraison, des travaux ou de la prestation ; émise plus tard, le délai court à compter de la fin de ce mois | Date de livraison ou d'exécution sur la facture (par défaut : date du bon de livraison ou de la réception d'origine). Facture émise après la fin du mois de la livraison : départ du délai à la fin de ce mois |
| 78-2, al. 5 | Transactions périodiques d'un mois au plus : les délais courent à compter du premier jour du mois suivant | Case « Facturation périodique » sur les fiches client et fournisseur : départ le 1er jour du mois qui suit la livraison (ou, à défaut, la facture) |
| 78-2, al. 6 | Par décret, après avis du Conseil de la concurrence, délai pouvant aller jusqu'à **180 jours** pour certains secteurs, sur accord de leurs organisations professionnelles | Référence du décret et délai maximum (121 à 180 jours) déclarés dans *Paramètres › Entreprise* par l'utilisateur, qui coche qu'il en prend la responsabilité ; le contrôle en base suit ce maximum |
| 78-3 | Amende au profit du Trésor : taux directeur de Bank Al-Maghrib à la fin du premier mois de retard, plus **0,85 % par mois ou fraction de mois supplémentaire**, sur le montant TTC impayé dans les délais ; payée spontanément avec la déclaration ; suspendue pour les factures en litige devant le tribunal | Calculée sur les **factures fournisseurs** (l'amende est due par le débiteur) dans *Rapports › Délais de paiement* : chaque mois commencé compte ; taux de Bank Al-Maghrib en vigueur à la fin du premier mois de retard (référentiel fiscal, voir ci-dessous) ; facture « en litige devant le tribunal » exclue ; amende définitive au paiement, amende provisoire sur l'impayé à la fin du trimestre. La lettre de relance client ne cite toujours aucun taux |
| 78-4 | Chiffre d'affaires > 2 000 000 DH HT : **déclaration électronique trimestrielle** avant la fin du mois qui suit chaque trimestre, avec l'état détaillé des factures payées hors délai, visé par le commissaire aux comptes (CA ≥ 50 000 000 DH) ou par un expert-comptable ou comptable agréé (CA < 50 000 000 DH) | État trimestriel préparé dans *Rapports › Délais de paiement* (écran, Excel, CSV) avec les colonnes du texte, la date limite, le visa requis et la sanction encourue. Le dépôt et le paiement se font sur le portail de l'administration |
| 78-6 | Défaut ou retard de déclaration ou de paiement de l'amende : 5 000 DH (CA 2 à 10 M DH), 12 500 DH (10 à 50 M), 50 000 DH (50 à 200 M), 125 000 DH (200 à 500 M), 250 000 DH (> 500 M) ; 5 000 DH par facture manquante ou contradictoire | Information seulement |
| Art. 2 (dispositions transitoires) | Loi applicable aux factures émises à partir du 1er juillet 2023. Amendes et déclarations : CA > 50 M DH dès juillet 2023, CA de 10 à 50 M dès le 1er janvier 2024, CA de 2 à 10 M dès le 1er janvier 2025. Pas d'amende sur les factures émises avant le 1er janvier 2025 d'un montant ≤ 10 000 DH TTC | Appliqué au calcul de l'amende : date d'entrée en vigueur selon la tranche, et pas d'amende sur les factures d'avant le 01/01/2025 de 10 000 DH TTC au plus |

Décision du propriétaire (24/12/2026) inchangée : au-delà de 60 jours et jusqu'à 120, la convention est **scannée et
jointe** (vérifiée puis validée par un membre habilité, 60 jours appliqués en attendant) ou **déclarée** par
l'utilisateur, qui coche qu'il en prend la responsabilité. Une fiche ancienne au-delà de 60 jours sans convention se
voit appliquer 60 jours aux échéances.

Décision du propriétaire (24/12/2026) : « ajoute de 1 à 6 en une fois ». Choix de l'éditeur, à faire confirmer par
l'expert-comptable :
- l'amende et la déclaration portent sur les factures **fournisseurs**, puisque le texte vise le débiteur et demande
  l'identité de l'émetteur de la facture ;
- le champ d'application est apprécié sur le seul chiffre d'affaires de l'entreprise utilisatrice ;
- un trimestre liste les paiements tardifs de ce trimestre, avec leur amende définitive, et les factures échues encore
  impayées à sa fin, avec une amende provisoire comptée jusqu'à cette date ;
- les avoirs validés réduisent le montant restant dû.

Taux directeur de Bank Al-Maghrib (référentiel fiscal, type BAM_POLICY_RATE), dates de réunion du Conseil :
3,00 % au 21/03/2023 ; 2,75 % au 25/06/2024 ; 2,50 % au 17/12/2024 ; 2,25 % en vigueur le 20/03/2025, maintenu jusqu'au
Conseil du 15/12/2026. Sources consultées le 24/12/2026, toutes secondaires : Médias24 (21/03/2023, 25/06/2024 et
22/09/2026), TelQuel (17/12/2024), Le360 (18 et 19/03/2025), Les Afriques (12/2026). Ces taux restent « non vérifiés »
tant que le Super Admin ne les a pas confirmés sur bkam.ma. Un nouveau taux s'ajoute par migration.

### Choix de l'éditeur (pas d'obligation légale générale)

- **Lots et numéros de série** : outil de traçabilité ; le coût reste celui de l'entrepôt (pas de coût par lot). Les
  règles propres à certains secteurs (médicament, denrées alimentaires, etc.) ne sont pas couvertes par cette version.
- **FEFO** (le lot qui expire en premier sort en premier, puis le plus ancien) : proposition à la sortie, modifiable ;
  ce n'est pas une méthode d'évaluation et elle n'a pas d'effet sur le coût.
- **Stock minimum** : alerte quand le total de tous les entrepôts passe sous le seuil saisi sur le produit.
- **Commissions** : calculées sur le HT encaissé (encaissement × HT / TTC de la facture, taux par ligne selon le
  commercial et la famille du produit) ; un encaissement annulé est déduit le mois de son annulation ; le commercial
  est celui du client à la validation de la facture. « Marquer payée » fige le montant **sans écriture comptable** :
  le paiement (salaire, prime ou honoraires) et ses charges sociales et fiscales restent à traiter par la paie ou par
  l'expert-comptable.

## Rapports, délais de paiement et confort (vague D, 24/12/2026)

### Délais de paiement — loi n° 69-21 (sources secondaires, texte du Bulletin officiel non lu)

| Point | Ce que disent les sources consultées | Application |
|---|---|---|
| Texte | Loi n° 69-21 modifiant et complétant la loi n° 15-95 formant Code de commerce, promulguée par le dahir n° 1-23-40, publiée au BO du 15/06/2023 (articles 78-1 et suivants du Code de commerce) | — |
| Délai à défaut d'accord | 60 jours à compter de la date d'exécution de la prestation ou de la livraison | Délai saisi limité à 60 jours sans convention ; une fiche existante au-delà de 60 jours sans convention se voit appliquer 60 jours aux échéances |
| Délai convenu | 120 jours au plus, par accord écrit entre les parties | Au-delà de 60 jours (jusqu'à 120) : convention **scannée et jointe** (vérifiée puis validée par un membre habilité, 60 jours appliqués en attendant) ou **déclarée** par l'utilisateur qui coche qu'il en prend la responsabilité (décision du propriétaire du 24/12/2026) ; jamais plus de 120 jours (contrôle en base) |
| Dérogations sectorielles | Délais différents possibles par décret pour certains secteurs (180 jours au plus, art. 78-2 ; voir la section détaillée d'après le BO n° 7204) | Gérées depuis le 24/12/2026 (PR #19) : référence du décret et délai maximum (121 à 180 jours) déclarés dans *Paramètres › Entreprise* sous la responsabilité de l'utilisateur ; sans décret, 120 jours au plus (contrôle en base) |

Sources consultées le 24/12/2026 (secondaires) : sage.com/fr-ma (« Loi 69-21 sur les délais de paiement : ce qui va
changer »), cms.law (« Réforme des délais de paiements au Maroc »), medias24.com (03/01/2025, délais de paiement),
village-justice.com (articles 46612 et 52375). **À confirmer sur le texte du Bulletin officiel** avant toute
communication commerciale sur la conformité, en particulier le point de départ du délai et les pénalités de retard
(non calculées par l'application ; la lettre de mise en demeure ne cite aucun taux).

### Choix de l'éditeur (pas d'obligation légale générale)

- **Rapports** : chiffre d'affaires = factures validées − avoirs validés + tickets de caisse (même définition que le
  tableau de bord) ; marge = CA HT − coût des sorties de stock de la période au coût moyen pondéré enregistré sur
  chaque mouvement (une prestation sans stock n'a pas de coût) ; ancienneté = reste dû à ce jour selon le retard sur
  l'échéance.
- **Export comptable** : une ligne par ligne d'écriture, avec tiers et code de lettrage, en CSV (séparateur « ; »,
  virgule décimale) ou Excel ; pas de format imposé par l'administration identifié pour cet échange.
- **Relances** : lettres de niveau 1 à 3 sans calcul de pénalités ni d'indemnité de recouvrement.
- **Pièces jointes** : PDF, PNG ou JPEG de 5 Mo au plus, conservés en base de données avec la fiche.
