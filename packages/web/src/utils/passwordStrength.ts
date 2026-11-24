export function evaluatePasswordStrength(password: string): {
  score: number;
  label: string;
} {
  if (password.length < 8) {
    return { score: 1, label: 'Mindestens 8 Zeichen erforderlich' };
  }
  let score = 2;
  if (password.length >= 12) score += 1;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 1;
  if (/[0-9]/.test(password) || /[^A-Za-z0-9]/.test(password)) score += 1;

  if (score >= 5) return { score, label: 'Exzellente Studio-Passphrase' };
  if (score >= 4) return { score, label: 'Hohe Passwortsicherheit' };
  return { score, label: 'Solide (12+ Zeichen empfohlen)' };
}
