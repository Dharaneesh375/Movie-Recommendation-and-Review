import apiHandler from "../lib/api-handler.js";

export default async function handler(req, res) {
  const requestUrl = new URL(req.url || "/", "https://cinescope.local");
  const route = requestUrl.searchParams.get("__path") || "";
  requestUrl.searchParams.delete("__path");
  const query = requestUrl.searchParams.toString();
  req.url = "/api/" + route.replace(/^\/+/, "") + (query ? "?" + query : "");
  return apiHandler(req, res);
}
