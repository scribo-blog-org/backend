import { ROLE_VALUES } from '../../authz/roles';
import { adminUserQuery, ROLE_RANK } from './users.admin-query';

const NOW = Date.parse('2026-12-23T12:00:00.000Z');

describe('adminUserQuery', () => {
    it('matches everyone without filters', () => {
        expect(adminUserQuery({}, NOW)).toEqual({});
    });

    it('escapes the search text', () => {
        expect(adminUserQuery({ search: ' a.b ' }, NOW)).toEqual({
            $or: [
                { nick_name: { $regex: 'a\\.b', $options: 'i' } },
                { email: { $regex: 'a\\.b', $options: 'i' } },
            ],
        });
    });

    it('keeps only known roles', () => {
        expect(adminUserQuery({ roles: 'admin,boss' }, NOW)).toEqual({
            role: { $in: ['admin'] },
        });
        expect(adminUserQuery({ roles: 'staff' }, NOW)).toEqual({
            role: { $ne: 'user' },
        });
    });

    it('treats a missing flag as not verified', () => {
        expect(adminUserQuery({ verified: 'true' }, NOW)).toEqual({
            is_verified: true,
        });
        expect(adminUserQuery({ verified: 'false' }, NOW)).toEqual({
            is_verified: { $ne: true },
        });
    });

    it('turns periods into dates', () => {
        expect(adminUserQuery({ active: '7', registered: '30' }, NOW)).toEqual({
            last_activity_at: { $gte: new Date('2026-12-16T12:00:00.000Z') },
            created_date: { $gte: new Date('2026-11-23T12:00:00.000Z') },
        });
        expect(adminUserQuery({ active: 'idle' }, NOW)).toEqual({
            last_activity_at: { $lt: new Date('2026-11-23T12:00:00.000Z') },
        });
    });

    it('ranks every role', () => {
        expect([...ROLE_RANK].sort()).toEqual([...ROLE_VALUES].sort());
    });
});
