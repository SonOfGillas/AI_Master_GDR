// Minimal test page: open it in two browser tabs to check the WebSocket fan-out.
export const PAGE = `<!doctype html>
<html lang="it">
<head>
<meta charset="utf-8" />
<title>Spike Fase 0</title>
<style>
  body { font-family: system-ui, sans-serif; background: #101018; color: #e8e6f0; max-width: 820px; margin: 2rem auto; padding: 0 1rem; }
  input, textarea, button { font: inherit; background: #1c1c28; color: inherit; border: 1px solid #3a3a50; border-radius: 6px; padding: .4rem .6rem; }
  button { cursor: pointer; }
  textarea { width: 100%; }
  pre { background: #1c1c28; padding: .8rem; border-radius: 6px; white-space: pre-wrap; min-height: 6rem; }
  .row { display: flex; gap: .5rem; flex-wrap: wrap; margin: .6rem 0; }
</style>
</head>
<body>
<h1>Spike Fase 0</h1>
<div class="row">
  <input id="key" type="password" placeholder="ADMIN_KEY" size="32" />
  <button id="connect">Connetti WebSocket</button>
  <span id="ws-state">disconnesso</span>
</div>
<textarea id="prompt" rows="2">Aldo entra nella taverna del porto, fradicio di pioggia, e cerca il contrabbandiere.</textarea>
<div class="row">
  <button data-call="POST /spike/llm">Narra in streaming</button>
  <button data-call="GET /spike/status">Stato</button>
  <button data-call="POST /spike/fts/seed?from=0&count=500">FTS seed 0-499</button>
  <button data-call="GET /spike/fts/query?q=tiro+per+colpire+svantaggio">FTS query</button>
  <button data-call="POST /spike/embed?n=1">Embed 1</button>
  <button data-call="POST /spike/vec/seed?source=random&from=0&count=500">Vec seed 0-499</button>
  <button data-call="GET /spike/vec/scan?mode=full&qsource=random">Scan completa</button>
  <button data-call="GET /spike/vec/scan?mode=two_stage&qsource=random">Scan a due stadi</button>
</div>
<h3>Narrazione (WebSocket)</h3>
<pre id="narration"></pre>
<h3>Risposta HTTP</h3>
<pre id="out"></pre>
<script>
  const $ = (id) => document.getElementById(id);
  $("key").value = sessionStorage.getItem("spike_key") || "";
  $("key").onchange = () => sessionStorage.setItem("spike_key", $("key").value);

  $("connect").onclick = () => {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const ws = new WebSocket(proto + "://" + location.host + "/spike/ws?key=" + encodeURIComponent($("key").value));
    ws.onopen = () => { $("ws-state").textContent = "connesso"; ws.send(JSON.stringify({ type: "hello" })); };
    ws.onclose = () => { $("ws-state").textContent = "disconnesso"; };
    ws.onmessage = (e) => {
      const ev = JSON.parse(e.data);
      if (ev.type === "turn_started") $("narration").textContent = "";
      if (ev.type === "narration_delta") $("narration").textContent += ev.text;
      if (ev.type === "presence") $("ws-state").textContent = "connesso (" + ev.clients + " client)";
      if (ev.type === "turn_done" || ev.type === "turn_failed") $("narration").textContent += "\\n[" + ev.type + "]";
    };
  };

  document.querySelectorAll("[data-call]").forEach((btn) => {
    btn.onclick = async () => {
      const [method, path] = btn.dataset.call.split(" ");
      $("out").textContent = "…";
      const res = await fetch(path, {
        method,
        headers: { "x-admin-key": $("key").value, "content-type": "application/json" },
        body: method === "POST" ? JSON.stringify({ prompt: $("prompt").value }) : undefined,
      });
      $("out").textContent = res.status + "\\n" + (await res.text());
    };
  });
</script>
</body>
</html>`;
