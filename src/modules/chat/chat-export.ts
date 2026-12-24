import type { Types } from 'mongoose';
import type { ChatSystemEvent } from '../../database/schemas/chat-message.schema';

export const CHAT_EXPORT_FORMAT = 'scribo.chat';
export const CHAT_EXPORT_VERSION = 1;

type Id = Types.ObjectId | string;

export type ExportMessage = {
    _id: Id;
    sender_id: Id;
    text: string;
    reply_to?: Id | null;
    system_event?: ChatSystemEvent | null;
    edited_at?: Date | null;
    reactions?: { user_id: Id; emoji: string }[];
    created_at: Date;
};

export type ExportInput = {
    chat: {
        id: string;
        kind: 'direct' | 'group';
        title: string | null;
        description: string | null;
        created_at: Date;
    };
    exportedBy: string;
    exportedAt: Date;
    /** Current participants with their roles. */
    participants: { id: string; role: 'admin' | 'member' }[];
    /** Nicknames of everyone mentioned, by user id. */
    nicknames: Map<string, string>;
    /** Oldest first, texts already decrypted, without deleted messages. */
    messages: ExportMessage[];
};

/** Everyone the export has to name: participants, authors, reactions. */
export function exportUserIds(
    participantIds: string[],
    messages: Pick<ExportMessage, 'sender_id' | 'reactions'>[],
) {
    const ids = new Set(participantIds);

    for (const message of messages) {
        ids.add(String(message.sender_id));
        for (const reaction of message.reactions || []) {
            ids.add(String(reaction.user_id));
        }
    }

    return [...ids];
}

/**
 * The file a chat is exported to. Every author is given by nickname, which is
 * readable, and by id, which survives a rename: a future import relies on it.
 */
export function buildChatExport({
    chat,
    exportedBy,
    exportedAt,
    participants,
    nicknames,
    messages,
}: ExportInput) {
    const nick = (id: string) => nicknames.get(id) ?? null;
    const roles = new Map(participants.map((item) => [item.id, item.role]));
    const exportedIds = new Set(messages.map((item) => String(item._id)));

    return {
        format: CHAT_EXPORT_FORMAT,
        version: CHAT_EXPORT_VERSION,
        exported_at: exportedAt,
        exported_by: { id: exportedBy, nick_name: nick(exportedBy) },
        chat: {
            ...chat,
            messages_count: messages.filter((item) => !item.system_event)
                .length,
        },
        // People who wrote here and left stay in the list: in_chat is false.
        people: exportUserIds([...roles.keys()], messages).map((id) => ({
            id,
            nick_name: nick(id),
            role: roles.get(id) ?? null,
            in_chat: roles.has(id),
        })),
        messages: messages.map((item) => {
            const senderId = String(item.sender_id);
            const replyTo = item.reply_to ? String(item.reply_to) : null;

            return {
                id: String(item._id),
                type: item.system_event ? 'event' : 'message',
                event: item.system_event ?? null,
                from: nick(senderId),
                from_id: senderId,
                sent_at: item.created_at,
                edited_at: item.edited_at ?? null,
                text: item.text,
                // A reply to a deleted message has nothing to point at.
                reply_to: replyTo && exportedIds.has(replyTo) ? replyTo : null,
                reactions: (item.reactions || []).map((reaction) => ({
                    emoji: reaction.emoji,
                    from: nick(String(reaction.user_id)),
                    from_id: String(reaction.user_id),
                })),
            };
        }),
    };
}
