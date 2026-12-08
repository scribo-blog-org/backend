import { Injectable, Logger } from '@nestjs/common';
import { LoggerService } from '../../infra/logger.service';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import webpush from 'web-push';

import { PushSubscription } from '../../database/schemas/push-subscription.schema';
import { Session } from '../../database/schemas/session.schema';

export type PushPayload = {
    title: string;
    body: string;
    url: string;
    tag?: string;
    icon?: string;
};

export type SubscriptionInput = {
    endpoint: string;
    keys: { p256dh: string; auth: string };
};

@Injectable()
export class PushService {
    private readonly logger = new Logger(PushService.name);
    private readonly publicKey: string;
    private readonly enabled: boolean;
    private readonly origin: string;

    constructor(
        @InjectModel(PushSubscription.name)
        private readonly subscriptions: Model<PushSubscription>,
        @InjectModel(Session.name)
        private readonly sessions: Model<Session>,
        config: ConfigService,
        private readonly appLogger: LoggerService,
    ) {
        this.origin = (
            config.get<string>('API_ORIGIN')?.trim() ||
            config.get<string>('FRONTEND_ORIGIN')?.trim() ||
            ''
        ).replace(/\/+$/, '');
        this.publicKey = config.get<string>('VAPID_PUBLIC_KEY')?.trim() ?? '';
        const privateKey = config.get<string>('VAPID_PRIVATE_KEY')?.trim();
        const subject =
            config.get<string>('VAPID_SUBJECT')?.trim() ||
            config.get<string>('FRONTEND_ORIGIN')?.trim();

        this.enabled = Boolean(this.publicKey && privateKey && subject);
        if (this.enabled) {
            webpush.setVapidDetails(subject!, this.publicKey, privateKey!);
        } else {
            this.logger.warn(
                'VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY or VAPID_SUBJECT is not set, push notifications are disabled',
            );
        }
    }

    avatarUrl(value?: string | null) {
        if (!value) return undefined;
        if (/^https?:\/\//.test(value)) return value;
        if (value.startsWith('/') && this.origin) {
            return `${this.origin}${value}`;
        }
        return undefined;
    }

    getPublicKey() {
        return this.enabled ? this.publicKey : null;
    }

    async subscribe(
        userId: string,
        input: SubscriptionInput,
        userAgent?: string,
        sessionId?: string | null,
    ) {
        const hasSession = Boolean(
            sessionId && Types.ObjectId.isValid(sessionId),
        );
        await this.subscriptions.findOneAndUpdate(
            { endpoint: input.endpoint },
            {
                $set: {
                    user: new Types.ObjectId(userId),
                    p256dh: input.keys.p256dh,
                    auth: input.keys.auth,
                    user_agent: userAgent?.slice(0, 300),
                    ...(hasSession
                        ? { session: new Types.ObjectId(sessionId!) }
                        : {}),
                },
                ...(hasSession ? {} : { $unset: { session: '' } }),
            },
            { upsert: true },
        );
    }

    async unsubscribe(userId: string, endpoint: string) {
        await this.subscriptions.deleteOne({
            endpoint,
            user: new Types.ObjectId(userId),
        });
    }

    async hasSubscription(userId: string, endpoint: string) {
        return Boolean(
            await this.subscriptions.exists({
                endpoint,
                user: new Types.ObjectId(userId),
            }),
        );
    }

    async sendToUser(userId: string, payload: PushPayload) {
        if (!this.enabled) return;

        const owner = new Types.ObjectId(userId);
        const liveSessions = await this.sessions
            .find({
                $or: [{ user: owner }, { user: userId }],
                expiresAt: { $gt: new Date() },
            })
            .select('_id')
            .lean();

        // Signed out everywhere: nothing may reach this user's devices.
        if (!liveSessions.length) {
            await this.subscriptions.deleteMany({ user: owner });
            return;
        }

        const liveIds = new Set(liveSessions.map((item) => String(item._id)));
        const found = await this.subscriptions.find({ user: owner }).lean();
        const rows = [];
        for (const row of found) {
            // Its login session ended (logout, revoke, expiry, restore).
            if (row.session && !liveIds.has(String(row.session))) {
                await this.subscriptions.deleteOne({ _id: row._id });
                continue;
            }
            rows.push(row);
        }
        const body = JSON.stringify(payload);

        await Promise.all(
            rows.map(async (row) => {
                try {
                    await webpush.sendNotification(
                        {
                            endpoint: row.endpoint,
                            keys: { p256dh: row.p256dh, auth: row.auth },
                        },
                        body,
                        { TTL: 60 * 60 * 24 },
                    );
                } catch (error: unknown) {
                    const status = (error as { statusCode?: number })
                        .statusCode;
                    if (status === 404 || status === 410) {
                        await this.subscriptions.deleteOne({ _id: row._id });
                        return;
                    }
                    void this.appLogger.externalFailed('push', error);
                    this.logger.warn(
                        `Push to ${userId} failed: ${
                            error instanceof Error ? error.message : error
                        }`,
                    );
                }
            }),
        );
    }
}
