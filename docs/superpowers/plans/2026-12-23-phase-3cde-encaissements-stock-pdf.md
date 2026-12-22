# Phase 3, lots C, D, E — encaissements, caisse, stock, écritures, PDF, tableau de bord

> Exécution en ligne (superpowers:executing-plans). Demande du propriétaire (22/12/2026) : « Enchaîner les lots C, D et E,
> en ajoutant la page « Mon compte » au début du lot C ET METS EN LIGNE LE TOUT ».

**Spec :** `docs/superpowers/specs/2026-12-21-erp-saas-maroc-design.md` (§8 phase 3, §9 critères d'acceptation).

## Contraintes globales

- Aucune donnée inventée, aucun bouton mort ; textes visibles en fr, ar (RTL) et en.
- Chaque nouvelle table : `tenant_id`, RLS `tenant_isolation`, GRANT explicites à `erp_app` et `erp_platform`, migrations
  sans nommer le schéma `public`. Écart Prisma vide à la fin de chaque lot.
- Montants en `Decimal(14,2)` calculés avec decimal.js ; arrondi au centime, demi vers le haut (ROUND_HALF_UP).
- Règle fiscale ou comptable : texte officiel lu et cité dans `docs/conformite/registre-reglementaire.md` avant le code.
- Nouvelles permissions : catalogue + rôles par défaut + migration de droits vérifiée par `tests/unit/permission-migrations.test.ts`.
- Test d'abord ; chaîne complète (lint, tsc, vitest, build, e2e, écart Prisma) avant chaque commit de fin de lot.

## Lot C — Mon compte, encaissements, timbre, caisse

Textes lus : CGI 2026 art. 252-I-B (timbre 0,25 % sur les quittances réglées en espèces, exceptions : non-commerçants,
professionnels hors résultat net réel, carburant au détail, tabac au détail) ; art. 193 (amende de 6 % pour un règlement
autrement que par chèque barré, effet, carte, virement… d'une transaction ≥ 20 000 DH entre professionnels).

1. **Mon compte** (`/account`) : nom, langue, changement de mot de passe (mot de passe actuel exigé, les autres sessions
   sont fermées, trace dans le journal). Lien dans le menu utilisateur.
2. **Encaissements** (`payment`, `payment_allocation`, numéro `RG-AAAA-NNNNN` de la séquence `PAYMENT_RECEIPT`) :
   modes ESPÈCES, CHÈQUE, VIREMENT, CARTE, EFFET ; un encaissement couvre une ou plusieurs factures validées du même
   client ; somme des affectations = montant ; jamais plus que le reste dû (TTC − avoirs validés issus de la facture −
   encaissements). Annulation avec motif (jamais de suppression). Reste dû et état (impayée, partielle, réglée) affichés.
3. **Timbre** : encaissement en espèces → timbre = montant × taux de la règle `STAMP_CASH` en vigueur (0,25 %), arrondi au
   centime, payé en plus par le client et enregistré à part ; réglage « exonérée du timbre » par entreprise (motif imposé
   parmi les exceptions de l'art. 252-I-B).
4. **Art. 193** : client société, espèces, facture affectée ≥ 20 000 DH TTC → refus tant que l'utilisateur ne coche pas
   l'avertissement (confirmation tracée).
5. **Caisse** (module `cash`) : caisses ; session ouverte (fond de caisse) → encaissements en espèces obligatoirement
   rattachés à une session ouverte ; sorties (versement en banque, dépense) ; clôture avec montant compté, écart calculé ;
   session clôturée immuable ; une seule session ouverte par caisse.
6. Écrans : `/sales/payments` (liste, nouvel encaissement, reçu imprimable), section « Encaissements » de la facture,
   `/cash` (caisses, sessions, mouvements, clôture), réglage timbre dans le profil de l'entreprise.

## Lot D — Stock (CMUP) et écritures comptables

Textes à lire avant le code : plan comptable CGNC (classes et comptes utilisés), normes de valorisation des stocks (coût
moyen pondéré). Écritures : facture, avoir, encaissement ; contrainte d'équilibre en base ; journaux VT, CA, BQ.
Stock : `stock_level`, `stock_move` (sortie au BL, entrée à l'avoir de retour), CMUP ; test de propriété
`stock_level = Σ stock_move`.

## Lot E — PDF fr/ar et tableau de bord

PDF des devis, commandes, BL, factures, avoirs et reçus en français et en arabe (RTL), mentions de l'art. 145-III ;
tableau de bord calculé sur les données réelles (CA, encaissé, reste dû, stock valorisé).
