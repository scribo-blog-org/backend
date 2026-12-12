import {
    emailLayout,
    emailParagraph,
    escapeHtml,
} from '../../infra/email-layout';

function row(label: string, value: unknown) {
    return `
                  <tr>
                    <td style="padding:8px 0;color:#787774;font-size:13px;width:120px;vertical-align:top;">${escapeHtml(label)}</td>
                    <td style="padding:8px 0;color:#111;font-size:14px;">${escapeHtml(value || '—')}</td>
                  </tr>`;
}

export function loginAlertTemplate({
    nickName,
    device,
    location,
    ip,
    time,
    settingsUrl,
}: {
    nickName?: string | null;
    device?: string;
    location?: string;
    ip?: string;
    time: string;
    settingsUrl?: string;
}) {
    return emailLayout({
        title: 'New sign-in',
        content: [
            emailParagraph(
                `${escapeHtml(nickName || 'Hello')}, someone just signed in to your Scribo account. If this was not you, end the session in settings and change your password.`,
            ),
            `
                <table width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px 0;">
                  ${row('When', time)}
                  ${row('Where', location)}
                  ${row('Device', device)}
                  ${row('IP', ip)}
                </table>`,
        ].join(''),
        button: { url: settingsUrl, label: 'Open sessions' },
        footer: 'This email was sent automatically for every new sign-in.',
    });
}
