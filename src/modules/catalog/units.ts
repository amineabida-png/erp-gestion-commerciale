/** Units of measure offered for products (labels translated under "units.<KEY>"). */
export const UNITS = ["UNIT", "KG", "G", "T", "L", "ML", "M", "M2", "M3", "HOUR", "DAY", "PACKAGE"] as const;
export type Unit = (typeof UNITS)[number];
