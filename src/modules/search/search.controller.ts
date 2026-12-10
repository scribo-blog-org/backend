import {
    Body,
    Controller,
    Delete,
    Get,
    Post,
    Query,
    Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { OptionalAuth, Public } from '../../authz/decorators/public.decorator';
import { CurrentUser } from '../../authz/decorators/current-user.decorator';
import type { Actor } from '../../authz/policy';
import { RateLimits } from '../../http/rate-limit.guard';
import { clientIp } from '../../visitor/geo';
import { RememberSearchDto, SearchQueryDto } from './dto/search.dto';
import { SearchService } from './search.service';

@ApiTags('search')
@Controller('search')
export class SearchController {
    constructor(private readonly search: SearchService) {}

    @Public()
    @Get('hashtags')
    @RateLimits({ name: 'search-hashtags', windowMs: 60_000, max: 60 })
    @ApiOperation({ summary: 'Suggest existing hashtags' })
    async hashtags(@Query() dto: SearchQueryDto) {
        const data = await this.search.suggestHashtags(dto.q);
        return { status: true, message: 'Hashtag suggestions', data };
    }

    @OptionalAuth()
    @Get('discover')
    @RateLimits({ name: 'search-discover', windowMs: 60_000, max: 60 })
    @ApiOperation({
        summary: 'Popular hashtags and people to follow',
    })
    async discover(@CurrentUser() actor: Actor | undefined) {
        const data = await this.search.discover(actor?.id);
        return { status: true, message: 'Discover', data };
    }

    @ApiBearerAuth()
    @Get('recent')
    @ApiOperation({ summary: 'Recent searches of the current user' })
    async recent(@CurrentUser() actor: Actor) {
        const data = await this.search.recent(actor.id);
        return { status: true, message: 'Recent searches', data };
    }

    @ApiBearerAuth()
    @Post('recent')
    @RateLimits({ name: 'search-recent', windowMs: 60_000, max: 60 })
    @ApiOperation({ summary: 'Remember a search query' })
    async remember(
        @CurrentUser() actor: Actor,
        @Body() dto: RememberSearchDto,
    ) {
        const data = await this.search.rememberSearch(actor.id, dto.q);
        return { status: true, message: 'Recent searches', data };
    }

    @ApiBearerAuth()
    @Delete('recent')
    @ApiOperation({
        summary: 'Forget one recent search (?q=) or all of them',
    })
    async forget(@CurrentUser() actor: Actor, @Query() dto: SearchQueryDto) {
        const data = await this.search.forgetSearch(actor.id, dto.q);
        return { status: true, message: 'Recent searches', data };
    }

    @Public()
    @Get()
    @RateLimits({ name: 'search', windowMs: 60_000, max: 40 })
    @ApiOperation({
        summary: 'Search posts and users',
    })
    async query(@Query() dto: SearchQueryDto, @Req() req: Request) {
        const data = await this.search.search(dto.q, { ip: clientIp(req) });
        return { status: true, message: 'Search results', data };
    }
}
