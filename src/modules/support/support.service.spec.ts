import { Types } from 'mongoose';
import { SupportService } from './support.service';

const staff = { id: '64b000000000000000000001', role: 'admin' } as any;
const ownerId = '64b000000000000000000002';

const setup = (ticket: Record<string, unknown>) => {
    const item: any = {
        _id: new Types.ObjectId(),
        access_key: 'key',
        email: 'guest@example.com',
        kind: 'help',
        message: 'Message',
        status: 'new',
        anonymous: false,
        user: new Types.ObjectId(ownerId),
        created_date: new Date('2026-01-01'),
        updated_date: new Date('2026-01-01'),
        ...ticket,
    };
    const lean = () => ({ lean: () => Promise.resolve({ ...item }) });
    const tickets = {
        countDocuments: jest.fn().mockResolvedValue(0),
        findById: jest.fn(lean),
        findOne: jest.fn(lean),
        findByIdAndUpdate: jest.fn((_id: unknown, update: any) => {
            Object.assign(item, update.$set);
            item.status_changes = [
                ...(item.status_changes ?? []),
                update.$push.status_changes,
            ];
            return lean();
        }),
    };
    const users = {
        getPublicByIds: jest.fn((ids: unknown[]) =>
            Promise.resolve(
                ids.map((id) => ({ _id: id, nick_name: `nick-${String(id)}` })),
            ),
        ),
    };
    const service = new SupportService(
        tickets as any,
        users as any,
        { sendNotification: jest.fn() } as any,
        { sendEmail: jest.fn().mockResolvedValue(undefined) } as any,
        { adminSupportNew: jest.fn() } as any,
        { log: jest.fn() } as any,
        { get: jest.fn() } as any,
    );

    return { service, tickets, id: String(item._id) };
};

describe('SupportService status history', () => {
    it('records who changed the status, from what and when', async () => {
        const { service, id } = setup({});
        const result = await service.updateStatus(id, 'in_review', staff);

        expect(result.status).toBe('in_review');
        expect(result.status_changes).toEqual([
            {
                from: 'new',
                to: 'in_review',
                created_date: expect.any(Date),
                admin: expect.objectContaining({
                    nick_name: `nick-${staff.id}`,
                }),
            },
        ]);
    });

    it('records nothing when the status stays the same', async () => {
        const { service, tickets, id } = setup({ status: 'open' });
        const result = await service.updateStatus(id, 'new', staff);

        expect(tickets.findByIdAndUpdate).not.toHaveBeenCalled();
        expect(result.status_changes).toEqual([]);
    });

    it('shows the history to staff and the owner only', async () => {
        const { service } = setup({
            status_changes: [
                {
                    from: 'new',
                    to: 'reviewed',
                    admin: staff.id,
                    created_date: new Date(),
                },
            ],
        });

        const owner = { id: ownerId, role: 'user' } as any;

        expect(
            (await service.getPublic('key', staff)).status_changes,
        ).toHaveLength(1);
        expect(
            (await service.getPublic('key', owner)).status_changes,
        ).toHaveLength(1);
        expect((await service.getPublic('key')).status_changes).toEqual([]);
    });
});

describe('SupportService list sorting', () => {
    const setupList = () => {
        const { service, tickets } = setup({});
        const chain: any = {};
        for (const step of ['collation', 'sort', 'skip', 'limit']) {
            chain[step] = jest.fn(() => chain);
        }
        chain.lean = jest.fn().mockResolvedValue([]);
        const model = tickets as any;
        model.find = jest.fn(() => chain);
        model.aggregate = jest.fn().mockResolvedValue([]);
        return { service, model, chain };
    };

    it.each(['kind', 'email', 'message', 'created_date', 'updated_date'])(
        'sorts by %s with a stable order',
        async (sort) => {
            const { service, chain } = setupList();
            await service.list({ sort, order: 'asc' } as any, staff);

            expect(chain.sort).toHaveBeenCalledWith({ [sort]: 1, _id: 1 });
        },
    );

    it('sorts statuses in the order of the work, not by name', async () => {
        const { service, model } = setupList();
        await service.list({ sort: 'status', order: 'desc' } as any, staff);

        const pipeline = model.aggregate.mock.calls[0][0];
        expect(model.find).not.toHaveBeenCalled();
        expect(pipeline).toContainEqual({
            $sort: { status_rank: -1, created_date: -1, _id: -1 },
        });
    });

    it('falls back to the date for an unknown field', async () => {
        const { service, chain } = setupList();
        await service.list({ sort: 'access_key', order: 'asc' } as any, staff);

        expect(chain.sort).toHaveBeenCalledWith({ created_date: 1, _id: 1 });
    });
});
