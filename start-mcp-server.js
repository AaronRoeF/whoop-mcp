#!/usr/bin/env node

import fs from 'fs';
import dotenv from 'dotenv';
import { WhoopMcpServer } from './dist/mcp-server.js';
import { WhoopApiClient } from './dist/whoop-api.js';

dotenv.config();

const WHOOP_CONFIG = {
  clientId: process.env.WHOOP_CLIENT_ID,
  clientSecret: process.env.WHOOP_CLIENT_SECRET,
  redirectUri: process.env.WHOOP_REDIRECT_URI || 'http://localhost:3000/callback'
};

const TOKEN_FILE = 'whoop-tokens.json';

// All logging goes to stderr — stdout is reserved for MCP protocol
const log = (...args) => console.error(...args);

function loadTokens() {
  try {
    if (fs.existsSync(TOKEN_FILE)) {
      const tokenData = JSON.parse(fs.readFileSync(TOKEN_FILE, 'utf8'));
      log('[whoop-mcp] Loaded tokens from', TOKEN_FILE);
      return tokenData;
    } else {
      log('[whoop-mcp] No token file found. Run: node auth-app.js');
      return null;
    }
  } catch (error) {
    log('[whoop-mcp] Error loading tokens:', error.message);
    return null;
  }
}

function saveTokens(tokenData) {
  try {
    fs.writeFileSync(TOKEN_FILE, JSON.stringify(tokenData, null, 2));
    log('[whoop-mcp] Tokens saved to', TOKEN_FILE);
  } catch (error) {
    log('[whoop-mcp] Failed to save tokens:', error.message);
  }
}

async function testToken(accessToken) {
  try {
    const client = new WhoopApiClient(WHOOP_CONFIG);
    client.setAccessToken(accessToken);
    const profile = await client.getUserProfile();
    log('[whoop-mcp] Token valid — user:', profile.first_name, profile.last_name);
    return true;
  } catch (error) {
    log('[whoop-mcp] Token invalid:', error.message);
    return false;
  }
}

async function refreshAccessToken(refreshToken) {
  try {
    log('[whoop-mcp] Attempting token refresh...');
    const client = new WhoopApiClient(WHOOP_CONFIG);
    const tokenResponse = await client.refreshToken(refreshToken);

    const newTokenData = {
      accessToken: tokenResponse.access_token,
      refreshToken: tokenResponse.refresh_token || refreshToken,
      timestamp: new Date().toISOString()
    };

    saveTokens(newTokenData);
    log('[whoop-mcp] Token refreshed successfully');
    return newTokenData;
  } catch (error) {
    log('[whoop-mcp] Token refresh failed:', error.message);
    return null;
  }
}

async function startMcpServer() {
  log('[whoop-mcp] Starting...');

  const tokenData = loadTokens();
  if (!tokenData) {
    log('[whoop-mcp] No tokens. Run: node auth-app.js');
    process.exit(1);
  }

  let activeToken = tokenData.accessToken;

  // Test the access token
  const isValid = await testToken(activeToken);

  if (!isValid && tokenData.refreshToken) {
    // Try to refresh
    const refreshed = await refreshAccessToken(tokenData.refreshToken);
    if (refreshed) {
      activeToken = refreshed.accessToken;
    } else {
      log('[whoop-mcp] Could not refresh. Run: node auth-app.js');
      process.exit(1);
    }
  } else if (!isValid) {
    log('[whoop-mcp] Token expired and no refresh token available.');
    log('[whoop-mcp] Run: node auth-app.js');
    process.exit(1);
  }

  // Start the MCP server
  const server = new WhoopMcpServer(WHOOP_CONFIG);
  server.whoopClient.setAccessToken(activeToken);

  try {
    await server.run();
    log('[whoop-mcp] Server ready');
  } catch (error) {
    log('[whoop-mcp] Failed to start:', error.message);
    process.exit(1);
  }
}

process.on('SIGINT', () => {
  log('[whoop-mcp] Shutting down...');
  process.exit(0);
});

startMcpServer().catch((error) => {
  log('[whoop-mcp] Fatal:', error.message);
  process.exit(1);
});
