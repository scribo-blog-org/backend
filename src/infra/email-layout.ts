/**
 * The one frame every Scribo email uses: grey page, white card, title,
 * content, optional button, footer. Inline styles and tables only, since
 * mail clients drop <style> and modern layout.
 */

export function escapeHtml(value: unknown) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

/** Escaped text with its line breaks kept. */
export function textToHtml(text: unknown) {
    return escapeHtml(text).replace(/\n/g, '<br/>');
}

export function emailParagraph(html: string, muted = false) {
    return `<p style="margin:0 0 16px 0;color:${muted ? '#555' : '#333'};font-size:${muted ? 14 : 15}px;line-height:1.5;">${html}</p>`;
}

/** A one-time code, large and spaced so it reads and copies easily. */
export function emailCode(code: string) {
    return `
                <table width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 20px 0;">
                  <tr>
                    <td align="center" style="padding:16px;background:#f0f2f5;border-radius:8px;font-family:'Courier New',Courier,monospace;font-size:30px;font-weight:700;letter-spacing:8px;color:#111;">
                      ${escapeHtml(code)}
                    </td>
                  </tr>
                </table>`;
}

export function emailLayout({
    title,
    content,
    button,
    footer,
    lang = 'en',
}: {
    title: string;
    /** Trusted HTML: escape anything user-made before passing it in. */
    content: string;
    button?: { url?: string | null; label: string };
    footer?: string;
    lang?: string;
}) {
    const buttonRow = button?.url
        ? `<tr>
              <td align="center" style="padding-top:4px;">
                <a href="${escapeHtml(button.url)}" style="display:inline-block;padding:10px 16px;background:#191919;color:#ffffff;border-radius:8px;text-decoration:none;font-size:13px;font-weight:500;">
                  ${escapeHtml(button.label)}
                </a>
              </td>
            </tr>`
        : '';

    return `
<!doctype html>
<html lang="${escapeHtml(lang)}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#f6f6f6;">
    <table width="100%" cellpadding="0" cellspacing="0">
      <tr>
        <td align="center" style="padding:24px 12px;">
          <table width="100%" style="max-width:520px;background:#ffffff;border-radius:8px;padding:24px;font-family:Arial,Helvetica,sans-serif;">
            <tr>
              <td>
                <h2 style="margin:0 0 12px 0;color:#111;">${escapeHtml(title)}</h2>
                ${content}
              </td>
            </tr>
            ${buttonRow}
            <tr>
              <td style="padding-top:24px;">
                <p style="margin:0;padding-top:16px;border-top:1px solid #eaeaea;color:#777;font-size:12px;line-height:1.5;">Scribo Blog${footer ? `<br/>${escapeHtml(footer)}` : ''}</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>
`;
}
