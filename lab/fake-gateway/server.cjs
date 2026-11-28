#!/usr/bin/env node
/* Fake Gateway：REST /api/* + WS /ws（protobuf Frame），零新增依赖。 */
'use strict';
const http = require('http');
const crypto = require('crypto');
const path = require('path');
const proto = require('./lib/proto.cjs');
const router = require('./lib/router.cjs');
const { createWebSocketServer } = require('./lib/ws-server.cjs');

function parseArgs(argv) {
  const out = { port: 18080, host: '127.0.0.1', scenario: 'default', quiet: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--port') out.port = Number(argv[++i]);
    else if (a === '--host') out.host = argv[++i];
    else if (a === '--scenario') out.scenario = argv[++i];
    else if (a === '--quiet') out.quiet = true;
    else if (a === '--help') {
      console.log('用法: node lab/fake-gateway/server.cjs [--port 18080] [--host 127.0.0.1] [--scenario default|kick|token-expired|...] [--quiet]');
      process.exit(0);
    }
  }
  return out;
}

function start(options = {}) {
  const port = options.port ?? 18080;
  const host = options.host ?? '127.0.0.1';
  const defaultScenario = options.scenario ?? 'default';
  const quiet = options.quiet ?? false;
  const tickets = new Map();
  const restMap = router.restPathMap();

  function issueTicket(token) {
    const ticket = crypto.randomBytes(32).toString('base64url');
    tickets.set(ticket, { token, expiresAt: Date.now() + 30000 });
    return ticket;
  }

  function consumeTicket(ticket) {
    const entry = tickets.get(ticket);
    if (!entry) return false;
    tickets.delete(ticket); // 原子语义：一次性、用后即焚
    return entry.expiresAt > Date.now();
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, `http://${host}:${port}`);
    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, X-Auth-Token, X-Lab-Scenario',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Content-Type': 'application/json; charset=utf-8',
    };
    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors);
      res.end();
      return;
    }
    const send = (code, obj) => {
      res.writeHead(code, cors);
      res.end(JSON.stringify(obj));
    };
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      let body = {};
      try {
        body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
      } catch {
        send(400, router.envelope(40001, {}, 'lab-bad-json'));
        return;
      }
      const scenario = req.headers['x-lab-scenario'] || url.searchParams.get('scenario') || defaultScenario;
      const key = `${req.method} ${url.pathname}`;

      if (key === 'POST /api/ws/ticket') {
        if (!req.headers['x-auth-token']) {
          send(200, router.envelope(40100, {}, 'lab-no-token'));
          return;
        }
        if (scenario === 'token-expired') {
          send(200, router.envelope(40100, {}, 'lab-expired'));
          return;
        }
        send(200, router.envelope(0, { ticket: issueTicket(req.headers['x-auth-token']), expiresIn: 30 }));
        return;
      }

      // 游戏客户端对 version/server-list/login 用 HttpClient.raw，
      // 期望与真实服务端一致：这三个口不走 ApiResponse 外壳。
      if (key === 'POST /api/auth/login') {
        send(200, router.responseFor(1011));
        return;
      }
      if (key === 'GET /api/server/list') {
        send(200, router.responseFor(1010).servers);
        return;
      }
      if (key === 'GET /api/version') {
        const version = router.responseFor(1001);
        send(200, scenario === 'version-mismatch' ? { ...version, configVersion: '0.18.0' } : version);
        return;
      }

      const cmd = restMap.get(key);
      if (cmd === undefined) {
        send(404, router.envelope(40400, {}, 'lab-no-route'));
        return;
      }
      const data = router.responseFor(cmd);
      send(200, router.envelope(0, router.toRestShape(cmd, data)));
    });
  });

  const ws = createWebSocketServer(server, {
    path: '/ws',
    authorize: (protocols, url) => {
      if (!protocols.includes('sanguo-v1')) return false;
      const ticketProto = protocols.find((p) => p.startsWith('ticket.'));
      if (!ticketProto) return false;
      return consumeTicket(ticketProto.slice('ticket.'.length));
    },
    onOpen: (state) => {
      if (!quiet) console.log(`[fake-ws] connected scenario=${state.scenario || defaultScenario}`);
    },
    onMessage: async (state, payload) => {
      let frame;
      try {
        frame = proto.decodeFrame(payload);
      } catch (e) {
        if (!quiet) console.error('[fake-ws] decode fail', e.message);
        return;
      }
      const ctx = { scenario: state.scenario || defaultScenario };
      const result = await router.handleFrame(frame, ctx);
      if (result.responseFrame) {
        ws.send(state, proto.encodeFrame(result.responseFrame));
      }
      for (const push of result.pushes || []) {
        ws.send(state, proto.encodeFrame({ seq: 0, cmd: push.cmd, code: 0, traceId: '', rid: '', body: push.body }));
      }
      if (result.close) ws.close(state, 4001, 'lab scenario: disconnect');
      if (!quiet) console.log(`[fake-ws] cmd=${frame.cmd} seq=${frame.seq} scenario=${ctx.scenario} code=${result.responseFrame?.code ?? 'drop'}`);
    },
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.removeListener('error', reject);
      resolve({
        server,
        port: server.address().port,
        host,
        tickets,
        defaultScenario,
        ws,
        close: () => new Promise((r) => {
          ws.closeAll();
          server.close(() => r());
        }),
      });
    });
  });
}

module.exports = { start, parseArgs };

if (require.main === module) {
  const args = parseArgs(process.argv.slice(2));
  start(args).then((gw) => {
    console.log(`[fake-gateway] REST http://${args.host}:${gw.port}/api/*  WS ws://${args.host}:${gw.port}/ws  scenario=${args.scenario}`);
    console.log(`[fake-gateway] 客户端配置：baseUrl=http://${args.host}:${gw.port}  wsUrl=ws://${args.host}:${gw.port}/ws`);
  }).catch((e) => {
    console.error('[fake-gateway] 启动失败', e);
    process.exit(1);
  });
}
