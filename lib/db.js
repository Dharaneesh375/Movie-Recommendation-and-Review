import { MongoClient } from "mongodb";

let clientPromise;
let indexPromise;

export function databaseIsConfigured() {
  return Boolean(process.env.MONGODB_URI);
}

export async function getDatabase() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    const error = new Error("MongoDB is not configured. Add MONGODB_URI in your environment variables.");
    error.status = 503;
    throw error;
  }

  if (!globalThis.__cinescopeMongoClientPromise) {
    const client = new MongoClient(uri, {
      // Vercel functions are short-lived and may scale horizontally; keep each warm instance's pool small.
      maxPoolSize: 5,
      minPoolSize: 0,
      serverSelectionTimeoutMS: 5000,
    });
    globalThis.__cinescopeMongoClientPromise = client.connect();
  }

  clientPromise = globalThis.__cinescopeMongoClientPromise;
  const client = await clientPromise;
  const db = client.db(process.env.MONGODB_DB || "cinescope");

  if (!globalThis.__cinescopeIndexesPromise) {
    globalThis.__cinescopeIndexesPromise = Promise.all([
      db.collection("users").createIndex({ email: 1 }, { unique: true }),
      db.collection("users").createIndex({ username: 1 }, { unique: true }),
      db.collection("reviews").createIndex({ movieId: 1, createdAt: -1 }),
      db.collection("reviews").createIndex({ userId: 1, movieId: 1 }, { unique: true }),
      db.collection("watchlist").createIndex({ userId: 1, movieId: 1 }, { unique: true }),
      db.collection("watchlist").createIndex({ userId: 1, addedAt: -1 }),
    ]);
  }
  indexPromise = globalThis.__cinescopeIndexesPromise;
  await indexPromise;

  return db;
}
