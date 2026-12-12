import {
    HttpStatus,
    Injectable,
    InternalServerErrorException,
    UnauthorizedException,
} from '@nestjs/common';
import { ROLE_MANAGEMENT } from '../../authz/role-management';
import { ROLE_PERMISSIONS } from '../../authz/role-permissions';
import type { Actor } from '../../authz/policy';
import { FilesService } from '../../files/files.service';
import { fieldError } from '../../http/http-errors';
import { comparePassword, setPasswordHash } from '../auth/password';
import { passwordChangedEmail } from '../auth/auth-emails';
import { rlog } from '../../infra/rlog';
import { UsersService } from '../users/users.service';
import { MailService } from '../../infra/mail.service';
import { LoggerService } from '../../infra/logger.service';
import { changeOf, compact, textPreview } from '../../infra/log-helpers';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class ProfileService {
    constructor(
        private readonly users: UsersService,
        private readonly files: FilesService,
        private readonly mail: MailService,
        private readonly config: ConfigService,
        private readonly logger: LoggerService,
    ) {}

    withAccessRole(user: Record<string, unknown> | null, actor?: Actor) {
        if (!user) return user;
        const role = actor?.role || (user.role as Actor['role']);
        const data = {
            ...user,
            role,
            permissions: ROLE_PERMISSIONS[role] ?? [],
        } as Record<string, unknown>;
        if (ROLE_MANAGEMENT[role]) {
            data.role_management = ROLE_MANAGEMENT[role];
        } else {
            delete data.role_management;
        }
        return data;
    }

    async get(actor: Actor) {
        const user = await this.users.getById(actor.id, {
            withNotifications: true,
            withSavedPosts: true,
            viewerId: actor.id,
        });
        if (!user) {
            throw new UnauthorizedException('Unauthorized');
        }
        return this.withAccessRole(user as never, actor);
    }

    async edit(
        actor: Actor,
        fields: Record<string, unknown>,
        avatar?: Express.Multer.File,
    ) {
        const stored = await this.users.getById(actor.id);
        if (!stored) {
            throw new UnauthorizedException('Unauthorized');
        }

        if (typeof fields.userNickName === 'string') {
            const owner = await this.users.getByQuery({
                nick_name: fields.userNickName,
            });
            if (owner && String(owner._id) !== actor.id) {
                throw fieldError(
                    'userNickName',
                    'Nick name is already used by another user!',
                    fields.userNickName,
                    HttpStatus.CONFLICT,
                );
            }
        }

        const mongoFields: Record<string, unknown> = {};
        if (fields.userNickName !== undefined)
            mongoFields.nick_name = fields.userNickName;
        if (fields.userDescription !== undefined)
            mongoFields.description = fields.userDescription;
        if (fields.isEmailPublic !== undefined)
            mongoFields.is_email_public = fields.isEmailPublic;
        if (fields.isSavedPostsPublic !== undefined)
            mongoFields.is_saved_posts_public = fields.isSavedPostsPublic;
        if (fields.isLastActivityPublic !== undefined)
            mongoFields.is_last_activity_public = fields.isLastActivityPublic;

        if (avatar || fields.userAvatar === null || fields.userAvatar === '') {
            if (stored && 'avatar' in stored && stored.avatar) {
                await this.files.remove(
                    String((stored as { avatar?: string }).avatar),
                );
            }
            if (avatar) {
                const url = await this.files.saveImage(
                    avatar,
                    'avatar',
                    actor.id,
                    'userAvatar',
                );
                if (!url) {
                    throw new InternalServerErrorException(
                        'Error to upload image to storage!',
                    );
                }
                mongoFields.avatar = url;
            } else {
                mongoFields.avatar = null;
            }
        }

        const result = await this.users.updateById(actor.id, mongoFields);

        const before = stored as unknown as Record<string, unknown>;
        const changes = compact([
            'nick_name' in mongoFields
                ? changeOf('nick_name', before.nick_name, mongoFields.nick_name)
                : null,
            'description' in mongoFields &&
            String(before.description ?? '') !==
                String(mongoFields.description ?? '')
                ? {
                      field: 'description',
                      from: textPreview(before.description, 80),
                      to: textPreview(mongoFields.description, 80),
                  }
                : null,
            'is_email_public' in mongoFields
                ? changeOf(
                      'is_email_public',
                      before.is_email_public,
                      mongoFields.is_email_public,
                  )
                : null,
            'is_saved_posts_public' in mongoFields
                ? changeOf(
                      'is_saved_posts_public',
                      before.is_saved_posts_public,
                      mongoFields.is_saved_posts_public,
                  )
                : null,
            'is_last_activity_public' in mongoFields
                ? changeOf(
                      'is_last_activity_public',
                      before.is_last_activity_public,
                      mongoFields.is_last_activity_public,
                  )
                : null,
            'avatar' in mongoFields
                ? {
                      field: 'avatar',
                      to: mongoFields.avatar
                          ? before.avatar
                              ? 'changed'
                              : 'added'
                          : before.avatar
                            ? 'removed'
                            : null,
                  }
                : null,
        ]).filter((item) => item.field !== 'avatar' || item.to !== null);
        if (changes.length) {
            await this.logger.action('update_profile', actor, { changes });
        }
        return this.withAccessRole(result as never, actor);
    }

    async readNotifications(actor: Actor) {
        const user = await this.users.getById(actor.id, {
            withNotifications: true,
        });
        if (!user) {
            throw new UnauthorizedException('Unauthorized');
        }
        const result = await this.users.markNotificationsRead(actor.id);
        return {
            notifications: (result as { notifications?: unknown } | null)
                ?.notifications,
        };
    }

    async changePassword(
        actor: Actor,
        input: {
            currentPassword: string;
            newPassword: string;
            newPasswordConfirm: string;
        },
    ) {
        if (input.newPassword !== input.newPasswordConfirm) {
            throw fieldError('newPasswordConfirm', 'Passwords do not match');
        }
        if (input.currentPassword === input.newPassword) {
            throw fieldError(
                'newPassword',
                'The new password must be different from the current one',
            );
        }
        const user = await this.users.getById(actor.id, { withPassword: true });
        if (!user) {
            throw new UnauthorizedException('Unauthorized');
        }
        if (!user.password) {
            throw fieldError(
                'currentPassword',
                'This account cannot change its password',
            );
        }
        if (!(await comparePassword(input.currentPassword, user.password))) {
            throw fieldError(
                'currentPassword',
                'Current password is incorrect',
            );
        }
        await this.users.updateById(actor.id, {
            password: setPasswordHash(input.newPassword),
        });
        // Every other device signs in again; the one that changed it stays.
        await this.users.deleteSessions(actor.id, {
            keepSessionId: actor.sessionId,
        });
        await this.logger.action('password_change', actor, {
            sessions_closed: true,
        });
        if (user.email) {
            const origin = this.config.get<string>('FRONTEND_ORIGIN');
            const settingsUrl = origin
                ? `${String(origin).replace(/\/$/, '')}/settings?tab=sessions`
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
                rlog.error('Failed to send password change email', { error });
            }
        }
    }
}
