// Stage 3: JSON messages, usernames, online list, typing indicator
const express = require("express");
const http = require("http");
const path = require("path");
const { WebSocketServer, WebSocket } = require("ws");

const app = express();
app.use(express.static(path.join(__dirname, "public")));

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

// socket -> username, only for clients that have joined
const users = new Map();

function send(socket, msg) {
  if (socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(msg));
  }
}

// Send to every joined user, optionally skipping one socket
function broadcast(msg, except) {
  for (const client of users.keys()) {
    if (client !== except) send(client, msg);
  }
}

function broadcastUserList() {
  broadcast({ type: "users", users: [...users.values()] });
}

wss.on("connection", (socket) => {
  socket.on("message", (data) => {
    // Anyone can send anything, so never trust the input
    let msg;
    try {
      msg = JSON.parse(data.toString());
    } catch {
      return send(socket, { type: "error", text: "Messages must be JSON" });
    }

    // Until a client has joined, the only thing it can do is join
    if (!users.has(socket)) {
      if (msg.type !== "join") {
        return send(socket, { type: "error", text: "Join first" });
      }

      const name = String(msg.name || "").trim().slice(0, 20);
      if (!name) {
        return send(socket, { type: "error", text: "Name can't be empty" });
      }

      const taken = [...users.values()].some((n) => n.toLowerCase() === name.toLowerCase());
      if (taken) {
        return send(socket, { type: "error", text: "That name is taken" });
      }

      users.set(socket, name);
      console.log(`${name} joined (${users.size} online)`);

      send(socket, { type: "joined", name });                     // confirm to the new user
      broadcast({ type: "system", text: `${name} joined` }, socket); // tell everyone else
      broadcastUserList();                                          // everyone gets the new list
      return;
    }

    const name = users.get(socket);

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

  socket.on("close", () => {
    const name = users.get(socket);
    if (!name) return; // closed before joining, nothing to announce

    users.delete(socket);
    console.log(`${name} left (${users.size} online)`);

    broadcast({ type: "typing", from: name, typing: false }); // clear their typing indicator
    broadcast({ type: "system", text: `${name} left` });
    broadcastUserList();
  });
});

server.listen(3000, () => {
  console.log("open http://localhost:3000");
});