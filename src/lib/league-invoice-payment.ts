export function invoicePaymentInstructions(
  instructions: string,
  bank: { accountName?: string; sortCode?: string; accountNumber?: string },
) {
  const accountName = bank.accountName?.trim().replace(/\s+/g, " ") ?? "";
  const sortCode = bank.sortCode?.replace(/[\s-]/g, "") ?? "";
  const accountNumber = bank.accountNumber?.replace(/\s/g, "") ?? "";
  if (!accountName && !bank.sortCode?.trim() && !bank.accountNumber?.trim()) return instructions;

  if (!accountName || accountName.length > 180) throw new Error("Enter the bank account name as registered with the bank.");
  if (!/^\d{6}$/.test(sortCode)) throw new Error("Enter a six-digit sort code.");
  if (!/^\d{8}$/.test(accountNumber)) throw new Error("Enter an eight-digit account number.");

  const details = [
    "Bank transfer",
    `Account name: ${accountName}`,
    `Sort code: ${sortCode.match(/../g)!.join("-")}`,
    `Account number: ${accountNumber}`,
  ].join("\n");
  return instructions ? `${details}\n\n${instructions}` : details;
}
