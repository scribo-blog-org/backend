import { rlog } from '../../infra/rlog';
import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MailService } from '../../infra/mail.service';
import { LoggerService } from '../../infra/logger.service';
import { fieldError } from '../../http/http-errors';
import { UsersService } from '../users/users.service';
import {
    EmailCodesService,
    normalizeEmail,
    RESET_PURPOSE,
} from './email-codes.service';
import { setPasswordHash } from './password';
import { passwordChangedEmail, passwordResetCodeEmail } from './auth-emails';

@Injectable()
export class PasswordResetService {
    constructor(
        private readonly users: UsersService,
        private readonly codes: EmailCodesService,
        private readonly mail: MailService,
        private readonly config: ConfigService,
        private readonly logger: LoggerService,
    ) {}

    // Says plainly when no account has the email: sign-up already tells
    // whether an email is taken, so hiding it here protects nothing.
    async request(email: string) {
        const normalized = normalizeEmail(email);
        const user = await this.users.findByEmailInsensitive(normalized, {
            withPassword: true,
        });
        if (!user?.email) {
            throw fieldError(
                'userEmail',
                'No account uses this email',
                email,
                HttpStatus.NOT_FOUND,
            );
        }

        const userEmail = user.email;
        const result = await this.codes.issue(
            normalized,
            RESET_PURPOSE,
            (code) =>
                this.mail.sendEmail({
                    to: userEmail,
                    subject: `${code} is your Scribo password reset code`,
                    html: passwordResetCodeEmail({
                        code,
                        nickName: user.nick_name,
                    }),
                }),
        );
        await this.logger.log({
            type: 'password_reset_request',
            message: `Password reset requested for ${user.nick_name ?? user._id}`,
            data: {
                user: user._id,
                user_nick: user.nick_name ?? null,
                user_role: user.role ?? null,
            },
        });
        return result;
    }

    async confirm(email: string, emailCode: string) {
        await this.codes.verify(email, RESET_PURPOSE, emailCode);
    }

    async reset(input: {
        userEmail: string;
        emailCode: string;
        newPassword: string;
        newPasswordConfirm: string;
    }) {
        if (input.newPassword !== input.newPasswordConfirm) {
            throw fieldError('newPasswordConfirm', 'Passwords do not match');
        }
        const normalized = await this.codes.verify(
            input.userEmail,
            RESET_PURPOSE,
            input.emailCode,
        );
        const user = await this.users.findByEmailInsensitive(normalized, {
            withPassword: true,
        });
        if (!user) {
            throw fieldError('userEmail', 'No account uses this email');
        }
        await this.users.updateById(String(user._id), {
            password: setPasswordHash(input.newPassword),
        });
        await this.users.deleteSessions(String(user._id));
        await this.codes.delete(normalized, RESET_PURPOSE);
        await this.logger.log({
            type: 'password_reset',
            message: `Password reset for ${user.nick_name ?? user._id}`,
            data: {
                user: user._id,
                user_nick: user.nick_name ?? null,
                user_role: user.role ?? null,
                sessions_closed: true,
            },
        });
        if (user.email) {
            const settingsUrl = this.config.get<string>('FRONTEND_ORIGIN')
                ? `${String(this.config.get('FRONTEND_ORIGIN')).replace(/\/$/, '')}/settings?tab=sessions`
                : '';
            try {
                await this.mail.sendEmail({
                    to: user.email,
                    subject: 'Your Scribo password was changed',
                    html: passwordChangedEmail({
                        nickName: user.nick_name,
                        settingsUrl,
                    }),
                });
            } catch (error) {
                rlog.error('Failed to send password change email', {
                    error: error,
                });
            }
        }
    }
}
