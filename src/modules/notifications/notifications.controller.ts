import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { CurrentUser } from '../../authz/decorators/current-user.decorator';
import type { Actor } from '../../authz/policy';
import { NotificationsFeedService } from './notifications-feed.service';

@ApiTags('notifications')
@ApiBearerAuth()
@Controller('notifications')
export class NotificationsController {
    constructor(private readonly feed: NotificationsFeedService) {}

    @Get()
    @ApiOperation({
        summary:
            'Notifications with actors, post excerpts and comment snippets',
    })
    async list(@CurrentUser() actor: Actor) {
        const data = await this.feed.feed(actor.id);
        return { status: true, message: 'Notifications fetched', data };
    }
}
