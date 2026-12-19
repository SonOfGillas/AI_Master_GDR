import { useState } from "react";

export default function Sidebar({
  campaigns,
  selectedCampaignId,
  onSelectCampaign,
  onCreateCampaign,
  onDeleteCampaign,
  chats,
  selectedChatId,
  onSelectChat,
  onCreateChat,
  onDeleteChat,
}) {
  const [newCampaign, setNewCampaign] = useState("");
  const [newChat, setNewChat] = useState("");

  const addCampaign = async (event) => {
    event.preventDefault();
    const name = newCampaign.trim();
    if (!name) return;
    await onCreateCampaign(name);
    setNewCampaign("");
  };

  const addChat = async (event) => {
    event.preventDefault();
    const name = newChat.trim();
    if (!name) return;
    await onCreateChat(name);
    setNewChat("");
  };

  return (
    <aside className="sidebar">
      <div className="brand">
        <span className="brand-mark">◆</span>
        <div>
          <strong>AI Master</strong>
          <small>GDR testuali</small>
        </div>
      </div>

      <div className="sidebar-section">
        <h3>Campagne</h3>
        <div className="list">
          {campaigns.map((campaign) => (
            <div
              key={campaign.id}
              className={`list-item ${campaign.id === selectedCampaignId ? "active" : ""}`}
            >
              <button className="list-main" onClick={() => onSelectCampaign(campaign.id)}>
                <span>{campaign.name}</span>
                <small>{campaign.chat_count} chat · {campaign.doc_count} PDF</small>
              </button>
              <button
                className="icon-btn danger"
                title="Elimina campagna"
                onClick={() => {
                  if (window.confirm(`Eliminare la campagna "${campaign.name}"?`))
                    onDeleteCampaign(campaign.id);
                }}
              >
                ×
              </button>
            </div>
          ))}
          {campaigns.length === 0 && <p className="muted">Nessuna campagna</p>}
        </div>
        <form className="inline-form" onSubmit={addCampaign}>
          <input
            value={newCampaign}
            onChange={(e) => setNewCampaign(e.target.value)}
            placeholder="Nuova campagna…"
            aria-label="Nome nuova campagna"
          />
          <button className="icon-btn" type="submit" title="Crea campagna">+</button>
        </form>
      </div>

      {selectedCampaignId && (
        <div className="sidebar-section grow">
          <h3>Conversazioni</h3>
          <div className="list">
            {chats.map((chat) => (
              <div
                key={chat.id}
                className={`list-item ${chat.id === selectedChatId ? "active" : ""}`}
              >
                <button className="list-main" onClick={() => onSelectChat(chat.id)}>
                  <span>{chat.name}</span>
                  <small>{chat.message_count} messaggi</small>
                </button>
                <button
                  className="icon-btn danger"
                  title="Elimina chat"
                  onClick={() => {
                    if (window.confirm(`Eliminare la chat "${chat.name}"?`))
                      onDeleteChat(chat.id);
                  }}
                >
                  ×
                </button>
              </div>
            ))}
            {chats.length === 0 && <p className="muted">Nessuna conversazione</p>}
          </div>
          <form className="inline-form" onSubmit={addChat}>
            <input
              value={newChat}
              onChange={(e) => setNewChat(e.target.value)}
              placeholder="Nuova chat…"
              aria-label="Nome nuova chat"
            />
            <button className="icon-btn" type="submit" title="Crea chat">+</button>
          </form>
        </div>
      )}
    </aside>
  );
}
