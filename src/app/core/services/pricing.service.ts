import { Injectable } from '@angular/core';

import { Devis, Facture, Journee, Presta } from '../models';

/**
 * Moteur de prix — source unique de toute la logique chiffrée (devis, factures,
 * récapitulatif). Pur et sans état : reproduit fidèlement les règles de calcul
 * de l'application d'origine (frais au km, réductions, arrondis, arrhes 30 %…).
 */
@Injectable({ providedIn: 'root' })
export class PricingService {
  /** Total d'une ligne (quantité × prix, frais au km, réduction, arrondi). */
  lineTotal(presta: Presta): number {
    if (presta.qte === '?') return 0;
    const qte = Number(presta.qte);
    const prix = presta.prix ?? 0;
    let total = prix * qte;
    if (presta.kilorly) {
      // Frais au km, aller/retour : tous les km sont facturés dès le 1er
      // (plus aucun km offert), quel que soit le type de déplacement.
      total = qte * 2 * prix;
    }
    if (presta.reduc) total -= (total * presta.reduc) / 100;
    if (Number.isInteger(prix) || presta.kilorly) total = Math.floor(total);
    return total;
  }

  /** Prix unitaire (réduction appliquée, sans multiplier par la quantité). */
  unitPrice(presta: Presta): number {
    if (presta.qte === '?') return 0;
    let prix = presta.prix ?? 0;
    if (presta.reduc) prix -= (prix * presta.reduc) / 100;
    if (Number.isInteger(presta.prix ?? 0) || presta.kilorly) prix = Math.floor(prix);
    return prix;
  }

  /** Libellé du total d'une ligne : '', « Offert » ou « 120€ ». */
  lineLabel(presta: Presta): string {
    if (presta.qte === '?') return '';
    const total = this.lineTotal(presta);
    if (total === 0) return 'Offert';
    return `${total}${total < 100 ? ',00' : ''}€`;
  }

  /** Total d'un ensemble de prestations (lignes à quantité positive). */
  total(prestas: Presta[]): number {
    let sum = 0;
    for (const presta of prestas) {
      if (presta.qte !== '?' && Number(presta.qte) > 0) sum += this.lineTotal(presta);
    }
    return Math.floor(sum);
  }

  /**
   * Montant des arrhes (30 %).
   * - S'il y a un (ou des) forfait(s) mariée : 30 % de leur somme (quantités
   *   comprises), comme avant.
   * - `fallbackToTotal` et à défaut de forfait mariée (côté devis) : 30 % du
   *   prix d'UNE SEULE prestation — la plus chère si plusieurs types de
   *   prestations sont présents — sans jamais multiplier par la quantité.
   */
  arrhes(prestas: Presta[], fallbackToTotal = false): number {
    let sum = 0;
    for (const presta of prestas) {
      if (presta.bride && presta.qte !== '?' && Number(presta.qte) > 0) {
        sum += this.lineTotal(presta);
      }
    }
    if (sum !== 0) sum = 0.3 * sum;
    else if (fallbackToTotal) sum = 0.3 * this.maxUnitPrice(prestas);
    return Math.floor(sum);
  }

  /** Prix unitaire (réduction appliquée) le plus élevé parmi les lignes actives. */
  private maxUnitPrice(prestas: Presta[]): number {
    let max = 0;
    for (const presta of prestas) {
      if (presta.qte === '?' || Number(presta.qte) <= 0) continue;
      const unit = this.unitPrice(presta);
      if (unit > max) max = unit;
    }
    return max;
  }

  /** Montant encaissé pour une facture (solde, réel, ou somme des lignes). */
  factureSold(facture: Facture): number {
    if (facture.realsold && facture.realsold !== 0) return facture.realsold;
    if (facture.solde) return facture.solde;
    let sum = 0;
    for (const presta of facture.prestas) sum += this.lineTotal(presta);
    return Math.floor(sum);
  }

  /** Total déjà payé sur une journée (toutes factures). */
  paid(journee: Journee): number {
    let sum = 0;
    for (const facture of journee.factures) {
      if (facture.solde) sum += this.factureSold(facture);
      else for (const presta of facture.prestas) sum += this.lineTotal(presta);
    }
    return sum;
  }


  // --- Modèle « moi uniquement » --------------------------------------------
  // On ne raisonne plus qu'en MES montants. Une éventuelle part prestataire est
  // purement informative et n'entre JAMAIS dans mes totaux.

  /** Dernier devis = base de tous les calculs (récap, facture, planning). */
  lastDevis(journee: Journee): Devis | undefined {
    const list = journee.devisList;
    if (list && list.length) return list[list.length - 1];
    return journee.devis;
  }

  /** Une ligne est confiée à un prestataire (drapeau renfort ou intitulé). */
  isProvider(presta: Presta): boolean {
    return presta.renfort === true || (presta.nom ?? '').includes('renfort');
  }

  /** Mes lignes (hors prestataire). */
  myPrestas(prestas: Presta[]): Presta[] {
    return prestas.filter((p) => !this.isProvider(p));
  }

  /** Au moins une prestation est confiée à un prestataire. */
  hasProvider(prestas: Presta[]): boolean {
    return prestas.some((p) => this.isProvider(p));
  }

  /** Mon total = somme de MES lignes uniquement. */
  myTotal(prestas: Presta[]): number {
    return this.total(this.myPrestas(prestas));
  }

  /** Montant informatif revenant au prestataire (jamais dans mes calculs). */
  providerTotal(prestas: Presta[]): number {
    return this.total(prestas.filter((p) => this.isProvider(p)));
  }

  /** Mon total pour la journée = total de mes lignes du dernier devis. */
  myShare(journee: Journee): number {
    return this.myTotal(this.lastDevis(journee)?.prestas ?? []);
  }
}
