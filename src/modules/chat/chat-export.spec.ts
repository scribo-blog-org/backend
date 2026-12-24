import { buildChatExport } from './chat-export';

const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 10, minute));

const build = () =>
    buildChatExport({
        chat: {
            id: 'chat',
            kind: 'group',
            title: 'Team',
            description: null,
            created_at: at(0),
        },
        exportedBy: 'anna',
        exportedAt: at(30),
        participants: [
            { id: 'anna', role: 'admin' },
            { id: 'ben', role: 'member' },
        ],
        nicknames: new Map([
            ['anna', 'Anna'],
            ['ben', 'Ben'],
            ['carl', 'Carl'],
        ]),
        messages: [
            {
                _id: 'm1',
                sender_id: 'carl',
                text: 'Hello',
                created_at: at(1),
                reactions: [{ user_id: 'ben', emoji: '+' }],
            },
            {
                _id: 'm2',
                sender_id: 'carl',
                text: 'Carl left the group',
                system_event: 'member_left',
                created_at: at(2),
            },
            {
                _id: 'm3',
                sender_id: 'anna',
                text: 'Bye',
                reply_to: 'm1',
                created_at: at(3),
            },
            {
                _id: 'm4',
                sender_id: 'gone',
                text: 'Lost',
                reply_to: 'deleted',
                created_at: at(4),
            },
        ],
    });

describe('buildChatExport', () => {
    it('names every author by nickname and id', () => {
        const { messages } = build();

        expect(messages.map((item) => [item.from, item.from_id])).toEqual([
            ['Carl', 'carl'],
            ['Carl', 'carl'],
            ['Anna', 'anna'],
            [null, 'gone'],
        ]);
        expect(messages[0].reactions).toEqual([
            { emoji: '+', from: 'Ben', from_id: 'ben' },
        ]);
    });

    it('keeps people who left and marks them', () => {
        expect(build().people).toEqual([
            { id: 'anna', nick_name: 'Anna', role: 'admin', in_chat: true },
            { id: 'ben', nick_name: 'Ben', role: 'member', in_chat: true },
            { id: 'carl', nick_name: 'Carl', role: null, in_chat: false },
            { id: 'gone', nick_name: null, role: null, in_chat: false },
        ]);
    });

    it('does not count events as messages', () => {
        const file = build();

        expect(file.chat.messages_count).toBe(3);
        expect(file.messages[1]).toMatchObject({
            type: 'event',
            event: 'member_left',
        });
    });

    it('drops a reply link to a message that is not in the file', () => {
        const { messages } = build();

        expect(messages[2].reply_to).toBe('m1');
        expect(messages[3].reply_to).toBeNull();
    });
});
