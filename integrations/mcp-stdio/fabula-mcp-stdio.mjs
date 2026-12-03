#!/usr/bin/env node
import readline from 'node:readline';

const endpoint = process.env.FABULA_MCP_URL || 'http://127.0.0.1:8081/api/mcp';
const apiKey = process.env.FABULA_API_KEY;

if (!apiKey) {
  console.error('缺少环境变量 FABULA_API_KEY。请在千问办公的 MCP 配置中填写 Fabula API Key。');
  process.exit(1);
}

const input = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
  terminal: false,
});

async function forward(line) {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    console.error('收到非法 JSON-RPC 消息。');
    return;
  }

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'X-API-Key': apiKey,
      },
      body: line,
    });

    const responseText = await response.text();
    if (!responseText) return;

    let payload = responseText;
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('text/event-stream')) {
      const dataLines = responseText
        .split(/\r?\n/)
        .filter((entry) => entry.startsWith('data:'))
        .map((entry) => entry.slice(5).trim());
      if (dataLines.length) payload = dataLines[dataLines.length - 1];
    }

    if (message.id !== undefined && payload) {
      process.stdout.write(`${payload}\n`);
    }
  } catch (error) {
    if (message.id !== undefined) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      process.stdout.write(`${JSON.stringify({
        jsonrpc: '2.0',
        id: message.id,
        error: { code: -32603, message: `Fabula MCP 请求失败：${errorMessage}` },
      })}\n`);
    } else {
      console.error(`Fabula MCP 通知发送失败：${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

input.on('line', (line) => {
  void forward(line);
});
