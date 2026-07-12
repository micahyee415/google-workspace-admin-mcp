import { randomInt } from "node:crypto";

const LOWER = "abcdefghijkmnpqrstuvwxyz";
const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const DIGIT = "23456789";
const SYM = "!@#$%^&*-_+=";

function pick(set: string): string { return set[randomInt(set.length)]; }

/** 20-char temp with at least one of each class; ambiguous chars excluded. */
export function generateTempPassword(): string {
  const all = LOWER + UPPER + DIGIT + SYM;
  const chars = [pick(LOWER), pick(UPPER), pick(DIGIT), pick(SYM)];
  while (chars.length < 20) chars.push(pick(all));
  // Fisher-Yates shuffle with crypto randomness
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}
