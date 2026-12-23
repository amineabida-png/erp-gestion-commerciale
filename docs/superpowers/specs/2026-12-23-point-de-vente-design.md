# Point de vente (phase 4) : conception

Statut : découpage approuvé par le client le 2026-12-23 (« JE VALIDE MAIS TRAVAILLES SUR F1 ET F2 EN UNE SEULE FOIS »).
Spécification mère : `docs/superpowers/specs/2026-12-21-erp-saas-maroc-design.md` (§ 10 ter : « point de vente : écran
tactile, codes-barres, tickets anonymes, phase dédiée juste après la phase 3 »).

## Intention

Vendre au comptoir vite, à des particuliers anonymes. On scanne ou on touche un article, on encaisse, on imprime un ticket.
Le stock, la caisse et la comptabilité se mettent à jour sans autre saisie. Le client choisit **pour chaque caisse** si
elle peut continuer à vendre quand internet coupe.

- **Objectifs** : écran tactile, lecture des codes-barres (une douchette agit comme un clavier), paiement en espèces,
  par carte ou mixte, rendu de monnaie, timbre de 0,25 % sur les espèces, ticket 80 mm, annulation motivée, ticket
  transformé en facture sur demande, mode hors connexion au choix de chaque caisse.
- **Non-objectifs** : terminal de paiement intégré (la carte est passée sur le TPE de la banque et seulement
  enregistrée), tiroir-caisse piloté, balance, fidélité, plusieurs entrepôts suivis.
- **Anti-objectifs** : un numéro de ticket en double ou un trou dans la suite pour une caisse en ligne ; un ticket
  compté deux fois après une synchronisation ; une vente faite hors connexion perdue en silence.

## Textes lus (CGI 2026, version DGI, 23/12/2026)

- **Art. 145-III, dernier alinéa** : « Lorsqu'il s'agit de vente de produits ou de marchandises par les entreprises à des
  particuliers, le ticket de caisse peut tenir lieu de facture. » Mentions minimales : a) date de l'opération ;
  b) identification du vendeur ; c) désignation du produit ; d) quantité et prix de vente avec mention, le cas échéant,
  de la TVA.
- **Art. 145-IX** : les assujettis doivent se doter d'un système informatique de facturation répondant aux critères
  techniques fixés par l'administration, par voie réglementaire selon les secteurs : **point ouvert** (aucun texte
  d'application lu).
- **Art. 211** : conservation dix ans des doubles des tickets de caisse.
- **Art. 252-I-B** : timbre de 0,25 % sur les tickets de caisse réglés en espèces (déjà appliqué aux reçus).
- **Art. 193** : l'amende vise les transactions ≥ 20 000 DH **entre professionnels**. Le ticket anonyme est une vente à
  un particulier : aucun blocage. La facture tirée d'un ticket pour une entreprise ≥ 20 000 DH payée en espèces affiche
  l'avertissement existant.

## Approches considérées

1. **Ticket dans les tables des documents de vente** (`sales_document` de type TICKET) : rejeté, ces documents exigent
   un client et passent par brouillon puis validation ; un ticket anonyme naît validé.
2. **Tables dédiées aux tickets + application installable avec file locale (retenue)** : `pos_ticket` et ses lignes,
   même moteur de totaux que les factures, une file des ventes dans le navigateur pour le mode hors connexion.
3. **Application de bureau séparée** (Electron) : rejetée, une seconde base de code à distribuer et à mettre à jour.

## Conception

### Caisses et modes
- `cash_register.offline_allowed` (faux par défaut), modifiable par qui peut modifier une caisse.
- **Caisse en ligne** : le serveur numérote chaque ticket dans la transaction ; sans réseau, l'écran bloque la vente.
- **Caisse hors connexion autorisée** : la session ouverte est liée au **premier poste** qui ouvre l'écran de vente
  (`cash_session.pos_device_id`, identifiant aléatoire gardé par le navigateur). Le poste numérote lui-même ses tickets
  à partir du compteur que le serveur lui donne, les garde dans une file locale et les envoie dès que le réseau le
  permet, dans l'ordre. Un autre poste est refusé ; un responsable peut « libérer le poste » (audité).
