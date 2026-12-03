// Temporary date-rule exception for the designated test account.
export function isJurnalTestAccount(nis: string, username: string) {
  return nis === "123123123" && username === "test";
}
