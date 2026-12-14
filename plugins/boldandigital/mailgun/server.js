#!/usr/bin/env node
/*
 * Mailgun MCP server for MiniMax Code.
 * Speaks the stdio MCP protocol (newline-delimited JSON-RPC 2.0).
 * Account list: <data>/accounts.json   API keys: <data>/keys.json (0600).
 * Default data dir: ~/.minimax/mailgun, override with MAILGUN_DATA_DIR.
 * No dependencies. Node >= 18 (global fetch).
 */
"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const DATA_DIR =
  process.env.MAILGUN_DATA_DIR || path.join(os.homedir(), ".minimax", "mailgun");

const REGION_HOST = {
  us: "https://api.mailgun.net",
  eu: "https://api.eu.mailgun.net",
};

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    if (err.code === "ENOENT") return fallback;
    throw new Error("Cannot read " + file + ": " + err.message);
  }
}

function loadStore() {
  const accountsFile = path.join(DATA_DIR, "accounts.json");
  const keysFile = path.join(DATA_DIR, "keys.json");
  const doc = readJson(accountsFile, { accounts: [], defaultAccount: null });
  if (!Array.isArray(doc.accounts) || doc.accounts.length === 0) {
    throw new Error(
      "No Mailgun accounts configured. Expected " +
        accountsFile +
        " with an accounts array."
    );
  }
  const keys = readJson(keysFile, {});
  const accounts = doc.accounts.map((a) => {
    const id = String(a.id || "").trim();
    if (!id) throw new Error("An account in accounts.json has no id");
    if (!a.domain) throw new Error("Account " + id + " has no domain");
    const region = (a.region || "us").toLowerCase();
    if (!REGION_HOST[region]) throw new Error("Account " + id + " has unknown region " + region);
    return {
      id: id,
      label: a.label || id,
      domain: a.domain,
      region: region,
      from: a.from || null,
      senderName: a.senderName || null,
      key: keys[id] || null,
    };
  });
  const def =
    doc.defaultAccount && accounts.some((a) => a.id === doc.defaultAccount)
      ? doc.defaultAccount
      : accounts[0].id;
  return { accounts: accounts, defaultAccount: def };
}

function pick(store, id) {
  if (!id) {
    const found = store.accounts.find((a) => a.id === store.defaultAccount);
    return found || store.accounts[0];
  }
  const found = store.accounts.find((a) => a.id === id || a.label === id || a.domain === id);
  if (!found) {
    throw new Error(
      "Unknown Mailgun account: " +
        id +
        ". Known: " +
        store.accounts.map((a) => a.id).join(", ")
    );
  }
  return found;
}

function publicView(a) {
  return {
    id: a.id,
    label: a.label,
    domain: a.domain,
    region: a.region,
    from: a.from,
    senderName: a.senderName,
    hasKey: Boolean(a.key),
  };
}

function authHeader(account) {
  if (!account.key) {
    throw new Error(
      "No API key stored for account " +
        account.id +
        " in " +
        path.join(DATA_DIR, "keys.json")
    );
  }
  return "Basic " + Buffer.from("api:" + account.key).toString("base64");
}

async function call(account, method, endpoint, body) {
  const base = REGION_HOST[account.region];
  const url = base + endpoint;
  const headers = { Authorization: authHeader(account), Accept: "application/json" };
  let payload;
  if (body) {
    const form = new URLSearchParams();
    for (const [k, v] of Object.entries(body)) {
      if (v === undefined || v === null) continue;
      if (Array.isArray(v)) v.forEach((item) => form.append(k, String(item)));
      else form.append(k, String(v));
    }
    payload = form.toString();
    headers["Content-Type"] = "application/x-www-form-urlencoded";
  }
  const res = await fetch(url, { method: method, headers: headers, body: payload });
  const text = await res.text();
  let parsed;
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch (e) {
    parsed = { raw: text.slice(0, 2000) };
  }
  if (!res.ok) {
    const message =
      (parsed && (parsed.message || parsed.error)) || "HTTP " + res.status;
    throw new Error("Mailgun " + res.status + ": " + message);
  }
  return parsed;
}

function resolveFrom(account, args) {
  const address = args.from || account.from;
  if (!address) {
    throw new Error(
      "No From address: set one on account " + account.id + " or pass from."
    );
  }
  const name = args.fromName || account.senderName;
  return name ? name + " <" + address + ">" : address;
}

