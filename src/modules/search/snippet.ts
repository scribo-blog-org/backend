/** Fits into a result card whole, even on a phone. */
const WHOLE = 100;
/** More than a card shows; the card itself cuts the end. */
const SNIPPET = 320;
/** How far back the start of a word is looked for. */
const WORD = 24;

export function stripHtml(html: string) {
    return html
        .replace(/<[^>]+>/g, ' ')
        .replace(/&[a-zA-Z0-9#]+;/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * A short text whole; a longer one from the word where the match begins, so the
 * match is always in sight. Near the end it begins earlier, to fill the card.
 */
export function snippetFromMatch(text: string, needle: string) {
    const plain = stripHtml(text);
    const at = needle ? plain.toLowerCase().indexOf(needle) : -1;
    let start = 0;

    if (at > 0 && plain.length > WHOLE) {
        const from = Math.min(at, plain.length - WHOLE);
        const word = plain.lastIndexOf(' ', from - 1) + 1;
        start = from - word <= WORD ? word : from;
    }

    const end = Math.min(plain.length, start + SNIPPET);

    return `${start > 0 ? '…' : ''}${plain.slice(start, end).trim()}${end < plain.length ? '…' : ''}`;
}
