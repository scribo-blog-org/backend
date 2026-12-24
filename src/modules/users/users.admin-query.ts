import { DEFAULT_ROLE, ROLE_VALUES, ROLES, type Role } from '../../authz/roles';

const DAY = 24 * 60 * 60 * 1000;

/** Roles from the least to the most powerful, for sorting. */
export const ROLE_RANK: Role[] = [
    ROLES.USER,
    ROLES.AUTHOR,
    ROLES.MODERATOR,
    ROLES.ADMIN,
    ROLES.TECH_ADMIN,
];

export const ADMIN_USER_SORTS = [
    'activity',
    'registered',
    'name',
    'role',
    'posts',
    'followers',
];

/** `idle` is everyone who was not active in the last 30 days. */
export const ADMIN_USER_ACTIVITY = ['1', '7', '30', 'idle'];

export const ADMIN_USER_REGISTERED = ['7', '30', '365'];

export type AdminUserFilters = {
    search?: string;
    roles?: string;
    verified?: string;
    active?: string;
    registered?: string;
};

export function adminUserQuery(
    filters: AdminUserFilters,
    now = Date.now(),
): Record<string, unknown> {
    const query: Record<string, unknown> = {};
    const daysAgo = (days: number) => new Date(now - days * DAY);

    const search = filters.search?.trim();
    if (search) {
        const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        query.$or = [
            { nick_name: { $regex: escaped, $options: 'i' } },
            { email: { $regex: escaped, $options: 'i' } },
        ];
    }

    if (filters.roles === 'staff') {
        query.role = { $ne: DEFAULT_ROLE };
    } else if (filters.roles) {
        const roles = filters.roles
            .split(',')
            .filter((role) => ROLE_VALUES.includes(role as Role));
        if (roles.length) query.role = { $in: roles };
    }

    if (filters.verified) {
        // Old accounts may have no field at all: they are not verified.
        query.is_verified = filters.verified === 'true' ? true : { $ne: true };
    }

    if (filters.active) {
        query.last_activity_at =
            filters.active === 'idle'
                ? { $lt: daysAgo(30) }
                : { $gte: daysAgo(Number(filters.active)) };
    }

    if (filters.registered) {
        query.created_date = { $gte: daysAgo(Number(filters.registered)) };
    }

    return query;
}