- Ouverture et clôture de session : en ligne uniquement. La clôture est refusée tant que le poste lié a des tickets non
  envoyés (le poste l'affiche ; le serveur ne peut pas les voir, il vérifie la continuité au moment de la réception).

### Numérotation
Une série par caisse et par exercice : `TK-{CODE CAISSE}-{AAAA}-{NNNNNN}` (table `pos_ticket_sequence`). Le serveur
n'accepte un numéro venu d'un poste que s'il est exactement le suivant attendu ; un ticket déjà reçu (même identifiant)
renvoie le résultat déjà enregistré. *Décision de l'éditeur : une série continue par caisse, à confirmer par
l'expert-comptable (l'art. 145-III exige une série continue, il n'interdit pas plusieurs séries).*

### Montants
Prix des produits HT, **même moteur `computeTotals` que les factures** (TVA par taux sur le total). L'écran affiche le
prix TTC indicatif de chaque article et le total TTC du ticket. Une facture tirée d'un ticket reprend les mêmes lignes et
retombe exactement sur les mêmes totaux. Paiement : part espèces + part carte = TTC ; timbre = part espèces × taux du
référentiel (sauf exception déclarée par l'entreprise), payé en plus ; rendu = reçu − (espèces + timbre).

### Effets d'un ticket (une transaction)
- **Caisse** : mouvement `POS_SALE` (espèces + timbre).
- **Stock** : sortie `POS_SALE` des produits stockés de l'entrepôt suivi, au coût moyen. Si le stock ne suffit pas, la
  vente n'est jamais refusée (l'article est dans la main du client) : on sort ce qui reste et la ligne garde la
  quantité manquante ; la page Stock liste ces manques jusqu'à ce qu'un responsable les marque régularisés.
- **Comptabilité** (journal CA) : 5161 au débit (espèces + timbre), 5141 au débit (carte), 7111 / 7124 au crédit (HT),
  4455 (TVA) et 4457 (timbre) au crédit. *Choix à valider par l'expert-comptable.*
- **Annulation** (en ligne, motif obligatoire, impossible si le ticket est facturé) : retour en stock à la valeur de
  sortie, remboursement `POS_REFUND` depuis la session ouverte de la même caisse, contre-passation datée du jour.

### Ticket transformé en facture
Facture validée (série FA) pour un client choisi, lignes et totaux identiques, mode de paiement du ticket, lien
`sales_document.pos_ticket_id`. Elle ne génère **pas** d'écriture de vente (déjà passée par le ticket) et elle est réglée
d'office (reste dû nul). Pas d'avoir sur une telle facture : on annule le ticket avant sa facturation.

### Hors connexion (technique)
- Manifeste d'application et service worker limité à `/pos` : page en réseau d'abord avec repli sur le cache, fichiers
  statiques de Next en cache.
- Au chargement en ligne, le poste télécharge le catalogue de vente (produits actifs, prix, codes-barres, TVA), le
  profil du vendeur pour le ticket, le taux du timbre et le compteur de la caisse ; il les garde dans IndexedDB.
- File IndexedDB des tickets ; envoi à `POST /api/pos/tickets` (un ticket à la fois, dans l'ordre, nouvel essai
  périodique). Le ticket s'imprime depuis les données locales avec le même composant que la page d'impression.
- Sécurité : la copie locale ne contient ni client ni donnée personnelle ; la session de connexion habituelle s'applique.

### Droits et écrans
- Droits `pos.tickets.view`, `pos.tickets.create`, `pos.tickets.cancel`, `pos.tickets.invoice`, dans le module
  « caisse » ; accordés aux rôles par défaut (caissier : vendre et voir ; responsables : tout) et aux entreprises
  existantes par migration.
- Écrans : `/pos` (vente, plein écran), `/pos/tickets` (liste, filtres caisse/date), `/pos/tickets/[id]` (détail,
  annuler, facturer, imprimer), `/print/pos/[id]` (ticket 80 mm), réglage « hors connexion » sur la fiche caisse,
  manques de stock sur `/inventory`. fr / ar (RTL) / en.
- Tableau de bord : le chiffre d'affaires inclut les tickets non annulés ; les factures tirées d'un ticket ne sont pas
  comptées deux fois.

## Laissé au constructeur
Le découpage des tâches, les noms exacts, la mise en page de l'écran tactile, la fréquence des nouveaux essais d'envoi.

## Limites connues (à dire au client)
- Si les données du navigateur sont effacées avant l'envoi, les tickets non envoyés sont perdus : le trou est visible
  dans la suite du poste et la clôture doit être faite par un responsable après « libérer le poste ».
- Art. 145-IX : critères techniques des systèmes de facturation non publiés ou non lus ; à suivre.
