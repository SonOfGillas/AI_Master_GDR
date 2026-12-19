// API client for the v2 Worker. Base URL comes from VITE_API_URL at build time.
const API_URL = (import.meta.env.VITE_API_URL || "http://localhost:8787").replace(/\/$/, "");

const PLAYER_KEY = "aimaster.player_key";
const ADMIN_KEY = "aimaster.admin_key";

/** 128-bit random key generated once per browser (plan 7.6); the server stores only its hash. */
export function playerKey() {
  let key = localStorage.getItem(PLAYER_KEY);
  if (!key) {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    key = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
    localStorage.setItem(PLAYER_KEY, key);
  }
  return key;
}

export const adminKey = () => sessionStorage.getItem(ADMIN_KEY);
export const setAdminKey = (key) =>
  key ? sessionStorage.setItem(ADMIN_KEY, key) : sessionStorage.removeItem(ADMIN_KEY);

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message || code);
    this.status = status;
    this.code = code;
  }
}

async function request(method, path, { body, asPlayer = false } = {}) {
  const headers = {};
  const admin = adminKey();
  // With the admin unlocked every call goes as admin, except those that must identify the browser (join).
  if (admin && !asPlayer) headers["x-admin-key"] = admin;
  else headers["x-player-key"] = playerKey();
  if (body !== undefined) headers["content-type"] = "application/json";

  let response;
  try {
    response = await fetch(API_URL + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "network", `Server non raggiungibile (${API_URL})`);
  }
  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, data.error || "error", data.message || `Errore ${response.status}`);
  return data;
}

export const api = {
  baseUrl: API_URL,
  health: () => request("GET", "/health"),
  whoami: () => request("GET", "/whoami"),
  /** Checks an admin key without storing it. */
  checkAdmin: async (key) => {
    const res = await fetch(API_URL + "/whoami", { headers: { "x-admin-key": key } });
    return res.ok;
  },

  join: (campaignId, token) =>
    request("POST", "/join", { body: { campaign_id: campaignId, invite_token: token }, asPlayer: true }),
  listCampaigns: () => request("GET", "/campaigns"),
  getCampaign: (id) => request("GET", `/campaigns/${id}`),
  getMatch: (id) => request("GET", `/matches/${id}`),

  createCampaign: (title, firstMatchTitle) =>
    request("POST", "/admin/campaigns", { body: { title, first_match_title: firstMatchTitle || undefined } }),
  createMatch: (campaignId, title) => request("POST", `/admin/campaigns/${campaignId}/matches`, { body: { title } }),
  createInvite: (campaignId) => request("POST", `/admin/campaigns/${campaignId}/invites`),
  listInvites: (campaignId) => request("GET", `/admin/campaigns/${campaignId}/invites`),
  revokeInvite: (campaignId, inviteId) => request("DELETE", `/admin/campaigns/${campaignId}/invites/${inviteId}`),
};
