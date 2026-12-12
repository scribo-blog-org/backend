import {
    emailLayout,
    emailParagraph,
    textToHtml,
} from '../../infra/email-layout';

export function supportEmailTemplate({
    title,
    intro,
    message,
    url,
    buttonLabel = 'Open request',
}: {
    title: string;
    intro: string;
    message?: string;
    url?: string | null;
    buttonLabel?: string;
}) {
    const quote = message
        ? `<div style="margin:0 0 16px 0;padding:12px 16px;background:#f0f2f5;border-radius:6px;color:#333;font-size:14px;line-height:1.5;">${textToHtml(message)}</div>`
        : '';

    return emailLayout({
        title,
        lang: 'ru',
        content: emailParagraph(textToHtml(intro)) + quote,
        button: { url, label: buttonLabel },
    });
}
