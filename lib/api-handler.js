import { ObjectId } from "mongodb";
import { databaseIsConfigured, getDatabase } from "./db.js";
import { createToken, hashPassword, readToken, verifyPassword } from "./security.js";

function reply(res, status, payload) {
  res.status(status).setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

function cleanText(value, max = 300) {
  return typeof value === "string"
    ? value.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max)
    : "";
}

async function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  return await new Promise((resolve) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 100000) {
        resolve({});
        req.destroy();
      }
    });
    req.on("end", () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve({}); }
    });
    req.on("error", () => resolve({}));
  });
}

async function getTmdb(path, params = {}) {
  const endpoint = new URL("https://api.themoviedb.org/3" + path);
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") endpoint.searchParams.set(key, String(value));
  });

  const headers = { accept: "application/json" };
  if (process.env.TMDB_READ_ACCESS_TOKEN) {
    headers.Authorization = "Bearer " + process.env.TMDB_READ_ACCESS_TOKEN;
  } else if (process.env.TMDB_API_KEY) {
    endpoint.searchParams.set("api_key", process.env.TMDB_API_KEY);
  } else {
    const error = new Error("Movie catalogue is not configured. Add TMDB_API_KEY or TMDB_READ_ACCESS_TOKEN.");
    error.status = 503;
    throw error;
  }

  const response = await fetch(endpoint, { headers });
  if (!response.ok) {
    const error = new Error("The movie service returned an error (" + response.status + ").");
    error.status = response.status === 401 ? 503 : 502;
    throw error;
  }
  return response.json();
}

async function requireUser(req, db) {
  const token = readToken(req);
  if (!token) {
    const error = new Error("Please sign in to continue.");
    error.status = 401;
    throw error;
  }
  const user = await db.collection("users").findOne(
    { _id: new ObjectId(token.sub) },
    { projection: { passwordHash: 0, passwordSalt: 0 } }
  );
  if (!user) {
    const error = new Error("Your session is no longer valid. Please sign in again.");
    error.status = 401;
    throw error;
  }
  return user;
}

