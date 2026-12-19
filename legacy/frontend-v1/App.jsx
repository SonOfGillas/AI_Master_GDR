import { useCallback, useEffect, useState } from "react";

import { api } from "./api.js";
import ChatView from "./components/ChatView.jsx";
import DocsView from "./components/DocsView.jsx";
import ExtensionsView from "./components/ExtensionsView.jsx";
import LogView from "./components/LogView.jsx";
import Sidebar from "./components/Sidebar.jsx";

const TABS = [
  ["chat", "Chat"],
  ["docs", "Documenti"],
  ["extensions", "Estensioni"],
  ["log", "Story log"],
];

export default function App() {
  const [campaigns, setCampaigns] = useState([]);
  const [campaignId, setCampaignId] = useState(null);
  const [chats, setChats] = useState([]);
  const [chatId, setChatId] = useState(null);
  const [chat, setChat] = useState(null);
  const [docs, setDocs] = useState([]);
  const [extensions, setExtensions] = useState([]);
  const [log, setLog] = useState("");
  const [settings, setSettings] = useState(null);
  const [tab, setTab] = useState("chat");
  const [mode, setMode] = useState("narrative");
  const [sending, setSending] = useState(false);
  const [warning, setWarning] = useState(null);
  const [error, setError] = useState(null);

  const fail = useCallback((err) => setError(err.message || String(err)), []);

  const refreshCampaigns = useCallback(async () => {
    const list = await api.listCampaigns();
    setCampaigns(list);
    setCampaignId((previous) =>
      previous && list.some((item) => item.id === previous)
        ? previous
        : (list[0]?.id ?? null)
    );
    return list;
  }, []);

  const refreshChats = useCallback(async (id) => {
    const list = await api.listChats(id);
    setChats(list);
    setChatId((previous) =>
      previous && list.some((item) => item.id === previous)
        ? previous
        : (list[0]?.id ?? null)
    );
  }, []);

  useEffect(() => {
    api.settings().then(setSettings).catch(fail);
    refreshCampaigns().catch(fail);
  }, [refreshCampaigns, fail]);

  useEffect(() => {
    let current = true;
    if (!campaignId) {
      setChats([]); setChatId(null); setChat(null); setDocs([]); setExtensions([]); setLog("");
      return () => { current = false; };
    }
    Promise.all([
      api.listChats(campaignId),
      api.listDocs(campaignId),
      api.listExtensions(campaignId),
      api.getLog(campaignId),
    ])
      .then(([chatList, docList, extensionList, logData]) => {
        if (!current) return;
        setChats(chatList);
        setDocs(docList);
        setExtensions(extensionList);
        setLog(logData.content);
        setChatId((previous) =>
          previous && chatList.some((item) => item.id === previous)
            ? previous
            : (chatList[0]?.id ?? null)
        );
      })
      .catch(fail);
    return () => { current = false; };
  }, [campaignId, fail]);

  useEffect(() => {
    let current = true;
    if (!campaignId || !chatId) {
      setChat(null);
      return () => { current = false; };
    }
    api.getChat(campaignId, chatId)
      .then((data) => { if (current) setChat(data); })
      .catch(fail);
    return () => { current = false; };
  }, [campaignId, chatId, fail]);

  const createCampaign = async (name) => {
    try {
      const created = await api.createCampaign({ name, description: "" });
      await refreshCampaigns();
      setCampaignId(created.id);
      setTab("chat");
    } catch (err) { fail(err); }
  };

  const deleteCampaign = async (id) => {
    try {
      await api.deleteCampaign(id);
      await refreshCampaigns();
    } catch (err) { fail(err); }
  };

  const createChat = async (name) => {
    try {
      const created = await api.createChat(campaignId, name);
      await refreshChats(campaignId);
      setChatId(created.id);
      setTab("chat");
    } catch (err) { fail(err); }
  };

  const deleteChat = async (id) => {
    try {
      await api.deleteChat(campaignId, id);
      await refreshChats(campaignId);
    } catch (err) { fail(err); }
  };

  const sendMessage = async (content, selectedMode) => {
    setSending(true);
    setWarning(null);
    try {
      const result = await api.sendMessage(campaignId, chatId, content, selectedMode);
      setChat(await api.getChat(campaignId, chatId));
      setExtensions(result.extensions);
      if (result.story_log_updated) {
        setLog((await api.getLog(campaignId)).content);
      }
      setWarning(result.warning || null);
      await refreshChats(campaignId);
    } catch (err) {
      fail(err);
    } finally {
      setSending(false);
    }
  };

  const campaign = campaigns.find((item) => item.id === campaignId);

  return (
    <div className="app">
      <Sidebar
        campaigns={campaigns}
        selectedCampaignId={campaignId}
        onSelectCampaign={setCampaignId}
        onCreateCampaign={createCampaign}
        onDeleteCampaign={deleteCampaign}
        chats={chats}
        selectedChatId={chatId}
        onSelectChat={setChatId}
        onCreateChat={createChat}
        onDeleteChat={deleteChat}
      />

      <main className="main">
        <header className="topbar">
          <div>
            <h1>{campaign?.name || "AI Master GDR"}</h1>
            <p className="subtitle">
              {campaign?.description || "Scegli o crea una campagna per iniziare."}
            </p>
          </div>
          <div className="model-info">
            <span className="tag">{settings?.model || "…"}</span>
            <small className={settings?.has_token ? "ok-text" : "warn-text"}>
              {settings ? (settings.has_token ? "API pronta" : "HF_TOKEN mancante") : "…"}
            </small>
          </div>
        </header>

        {campaignId && (
          <nav className="tabs">
            {TABS.map(([id, label]) => (
              <button key={id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>
                {label}
              </button>
            ))}
          </nav>
        )}

        {error && (
          <div className="error-bar">
            <span>{error}</span>
            <button onClick={() => setError(null)}>×</button>
          </div>
        )}

        <div className="content">
          {!campaignId ? (
            <div className="empty-state">
              <h2>Benvenuto, Master</h2>
              <p>Crea una campagna a sinistra: ogni campagna ha chat, PDF, estensioni e story log separati.</p>
            </div>
          ) : tab === "chat" ? (
            <ChatView
              chat={chat}
              mode={mode}
              setMode={setMode}
              onSend={sendMessage}
              sending={sending}
              warning={warning}
            />
          ) : tab === "docs" ? (
            <DocsView
              campaignId={campaignId}
              docs={docs}
              onUpload={async (file, category) => {
                await api.uploadDoc(campaignId, file, category);
                setDocs(await api.listDocs(campaignId));
              }}
              onUpdate={async (docId, data) => {
                await api.updateDoc(campaignId, docId, data);
                setDocs(await api.listDocs(campaignId));
              }}
              onDelete={async (docId) => {
                await api.deleteDoc(campaignId, docId);
                setDocs(await api.listDocs(campaignId));
              }}
              onError={fail}
            />
          ) : tab === "extensions" ? (
            <ExtensionsView
              extensions={extensions}
              onCreate={async (data) => {
                await api.createExtension(campaignId, data);
                setExtensions(await api.listExtensions(campaignId));
              }}
              onUpdate={async (extId, data) => {
                await api.updateExtension(campaignId, extId, data);
                setExtensions(await api.listExtensions(campaignId));
              }}
              onDelete={async (extId) => {
                await api.deleteExtension(campaignId, extId);
                setExtensions(await api.listExtensions(campaignId));
              }}
              onError={fail}
            />
          ) : (
            <LogView
              content={log}
              onSave={async (content) => {
                const result = await api.saveLog(campaignId, content);
                setLog(result.content);
              }}
              onError={fail}
            />
          )}
        </div>
      </main>
    </div>
  );
}
