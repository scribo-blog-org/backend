import { Module } from '@nestjs/common';

import { DatabaseModule } from '../../database/database.module';

import { NotificationsService } from './notifications.service';
import { MentionNotificationsService } from './mention-notifications.service';
import { NotificationsFeedService } from './notifications-feed.service';
import { NotificationsController } from './notifications.controller';

import { SocketModule } from '../../socket/socket.module';
import { PushModule } from '../push/push.module';

@Module({
    imports: [DatabaseModule, SocketModule, PushModule],

    controllers: [NotificationsController],

    providers: [
        NotificationsService,
        MentionNotificationsService,
        NotificationsFeedService,
    ],

    exports: [NotificationsService, MentionNotificationsService],
})
export class NotificationsModule {}
