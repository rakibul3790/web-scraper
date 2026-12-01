'use strict';

// GET /api/status — what this server has switched on (no secrets, only yes/no).
const { sendJson } = require('../lib/guard');

module.exports = async function handler(req, res) {
  return sendJson(res, 200, {
    youtubeApiKey: !!process.env.YOUTUBE_API_KEY,
    accessKeyRequired: !!process.env.ACCESS_KEY,
    onVercel: !!process.env.VERCEL,
    region: process.env.VERCEL_REGION || null
  });
};
