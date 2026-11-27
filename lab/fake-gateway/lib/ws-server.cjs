#!/usr/bin/env node
/* 零依赖的最小 RFC6455 服务端：只实现实验室需要的二进制帧与握手子协议校验。 */
'use strict';
const crypto = require('crypto');

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function sendBinary(socket, bytes) {
  const payload = Buffer.from(bytes);
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.from([0x82, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x82;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x82;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  if (!socket.destroyed) socket.write(Buffer.concat([header, payload]));
}

function sendText(socket, text) {
  sendBinary(socket, new TextEncoder().encode(text));
}

function sendClose(socket, code = 1000, reason = '') {
  if (socket.destroyed) return;
  const body = Buffer.alloc(2 + Buffer.byteLength(reason));
  body.writeUInt16BE(code, 0);
  body.write(reason, 2);
  const header = Buffer.from([0x88, body.length]);
  socket.write(Buffer.concat([header, body]));
  socket.end();
}

function parseFrames(buffer, onFrame, onControl) {
  let offset = 0;
  while (offset + 2 <= buffer.length) {
    const b0 = buffer[offset];
    const b1 = buffer[offset + 1];
    const fin = (b0 & 0x80) !== 0;
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let len = b1 & 0x7f;
    let cursor = offset + 2;
    if (len === 126) {
      if (cursor + 2 > buffer.length) return offset;
      len = buffer.readUInt16BE(cursor);
      cursor += 2;
    } else if (len === 127) {
      if (cursor + 8 > buffer.length) return offset;
      len = Number(buffer.readBigUInt64BE(cursor));
      cursor += 8;
    }
    let mask = null;
    if (masked) {
      if (cursor + 4 > buffer.length) return offset;
      mask = buffer.subarray(cursor, cursor + 4);
      cursor += 4;
    }
    if (cursor + len > buffer.length) return offset;
    const payload = Buffer.from(buffer.subarray(cursor, cursor + len));
    if (mask) {
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
    }
    offset = cursor + len;
    if (opcode === 0x8) {
      onControl('close', payload);
      return offset;
    }
    if (opcode === 0x9) {
      onControl('ping', payload);
      continue;
    }
    if (opcode === 0xa) {
      onControl('pong', payload);
      continue;
    }
    onFrame({ fin, opcode, payload });
  }
  return offset;
}

function createWebSocketServer(httpServer, options) {
  const opts = options || {};
  const pathname = opts.path || '/ws';
  const sockets = new Set();

  httpServer.on('upgrade', (req, socket) => {
    let url;
    try {
      url = new URL(req.url, 'http://localhost');
    } catch {
      socket.destroy();
      return;
    }
    if (url.pathname !== pathname) {
      socket.write('HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n');
      socket.destroy();
      return;
    }
    const key = req.headers['sec-websocket-key'];
    const protocols = String(req.headers['sec-websocket-protocol'] || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!key || !opts.authorize || !opts.authorize(protocols, url, req)) {
      socket.write('HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\n\r\n');
      socket.destroy();
      return;
    }
    const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n'
      + 'Upgrade: websocket\r\n'
      + 'Connection: Upgrade\r\n'
      + `Sec-WebSocket-Accept: ${accept}\r\n`
      + 'Sec-WebSocket-Protocol: sanguo-v1\r\n\r\n',
    );

    const state = { socket, url, scenario: url.searchParams.get('scenario') || '', buffer: Buffer.alloc(0), fragment: null };
    sockets.add(state);
    if (opts.onOpen) opts.onOpen(state);

    socket.on('data', (chunk) => {
      state.buffer = Buffer.concat([state.buffer, chunk]);
      let consumed = parseFrames(
        state.buffer,
        ({ fin, opcode, payload }) => {
          if (opcode === 0x2) {
            if (fin) {
              if (opts.onMessage) opts.onMessage(state, payload);
            } else {
              state.fragment = payload;
            }
          } else if (opcode === 0x0 && state.fragment !== null) {
            state.fragment = Buffer.concat([state.fragment, payload]);
            if (fin) {
              if (opts.onMessage) opts.onMessage(state, state.fragment);
              state.fragment = null;
            }
          }
        },
        (type, payload) => {
          if (type === 'ping') {
            if (!socket.destroyed) socket.write(Buffer.concat([Buffer.from([0x8a, payload.length]), payload]));
          } else if (type === 'close') {
            sendClose(socket, 1000, '');
          }
        },
      );
      state.buffer = state.buffer.subarray(consumed);
    });

    socket.on('close', () => {
      sockets.delete(state);
      if (opts.onClose) opts.onClose(state);
    });
    socket.on('error', () => sockets.delete(state));
  });

  return {
    sockets,
    send: (state, bytes) => sendBinary(state.socket, bytes),
    sendText: (state, text) => sendText(state.socket, text),
    close: (state, code, reason) => sendClose(state.socket, code, reason),
    broadcast: (bytes) => {
      for (const state of sockets) sendBinary(state.socket, bytes);
    },
    closeAll: () => {
      for (const state of sockets) sendClose(state.socket, 1001, 'gateway shutdown');
    },
  };
}

module.exports = { createWebSocketServer, sendBinary, sendText, sendClose };
