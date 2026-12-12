import {
    HttpStatus,
    Injectable,
    InternalServerErrorException,
} from '@nestjs/common';
import { MailService } from '../../infra/mail.service';
import { FilesService } from '../../files/files.service';
import { DEFAULT_ROLE } from '../../authz/roles';
import { LoggerService } from '../../infra/logger.service';
import { fieldError } from '../../http/http-errors';
import { UsersService } from '../users/users.service';
import {
    EmailCodesService,
    normalizeEmail,
    REGISTER_PURPOSE,
} from './email-codes.service';
import { signUpCodeEmail } from './auth-emails';
import { setPasswordHash } from './password';
import { AuthService } from './auth.service';

@Injectable()
export class RegisterService {
    constructor(
        private readonly users: UsersService,
        private readonly codes: EmailCodesService,
        private readonly mail: MailService,
        private readonly files: FilesService,
        private readonly auth: AuthService,
        private readonly logger: LoggerService,
    ) {}

    async requestVerificationCode(userEmail: string) {
        const normalized = normalizeEmail(userEmail);
        const user = await this.users.getByQuery({ email: normalized });
        if (user) {
            throw fieldError(
                'userEmail',
                'User with this email is already exists!',
                userEmail,
                HttpStatus.CONFLICT,
            );
        }

        return this.codes.issue(normalized, REGISTER_PURPOSE, (code) =>
            this.mail.sendEmail({
                to: normalized,
                subject: `${code} is your Scribo verification code`,
                html: signUpCodeEmail(code),
            }),
        );
    }

    async confirmEmailCode(userEmail: string, emailCode: string) {
        await this.codes.verify(userEmail, REGISTER_PURPOSE, emailCode);
        return true;
    }

    private async register(input: {
        userNickName: string;
        userDescription?: string;
        userPassword: string;
        avatar?: Express.Multer.File;
        userEmail: string;
    }) {
        if (await this.users.getByQuery({ email: input.userEmail })) {
            throw fieldError(
                'userEmail',
                'User with this email is exists',
                input.userEmail,
                HttpStatus.CONFLICT,
            );
        }
        if (await this.users.getByQuery({ nick_name: input.userNickName })) {
            throw fieldError(
                'userNickName',
                'This nick name is already taken',
                input.userNickName,
                HttpStatus.CONFLICT,
            );
        }

        const user = await this.users.create({
            nick_name: input.userNickName,
            password: setPasswordHash(input.userPassword),
            description: input.userDescription,
            email: input.userEmail,
        });
        if (!user) {
            throw new InternalServerErrorException('Failed to create user');
        }

        let avatarUrl: string | null = null;
        if (input.avatar && user) {
            avatarUrl = await this.files.saveImage(
                input.avatar,
                'avatar',
                String(user._id),
                'userAvatar',
            );
            if (!avatarUrl) {
                throw new InternalServerErrorException(
                    'Error to upload avatar image',
                );
            }
            await this.users.updateById(String(user._id), {
                avatar: avatarUrl,
            });
        }

        await this.logger.log({
            type: 'register',
            message: `User ${user.nick_name} has registered`,
            data: {
                user: user._id,
                user_nick: user.nick_name,
                user_role: DEFAULT_ROLE,
            },
        });

        return { ...user, avatar: avatarUrl };
    }

    async registerByEmail(input: {
        userNickName: string;
        userDescription?: string;
        userPassword: string;
        avatar?: Express.Multer.File;
        userEmail: string;
        emailCode: string;
    }) {
        await this.confirmEmailCode(input.userEmail, input.emailCode);
        const user = await this.register(input);
        await this.codes.delete(input.userEmail, REGISTER_PURPOSE);
        return user;
    }

    async registerByGoogle(input: {
        userNickName: string;
        userDescription?: string;
        userPassword: string;
        avatar?: Express.Multer.File;
        googleToken: string;
    }) {
        const email = await this.auth.emailFromGoogleToken(input.googleToken);
        if (!email) {
            throw fieldError(
                'googleToken',
                'Google token is invalid',
                input.googleToken,
            );
        }
        return this.register({ ...input, userEmail: email });
    }
}
