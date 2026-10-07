// Stage 5: the same chat, rebuilt with Socket.IO
const express = require("express");
const http = require("http");
const path = require("path");
const { Server } = require("socket.io");

const app = express();
app.use(express.static(path.join(__dirname, "public")));

const server = http.createServer(app);

// Heartbeats are built in. The defaults are 25 s and 20 s;
// shortened here so dead clients are dropped about as fast as in stage 4.
const io = new Server(server, {
  pingInterval: 10000, // how often the server pings each client
  pingTimeout: 5000,   // how long it waits for the pong before giving up
});

// socket -> { name, sessionId }, only for clients that have joined
const users = new Map();

function userNames() {
  return [...users.values()].map((u) => u.name);
}

function findByName(name) {
  for (const [socket, user] of users) {
    if (user.name.toLowerCase() === name.toLowerCase()) return socket;
  }
  return null;
}

io.on("connection", (socket) => {
  // Sent once in the connection handshake, not in every message:
  // the client does io({ auth: { sessionId } })
  const sessionId = String(socket.handshake.auth.sessionId || "").slice(0, 64);

  // The client passes a callback as the last argument (an "acknowledgement").
  // Calling reply(...) here runs that callback in the browser with our answer.
  socket.on("join", (rawName, reply) => {
    if (typeof reply !== "function") return;
    if (users.has(socket)) return reply({ ok: false, error: "Already joined" });

    const name = String(rawName ?? "").trim().slice(0, 20);
    if (!name) return reply({ ok: false, error: "Name can't be empty" });

    const oldSocket = findByName(name);
    if (oldSocket) {
      if (!sessionId || users.get(oldSocket).sessionId !== sessionId) {
        return reply({ ok: false, error: "That name is taken" });
      }

      // Same tab back before the heartbeat noticed its old connection died
      users.delete(oldSocket);
      oldSocket.disconnect(true);

      users.set(socket, { name, sessionId });
      socket.join("chat");
      console.log(`${name} resumed (${users.size} online)`);
      socket.to("chat").emit("typing", { from: name, typing: false });
      return reply({ ok: true, name, users: userNames() });
    }

    users.set(socket, { name, sessionId });
    socket.join("chat"); // a room: everyone who has joined, and nobody else
    console.log(`${name} joined (${users.size} online)`);

    reply({ ok: true, name, users: userNames() });
    socket.to("chat").emit("system", `${name} joined`); // everyone in the room except this socket
    socket.to("chat").emit("users", userNames());
  });

  socket.on("chat", (rawText) => {
    const user = users.get(socket);
    if (!user) return;
    const text = String(rawText ?? "").trim().slice(0, 500);
    if (!text) return;
    socket.to("chat").emit("chat", { from: user.name, text, time: Date.now() });
  });

  socket.on("typing", (typing) => {
    const user = users.get(socket);
    if (!user) return;
    // volatile: if a client can't receive it right now, drop it instead of queueing it.
    // A late "is typing" is worse than a missing one.
    socket.to("chat").volatile.emit("typing", { from: user.name, typing: Boolean(typing) });
  });

  socket.on("disconnect", (reason) => {
    const user = users.get(socket);
    if (!user) return;

    users.delete(socket);
    console.log(`${user.name} left: ${reason} (${users.size} online)`);

    // The socket has already left its rooms, so io.to("chat") doesn't include it
    io.to("chat").emit("typing", { from: user.name, typing: false });
    io.to("chat").emit("system", `${user.name} left`);
    io.to("chat").emit("users", userNames());
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`open http://localhost:${PORT}`);
});