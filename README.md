# CineScope — Movie Discovery & Review Platform

A responsive movie discovery and review platform built with React, Vite, Vercel Functions and MongoDB Atlas. Discover films, explore community reviews, write your own reviews, save a watchlist and get genre-based recommendations.

## Features
- Movie discovery: trending, popular, top-rated and upcoming lists
- Search and genre filtering
- Movie detail view with overview, TMDB score, community ratings and YouTube trailer link
- Account registration and sign-in with scrypt password hashing and signed expiring tokens
- Write or update one review per movie, with a 1–10 score and spoiler flag
- Personal watchlist synced to MongoDB for signed-in users
- Genre preferences and recommendation feed
- Responsive dark cinema-inspired interface
- Demo catalogue when TMDB credentials are not set

## Stack
- React 19 + Vite 8
- Vercel serverless API functions
- MongoDB Atlas + MongoDB Node.js driver
- TMDB API for movie metadata
- Node.js built-in crypto for password hashing and signed sessions

## Run locally
1. Install Node.js 20 or later.
2. Run npm install.
3. Copy .env.example to .env and fill in the variables below.
4. Start the app with npm run dev.
5. Open http://localhost:5173.

## Environment variables
| Variable | Required | Description |
|---|---|---|
| MONGODB_URI | For accounts/reviews/watchlists | MongoDB Atlas connection string |
| MONGODB_DB | No | Database name; defaults to cinescope |
| JWT_SECRET | For authentication | Random secret, at least 32 characters |
| TMDB_READ_ACCESS_TOKEN | For live movie catalogue | TMDB API Read Access Token |
| TMDB_API_KEY | Alternative | TMDB API v3 key |

Create a database user in Atlas and allow network access from your deployment. Add secrets through Vercel Project Settings → Environment Variables; do not commit .env.

## Deploy to Vercel
1. Import Dharaneesh375/Movie-Recommendation-and-Review from GitHub in Vercel.
2. Keep the root directory at the repository root and the framework as Vite.
3. Add the environment variables above to Production, Preview and Development as needed.
4. Deploy. The api folder is deployed as serverless functions and vercel.json rewrites frontend routes to index.html.

## MongoDB collections
The app uses a dedicated cinescope database with users, reviews and watchlist collections. Indexes are created automatically at first use. It does not modify the Atlas sample_mflix database.

## TMDB attribution
This product uses the TMDB API but is not endorsed or certified by TMDB. Movie posters, backdrops and metadata are supplied by TMDB when the API is configured.
