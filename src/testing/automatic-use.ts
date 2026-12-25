const AUTOMATIC_USE = [
  /CLAUDE\.md/i,
  /without\s+asking\s+first/i,
  /user['’]s\s+own\s+rules/i,
];

export const automaticUse = (text: string) =>
  AUTOMATIC_USE.filter((pattern) => pattern.test(text));
