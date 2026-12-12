import {
    emailCode,
    emailLayout,
    emailParagraph,
    escapeHtml,
} from '../../infra/email-layout';

// Codes live for 10 minutes: see the TTL on EmailVerificationCode.createdAt.
const CODE_LIFETIME = '10 minutes';

export function signUpCodeEmail(code: string) {
    return emailLayout({
        title: 'Confirm your email',
        content: [
            emailParagraph(
                'Enter this code on the Scribo sign-up page to confirm your email address.',
            ),
            emailCode(code),
            emailParagraph(
                `The code works for ${CODE_LIFETIME}. If you did not try to sign up, ignore this email.`,
                true,
            ),
        ].join(''),
        footer: 'This email was sent because this address was used to sign up.',
    });
}

export function passwordResetCodeEmail({
    code,
    nickName,
}: {
    code: string;
    nickName?: string | null;
}) {
    return emailLayout({
        title: 'Reset your password',
        content: [
            emailParagraph(
                `${escapeHtml(nickName || 'Hello')}, enter this code on the Scribo password reset page to choose a new password.`,
            ),
            emailCode(code),
            emailParagraph(
                `The code works for ${CODE_LIFETIME}. If you did not ask to reset your password, ignore this email: your password stays the same.`,
                true,
            ),
        ].join(''),
        footer: 'This email was sent because a password reset was requested.',
    });
}

export function passwordChangedEmail({
    nickName,
    settingsUrl,
}: {
    nickName?: string | null;
    settingsUrl?: string;
}) {
    return emailLayout({
        title: 'Your password was changed',
        content: [
            emailParagraph(
                `${escapeHtml(nickName || 'Hello')}, the password of your Scribo account was just changed and all sessions were signed out.`,
            ),
            emailParagraph(
                'If this was not you, reset your password again right away and check your active sessions.',
                true,
            ),
        ].join(''),
        button: { url: settingsUrl, label: 'Open sessions' },
        footer: 'This email was sent automatically after a password change.',
    });
}
