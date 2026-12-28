import mongoose from 'mongoose';

const schema = new mongoose.Schema({ videoId: { type: String, required: true, unique: true }, offset: { type: Number, required: true } }, { timestamps: true });

export default (mongoose.models.LyricOffset as mongoose.Model<{ videoId: string; offset: number }>) || mongoose.model<{ videoId: string; offset: number }>('LyricOffset', schema);
