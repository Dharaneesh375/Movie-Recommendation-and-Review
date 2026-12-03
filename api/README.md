# CineScope API

Set these environment variables in Vercel or a local .env file:
- MONGODB_URI: MongoDB Atlas app connection string. Keep private.
- MONGODB_DB: database name (defaults to cinescope).
- JWT_SECRET: random string of at least 32 characters.
- TMDB_READ_ACCESS_TOKEN or TMDB_API_KEY: TMDB credential (optional for the demo catalogue).

The API creates indexes on first database access. Existing sample_mflix data is not changed.

Routes:
- GET /api/health
- GET /api/movies?category=trending|popular|top_rated|upcoming&query=
- GET /api/movies/:id
- GET /api/recommendations
- POST /api/auth/register and POST /api/auth/login
- GET /api/me and PUT /api/me
- GET|POST /api/watchlist; DELETE /api/watchlist/:movieId
- GET|POST /api/reviews; DELETE /api/reviews/:reviewId

Passwords use scrypt hashes. Sessions use signed expiring bearer tokens.