async function sendMessage(store, args) {
  const account = pick(store, args.account);
  if (!args.subject) throw new Error("subject is required");
  const to = Array.isArray(args.to) ? args.to : args.to ? [args.to] : [];
  if (to.length === 0) throw new Error("to is required");
  if (!args.text && !args.html && !args.template) {
    throw new Error("One of text, html or template is required");
  }
  const body = {
    from: resolveFrom(account, args),
    to: to,
    cc: args.cc,
    bcc: args.bcc,
    subject: args.subject,
    text: args.text,
    html: args.html,
    template: args.template,
    "h:Reply-To": args.replyTo,
    "o:tracking": args.tracking === undefined ? "yes" : args.tracking ? "yes" : "no",
    "o:tracking-clicks": args.trackingClicks === undefined ? "yes" : args.trackingClicks ? "yes" : "no",
    "o:tracking-opens": args.trackingOpens === undefined ? "yes" : args.trackingOpens ? "yes" : "no",
    "o:tag": args.tags,
    "v:custom": args.variables,
  };
  const result = await call(account, "POST", "/v3/" + account.domain + "/messages", body);
  return {
    account: account.id,
    domain: account.domain,
    from: body.from,
    to: to,
    id: result.id || null,
    message: result.message || null,
  };
}

async function listEvents(store, args) {
  const account = pick(store, args.account);
  const query = new URLSearchParams();
  (args.event || ["delivered"]).forEach((e) => query.append("event", e));
  if (args.recipient) query.set("recipient", args.recipient);
  if (args.messageId) query.set("message-id", args.messageId);
  query.set("limit", String(args.limit || 25));
  const result = await call(
    account,
    "GET",
    "/v3/" + account.domain + "/events?" + query.toString()
  );
  const items = (result.items || []).slice(0, args.limit || 25).map((e) => ({
    event: e.event,
    recipient: e.recipient,
    timestamp: e.timestamp,
    message: e.message && e.message.headers && e.message.headers.subject,
    messageId: e.message && e.message.headers && e.message.headers["message-id"],
    client: e.client && e.client["client-name"],
    country: e.geolocation && e.geolocation.country,
    url: e["url"] || (e["client-info"] && undefined),
    reason: e.reason || e["delivery-status"] && e["delivery-status"].description,
  }));
  return { account: account.id, domain: account.domain, count: items.length, events: items };
}

async function domainStatus(store, args) {
  const account = pick(store, args.account);
  const result = await call(
    account,
    "GET",
    "/v3/domains/" + account.domain + "?extended=true"
  );
  const d = result.domain || result;
  const sending = result.sending_dns_records || d.sending_dns_records || [];
  const receiving = result.receiving_dns_records || d.receiving_dns_records || [];
  const shape = (r) => ({
    record: r.record_type,
    name: r.name,
    valid: r.valid,
    value: r.value,
  });
  return {
    account: account.id,
    domain: d.name || account.domain,
    state: d.state,
    type: d.type,
    created: d.created_at,
    smtpLogin: d.smtp_login,
    wildcard: d.wildcard,
    sendingDns: sending.map(shape),
    receivingDns: receiving.map(shape),
  };
}

async function domainStats(store, args) {
  const account = pick(store, args.account);
  const query = new URLSearchParams();
  (args.event || ["delivered", "opened", "clicked", "failed"]).forEach((e) =>
    query.append("event", e)
  );
  query.set("duration", args.duration || "7d");
  if (args.resolution) query.set("resolution", args.resolution);
  const result = await call(
    account,
    "GET",
    "/v3/" + account.domain + "/stats/total?" + query.toString()
  );
  return {
    account: account.id,
    domain: account.domain,
    duration: args.duration || "7d",
    stats: (result.stats || []).map((s) => ({
      time: s.time,
      delivered: s.delivered && s.delivered.total,
      opened: s.opened && s.opened.total,
      clicked: s.clicked && s.clicked.total,
      failed: s.failed && s.failed.total,
    })),
  };
}

async function checkAccounts(store) {
  const out = [];
  for (const account of store.accounts) {
    const row = { id: account.id, domain: account.domain, region: account.region };
    if (!account.key) {
      row.ok = false;
      row.error = "no API key stored";
      out.push(row);
      continue;
    }
    try {
      const result = await call(account, "GET", "/v4/domains");
      const names = (result.items || []).map((d) => d.name);
      row.ok = names.includes(account.domain);
      row.domainListed = row.ok;
      if (!row.ok) row.error = "domain not listed for this key";
    } catch (err) {
      row.ok = false;
      row.error = err.message;
    }
    out.push(row);
  }
  return { dataDir: DATA_DIR, defaultAccount: store.defaultAccount, accounts: out };
}

