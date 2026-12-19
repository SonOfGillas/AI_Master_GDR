import { useEffect, useRef, useState } from "react";

const MODES = [
  { id: "narrative", label: "Narrativa", hint: "Il master narra la scena" },
  { id: "oog", label: "Fuori gioco", hint: "Domande generali, no trama" },
  { id: "tuning", label: "Tuning", hint: "Regole persistenti per il master" },
];

export default function ChatView({ chat, mode, setMode, onSend, sending, warning }) {
  const [input, setInput] = useState("");
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chat?.messages?.length, sending]);

  const submit = async () => {
    const content = input.trim();
    if (!content || sending || !chat) return;
    setInput("");
    await onSend(content, mode);
  };

  if (!chat) {
    return (
      <div className="empty-state">
        <h2>Nessuna conversazione</h2>
        <p>Crea una chat dalla barra laterale per iniziare a giocare.</p>
      </div>
    );
  }

  return (
    <div className="chat-view">
      <div className="messages">
        {chat.messages.length === 0 && (
          <div className="empty-state small">
            <p>Descrivi la tua prima azione, oppure usa <strong>Tuning</strong> per impostare il master.</p>
          </div>
        )}
        {chat.messages.map((message, index) => (
          <div key={index} className={`message ${message.role} ${message.mode}`}>
            <div className="message-head">
              <strong>{message.role === "user" ? "Giocatore" : "Master"}</strong>
              {message.mode !== "narrative" && (
                <span className="tag">{message.mode === "oog" ? "OOG" : "TUNING"}</span>
              )}
              <small>{new Date(message.created_at).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}</small>
            </div>
            <div className="message-body">{message.content}</div>
          </div>
        ))}
        {sending && (
          <div className="message assistant">
            <div className="message-head"><strong>Master</strong></div>
            <div className="message-body typing">Sta pensando…</div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {warning && <div className="warning">{warning}</div>}

      <div className="composer">
        <div className="mode-switch">
          {MODES.map((item) => (
            <button
              key={item.id}
              className={mode === item.id ? "active" : ""}
              title={item.hint}
              onClick={() => setMode(item.id)}
              disabled={sending}
            >
              {item.label}
            </button>
          ))}
          <span className="mode-hint">{MODES.find((m) => m.id === mode)?.hint}</span>
        </div>
        <div className="input-row">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            placeholder={mode === "tuning" ? "Es. Usa un tono più cupo e ricorda che…" : "Cosa fa il tuo personaggio?"}
            rows={3}
            disabled={sending}
          />
          <button className="send-btn" onClick={submit} disabled={sending || !input.trim()}>
            Invia
          </button>
        </div>
      </div>
    </div>
  );
}
