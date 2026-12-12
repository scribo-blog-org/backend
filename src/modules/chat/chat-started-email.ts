import {
    emailLayout,
    emailParagraph,
    escapeHtml,
} from '../../infra/email-layout';

export function chatStartedEmailTemplate({
    recipientNickName,
    initiatorNickName,
    messagesUrl,
}: {
    recipientNickName?: string | null;
    initiatorNickName?: string | null;
    messagesUrl: string;
}) {
    return emailLayout({
        title: 'Someone started a conversation with you',
        content: [
            emailParagraph(
                `${escapeHtml(recipientNickName || 'Hello')}, user <strong>${escapeHtml(initiatorNickName || 'Scribo')}</strong> started a chat with you on Scribo.`,
            ),
            emailParagraph(
                'Open messages to read the conversation and reply.',
                true,
            ),
        ].join(''),
        button: { url: messagesUrl, label: 'Open chat' },
        footer: 'This email was sent automatically when a new chat was created.',
    });
}
