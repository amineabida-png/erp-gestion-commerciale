# Vague C — Stock avancé et commerciaux (conception, 24/12/2026)

Plan validé : vagues A à D, vague C = étapes 5 et 6. Choix de l'éditeur notés « (choix) ».

## Entrepôts
- L'entrepôt principal (réglage existant) reste l'entrepôt par défaut du point de vente, des saisies et des documents.
- Bon de livraison et bon de réception : l'entrepôt se choisit à la validation (principal proposé). Les mouvements gardent
  l'entrepôt ; l'annulation remet le stock là où il est sorti.
- Saisie d'entrée et inventaire : entrepôt au choix.
- Transferts (TR-AAAA-00001) : brouillon → expédié (sortie de l'entrepôt de départ au coût moyen) → reçu (entrée dans
  l'entrepôt d'arrivée avec la valeur sortie). Un transfert expédié non reçu peut être annulé : la marchandise revient
  dans l'entrepôt de départ avec la même valeur. Pas d'écriture comptable (même compte de stock 3111) (choix).
- Coût moyen pondéré tenu par produit et par entrepôt (déjà le cas en base).
- Stock minimum sur la fiche produit, comparé au total de tous les entrepôts (choix) ; alertes sur l'écran du stock et
  au tableau de bord.
- Valorisation : total par entrepôt et filtre par entrepôt.

## Lots et numéros de série
- Fiche produit : suivi « aucun », « par lot » ou « par numéro de série » ; modifiable seulement à stock nul.
- Lot : numéro unique par produit, date d'expiration facultative ; quantité par entrepôt. Numéro de série = lot de
  quantité 1 (quantités entières, un numéro ne peut pas être deux fois en stock).
- Entrées (saisie, réception, retour) : lot obligatoire pour un produit suivi. Sorties (livraison, transfert,
  inventaire) : lot choisi ; à la livraison la répartition FEFO (premier expiré, premier sorti) est proposée et
  modifiable. Point de vente : FEFO automatique.
- Traçabilité : écran des lots (expirés, expirant sous 30 jours) et mouvements par lot (BL, BR, ticket, transfert).
- La valeur reste au coût moyen du produit dans l'entrepôt (pas de coût par lot) (choix).

## Commerciaux
- Le commercial de la facture = commercial de la fiche client, figé à la validation de la facture.
- Taux de commission : par commercial et famille, par commercial, par famille (ordre de priorité) ; sinon 0.
- Commission sur l'encaissé HT : chaque encaissement affecté à une facture du commercial, ramené au HT (HT/TTC de la
  facture) et réparti sur les familles des lignes au prorata du HT ; annulation d'encaissement déduite au mois de
  l'annulation. Les avoirs non remboursés n'ont pas d'effet (choix).
- Objectifs mensuels (CA HT facturé), taux de réalisation, CA encaissé HT, commission.
- État à payer par commercial et par mois, imprimable ; « marquer comme payée » fige le montant. Pas d'écriture
  comptable (la commission est payée avec la paie) (choix).
- Un commercial sans droit de gestion ne voit que ses propres chiffres.
