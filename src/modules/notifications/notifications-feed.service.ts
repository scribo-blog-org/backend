import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';

import { User } from '../../database/schemas/user.schema';
import { Post } from '../../database/schemas/post.schema';
import { PostComment } from '../../database/schemas/post-comment.schema';
import { htmlToText, postExcerpt } from '../posts/post-html';

const FEED_LIMIT = 200;
const PREVIEW_LENGTH = 160;

type StoredNotification = {
    is_read: boolean;
    time: Date;
    type: string;
    user?: Types.ObjectId | string;
    post?: Types.ObjectId | string;
    comment?: Types.ObjectId | string;
    support_request?: string;
    support_status?: string;
};

const idsOf = (values: Array<unknown>) =>
    [...new Set(values.filter(Boolean).map(String))].filter((id) =>
        Types.ObjectId.isValid(id),
    );

const clip = (text: string) =>
    text.length > PREVIEW_LENGTH
        ? `${text.slice(0, PREVIEW_LENGTH).trim()}…`
        : text;

/**
 * Notifications with everything the list needs to read like sentences:
 * actors, post excerpts and comment snippets, in one request.
 */
@Injectable()
export class NotificationsFeedService {
    constructor(
        @InjectModel(User.name) private readonly users: Model<User>,
        @InjectModel(Post.name) private readonly posts: Model<Post>,
        @InjectModel(PostComment.name)
        private readonly comments: Model<PostComment>,
    ) {}

    async feed(userId: string) {
        const owner = await this.users
            .findById(userId)
            .select('notifications follows')
            .lean<{
                notifications?: StoredNotification[];
                follows?: Types.ObjectId[];
            }>();

        const items = (owner?.notifications || []).slice(-FEED_LIMIT);

        const [actors, posts, comments] = await Promise.all([
            this.users
                .find({ _id: { $in: idsOf(items.map((item) => item.user)) } })
                .select(
                    '_id nick_name avatar is_verified is_last_activity_public',
                )
                .lean(),
            this.posts
                .find({ _id: { $in: idsOf(items.map((item) => item.post)) } })
                .select('_id content_text')
                .lean(),
            this.comments
                .find({
                    _id: { $in: idsOf(items.map((item) => item.comment)) },
                })
                .select('_id comment_text')
                .lean(),
        ]);

        return {
            items,
            follows: (owner?.follows || []).map(String),
            users: Object.fromEntries(
                actors.map((user) => [String(user._id), user]),
            ),
            posts: Object.fromEntries(
                posts.map((post) => [
                    String(post._id),
                    {
                        _id: post._id,
                        excerpt: postExcerpt(post.content_text, PREVIEW_LENGTH),
                    },
                ]),
            ),
            comments: Object.fromEntries(
                comments.map((comment) => [
                    String(comment._id),
                    {
                        _id: comment._id,
                        text: clip(htmlToText(comment.comment_text)),
                    },
                ]),
            ),
        };
    }
}
