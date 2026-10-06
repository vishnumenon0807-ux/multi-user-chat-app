// Stage 1: echo server
// Express serves the page; the WebSocket server shares the same HTTP server and port.
const express = require("express");
const http = require("http");
const { WebSocketServer } = require("ws");

const app = express();
app.use(express.static("public"));

const server = http.createServer(app);

// Attaching ws to the HTTP server means a normal HTTP request arrives first,
// and ws upgrades it to a WebSocket when it sees the "Upgrade: websocket" header.
const wss = new WebSocketServer({ server });

wss.on("connection", (socket, req) => {
  console.log("client connected from", req.socket.remoteAddress);

  socket.on("message", (data) => {
    // data arrives as a Buffer, so convert it to text
    const text = data.toString();
    console.log("received:", text);
    socket.send(`echo: ${text}`);
  });

  socket.on("close", (code, reason) => {
    console.log("client disconnected, code", code, reason.toString());
  });
});

server.listen(3000, () => {
  console.log("open http://localhost:3000");
});