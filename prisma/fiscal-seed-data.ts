// Fiscal referential seed — every rule is UNVERIFIED until a Moroccan chartered accountant validates it
// against the official text (spec §7). Sources below are the SECONDARY sources read on 2026-12-21;
// the notes name the official text to read. No 7 % or 14 % VAT rate is seeded (contested; added only after verification).
const VAT_SOURCE = "https://nexora-expertise.ma/articles/tva-maroc-2026-taux-regimes-declaration-remboursement";
const VAT_NOTE = "Source secondaire. À vérifier : CGI 2026 art. 98 à 100 et note circulaire DGI n° 737 (https://www.tax.gov.ma/).";
const label = (fr: string, ar: string, en: string) => ({ fr, ar, en });

export const FISCAL_SEED = {
  vat: [
    { code: "VAT_20", kind: "VAT", ratePercent: "20", label: label("TVA 20 %", "الضريبة على القيمة المضافة 20%", "VAT 20%"), effectiveFrom: "2026-01-01", status: "UNVERIFIED", sourceRef: "CGI art. 98-100 (taux normal) — source secondaire", sourceUrl: VAT_SOURCE, notes: VAT_NOTE },
    { code: "VAT_10", kind: "VAT", ratePercent: "10", label: label("TVA 10 %", "الضريبة على القيمة المضافة 10%", "VAT 10%"), effectiveFrom: "2026-01-01", status: "UNVERIFIED", sourceRef: "CGI art. 99 (taux réduit, convergence LF 2024 n° 55-23) — source secondaire", sourceUrl: VAT_SOURCE, notes: VAT_NOTE },
    { code: "VAT_EXEMPT", kind: "VAT", ratePercent: "0", label: label("Exonéré (0 %)", "معفى (0%)", "Exempt (0%)"), effectiveFrom: "2026-01-01", status: "UNVERIFIED", sourceRef: "CGI art. 91-92 (exonérations) — source secondaire", sourceUrl: VAT_SOURCE, notes: VAT_NOTE },
  ],
  stamp: [
    { code: "STAMP_CASH", ratePercent: "0.25", appliesTo: "CASH_PAYMENT", effectiveFrom: "2026-01-01", status: "UNVERIFIED", sourceRef: "CGI art. 252 (droit de timbre proportionnel sur paiement en espèces) — source secondaire", sourceUrl: "https://leseco.ma/maroc/la-nouvelle-vie-du-timbre-de-0-25.html", notes: "Source secondaire. À vérifier : taux, assiette et exonérations (CGI 2026 art. 250 et 252)." },
  ],
  mentions: [
    ["seller_identity", "SELLER", true],
    ["seller_ice", "SELLER", true],
    ["seller_if", "SELLER", true],
    ["seller_rc", "SELLER", true],
    ["seller_tp", "SELLER", true],
    ["buyer_identity", "BUYER_B2B", true],
    ["buyer_ice", "BUYER_B2B", true],
    ["invoice_number", "DOCUMENT", true],
    ["invoice_date", "DOCUMENT", true],
    ["lines_detail", "DOCUMENT", true],
    ["vat_by_rate", "DOCUMENT", true],
    ["payment_terms", "DOCUMENT", true],
  ].map(([key, appliesTo, required]) => ({
    key: key as string,
    labelKey: `fiscal.mentions.${key}`,
    appliesTo: appliesTo as string,
    required: required as boolean,
    status: "UNVERIFIED" as const,
    sourceRef: "CGI art. 145 (mentions obligatoires des factures) — source secondaire",
    sourceUrl: "https://facturio.ma/blog/mentions-obligatoires-facture-maroc-article-145-cgi",
    notes: "Source secondaire. À vérifier : CGI 2026 art. 145-III et loi 69-21 pour les délais de paiement.",
  })),
} as const;
