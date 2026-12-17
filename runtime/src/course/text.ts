/**
 * The width of a label as the page's font (Inter) draws it, estimated per
 * character from its glyph widths, on the generous side: a box sized by it
 * holds its text. The page still squeezes a line that comes out wider.
 */
export function textWidth(text: string, size: number, bold = false): number {
  let em = 0;
  for (const c of text) {
    if (/[ilj.,:;'!|]/.test(c)) em += 0.3;
    else if (/[ frt()[\]{}\-/"`]/.test(c)) em += 0.4;
    else if (/[mwMW@%]/.test(c)) em += 0.9;
    else if (/[A-Z]/.test(c)) em += 0.7;
    else if (/[0-9]/.test(c)) em += 0.62;
    else if (/[_<>=+~#&*?$]/.test(c)) em += 0.62;
    else em += 0.58;
  }
  return em * size * (bold ? 1.06 : 1);
}

/** A label broken into lines no wider than `max`, at spaces (or anywhere, for a word too long). */
export function wrapText(text: string, max: number, size: number, bold = false): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter((w) => w !== '')) {
    const tried = line === '' ? word : `${line} ${word}`;
    if (textWidth(tried, size, bold) <= max) {
      line = tried;
      continue;
    }
    if (line !== '') lines.push(line);
    // A word wider than a line on its own is cut.
    let rest = word;
    while (textWidth(rest, size, bold) > max && rest.length > 1) {
      let cut = rest.length - 1;
      while (cut > 1 && textWidth(rest.slice(0, cut), size, bold) > max) cut--;
      lines.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    line = rest;
  }
  if (line !== '') lines.push(line);
  return lines.length === 0 ? [''] : lines;
}

/** The widest of the lines. */
export function linesWidth(lines: string[], size: number, bold = false): number {
  return Math.max(0, ...lines.map((line) => textWidth(line, size, bold)));
}
