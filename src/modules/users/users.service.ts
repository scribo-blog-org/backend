import {
    ConflictException,
    ForbiddenException,
    Injectable,
    NotFoundException,
    OnModuleInit,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { canManageRole } from '../../authz/policy';
import type { Actor } from '../../authz/policy';
import { DEFAULT_ROLE, type Role } from '../../authz/roles';
import { LoggerService } from '../../infra/logger.service';
import { NotificationsService } from '../notifications/notifications.service';
import { parsePagination, paginationMeta } from '../../http/pagination';
import { Post } from '../../database/schemas/post.schema';
import { PostComment } from '../../database/schemas/post-comment.schema';
import { Session } from '../../database/schemas/session.schema';
import { User } from '../../database/schemas/user.schema';
import {
    adminUserQuery,
    ROLE_RANK,
    type AdminUserFilters,
} from './users.admin-query';
import {
    AppLog,
    DIAGNOSTIC_LOG_TYPES,
} from '../../database/schemas/log.schema';

type UserLean = {
    _id: Types.ObjectId;
    nick_name: string;
    email: string;
    password?: string;
    role: Role;
    avatar?: string;
    is_verified?: boolean;
    is_email_public?: boolean;
    is_saved_posts_public?: boolean;
    is_last_activity_public?: boolean;
    last_activity_at?: Date;
    saved_posts?: unknown[];
    follows: unknown[];
    followers: unknown[];
    notifications?: unknown[];
};

@Injectable()
export class UsersService implements OnModuleInit {
    constructor(
        @InjectModel(User.name) private readonly users: Model<User>,
        @InjectModel(Session.name) private readonly sessions: Model<Session>,
        @InjectModel(Post.name) private readonly posts: Model<Post>,
        @InjectModel(PostComment.name)
        private readonly comments: Model<PostComment>,
        @InjectModel(AppLog.name) private readonly logs: Model<AppLog>,
        private readonly logger: LoggerService,
        private readonly notificationsService: NotificationsService,
    ) {}

    async onModuleInit() {
        await this.users.collection.updateMany(
            {
                $or: [
                    { last_activity_at: { $exists: false } },
                    { last_activity_at: null },
                ],
            },
            [{ $set: { last_activity_at: '$created_date' } }],
        );
        await this.users.updateMany(
            { is_last_activity_public: { $exists: false } },
            { $set: { is_last_activity_public: true } },
        );
    }

    sanitize(
        user: UserLean | null,
        options: {
            withPassword?: boolean;
            withSavedPosts?: boolean;
            withNotifications?: boolean;
            viewerId?: string;
        } = {},
    ) {
        if (!user) return null;
        const copy = { ...user } as UserLean;
        if (!options.withPassword) delete copy.password;
        if (options.withSavedPosts === false) {
            delete copy.saved_posts;
        } else if (
            options.withSavedPosts !== true &&
            copy.is_saved_posts_public === false
        ) {
            delete copy.saved_posts;
        }
        if (!options.withNotifications) delete copy.notifications;
        const isOwner =
            options.viewerId && String(copy._id) === options.viewerId;
        if (!isOwner && copy.is_last_activity_public === false) {
            delete copy.last_activity_at;
        }
        return copy;
    }

    /**
     * A user as another person may see it. `sanitize` keeps a hidden email,
     * since sign-in, mail and admin code need it; responses that anyone can
     * get go through here.
     */
    private presentTo(user: UserLean | null, viewerId?: string) {
        const copy = this.sanitize(user, { viewerId });
        if (!copy) return null;
        if (copy.is_email_public === false && String(copy._id) !== viewerId) {
            const { email: _email, ...rest } = copy;
            return rest;
        }
        return copy;
    }

    async getById(
        id: string,
        options?: {
            withPassword?: boolean;
            withNotifications?: boolean;
            withSavedPosts?: boolean;
            viewerId?: string;
        },
    ) {
        const user = await this.users.findById(id).lean<UserLean>();
        return this.sanitize(user, options);
    }

    async getByQuery(
        query: Record<string, unknown>,
        options?: { withPassword?: boolean; viewerId?: string },
    ) {
        const user = await this.users.findOne(query).lean<UserLean>();
        return this.sanitize(user, options);
    }

    async getByNickName(nickName: string, viewerId?: string) {
        const user = await this.users
            .findOne({ nick_name: nickName })
            .lean<UserLean>();
        if (!user) {
            throw new NotFoundException('User not found');
        }
        return this.presentTo(user, viewerId);
    }

    async getUsers(params: {
        nick_name?: string;
        email?: string;
        role?: string;
        is_verified?: string;
        _id?: string | string[];
        viewerId?: string;
    }) {
        const query: Record<string, unknown> = {};

        if (params.nick_name) {
            query.nick_name = params.nick_name;
        }
        if (params.email) {
            query.email = params.email;
        }
        if (params.role) {
            query.role = params.role;
        }
        if (params.is_verified) {
            query.is_verified = params.is_verified;
        }
        if (params._id !== undefined) {
            const ids = (Array.isArray(params._id) ? params._id : [params._id])
                .map(String)
                .filter(Boolean);
            query._id = { $in: ids };
        }

        const users = await this.users.find(query).lean<UserLean[]>();
        return users.map((user) => this.presentTo(user, params.viewerId)!);
    }

    /**
     * One page of user ids in the order of a value that is not stored on the
     * user as is. `null` when the list can be sorted by a plain field.
     */
    private async adminSortedIds(
        sort: string | undefined,
        query: Record<string, unknown>,
        direction: 1 | -1,
        skip: number,
        limit: number,
    ): Promise<Types.ObjectId[] | null> {
        if (sort === 'role' || sort === 'followers') {
            const rows = await this.users.aggregate<{ _id: Types.ObjectId }>([
                { $match: query },
                {
                    $project: {
                        value:
                            sort === 'role'
                                ? { $indexOfArray: [ROLE_RANK, '$role'] }
                                : { $size: { $ifNull: ['$followers', []] } },
                    },
                },
                { $sort: { value: direction, _id: direction } },
                { $skip: skip },
                { $limit: limit },
            ]);
            return rows.map((row) => row._id);
        }

        if (sort === 'posts') {
            const [users, counts] = await Promise.all([
                this.users
                    .find(query)
                    .select('_id')
                    .sort({ _id: direction })
                    .lean<{ _id: Types.ObjectId }[]>(),
                this.posts.aggregate<{ _id: Types.ObjectId; n: number }>([
                    { $group: { _id: '$author', n: { $sum: 1 } } },
                ]),
            ]);
            const posts = new Map(
                counts.map((row) => [String(row._id), row.n]),
            );
            const count = (id: Types.ObjectId) => posts.get(String(id)) ?? 0;
            return users
                .map((user) => user._id)
                .sort((a, b) => (count(a) - count(b)) * direction)
                .slice(skip, skip + limit);
        }

        return null;
    }

    async adminList(
        params: AdminUserFilters & {
            page?: number;
            limit?: number;
            sort?: string;
            order?: string;
        },
    ) {
        const { page, limit, skip } = parsePagination(params, 20);
        const query = adminUserQuery(params);

        const sortField =
            params.sort === 'registered'
                ? 'created_date'
                : params.sort === 'name'
                  ? 'nick_name'
                  : 'last_activity_at';
        const defaultOrder = params.sort === 'name' ? 'asc' : 'desc';
        const direction = (params.order ?? defaultOrder) === 'asc' ? 1 : -1;
        const day = 24 * 60 * 60 * 1000;
        const now = Date.now();

        const sortedIds = await this.adminSortedIds(
            params.sort,
            query,
            direction,
            skip,
            limit,
        );

        const [found, total, everyone, active24h, active7d, new7d] =
            await Promise.all([
                this.users
                    .find(sortedIds ? { _id: { $in: sortedIds } } : query)
                    .select('-password -notifications -saved_posts')
                    .sort({ [sortField]: direction, _id: direction })
                    // Case-insensitive only for names; dates keep the default
                    // collation so their indexes still apply.
                    .collation(
                        params.sort === 'name'
                            ? { locale: 'en', strength: 2 }
                            : { locale: 'simple' },
                    )
                    .skip(sortedIds ? 0 : skip)
                    .limit(limit)
                    .lean<UserLean[]>(),
                this.users.countDocuments(query),
                this.users.estimatedDocumentCount(),
                this.users.countDocuments({
                    last_activity_at: { $gte: new Date(now - day) },
                }),
                this.users.countDocuments({
                    last_activity_at: { $gte: new Date(now - 7 * day) },
                }),
                this.users.countDocuments({
                    created_date: { $gte: new Date(now - 7 * day) },
                }),
            ]);

        const byId = new Map(found.map((user) => [String(user._id), user]));
        const items = sortedIds
            ? sortedIds.flatMap((id) => byId.get(String(id)) ?? [])
            : found;
        const ids = items.map((user) => user._id);

        const lastActionRows = await Promise.all(
            ids.map((id) =>
                this.logs
                    .findOne({
                        'data.user': { $in: [id, String(id)] },
                        type: { $nin: DIAGNOSTIC_LOG_TYPES },
                    })
                    .sort({ date_time: -1 })
                    .select('type message date_time data')
                    .lean(),
            ),
        );
        const lastActions = new Map(
            ids.map((id, index) => [String(id), lastActionRows[index]]),
        );

        const [postCounts, commentCounts] = await Promise.all([
            this.posts.aggregate<{ _id: Types.ObjectId; n: number }>([
                { $match: { author: { $in: ids } } },
                { $group: { _id: '$author', n: { $sum: 1 } } },
            ]),
            this.comments.aggregate<{ _id: Types.ObjectId; n: number }>([
                { $match: { author: { $in: ids } } },
                { $group: { _id: '$author', n: { $sum: 1 } } },
            ]),
        ]);
        const posts = new Map(
            postCounts.map((row) => [String(row._id), row.n]),
        );
        const comments = new Map(
            commentCounts.map((row) => [String(row._id), row.n]),
        );

        return {
            items: items.map((user) => ({
                ...user,
                followers_count: user.followers?.length ?? 0,
                posts_count: posts.get(String(user._id)) ?? 0,
                comments_count: comments.get(String(user._id)) ?? 0,
                last_action: lastActions.get(String(user._id)) ?? null,
            })),
            pagination: paginationMeta(page, limit, total),
            summary: {
                total: everyone,
                active_24h: active24h,
                active_7d: active7d,
                new_7d: new7d,
            },
        };
    }

    async setVerified(userId: string, verified: boolean, actor: Actor) {
        if (!Types.ObjectId.isValid(userId)) {
            throw new NotFoundException('User not found');
        }
        const user = await this.users.findById(userId).lean<UserLean>();
        if (!user) {
            throw new NotFoundException('User not found');
        }
        if (Boolean(user.is_verified) === verified) {
            throw new ConflictException(
                verified ? 'User is already verified' : 'User is not verified',
            );
        }

        const result = await this.users
            .findByIdAndUpdate(
                user._id,
                { is_verified: verified },
                { returnDocument: 'after' },
            )
            .lean<UserLean>();
        await this.logger.action(
            'update_verified',
            actor,
            {
                updated_user: user._id,
                target_nick: user.nick_name,
                verified,
            },
            `User ${actor.nick_name} ${verified ? 'verified' : 'unverified'} user ${user.nick_name}`,
        );
        return this.sanitize(result);
    }

    async follow(userId: string, actor: Actor) {
        const followed = await this.users.findById(userId).lean<UserLean>();
        const follower = await this.users.findById(actor.id).lean<UserLean>();
        if (!followed || !follower) {
            throw new NotFoundException('User not found');
        }
        if (String(follower._id) === String(followed._id)) {
            throw new ConflictException('You cannot follow yourself!');
        }
        if (
            follower.follows.some(
                (item) => String(item) === String(followed._id),
            )
        ) {
            throw new ConflictException('You are already following this user!');
        }

        await this.notificationsService.sendNotification(
            followed._id.toString(),
            {
                type: 'follow',
                user: actor.id,
            },
        );

        const followedDoc = await this.users
            .findByIdAndUpdate(
                followed._id,
                { $addToSet: { followers: follower._id } },
                { returnDocument: 'after' },
            )
            .lean<UserLean>();
        const followerDoc = await this.users
            .findByIdAndUpdate(
                follower._id,
                { $addToSet: { follows: followed._id } },
                { returnDocument: 'after' },
            )
            .lean<UserLean>();

        return {
            follower: this.presentTo(followerDoc, actor.id),
            followed: this.presentTo(followedDoc, actor.id),
        };
    }

    async unfollow(userId: string, actor: Actor) {
        const followed = await this.users.findById(userId).lean<UserLean>();
        const follower = await this.users.findById(actor.id).lean<UserLean>();
        if (!followed || !follower) {
            throw new NotFoundException('User not found');
        }
        if (String(follower._id) === String(followed._id)) {
            throw new ConflictException('You cannot unfollow yourself!');
        }
        if (
            !follower.follows.some(
                (item) => String(item) === String(followed._id),
            )
        ) {
            throw new ConflictException('You are not following this user!');
        }

        const followedDoc = await this.users
            .findByIdAndUpdate(
                followed._id,
                { $pull: { followers: follower._id } },
                { returnDocument: 'after' },
            )
            .lean<UserLean>();
        const followerDoc = await this.users
            .findByIdAndUpdate(
                follower._id,
                { $pull: { follows: followed._id } },
                { returnDocument: 'after' },
            )
            .lean<UserLean>();

        return {
            follower: this.presentTo(followerDoc, actor.id),
            followed: this.presentTo(followedDoc, actor.id),
        };
    }

    async updateRole(userId: string, newRole: Role, actor: Actor) {
        const user = await this.users.findById(userId).lean<UserLean>();
        if (!user) {
            throw new NotFoundException('User not found');
        }
        if (!canManageRole(actor.role, newRole, user.role)) {
            throw new ForbiddenException(
                "You do not have permission to update this user's role",
            );
        }
        if (user.role === newRole) {
            throw new ConflictException('User already has this role');
        }

        const result = await this.users
            .findByIdAndUpdate(
                user._id,
                { role: newRole },
                { returnDocument: 'after' },
            )
            .lean<UserLean>();
        await this.sessions.deleteMany({
            $or: [{ user: user._id }, { user: String(user._id) }],
        });
        await this.logger.action(
            'update_role',
            actor,
            {
                updated_user: new Types.ObjectId(userId),
                target_nick: user.nick_name,
                old_role: user.role,
                new_role: newRole,
            },
            `User ${actor.nick_name} updated role for user ${userId}`,
        );
        return this.sanitize(result);
    }

    async create(data: {
        nick_name: string;
        password: string;
        email: string;
        description?: string;
    }) {
        const registeredAt = new Date();
        const created = await this.users.create({
            ...data,
            role: DEFAULT_ROLE,
            created_date: registeredAt,
            last_activity_at: registeredAt,
            is_last_activity_public: true,
        });
        return this.sanitize(created.toObject() as UserLean);
    }

    async updateById(id: string, fields: Record<string, unknown>) {
        const result = await this.users
            .findByIdAndUpdate(
                id,
                { $set: fields },
                { returnDocument: 'after' },
            )
            .lean<UserLean>();
        return this.sanitize(result, {
            withNotifications: true,
            withSavedPosts: true,
            viewerId: id,
        });
    }

    async findByEmailInsensitive(
        email: string,
        options?: { withPassword?: boolean },
    ) {
        const escaped = String(email).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const user = await this.users
            .findOne({
                email: { $regex: `^${escaped}$`, $options: 'i' },
            })
            .lean<UserLean>();
        return this.sanitize(user, options);
    }

    async deleteSessions(
        userId: string,
        options?: { keepSessionId?: string | null },
    ) {
        const keep = options?.keepSessionId;
        await this.sessions.deleteMany({
            $or: [{ user: userId }, { user: new Types.ObjectId(userId) }],
            ...(keep && Types.ObjectId.isValid(keep)
                ? { _id: { $ne: new Types.ObjectId(keep) } }
                : {}),
        });
    }

    async markNotificationsRead(id: string) {
        return this.users
            .findByIdAndUpdate(
                id,
                { $set: { 'notifications.$[].is_read': true } },
                { returnDocument: 'after' },
            )
            .lean();
    }

    async getPublicByIds(ids: unknown[]) {
        const objectIds = ids
            .map((id) => String(id))
            .filter((id) => Types.ObjectId.isValid(id))
            .map((id) => new Types.ObjectId(id));
        if (!objectIds.length) {
            return [];
        }
        return this.users
            .find({ _id: { $in: objectIds } })
            .select('_id nick_name avatar is_verified is_last_activity_public')
            .lean();
    }

    async removeNotifications(filter: Record<string, unknown>) {
        return this.users.updateMany({}, { $pull: { notifications: filter } });
    }

    async addSavedPost(userId: string, postId: string) {
        return this.users
            .findByIdAndUpdate(
                userId,
                { $addToSet: { saved_posts: postId } },
                { returnDocument: 'after' },
            )
            .lean<UserLean>();
    }

    async removeSavedPost(userId: string, postId: string) {
        return this.users
            .findByIdAndUpdate(
                userId,
                { $pull: { saved_posts: postId } },
                { returnDocument: 'after' },
            )
            .lean<UserLean>();
    }

    async removePostFromSavedForUsers(postId: string) {
        return this.users.updateMany(
            { saved_posts: postId },
            { $pull: { saved_posts: postId } },
        );
    }
}
