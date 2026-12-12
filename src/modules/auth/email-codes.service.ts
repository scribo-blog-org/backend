import { randomInt, timingSafeEqual } from 'crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { EmailVerificationCode } from '../../database/schemas/email-verification.schema';
import { fieldError } from '../../http/http-errors';

export const REGISTER_PURPOSE = 'register';
export const RESET_PURPOSE = 'password_reset';

// The same rules for every purpose: a new code at most once a minute, and
// a code dies after five wrong tries.
export const RESEND_COOLDOWN_SECONDS = 60;
export const MAX_CODE_ATTEMPTS = 5;

export function normalizeEmail(email: string) {
    return String(email || '')
        .trim()
        .toLowerCase();
}

// Sign-up codes made before `purpose` existed have no such field.
function emailFilter(email: string, purpose: string) {
    if (purpose !== REGISTER_PURPOSE) {
        return { email, purpose };
    }
    return {
        email,
        $or: [{ purpose: { $exists: false } }, { purpose }],
    };
}

@Injectable()
export class EmailCodesService {
    constructor(
        @InjectModel(EmailVerificationCode.name)
        private readonly codes: Model<EmailVerificationCode>,
    ) {}

    // Makes a code, saves it, then sends it. One record per email and
    // purpose (unique index): a new code overwrites the previous one, so
    // only the latest email is valid. `createdAt` is reset too, since the
    // TTL and the cooldown count from it.
    async issue(
        rawEmail: string,
        purpose: string,
        send: (code: string) => Promise<unknown>,
    ) {
        const email = normalizeEmail(rawEmail);
        const filter = emailFilter(email, purpose);

        const existing = await this.codes.findOne(filter).lean();
        if (existing?.createdAt) {
            const elapsed = Math.floor(
                (Date.now() - new Date(existing.createdAt).getTime()) / 1000,
            );
            const retryAfter = RESEND_COOLDOWN_SECONDS - elapsed;
            if (retryAfter > 0) {
                throw fieldError(
                    'userEmail',
                    `You can request a new code in ${retryAfter} s`,
                    { retryAfter },
                    HttpStatus.TOO_MANY_REQUESTS,
                );
            }
        }

        const code = randomInt(100000, 1000000).toString();
        // Saved before sending, so an email never carries a code that the
        // server does not know.
        await this.codes.findOneAndUpdate(
            filter,
            {
                $set: {
                    email,
                    purpose,
                    code,
                    attempts: 0,
                    createdAt: new Date(),
                },
            },
            { upsert: true },
        );
        try {
            await send(code);
        } catch (error) {
            // No email went out: drop the code so the cooldown does not
            // block the next try.
            await this.codes.findOneAndDelete(filter);
            throw error;
        }
        return { retryAfter: RESEND_COOLDOWN_SECONDS };
    }

    // Throws on a wrong code and counts the try; the fifth wrong try deletes
    // the code, and the user has to request a new one.
    async verify(rawEmail: string, purpose: string, emailCode: string) {
        const email = normalizeEmail(rawEmail);
        const filter = emailFilter(email, purpose);
        const record = await this.codes.findOne(filter).lean();
        if (!record) {
            throw expiredCodeError();
        }
        if (this.codesMatch(record.code, emailCode)) {
            return email;
        }

        const updated = await this.codes
            .findOneAndUpdate(
                filter,
                { $inc: { attempts: 1 } },
                { returnDocument: 'after' },
            )
            .lean();
        const attempts = updated?.attempts ?? MAX_CODE_ATTEMPTS;
        if (attempts >= MAX_CODE_ATTEMPTS) {
            await this.codes.findOneAndDelete(filter);
            throw expiredCodeError('Too many wrong tries. Request a new code');
        }
        const left = MAX_CODE_ATTEMPTS - attempts;
        throw fieldError(
            'emailCode',
            `Invalid code. ${left} ${left === 1 ? 'try' : 'tries'} left`,
            { attemptsLeft: left },
        );
    }

    delete(rawEmail: string, purpose: string) {
        return this.codes
            .findOneAndDelete(emailFilter(normalizeEmail(rawEmail), purpose))
            .lean();
    }

    private codesMatch(left: string, right: string) {
        const a = Buffer.from(String(left || ''));
        const b = Buffer.from(String(right || ''));
        if (a.length !== b.length) return false;
        return timingSafeEqual(a, b);
    }
}

// `expired: true` tells the page the code is gone, so it clears the boxes
// and offers a new one right away.
function expiredCodeError(message = 'The code has expired. Request a new one') {
    return fieldError('emailCode', message, { expired: true }, HttpStatus.GONE);
}
