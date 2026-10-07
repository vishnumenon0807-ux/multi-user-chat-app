// Stage 4: heartbeats and reconnect-safe joins
const express = require("express");
const http = require("http");
const path = require("path");
const { WebSocketServer, WebSocket } = require("ws");

// 10 s so you can watch it happen. Real apps use 25-30 s.
const HEARTBEAT_MS = 10000;

const app = express();
app.use(express.static(path.join(__dirname, "public")));

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

// socket -> { name, sessionId }, only for clients that have joined
const users = new Map();

function send(socket, msg) {
  if (socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(msg));
  }
}

function broadcast(msg, except) {
  for (const client of users.keys()) {
    if (client !== except) send(client, msg);
  }
}

function userNames() {
  return [...users.values()].map((u) => u.name);
}

function broadcastUserList() {
  broadcast({ type: "users", users: userNames() });
}

function findByName(name) {
  for (const [socket, user] of users) {
    if (user.name.toLowerCase() === name.toLowerCase()) return socket;
  }
  return null;
}

wss.on("connection", (socket) => {
  // ---------- Heartbeat, part 1 ----------
  // Browsers answer a ping with a pong automatically. Your page's JS never sees either.
  socket.isAlive = true;
  socket.on("pong", () => {
    socket.isAlive = true;
  });

  socket.on("message", (data) => {
    let msg;
    try {
      msg = JSON.parse(data.toString());
    } catch {
      return send(socket, { type: "error", text: "Messages must be JSON" });
    }

    if (!users.has(socket)) {
      if (msg.type !== "join") {
        return send(socket, { type: "error", text: "Join first" });
      }

      const name = String(msg.name || "").trim().slice(0, 20);
      const sessionId = String(msg.sessionId || "").slice(0, 64);
      if (!name) {
        return send(socket, { type: "error", text: "Name can't be empty" });
      }

      const oldSocket = findByName(name);
      if (oldSocket) {
        // Someone else really has this name
        if (!sessionId || users.get(oldSocket).sessionId !== sessionId) {
          return send(socket, { type: "error", text: "That name is taken" });
        }

        // Same tab coming back before the heartbeat noticed its old connection died.
        // Delete the old socket first, so its close handler finds nothing to announce.
        users.delete(oldSocket);
        oldSocket.terminate();

        users.set(socket, { name, sessionId });
        console.log(`${name} resumed (${users.size} online)`);
        send(socket, { type: "joined", name });
        send(socket, { type: "users", users: userNames() });
        broadcast({ type: "typing", from: name, typing: false }, socket);
        return; // nobody else needs to hear about it
      }

      users.set(socket, { name, sessionId });
      console.log(`${name} joined (${users.size} online)`);
      send(socket, { type: "joined", name });
      broadcast({ type: "system", text: `${name} joined` }, socket);
      broadcastUserList();
      return;
    }

    const { name } = users.get(socket);

    switch (msg.type) {
      case "chat": {
        const text = String(msg.text || "").trim().slice(0, 500);
        if (!text) return;
        broadcast({ type: "chat", from: name, text, time: Date.now() }, socket);
        break;
      }

      case "typing":
        broadcast({ type: "typing", from: name, typing: Boolean(msg.typing) }, socket);
        break;

      default:
        send(socket, { type: "error", text: `Unknown message type: ${msg.type}` });
    }
  });

  socket.on("close", (code) => {
    const user = users.get(socket);
    if (!user) return;

    users.delete(socket);
    console.log(`${user.name} left, code ${code} (${users.size} online)`);

    broadcast({ type: "typing", from: user.name, typing: false });
    broadcast({ type: "system", text: `${user.name} left` });
    broadcastUserList();
  });
});

// ---------- Heartbeat, part 2 ----------
// Every interval: anyone who didn't answer the last ping is dead. Ping everyone else.
const heartbeat = setInterval(() => {
  for (const socket of wss.clients) {
    if (!socket.isAlive) {
      const name = users.get(socket)?.name ?? "(not joined)";
      console.log(`no pong from ${name}, terminating`);
      socket.terminate(); // emits "close", so the normal cleanup above runs
      continue;
    }
    socket.isAlive = false;
    socket.ping();
  }
}, HEARTBEAT_MS);

wss.on("close", () => clearInterval(heartbeat));

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`open http://localhost:${PORT}`);
});