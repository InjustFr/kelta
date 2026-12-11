export function sanitizePaste(text: string): string {
  const out: string[] = [];
  for (const ch of text) {
    out.push(ch);
    const tail = out.slice(-6).join('');
    if (tail === '\x1b[200~' || tail === '\x1b[201~') out.length -= 6;
  }
  // C0 controls (except tab, LF, CR), DEL and C1 controls (U+009B is a one-character CSI) become spaces so a pasted ESC or ^C cannot drive the program (CVE-2026-26982).
  // eslint-disable-next-line no-control-regex -- matching control bytes is the point
  return out.join('').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g, ' ');
}

export function needsPasteConfirmation(text: string, bracketedPaste: boolean, enabled: boolean): boolean {
  if (!enabled || bracketedPaste) return false;
  return /[\r\n]/.test(text.replace(/[\r\n]+$/, ''));
}