async function handle(req, res) {
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }

  const url = new URL(req.url, "https://cinescope.local");
  const parts = url.pathname.replace(/^\/api\/?/, "").split("/").filter(Boolean);
  const route = parts[0] || "";
  const id = parts[1] || "";
  const dbRequired = ["auth", "me", "watchlist", "reviews"].includes(route);

  if (req.method === "GET" && route === "health") {
    const databaseConfigured = databaseIsConfigured();
    let databaseConnected = false;
    if (databaseConfigured) {
      try {
        const db = await getDatabase();
        await db.command({ ping: 1 });
        databaseConnected = true;
      } catch (error) {
        console.error("[CineScope health] Database ping failed:", error.message);
      }
    }
    reply(res, 200, {
      ok: true,
      databaseConfigured,
      databaseConnected,
      databaseStatus: !databaseConfigured ? "not_configured" : databaseConnected ? "connected" : "connection_failed",
      movieCatalogueConfigured: Boolean(process.env.TMDB_API_KEY || process.env.TMDB_READ_ACCESS_TOKEN),
    });
    return;
  }

  if (req.method === "GET" && route === "movies" && !id) {
    const page = Math.min(500, Math.max(1, Number(url.searchParams.get("page")) || 1));
    const category = url.searchParams.get("category") || "trending";
    const query = cleanText(url.searchParams.get("query"), 100);
    let path = "/trending/movie/week";
    const params = { page, language: "en-US" };

    if (query) {
      path = "/search/movie";
      params.query = query;
      const requestedRegion = url.searchParams.get("region");
      if (category === "tamil") params.region = requestedRegion || "IN";
    } else if (category === "popular") {
      path = "/movie/popular";
    } else if (category === "top_rated") {
      path = "/movie/top_rated";
    } else if (category === "upcoming") {
      path = "/movie/upcoming";
    } else if (category === "discover" || category === "tamil") {
      path = "/discover/movie";
      params.sort_by = url.searchParams.get("sort") || (category === "tamil" ? "popularity.desc" : "popularity.desc");
      params.with_genres = url.searchParams.get("genre") || undefined;
      params.primary_release_year = url.searchParams.get("year") || undefined;
      params.with_original_language = url.searchParams.get("with_original_language") || (category === "tamil" ? "ta" : undefined);
      params.region = url.searchParams.get("region") || (category === "tamil" ? "IN" : undefined);
    } else {
      params.region = url.searchParams.get("region") || undefined;
      params.with_original_language = url.searchParams.get("with_original_language") || undefined;
    }

    const data = await getTmdb(path, params);
    if (category === "tamil" && query && Array.isArray(data.results)) {
      data.results = data.results.filter((movie) => movie.original_language === "ta");
      data.total_results = data.results.length;
      data.total_pages = data.results.length ? 1 : 0;
    }
    reply(res, 200, data);
    return;
  }

  if (req.method === "GET" && route === "movies" && id) {
    const movieId = Number(id);
    if (!Number.isInteger(movieId) || movieId <= 0) {
      reply(res, 400, { error: "Invalid movie ID." });
      return;
    }
    const data = await getTmdb("/movie/" + movieId, { append_to_response: "videos,credits", language: "en-US" });
    let reviews = [];
    let rating = null;
    if (databaseIsConfigured()) {
      const db = await getDatabase();
      reviews = await db.collection("reviews").find({ movieId }).sort({ createdAt: -1 }).limit(30).toArray();
      const summary = await db.collection("reviews").aggregate([
        { $match: { movieId } },
        { $group: { _id: null, average: { $avg: "$rating" }, count: { $sum: 1 } } },
      ]).toArray();
      rating = summary[0] || null;
    }
    reply(res, 200, { movie: data, reviews, communityRating: rating });
    return;
  }

  if (req.method === "GET" && route === "recommendations") {
    const db = databaseIsConfigured() ? await getDatabase() : null;
    const token = readToken(req);
    let genres = [];
    if (db && token) {
      const user = await db.collection("users").findOne({ _id: new ObjectId(token.sub) });
      genres = user?.preferences?.genres || [];
    }
    const data = genres.length
      ? await getTmdb("/discover/movie", { with_genres: genres.join(","), sort_by: "vote_average.desc", "vote_count.gte": 100, page: 1 })
      : await getTmdb("/trending/movie/week", { page: 1 });
    reply(res, 200, data);
    return;
  }

  if (dbRequired) {
    const db = await getDatabase();
    const body = ["POST", "PUT", "PATCH"].includes(req.method) ? await readBody(req) : {};

    if (route === "auth" && req.method === "POST" && id === "register") {
      const username = cleanText(body.username, 24);
      const email = cleanText(body.email, 254).toLowerCase();
      const password = typeof body.password === "string" ? body.password : "";
      if (!/^[a-zA-Z0-9_]{3,24}$/.test(username)) {
        reply(res, 400, { error: "Username must be 3–24 characters and use letters, numbers or underscores." });
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        reply(res, 400, { error: "Enter a valid email address." });
        return;
      }
      if (password.length < 8 || password.length > 128) {
        reply(res, 400, { error: "Password must contain 8–128 characters." });
        return;
      }
      const { passwordHash, passwordSalt } = await hashPassword(password);
      try {
        const result = await db.collection("users").insertOne({
          username,
          email,
          passwordHash,
          passwordSalt,
          preferences: { genres: [] },
          createdAt: new Date(),
        });
        const user = { _id: result.insertedId, username, email, preferences: { genres: [] } };
        reply(res, 201, { token: createToken(user), user: { id: String(user._id), username, email, preferences: user.preferences } });
      } catch (error) {
        if (error.code === 11000) {
          reply(res, 409, { error: "That email or username is already registered." });
          return;
        }
        throw error;
      }
      return;
    }

    if (route === "auth" && req.method === "POST" && id === "login") {
      const email = cleanText(body.email, 254).toLowerCase();
      const password = typeof body.password === "string" ? body.password : "";
      const user = await db.collection("users").findOne({ email });
      const valid = user && await verifyPassword(password, user.passwordSalt, user.passwordHash);
      if (!valid) {
        reply(res, 401, { error: "Email or password is incorrect." });
        return;
      }
      reply(res, 200, {
        token: createToken(user),
        user: { id: String(user._id), username: user.username, email: user.email, preferences: user.preferences || { genres: [] } },
      });
      return;
    }

    if (route === "me" && req.method === "GET") {
      const user = await requireUser(req, db);
      reply(res, 200, { user: { id: String(user._id), username: user.username, email: user.email, preferences: user.preferences || { genres: [] } } });
      return;
    }

    if (route === "me" && req.method === "PUT") {
      const user = await requireUser(req, db);
      const genres = Array.isArray(body.genres) ? body.genres.map(Number).filter((value) => Number.isInteger(value) && value > 0).slice(0, 12) : [];
      await db.collection("users").updateOne({ _id: user._id }, { $set: { "preferences.genres": genres, updatedAt: new Date() } });
      reply(res, 200, { genres });
      return;
    }

    if (route === "watchlist" && req.method === "GET") {
      const user = await requireUser(req, db);
      const items = await db.collection("watchlist").find({ userId: user._id }).sort({ addedAt: -1 }).limit(200).toArray();
      reply(res, 200, { items });
      return;
    }

    if (route === "watchlist" && req.method === "POST") {
      const user = await requireUser(req, db);
      const movieId = Number(body.movieId);
      const title = cleanText(body.title, 160);
      if (!Number.isInteger(movieId) || movieId <= 0 || !title) {
        reply(res, 400, { error: "A valid movie ID and title are required." });
        return;
      }
      const item = {
        movieId,
        title,
        posterPath: cleanText(body.posterPath, 600),
        releaseDate: cleanText(body.releaseDate, 20),
        voteAverage: Number(body.voteAverage) || 0,
        addedAt: new Date(),
      };
      await db.collection("watchlist").updateOne(
        { userId: user._id, movieId },
        { $setOnInsert: { userId: user._id, ...item } },
        { upsert: true }
      );
      reply(res, 201, { saved: true });
      return;
    }

    if (route === "watchlist" && req.method === "DELETE" && id) {
      const user = await requireUser(req, db);
      await db.collection("watchlist").deleteOne({ userId: user._id, movieId: Number(id) });
      reply(res, 200, { removed: true });
      return;
    }

    if (route === "reviews" && req.method === "GET") {
      const movieId = Number(url.searchParams.get("movieId"));
      const query = Number.isInteger(movieId) && movieId > 0 ? { movieId } : {};
      const reviews = await db.collection("reviews").find(query).sort({ createdAt: -1 }).limit(50).toArray();
      reply(res, 200, { reviews });
      return;
    }

    if (route === "reviews" && req.method === "POST") {
      const user = await requireUser(req, db);
      const movieId = Number(body.movieId);
      const rating = Number(body.rating);
      const title = cleanText(body.title, 100);
      const content = cleanText(body.content, 2000);
      if (!Number.isInteger(movieId) || movieId <= 0 || !Number.isFinite(rating) || rating < 1 || rating > 10 || !content || content.length < 20) {
        reply(res, 400, { error: "Choose a rating from 1–10 and write at least 20 characters." });
        return;
      }
      const review = {
        userId: user._id,
        username: user.username,
        movieId,
        movieTitle: cleanText(body.movieTitle, 160),
        moviePoster: cleanText(body.moviePoster, 200),
        rating,
        title,
        content,
        containsSpoilers: Boolean(body.containsSpoilers),
        updatedAt: new Date(),
      };
      const result = await db.collection("reviews").findOneAndUpdate(
        { userId: user._id, movieId },
        { $set: review, $setOnInsert: { createdAt: new Date() } },
        { upsert: true, returnDocument: "after" }
      );
      reply(res, 201, { review: result });
      return;
    }

    if (route === "reviews" && req.method === "DELETE" && id) {
      const user = await requireUser(req, db);
      if (!ObjectId.isValid(id)) {
        reply(res, 400, { error: "Invalid review ID." });
        return;
      }
      const result = await db.collection("reviews").deleteOne({ _id: new ObjectId(id), userId: user._id });
      reply(res, result.deletedCount ? 200 : 404, { deleted: Boolean(result.deletedCount) });
      return;
    }
  }

  reply(res, 404, { error: "This API route does not exist." });
}

export default async function handler(req, res) {
  try {
    await handle(req, res);
  } catch (error) {
    const status = Number.isInteger(error.status) ? error.status : 500;
    if (status >= 500) console.error("[CineScope API]", error.message);
    reply(res, status, { error: status === 500 ? "Something went wrong. Please try again." : error.message });
  }
}
