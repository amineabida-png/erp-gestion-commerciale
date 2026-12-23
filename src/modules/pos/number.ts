/** Number of a till ticket: TK-{register}-{fiscal year}-{6 digits}. Shared by the server and the sales device. */
export const ticketNumber = (registerCode: string, year: number, seq: number) => `TK-${registerCode}-${year}-${String(seq).padStart(6, "0")}`;
