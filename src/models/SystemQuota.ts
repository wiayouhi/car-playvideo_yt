import mongoose, { Schema, Document } from 'mongoose';

export interface ISystemQuota extends Document {
  date: string; // Format: YYYY-MM-DD
  youtubeQuotaUsed: number;
  updatedAt: Date;
}

const SystemQuotaSchema = new Schema<ISystemQuota>(
  {
    date: { type: String, required: true, unique: true },
    youtubeQuotaUsed: { type: Number, default: 0 },
  },
  { timestamps: true }
);

const SystemQuota = mongoose.models.SystemQuota || mongoose.model<ISystemQuota>('SystemQuota', SystemQuotaSchema);

export default SystemQuota;
