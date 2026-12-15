import express from "express";
import { createServer as createViteServer } from "vite";
import apiHandler from "../lib/api-handler.js";

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "100kb" }));
app.use("/api", (req, res) => {
  req.url = "/api" + (req.url || "/");
  return apiHandler(req, res);
});
const vite = await createViteServer({ server: { middlewareMode: true }, appType: "spa" });
app.use(vite.middlewares);
const port = Number(process.env.PORT || 5173);
app.listen(port, "0.0.0.0", () => console.log("CineScope running on http://localhost:" + port));
