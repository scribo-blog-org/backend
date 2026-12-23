import { NotFoundException } from '@nestjs/common';
import type { Actor } from '../../authz/policy';
import { UsersService } from './users.service';

const hidden = {
    _id: 'hidden',
    nick_name: 'hidden',
    email: 'hidden@example.com',
    password: 'hash',
    role: 'user',
    is_email_public: false,
    follows: [] as string[],
    followers: [] as string[],
};
const open = {
    ...hidden,
    _id: 'open',
    nick_name: 'open',
    email: 'open@example.com',
    is_email_public: true,
};

const as = (id: string, role = 'user') =>
    ({
        id,
        email: null,
        nick_name: id,
        role,
        sessionId: null,
    }) as unknown as Actor;

const lean = <T>(value: T) => ({ lean: async () => value });

function build(stored: any[] = [hidden, open]) {
    const byId = (id: string) => stored.find((user) => user._id === id) ?? null;
    const users = {
        find: () => lean(stored),
        findOne: (query: { nick_name?: string; email?: { $regex: string } }) =>
            lean(
                stored.find((user) =>
                    query.email
                        ? new RegExp(query.email.$regex, 'i').test(user.email)
                        : user.nick_name === query.nick_name,
                ) ?? null,
            ),
        findById: (id: string) => lean(byId(id)),
        findByIdAndUpdate: (id: string) => lean(byId(id)),
    };
    return new UsersService(
        users as never,
        { deleteMany: async () => undefined } as never,
        {} as never,
        {} as never,
        {} as never,
        { action: async () => undefined } as never,
        { sendNotification: async () => undefined } as never,
    );
}

const emails = (users: object[]) =>
    users.map((user) => ('email' in user ? user.email : undefined));

describe('hidden email in public responses', () => {
    it('is absent from the list for guests and other users', async () => {
        const service = build();
        for (const viewerId of [undefined, 'open']) {
            const list = await service.getUsers({ viewerId });
            expect(list[0]).not.toHaveProperty('email');
            expect(emails(list)).toEqual([undefined, open.email]);
        }
    });

    it('stays in the list for the owner', async () => {
        const list = await build().getUsers({ viewerId: 'hidden' });
        expect(emails(list)).toEqual([hidden.email, open.email]);
    });

    it('follows the same rule for a single profile', async () => {
        const service = build();
        for (const viewerId of [undefined, 'open']) {
            expect(
                await service.getByNickName('hidden', viewerId),
            ).not.toHaveProperty('email');
        }
        expect(await service.getByNickName('hidden', 'hidden')).toHaveProperty(
            'email',
            hidden.email,
        );
        expect(await service.getByNickName('open')).toHaveProperty(
            'email',
            open.email,
        );
        await expect(service.getByNickName('nobody')).rejects.toThrow(
            NotFoundException,
        );
    });

    it('is absent for the followed user and kept for the follower', async () => {
        const viewer = {
            ...hidden,
            _id: 'viewer',
            email: 'viewer@example.com',
        };

        const followed = await build([hidden, viewer]).follow(
            'hidden',
            as('viewer'),
        );
        expect(followed.followed).not.toHaveProperty('email');
        expect(followed.follower).toHaveProperty('email', viewer.email);

        const unfollowed = await build([
            hidden,
            { ...viewer, follows: ['hidden'] },
        ]).unfollow('hidden', as('viewer'));
        expect(unfollowed.followed).not.toHaveProperty('email');
        expect(unfollowed.follower).toHaveProperty('email', viewer.email);
    });
});

describe('hidden email for internal code and admins', () => {
    it('stays in the lookups that sign-in and mail use', async () => {
        const service = build();
        const found = [
            await service.getById('hidden'),
            await service.getByQuery(
                { nick_name: 'hidden' },
                { withPassword: true },
            ),
            await service.findByEmailInsensitive(hidden.email),
            await service.updateById('hidden', {}),
        ];
        for (const user of found) {
            expect(user).toHaveProperty('email', hidden.email);
        }
    });

    it('stays in the answer to an admin action', async () => {
        const admin = as('admin', 'tech_admin');
        const id = '64b000000000000000000001';
        const service = build([{ ...hidden, _id: id }]);
        expect(await service.setVerified(id, true, admin)).toHaveProperty(
            'email',
            hidden.email,
        );
        expect(await service.updateRole(id, 'author', admin)).toHaveProperty(
            'email',
            hidden.email,
        );
    });
});