const TOOLS = [
  {
    name: "mailgun_list_accounts",
    description:
      "List the configured Mailgun sending accounts: label, sending domain, region, From address and whether an API key is stored. Never returns a key.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "mailgun_send",
    description:
      "Send one transactional email through Mailgun for a chosen account, with open and click tracking. This delivers real mail: only call it when the user has asked for and confirmed that send.",
    inputSchema: {
      type: "object",
      properties: {
        account: { type: "string", description: "Account id, label or domain. Omit for the default account." },
        to: {
          anyOf: [{ type: "string" }, { type: "array", items: { type: "string" } }],
          description: "Recipient address or addresses.",
        },
        subject: { type: "string" },
        text: { type: "string", description: "Plain-text body." },
        html: { type: "string", description: "HTML body." },
        template: { type: "string", description: "Mailgun stored template name instead of text/html." },
        from: { type: "string", description: "Override the account From address." },
        fromName: { type: "string" },
        cc: { anyOf: [{ type: "string" }, { type: "array", items: { type: "string" } }] },
        bcc: { anyOf: [{ type: "string" }, { type: "array", items: { type: "string" } }] },
        replyTo: { type: "string" },
        tags: { type: "array", items: { type: "string" } },
        tracking: { type: "boolean", description: "Open and click tracking master switch, default true." },
        trackingOpens: { type: "boolean" },
        trackingClicks: { type: "boolean" },
      },
      required: ["subject"],
      additionalProperties: false,
    },
  },
  {
    name: "mailgun_list_events",
    description:
      "Read Mailgun delivery and engagement events (accepted, delivered, opened, clicked, failed, complained, unsubscribed) for one account's sending domain.",
    inputSchema: {
      type: "object",
      properties: {
        account: { type: "string" },
        event: { type: "array", items: { type: "string" }, description: "Event types, default [delivered]." },
        recipient: { type: "string" },
        messageId: { type: "string" },
        limit: { type: "number", description: "Default 25." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "mailgun_domain_status",
    description:
      "Read one sending domain's status and DNS records from Mailgun, so a broken SPF, DKIM or tracking setup is visible.",
    inputSchema: {
      type: "object",
      properties: { account: { type: "string" } },
      additionalProperties: false,
    },
  },
  {
    name: "mailgun_domain_stats",
    description:
      "Read aggregated Mailgun counters (delivered, opened, clicked, failed) for one account over a duration such as 7d, 30d or 24h.",
    inputSchema: {
      type: "object",
      properties: {
        account: { type: "string" },
        event: { type: "array", items: { type: "string" } },
        duration: { type: "string", description: "Default 7d." },
        resolution: { type: "string", description: "hour, day or month." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "mailgun_check",
    description:
      "Verify every configured account: whether its stored key is accepted by Mailgun and lists its sending domain. Read-only.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
];

async function runTool(name, args) {
  const store = loadStore();
  switch (name) {
    case "mailgun_list_accounts":
      return {
        dataDir: DATA_DIR,
        defaultAccount: store.defaultAccount,
        accounts: store.accounts.map(publicView),
      };
    case "mailgun_send":
      return sendMessage(store, args || {});
    case "mailgun_list_events":
      return listEvents(store, args || {});
    case "mailgun_domain_status":
      return domainStatus(store, args || {});
    case "mailgun_domain_stats":
      return domainStats(store, args || {});
    case "mailgun_check":
      return checkAccounts(store);
    default:
      throw new Error("Unknown tool: " + name);
  }
}

function send(message) {
  process.stdout.write(JSON.stringify(message) + "\n");
}

function reply(id, result) {
  send({ jsonrpc: "2.0", id: id, result: result });
}

function fail(id, code, message) {
  send({ jsonrpc: "2.0", id: id, error: { code: code, message: message } });
}

async function handle(msg) {
  if (!msg || msg.jsonrpc !== "2.0") return;
  const id = msg.id;
  const method = msg.method;
  if (method === "initialize") {
    reply(id, {
      protocolVersion: (msg.params && msg.params.protocolVersion) || "2024-11-05",
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: "mailgun", version: "1.0.0" },
    });
    return;
  }
  if (method === "notifications/initialized" || method === "initialized") return;
  if (method === "ping") {
    reply(id, {});
    return;
  }
  if (method === "tools/list") {
    reply(id, { tools: TOOLS });
    return;
  }
  if (method === "tools/call") {
    const params = msg.params || {};
    try {
      const value = await runTool(params.name, params.arguments || {});
      reply(id, { content: [{ type: "text", text: JSON.stringify(value, null, 2) }] });
    } catch (err) {
      reply(id, {
        content: [{ type: "text", text: String(err && err.message ? err.message : err) }],
        isError: true,
      });
    }
    return;
  }
  if (id !== undefined && id !== null) {
    fail(id, -32601, "Method not found: " + method);
  }
}

let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let index;
  while ((index = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, index).trim();
    buffer = buffer.slice(index + 1);
    if (!line) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch (err) {
      fail(null, -32700, "Parse error");
      continue;
    }
    handle(msg).catch((err) => {
      if (msg && msg.id !== undefined) {
        fail(msg.id, -32603, String(err && err.message ? err.message : err));
      }
    });
  }
});
