/**
 * Expense categories and their CGNC charge account (plan comptable marocain, checked 23/12/2026 on the chart of
 * accounts published by Upsilon Consulting). Builder's mapping, to be validated by the accountant.
 */
export const EXPENSE_CATEGORIES = {
  RENT: "6131", // Locations et charges locatives
  ELECTRICITY_WATER: "6125", // Achats non stockés de matières et fournitures (eau, électricité)
  FUEL: "6125", // Achats non stockés de matières et fournitures (carburants)
  OFFICE_SUPPLIES: "6125", // Achats non stockés de matières et fournitures (fournitures de bureau)
  MAINTENANCE: "6133", // Entretien et réparations
  INSURANCE: "6134", // Primes d'assurances
  FEES: "6136", // Rémunérations d'intermédiaires et honoraires
  TRANSPORT: "6142", // Transports
  TRAVEL: "6143", // Déplacements, missions et réceptions
  ADVERTISING: "6144", // Publicité, publications et relations publiques
  TELECOM: "6145", // Frais postaux et frais de télécommunications
  BANK_FEES: "6147", // Services bancaires
  TAXES: "6167", // Impôts, taxes et droits assimilés
  SERVICES: "6126", // Achats de travaux, études et prestations de service
} as const;
export type ExpenseCategory = keyof typeof EXPENSE_CATEGORIES;
export const EXPENSE_CATEGORY_KEYS = Object.keys(EXPENSE_CATEGORIES) as ExpenseCategory[];
