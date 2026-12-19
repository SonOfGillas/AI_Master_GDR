async function request(path, options = {}) {
  const response = await fetch(`/api${path}`, options);
  if (!response.ok) {
    let detail = `Errore ${response.status}`;
    try {
      const body = await response.json();
      detail = body.detail || detail;
    } catch (_) {
      detail = (await response.text()) || detail;
    }
    throw new Error(detail);
  }
  if (response.status === 204) return null;
  return response.json();
}

const json = (method, body) => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const api = {
  settings: () => request("/settings"),

  listCampaigns: () => request("/campaigns"),
  createCampaign: (data) => request("/campaigns", json("POST", data)),
  updateCampaign: (id, data) => request(`/campaigns/${id}`, json("PATCH", data)),
  deleteCampaign: (id) => request(`/campaigns/${id}`, { method: "DELETE" }),
  getLog: (id) => request(`/campaigns/${id}/story-log`),
  saveLog: (id, content) => request(`/campaigns/${id}/story-log`, json("PUT", { content })),

  listDocs: (id) => request(`/campaigns/${id}/docs`),
  uploadDoc: (id, file, category) => {
    const form = new FormData();
    form.append("file", file);
    form.append("category", category);
    return request(`/campaigns/${id}/docs`, { method: "POST", body: form });
  },
  updateDoc: (id, docId, data) => request(`/campaigns/${id}/docs/${docId}`, json("PATCH", data)),
  deleteDoc: (id, docId) => request(`/campaigns/${id}/docs/${docId}`, { method: "DELETE" }),
  docUrl: (id, docId) => `/api/campaigns/${id}/docs/${docId}/file`,

  listExtensions: (id) => request(`/campaigns/${id}/extensions`),
  createExtension: (id, data) => request(`/campaigns/${id}/extensions`, json("POST", data)),
  updateExtension: (id, extId, data) =>
    request(`/campaigns/${id}/extensions/${extId}`, json("PATCH", data)),
  deleteExtension: (id, extId) =>
    request(`/campaigns/${id}/extensions/${extId}`, { method: "DELETE" }),

  listChats: (id) => request(`/campaigns/${id}/chats`),
  createChat: (id, name) => request(`/campaigns/${id}/chats`, json("POST", { name })),
  getChat: (id, chatId) => request(`/campaigns/${id}/chats/${chatId}`),
  renameChat: (id, chatId, name) => request(`/campaigns/${id}/chats/${chatId}`, json("PATCH", { name })),
  deleteChat: (id, chatId) => request(`/campaigns/${id}/chats/${chatId}`, { method: "DELETE" }),
  sendMessage: (id, chatId, content, mode) =>
    request(`/campaigns/${id}/chats/${chatId}/messages`, json("POST", { content, mode })),
};
