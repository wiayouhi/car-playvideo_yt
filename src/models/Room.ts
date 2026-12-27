import mongoose, { Schema, Document } from 'mongoose';

export interface IQueueItem {
  id: string;
  videoId: string;
  title: string;
  thumbnail: string;
  duration: string;
  channelTitle: string;
  addedBy: string;
  ownerId?: string;
  addedAt: Date;
  requestedNext?: boolean;
}

export interface ISongRequest extends IQueueItem {
  queueItemId?: string;
  requesterSocketId: string;
  position: 'next' | 'end';
  action?: 'next' | 'jump';
  votes?: string[];
}

export interface IMember {
  ownerId?: string;
  perms?: Partial<Record<'playback' | 'queue' | 'break' | 'trip' | 'settings', boolean>>;
  socketId: string;
  nickname: string;
  isHost: boolean;
  isMod: boolean;
  joinedAt: Date;
}

export interface IDisplay {
  socketId: string;
  displayNumber: number;
  label: string;
  connectedAt: Date;
}

export interface IRoom extends Document {
  modKeys?: string[];
  modOverrides?: Record<string, Record<string, boolean>>;
  modPerms?: Partial<Record<'playback' | 'queue' | 'break' | 'trip' | 'settings', boolean>>;
  roomId: string;
  name: string;
  password: string;
  hostNickname: string;
  hostSecret: string;
  hostSocketId: string;
  members: IMember[];
  displays: IDisplay[];
  queue: IQueueItem[];
  pendingRequests: ISongRequest[];
  skipVotes: string[];
  skipVoteAt?: Date;
  requestVoteEnabled?: boolean;
  requestVoteMode?: 'auto' | 'admin';
  requestVotePercent?: number;
  currentIndex: number;
  isPlaying: boolean;
  voteEnabled?: boolean;
  voteMode?: 'auto' | 'admin';
  votePercent?: number;
  breakAllowMemberPosts?: boolean;
  autoPlay: boolean;
  locked?: boolean;
  isPublic: boolean;
  lockQueue: boolean;
  allowMemberRemove?: boolean;
  standbyMode: boolean;
  standbyMessage: string;
  createdAt: Date;
  updatedAt: Date;
}

const queueItemFields = {
  id: { type: String, required: true },
  videoId: { type: String, required: true },
  title: { type: String, required: true },
  thumbnail: { type: String, default: '' },
  duration: { type: String, default: '' },
  channelTitle: { type: String, default: '' },
  addedBy: { type: String, required: true },
  ownerId: { type: String, default: '' },
  addedAt: { type: Date, default: Date.now },
  requestedNext: { type: Boolean, default: false },
};

const QueueItemSchema = new Schema<IQueueItem>(queueItemFields);
const SongRequestSchema = new Schema<ISongRequest>({
  ...queueItemFields,
  queueItemId: { type: String, default: undefined },
  requesterSocketId: { type: String, required: true },
  position: { type: String, enum: ['next', 'end'], default: 'next' },
  action: { type: String, enum: ['next', 'jump'], default: 'next' },
  votes: { type: [String], default: [] },
});

const MemberSchema = new Schema<IMember>({
  socketId: { type: String, required: true },
  nickname: { type: String, required: true },
  isHost: { type: Boolean, default: false },
  isMod: { type: Boolean, default: false },
  ownerId: { type: String, default: '' },
  perms: { type: Schema.Types.Mixed },
  joinedAt: { type: Date, default: Date.now },
});

const DisplaySchema = new Schema<IDisplay>({
  socketId: { type: String, required: true },
  displayNumber: { type: Number, required: true },
  label: { type: String, required: true },
  connectedAt: { type: Date, default: Date.now },
});

const RoomSchema = new Schema<IRoom>(
  {
    roomId: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    password: { type: String, required: true },
    hostNickname: { type: String, required: true },
    hostSecret: { type: String, required: true, default: '' },
    hostSocketId: { type: String, default: '' },
    members: { type: [MemberSchema], default: [] },
    modKeys: { type: [String], default: [] },
    modOverrides: { type: Schema.Types.Mixed },
    modPerms: {
      playback: { type: Boolean, default: true },
      queue: { type: Boolean, default: true },
      break: { type: Boolean, default: true },
      trip: { type: Boolean, default: true },
      settings: { type: Boolean, default: true },
    },
    displays: { type: [DisplaySchema], default: [] },
    queue: { type: [QueueItemSchema], default: [] },
    pendingRequests: { type: [SongRequestSchema], default: [] },
    skipVotes: { type: [String], default: [] },
    skipVoteAt: { type: Date },
    requestVoteEnabled: { type: Boolean, default: true },
    requestVoteMode: { type: String, enum: ['auto', 'admin'], default: 'auto' },
    requestVotePercent: { type: Number, default: 50 },
    currentIndex: { type: Number, default: -1 },
    isPlaying: { type: Boolean, default: false },
    voteEnabled: { type: Boolean, default: true },
    voteMode: { type: String, enum: ['auto', 'admin'], default: 'auto' },
    votePercent: { type: Number, min: 10, max: 100, default: 50 },
    breakAllowMemberPosts: { type: Boolean, default: true },
    locked: { type: Boolean, default: false },
    autoPlay: { type: Boolean, default: false },
    isPublic: { type: Boolean, default: true },
    lockQueue: { type: Boolean, default: false },
    allowMemberRemove: { type: Boolean, default: true },
    standbyMode: { type: Boolean, default: false },
    standbyMessage: { type: String, default: 'แวะพักสักครู่ เดี๋ยวกลับมาฟังกันต่อ' },
    createdAt: { type: Date, default: Date.now, expires: 86400 },
  },
  { timestamps: true }
);

const Room = mongoose.models.Room || mongoose.model<IRoom>('Room', RoomSchema);

export default Room;
