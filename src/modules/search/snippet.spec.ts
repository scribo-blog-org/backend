import { snippetFromMatch } from './snippet';

const filler = 'word '.repeat(100).trim();

describe('snippetFromMatch', () => {
    it('keeps a short text whole', () => {
        expect(snippetFromMatch('<p>before needle after</p>', 'needle')).toBe(
            'before needle after',
        );
    });

    it('starts a long text at the match and cuts the end', () => {
        const snippet = snippetFromMatch(
            `${filler} Needle ${filler}`,
            'needle',
        );

        expect(snippet.startsWith('…Needle word')).toBe(true);
        expect(snippet.endsWith('…')).toBe(true);
    });

    it('does not begin in the middle of a word', () => {
        expect(
            snippetFromMatch(`${filler} haystack ${filler}`, 'stack'),
        ).toMatch(/^.haystack word/);
    });

    it('begins at the match inside a very long word', () => {
        expect(
            snippetFromMatch(
                `${filler} ${'x'.repeat(60)}needle ${filler}`,
                'needle',
            ),
        ).toMatch(/^.needle word/);
    });

    it('begins earlier when little text follows the match', () => {
        const snippet = snippetFromMatch(`${filler} needle`, 'needle');

        expect(snippet).toMatch(/^.word .* needle$/);
        expect(snippet.length).toBeGreaterThanOrEqual(100);
        expect(snippet.length).toBeLessThan(130);
    });

    it('starts from the beginning when nothing matches', () => {
        expect(snippetFromMatch(filler, 'needle').startsWith('word')).toBe(
            true,
        );
        expect(snippetFromMatch('', 'needle')).toBe('');
    });
});
