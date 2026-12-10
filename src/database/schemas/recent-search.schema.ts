import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

/** Personal search history shown on the search page ("Recent searches"). */
@Schema({ collection: 'recent_searches' })
export class RecentSearch {
    @Prop({
        type: MongooseSchema.Types.ObjectId,
        ref: 'User',
        required: true,
    })
    user!: Types.ObjectId;

    /** Normalized (trimmed, single spaces) query as the user typed it. */
    @Prop({ required: true, maxlength: 80 })
    query!: string;

    /** Lowercased query, used to dedupe. */
    @Prop({ required: true, maxlength: 80 })
    key!: string;

    @Prop({ required: true, default: Date.now })
    updated_at!: Date;
}

export type RecentSearchDocument = HydratedDocument<RecentSearch>;
export const RecentSearchSchema = SchemaFactory.createForClass(RecentSearch);
RecentSearchSchema.index({ user: 1, key: 1 }, { unique: true });
RecentSearchSchema.index({ user: 1, updated_at: -1 });
