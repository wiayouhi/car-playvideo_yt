import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

const ENV_MONGODB_URI = process.env.MONGODB_URI?.trim() || '';

interface MongooseCache {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
  mongod: MongoMemoryServer | null;
  mode: 'atlas' | 'memory' | null;
}

declare global {
  // eslint-disable-next-line no-var
  var mongooseCache: MongooseCache | undefined;
}

const cached: MongooseCache = global.mongooseCache || {
  conn: null,
  promise: null,
  mongod: null,
  mode: null,
};

if (!global.mongooseCache) {
  global.mongooseCache = cached;
}

export function getDatabaseMode(): 'atlas' | 'memory' | 'connecting' {
  return cached.mode || 'connecting';
}

async function connectDB() {
  if (cached.conn && mongoose.connection.readyState === 1) {
    return cached.conn;
  }

  // If connection was dropped, reset promise so we reconnect cleanly
  if (mongoose.connection.readyState === 0 && cached.conn) {
    cached.conn = null;
    cached.promise = null;
  }

  if (!cached.promise) {
    cached.promise = (async () => {
      const opts = {
        bufferCommands: false,
        serverSelectionTimeoutMS: 8000,
        socketTimeoutMS: 45000,
        connectTimeoutMS: 10000,
        maxPoolSize: 10,
        minPoolSize: 1,
      };

      // Prefer real MONGODB_URI (MongoDB Atlas / Railway / Fly.io) for zero-cold-start persistence
      if (ENV_MONGODB_URI) {
        try {
          cached.mode = 'atlas';
          const conn = await mongoose.connect(ENV_MONGODB_URI, opts);
          console.log('Connected to external MongoDB');
          return conn;
        } catch (err) {
          console.error('External MongoDB connection failed, falling back to memory server:', err);
          if (process.env.NODE_ENV === 'production' && !process.env.ALLOW_MEMORY_DB_FALLBACK) {
            throw err;
          }
        }
      }

      // Fallback to in-memory MongoDB for local development
      if (!cached.mongod) {
        cached.mongod = await MongoMemoryServer.create();
        console.log('Using MongoDB Memory Server at:', cached.mongod.getUri());
      }
      cached.mode = 'memory';
      return mongoose.connect(cached.mongod.getUri(), opts);
    })();
  }

  try {
    cached.conn = await cached.promise;
  } catch (e) {
    cached.promise = null;
    cached.conn = null;
    throw e;
  }

  return cached.conn;
}

export default connectDB;
