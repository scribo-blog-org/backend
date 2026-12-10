import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

export type ChatMessageDocument = HydratedDocument<ChatMessage>;

export const CHAT_SYSTEM_EVENTS = [
    'member_joined',
    'member_added',
    'member_removed',
    'member_left',
    'group_updated',
    'admin_granted',
    'admin_revoked',
] as const;

export type ChatSystemEvent = (typeof CHAT_SYSTEM_EVENTS)[number];

export const CHAT_REACTIONS = [
    '👍',
    '❤️',
    '😂',
    '😮',
    '😢',
    '🔥',
    '👎',
] as const;

export type ChatReaction = {
    user_id: Types.ObjectId;
    emoji: string;
    created_at: Date;
};

export type ChatReadMark = {
    user_id: Types.ObjectId;
    read_at: Date;
};

@Schema({ collection: 'chat_messages', timestamps: true })
export class ChatMessage {
    @Prop({
        type: MongooseSchema.Types.ObjectId,
        ref: 'Conversation',
        required: true,
        index: true,
    })
    conversation_id!: Types.ObjectId;

    @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
    sender_id!: Types.ObjectId;

    @Prop({ required: true })
    text!: string;

    @Prop({
        type: MongooseSchema.Types.ObjectId,
        ref: 'ChatMessage',
        default: null,
    })
    reply_to?: Types.ObjectId | null;

    @Prop({ type: String, enum: CHAT_SYSTEM_EVENTS, default: null })
    system_event?: ChatSystemEvent | null;

    @Prop({ type: Date, default: null })
    deleted_at?: Date | null;

    @Prop({ type: Date, default: null })
    edited_at?: Date | null;

    // One reaction per person, as in Telegram.
    @Prop({
        type: [
            {
                _id: false,
                user_id: { type: MongooseSchema.Types.ObjectId, ref: 'User' },
                emoji: String,
                created_at: Date,
            },
        ],
        default: [],
    })
    reactions?: ChatReaction[];

    // When each reader first saw the message. Only loaded for the receipts
    // view, so message lists stay light.
    @Prop({
        type: [
            {
                _id: false,
                user_id: { type: MongooseSchema.Types.ObjectId, ref: 'User' },
                read_at: Date,
            },
        ],
        default: [],
        select: false,
    })
    read_by?: ChatReadMark[];
}

export const ChatMessageSchema = SchemaFactory.createForClass(ChatMessage);
ChatMessageSchema.index({ conversation_id: 1, createdAt: -1 });
