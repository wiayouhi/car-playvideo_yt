import mongoose from 'mongoose';

type Sides = Record<string, 'left' | 'right'>;
const schema = new mongoose.Schema({ videoId: { type: String, required: true, unique: true }, sides: { type: mongoose.Schema.Types.Mixed, required: true } }, { timestamps: true, minimize: false });

export default (mongoose.models.LyricSide as mongoose.Model<{ videoId: string; sides: Sides }>) || mongoose.model<{ videoId: string; sides: Sides }>('LyricSide', schema);
