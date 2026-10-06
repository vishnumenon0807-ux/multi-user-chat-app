// Stage 2: broadcast
const express = require("express");
const http = require("http");
const { WebSocketServer, WebSocket } = require("ws");

const app = express();
app.use(express.static("public"));

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

let nextId = 1;

wss.on("connection", (socket) => {
  const id = nextId++;
  console.log(`user ${id} connected (${wss.clients.size} online)`);

  socket.on("message", (data) => {
    const text = data.toString();
    console.log(`user ${id}: ${text}`);

    for (const client of wss.clients) {
      if (client !== socket && client.readyState === WebSocket.OPEN) {
        client.send(`user ${id}: ${text}`);
      }
    }
  });

  socket.on("close", () => {
    console.log(`user ${id} disconnected (${wss.clients.size} online)`);
  });
});

server.listen(3000, () => {
  console.log("open http://localhost:3000");
});