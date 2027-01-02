// API client for the v2 Worker. Base URL comes from VITE_API_URL at build time.
import { since, STEP } from "./pages/tableNow.js";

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

/** "Link per rientrare" (play by post, Riccardo 20/12/2026): the same key on another device, same PC. */
export function setPlayerKey(key) {
  if (/^[A-Za-z0-9_-]{22,128}$/.test(key)) localStorage.setItem(PLAYER_KEY, key);
}

/** "Esci": this browser forgets who it is and becomes a new player (it can log in by name again). */
export function logoutPlayer() {
  localStorage.removeItem(PLAYER_KEY);
  localStorage.removeItem("aimaster.display_name");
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

/** Binary GET with the same keys as request(): returns an object URL (images need the admin key). */
async function requestBlobUrl(path) {
  const headers = {};
  const admin = adminKey();
  if (admin) headers["x-admin-key"] = admin;
  else headers["x-player-key"] = playerKey();
  const response = await fetch(API_URL + path, { headers });
  if (!response.ok) throw new ApiError(response.status, "error", `Errore ${response.status}`);
  return URL.createObjectURL(await response.blob());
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

  join: (campaignId, token, displayName) =>
    request("POST", "/join", { body: { campaign_id: campaignId, invite_token: token, ...(displayName ? { display_name: displayName } : {}) }, asPlayer: true }),
  // Login by name, no password (Riccardo, 20/12/2026): the invite is the shared secret.
  joinMembers: (campaignId, token) =>
    request("POST", "/join/members", { body: { campaign_id: campaignId, invite_token: token }, asPlayer: true }),
  joinAs: (campaignId, token, name) =>
    request("POST", "/join/as", { body: { campaign_id: campaignId, invite_token: token, name }, asPlayer: true }),
  me: () => request("GET", "/me", { asPlayer: true }),
  // 16.8: a handout shown in the match (players: only once shown; the admin key sees all).
  matchImageUrl: (matchId, imageId) => requestBlobUrl(`/matches/${matchId}/images/${imageId}`),
  // Push notifications (Riccardo, 21/12/2026).
  pushKey: () => request("GET", "/push/key"),
  pushSubscribe: (sub) => request("POST", "/push/subscribe", { body: sub, asPlayer: true }),
  pushUnsubscribe: (endpoint) => request("POST", "/push/unsubscribe", { body: { endpoint }, asPlayer: true }),
  // Custom characters (Riccardo, 21/12/2026): always as the player, even with the admin unlocked.
  creation: (campaignId) => request("GET", `/campaigns/${campaignId}/creation`, { asPlayer: true }),
  creationStart: (campaignId, method, age) => request("POST", `/campaigns/${campaignId}/creation/start`, { body: { method, age }, asPlayer: true }),
  creationPreview: (campaignId, choices) => request("POST", `/campaigns/${campaignId}/creation/preview`, { body: choices, asPlayer: true }),
  creationCreate: (campaignId, choices) => request("POST", `/campaigns/${campaignId}/creation`, { body: choices, asPlayer: true }),
  setMyName: (campaignId, name) => request("PUT", `/campaigns/${campaignId}/me`, { body: { display_name: name }, asPlayer: true }),
  // Pokérole's data (docs/PIANO_POKEROLE.md, phase 2): the lists only as admin, the pictures for every member.
  pokerole: (campaignId) => {
    const base = `/admin/campaigns/${campaignId}/pokerole`;
    return {
      overview: () => request("GET", base),
      list: (kind) => request("GET", `${base}/${kind}`),
      entry: (kind, id) => request("GET", `${base}/${kind}/${id}`),
      edit: (kind, id, patch) => request("PATCH", `${base}/${kind}/${id}`, { body: { patch } }),
      settle: (id, settled) => request("PUT", `${base}/doubts/${id}`, { body: { settled } }),
      iconUrl: (key) => requestBlobUrl(`/campaigns/${campaignId}/pokerole/icons/${key}`),
      imageUrl: (sha) => requestBlobUrl(`/campaigns/${campaignId}/pokerole/images/${sha}`),
      // Adventures and ready-made characters.
      adventures: () => request("GET", `${base}/adventures`),
      adventure: (id) => request("GET", `${base}/adventures/${id}`),
      saveAdventure: (id, body) => request(id ? "PUT" : "POST", `${base}/adventures${id ? `/${id}` : ""}`, { body }),
      dropAdventure: (id) => request("DELETE", `${base}/adventures/${id}`),
      premade: (id) => request("GET", `${base}/premades/${id}`),
      savePremade: (id, body) => request(id ? "PUT" : "POST", `${base}/premades${id ? `/${id}` : ""}`, { body }),
      growPremade: (id, body) => request("POST", `${base}/premades/${id}/pokemon`, { body }),
      dropPremade: (id) => request("DELETE", `${base}/premades/${id}`),
      premadeCreation: () => request("GET", `${base}/premades/creation`),
      premadeStarter: (species, rank) => request("GET", `${base}/premades/creation/${encodeURIComponent(species)}?rank=${rank}`),
      sprites: () => request("GET", `/campaigns/${campaignId}/pokerole/sprites`),
      spriteUrl: (key) => requestBlobUrl(`/campaigns/${campaignId}/pokerole/sprites/${key}`),
    };
  },
  // Trainers and teams of a match (phase 3). Own things always with the player's key; asAdmin sees and does everything.
  pkTable: (matchId, asAdmin = false) => {
    const base = `/matches/${matchId}/pokerole`;
    const as = { asPlayer: !asAdmin };
    return {
      view: () => request("GET", base, as),
      creation: () => request("GET", `${base}/creation`, as),
      starter: (species) => request("GET", `${base}/creation/${species}`, as),
      create: (body) => request("POST", `${base}/trainer`, { body, asPlayer: true }),
      oldTrainers: () => request("GET", `${base}/trainer/old`, { asPlayer: true }),
      bring: (match) => request("POST", `${base}/trainer/old`, { body: { match }, asPlayer: true }),
      ready: () => request("GET", `${base}/trainer/ready`, { asPlayer: true }),
      take: (character) => request("POST", `${base}/trainer/ready`, { body: { character }, asPlayer: true }),
      setAdventure: (adventure) => request("PUT", `/admin${base}/adventure`, { body: { adventure } }),
      contestOptions: () => request("GET", `${base}/story/contest`, { asPlayer: true }),
      setFace: (key) => request("PUT", `${base}/face`, { body: { key }, asPlayer: true }),
      startOver: () => request("DELETE", `${base}/trainer`, { asPlayer: true }),
      sheet: (id) => request("GET", `${base}/pokemon/${id}`, as),
      change: (id, body) => request("PATCH", `${base}/pokemon/${id}`, { body, ...as }),
      dexPage: (species) => request("GET", `${base}/dex/${encodeURIComponent(species)}`, as),
      // The practice arena (phase 4): every choice carries the number of the step it answers.
      arena: () => request("GET", `${base}/arena`, { asPlayer: true }),
      arenaStart: (body) => request("POST", `${base}/arena`, { body, asPlayer: true }),
      arenaChoose: (seq, choice) => request("POST", `${base}/arena/choose`, { body: { seq, choice }, asPlayer: true }),
      arenaUndo: (seq) => request("POST", `${base}/arena/undo`, { body: { seq }, asPlayer: true }),
      arenaReactions: (reactions) => request("PUT", `${base}/arena/reactions`, { body: { reactions }, asPlayer: true }),
      arenaClose: () => request("DELETE", `${base}/arena`, { asPlayer: true }),
      // The story (phase 5). The admin's own actions answer with the admin's view: the page then reads its own again.
      story: (after = 0) => request("GET", `${base}/story?${since(after)}`, as),
      older: (before) => request("GET", `/matches/${matchId}/messages?before=${before}&limit=${STEP}`, as),
      storyDo: (body, after = 0) => request("POST", `${base}/story?after=${after}`, { body, asPlayer: true }),
      storyAdmin: (body) => request("POST", `/admin${base}/story`, { body }),
      storySecrets: () => request("GET", `/admin${base}/story`),
      storyMap: () => request("GET", `${base}/story/map`, as),
      storyShop: () => request("GET", `${base}/story/shop`, as),
      storyBattle: (trainerId = null) => request("GET", `${base}/story/battle${trainerId ? `/${trainerId}` : ""}`, as),
      storyBattleDo: (body) => request("POST", `${base}/story/battle`, { body, asPlayer: true }),
      moveItem: (body) => request("POST", `${base}/bag`, { body, asPlayer: true }),
      goal: (index, done) => request("PUT", `${base}/goals/${index}`, { body: { done }, asPlayer: true }),
      answerGoal: (text, accept) => request("POST", `${base}/goals/offer`, { body: { text, accept }, asPlayer: true }),
      addGoal: (text) => request("POST", `${base}/goals`, { body: { text }, asPlayer: true }),
      // Growing (phase 6). `machine`: only what a machine of the bag teaches.
      growth: (id, machine = null) => request("GET", `${base}/pokemon/${id}/growth${machine ? `?machine=${encodeURIComponent(machine)}` : ""}`, as),
      grow: (id, body) => request("POST", `${base}/pokemon/${id}/growth`, { body, asPlayer: true }),
      trainerGrowth: () => request("GET", `${base}/growth`, { asPlayer: true }),
      promote: (body) => request("POST", `${base}/growth`, { body, asPlayer: true }),
      training: () => request("GET", `${base}/training`, { asPlayer: true }),
      moves: () => request("GET", `${base}/moves`, { asPlayer: true }),
      give: (trainerId, gift) => request("POST", `/admin${base}/trainers/${trainerId}/give`, { body: gift }),
      fixPokemon: (id, fix) => request("PATCH", `/admin${base}/pokemon/${id}`, { body: fix }),
      fixTrainer: (id, fix) => request("PATCH", `/admin${base}/trainers/${id}`, { body: fix }),
      remove: (trainerId) => request("DELETE", `/admin${base}/trainers/${trainerId}`),
    };
  },
  listCampaigns: () => request("GET", "/campaigns"),
  getCampaign: (id) => request("GET", `/campaigns/${id}`),
  getMatch: (id) => request("GET", `/matches/${id}`),

  // Phase 3: seats, messages, /roll, the own sheet. Seats belong to the browser: always the player key.
  seats: (matchId) => request("GET", `/matches/${matchId}/seats`, { asPlayer: true }),
  seatsAsAdmin: (matchId) => request("GET", `/matches/${matchId}/seats`),
  claimSeat: (matchId, characterId, displayName, switchSeat = false) =>
    request("POST", `/matches/${matchId}/seats/${characterId}/claim`, { body: { display_name: displayName, switch: switchSeat }, asPlayer: true }),
  releaseSeat: (matchId, characterId, asAdmin = false) =>
    request("POST", `/matches/${matchId}/seats/${characterId}/release`, { asPlayer: !asAdmin }),
  messages: (matchId, after = 0, rollsRev = 0) => request("GET", `/matches/${matchId}/messages?${since(after)}&rolls_rev=${rollsRev}`, { asPlayer: true }),
  messagesAsAdmin: (matchId, after = 0, rollsRev = 0) => request("GET", `/matches/${matchId}/messages?${since(after)}&rolls_rev=${rollsRev}`),
  older: (matchId, before, asPlayer) => request("GET", `/matches/${matchId}/messages?before=${before}&limit=${STEP}`, { asPlayer }),
  // Luck and pushed rolls: { choice: accept | luck | push | push_confirm | push_cancel, level?, reason? }.
  decideRoll: (matchId, rollId, body) => request("POST", `/matches/${matchId}/rolls/${rollId}`, { body, asPlayer: true }),
  // The check that brings Luck back, when it is offered (table.luck).
  recoverLuck: (matchId) => request("POST", `/matches/${matchId}/luck`, { asPlayer: true }),
  // What the scenario has taught, once the admin has said it is over (sheet.growth).
  rollGrowth: (matchId) => request("POST", `/matches/${matchId}/growth`, { asPlayer: true }),
  endScenario: (matchId, over) => request("PUT", `/admin/matches/${matchId}/scenario-over`, { body: { over } }),
  // Phase 4: mode "oog" asks the Master out of game (no lock, no memory).
  postMessage: (matchId, content, mode = "narrative") => request("POST", `/matches/${matchId}/messages`, { body: { content, mode }, asPlayer: true }),
  // An enemy attacks: choice is dodge | fight_back (melee) or cover | none (firearms).
  attackMode: (matchId, mode, bersagli) => request("POST", `/matches/${matchId}/attack-mode`, { body: { mode, ...(bersagli ? { bersagli } : {}) }, asPlayer: true }),
  react: (matchId, messageId, index, choice) => request("POST", `/matches/${matchId}/messages/${messageId}/reaction`, { body: { index, choice }, asPlayer: true }),
  // Undo, regenerate and retry: the turn's author with the player key, or the admin.
  stopLong: (matchId) => request("POST", `/matches/${matchId}/long/stop`, { asPlayer: true }),
  undoTurn: (matchId, asAdmin = false) => request("POST", `/matches/${matchId}/turns/last/undo`, { asPlayer: !asAdmin }),
  regenerateTurn: (matchId, asAdmin = false) => request("POST", `/matches/${matchId}/turns/last/regenerate`, { asPlayer: !asAdmin }),
  // Rounds: the Master answers now, with what the group has said so far.
  proceedTurn: (matchId, asAdmin = false) => request("POST", `/matches/${matchId}/turns/last/proceed`, { asPlayer: !asAdmin }),
  retryTurn: (matchId, turnId, asAdmin = false) => request("POST", `/matches/${matchId}/turns/${turnId}/retry`, { asPlayer: !asAdmin }),
  diary: (matchId) => request("GET", `/matches/${matchId}/diary`),
  storyLogUrl: (matchId) => requestBlobUrl(`/matches/${matchId}/story-log.md`),
  // Phase 5: party NPCs played by the Master, and Plan → Narrate per match.
  // A dead PC: choice is spectator | npc | new (Riccardo, 20/12/2026).
  // `talk`: before a new character comes in, the player and the Master decide how.
  fallenChoice: (matchId, choice, characterId = null) => request("POST", `/matches/${matchId}/fallen/choice`, { body: { choice, character_id: characterId, talk: true }, asPlayer: true }),
  // The talk with the Master before playing: always the player's own.
  intro: (matchId) => request("GET", `/matches/${matchId}/intro`, { asPlayer: true }),
  introDo: (matchId, body) => request("POST", `/matches/${matchId}/intro`, { body, asPlayer: true }),
  markFallen: (matchId, characterId, cause) => request("PUT", `/admin/matches/${matchId}/fallen/${characterId}`, { body: { cause } }),
  revive: (matchId, characterId) => request("DELETE", `/admin/matches/${matchId}/fallen/${characterId}`),
  setPartyNpc: (matchId, characterId, inParty) => request(inParty ? "PUT" : "DELETE", `/admin/matches/${matchId}/party/${characterId}`),
  setPlanMode: (matchId, planMode, narratorTemperature) =>
    request("PUT", `/admin/matches/${matchId}/plan-mode`, { body: { plan_mode: planMode, ...(narratorTemperature !== undefined ? { narrator_temperature: narratorTemperature } : {}) } }),
  memory: (matchId) => {
    const base = `/admin/matches/${matchId}`;
    return {
      view: () => request("GET", `${base}/memory`),
      edit: (op) => request("POST", `${base}/memory`, { body: op }),
      decideProposal: (id, approve) => request("POST", `${base}/proposals/${id}`, { body: { approve } }),
      backstage: (turnId) => request("GET", `${base}/turns/${turnId}/backstage`),
      retryArchive: (turnId) => request("POST", `${base}/turns/${turnId}/archive`),
      sessionPrep: () => request("GET", `${base}/session-prep`),
      prepareSession: (notes) => request("POST", `${base}/session-prep`, { body: { notes: notes || null } }),
      decideHook: (id, decision, how) => request("POST", `${base}/hooks`, { body: { id, decision, how } }),
      plan: () => request("GET", `${base}/master-plan`),
      savePlan: (plan, locked) => request("PUT", `${base}/master-plan`, { body: { plan, locked } }),
      updatePlan: () => request("POST", `${base}/master-plan/update`),
      closeChapter: () => request("POST", `${base}/chapter`),
      rebuildEstimate: () => request("GET", `${base}/rebuild`),
      rebuild: () => request("POST", `${base}/rebuild`),
    };
  },
  characterView: (matchId, characterId, asAdmin = false) =>
    request("GET", `/matches/${matchId}/characters/${characterId}`, { asPlayer: !asAdmin }),
  setCharacterState: (matchId, characterId, key, value, reason) =>
    request("PUT", `/admin/matches/${matchId}/characters/${characterId}/state`, { body: { key, value, reason } }),

  createCampaign: (title, firstMatchTitle, game, gameSettings) =>
    request("POST", "/admin/campaigns", { body: { title, first_match_title: firstMatchTitle || undefined, game, game_settings: gameSettings } }),
  createMatch: (campaignId, title, scenarioId) =>
    request("POST", `/admin/campaigns/${campaignId}/matches`, { body: { title, scenario_id: scenarioId || undefined } }),
  // Admin: the scenario of a match (before its first turn), the opening, and deletion with the key typed again.
  setMatchScenario: (matchId, scenarioId) => request("PUT", `/admin/matches/${matchId}/scenario`, { body: { scenario_id: scenarioId || null } }),
  startMatch: (matchId) => request("POST", `/admin/matches/${matchId}/start`),
  god: (matchId, text) => request("POST", `/admin/matches/${matchId}/god`, { body: { text } }),
  deleteMatch: (matchId, adminKey) => request("DELETE", `/admin/matches/${matchId}`, { body: { admin_key: adminKey } }),
  createInvite: (campaignId) => request("POST", `/admin/campaigns/${campaignId}/invites`),
  listInvites: (campaignId) => request("GET", `/admin/campaigns/${campaignId}/invites`),
  revokeInvite: (campaignId, inviteId) => request("DELETE", `/admin/campaigns/${campaignId}/invites/${inviteId}`),

  // Phase 2 content (admin): documents, digest, glossary, scenarios, jobs.
  content: (campaignId) => {
    const base = `/admin/campaigns/${campaignId}`;
    const q = (params) => new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== "")).toString();
    return {
      documents: () => request("GET", `${base}/documents`),
      setDocumentActive: (id, active) => request("PATCH", `${base}/documents/${id}`, { body: { active } }),
      digest: () => request("GET", `${base}/digest`),
      startDigest: () => request("POST", `${base}/digest`),
      updateDigest: (text) => request("PUT", `${base}/digest`, { body: { text } }),
      approveDigest: () => request("POST", `${base}/digest/approve`),
      glossary: (status) => request("GET", `${base}/glossary?${q({ status })}`),
      setGlossary: (term_play, term_source, status) =>
        request("PUT", `${base}/glossary`, { body: { term_play, term_source, status } }),
      search: (text, kind, scenarioId) => request("GET", `${base}/search?${q({ q: text, kind, scenario_id: scenarioId, k: 5 })}`),
      scenarios: () => request("GET", `${base}/scenarios`),
      scenario: (id) => request("GET", `${base}/scenarios/${id}`),
      prepare: (id) => request("POST", `${base}/scenarios/${id}/prepare`),
      updateExcerpt: (id, text) => request("PUT", `${base}/scenarios/${id}/excerpt`, { body: { text } }),
      updateChapter: (id, ord, index_text) => request("PUT", `${base}/scenarios/${id}/chapters/${ord}`, { body: { index_text } }),
      updateReference: (id, refId, patch) => request("PATCH", `${base}/scenarios/${id}/reference/${refId}`, { body: patch }),
      approve: (id, what, chapter) => request("POST", `${base}/scenarios/${id}/approve`, { body: { what, chapter } }),
      setGameEdition: (rules_edition) => request("PUT", `${base}/rules-edition`, { body: { rules_edition } }),
      setScenarioEdition: (id, rules_edition) => request("PUT", `${base}/scenarios/${id}/rules-edition`, { body: { rules_edition } }),
      startConversion: (id, sources) => request("POST", `${base}/scenarios/${id}/conversion`, { body: { sources } }),
      updateConversion: (id, text) => request("PUT", `${base}/scenarios/${id}/conversion`, { body: { text } }),
      approveConversion: (id) => request("POST", `${base}/scenarios/${id}/conversion/approve`),
      contextPreview: (id, text, chapter) =>
        request("GET", `${base}/scenarios/${id}/context-preview?${q({ q: text, chapter })}`),
      images: (filter) => request("GET", `${base}/images?${q(filter)}`),
      imageUrl: (imgId) => requestBlobUrl(`${base}/images/${imgId}/file`),
      updateImage: (imgId, patch) => request("PATCH", `${base}/images/${imgId}`, { body: patch }),
      approveImages: (ids, approved = true) => request("POST", `${base}/images/approve`, { body: { ids, approved } }),
      deleteImage: (imgId) => request("DELETE", `${base}/images/${imgId}`),
      rollables: () => request("GET", `${base}/rollables`),
      extractRollables: (sources) => request("POST", `${base}/rollables`, { body: { sources } }),
      saveRollables: (catalogue) => request("PUT", `${base}/rollables`, { body: catalogue }),
      approveRollables: () => request("POST", `${base}/rollables/approve`),
      creationRules: () => request("GET", `${base}/creation-rules`),
      saveCreationRules: (rules) => request("PUT", `${base}/creation-rules`, { body: rules }),
      sheetTemplate: () => request("GET", `${base}/sheet-template`),
      saveSheetTemplate: (template) => request("PUT", `${base}/sheet-template`, { body: template }),
      upgradeSheets: () => request("POST", `${base}/sheet-template/upgrade-sheets`),
      proposeSheetTemplate: (source_text) => request("POST", `${base}/sheet-template/propose`, { body: { source_text } }),
      characters: (archived) => request("GET", `${base}/characters?${q({ archived: archived ? "1" : undefined })}`),
      character: (id) => request("GET", `${base}/characters/${id}`),
      importCharacter: (source_text, scenario_id) => request("POST", `${base}/characters`, { body: { source_text, scenario_id } }),
      saveSheet: (id, data, verify) => request("PUT", `${base}/characters/${id}/sheet`, { body: { data, verify } }),
      updateCharacter: (id, patch) => request("PATCH", `${base}/characters/${id}`, { body: patch }),
      jobs: () => request("GET", `${base}/jobs`),
      retryJob: (id) => request("POST", `${base}/jobs/${id}/retry`),
      usage: () => request("GET", `${base}/usage`),
    };
  },
};
