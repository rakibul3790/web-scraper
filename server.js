'use strict';

// Run it on your own computer:  npm install  then  npm start
// then open http://localhost:3000

const http = require('http');
const fs = require('fs');
const path = require('path');

const routes = {
  '/api/search': require('./api/search'),
  '/api/inspect': require('./api/inspect'),
  '/api/translate': require('./api/translate'),
  '/api/status': require('./api/status'),
  '/api/page': require('./api/page'),
  '/api/image': require('./api/image')
};

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.ico': 'image/x-icon', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const PUBLIC = path.join(__dirname, 'public');

const server = http.createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  if (routes[pathname]) return routes[pathname](req, res);
  let file = path.normalize(path.join(PUBLIC, pathname === '/' ? 'index.html' : pathname));
  if (!file.startsWith(PUBLIC)) { res.statusCode = 403; return res.end('Forbidden'); }
  fs.readFile(file, (err, data) => {
    if (err) { res.statusCode = 404; return res.end('Not found'); }
    res.setHeader('Content-Type', TYPES[path.extname(file)] || 'application/octet-stream');
    res.end(data);
  });
});

const PORT = process.env.PORT || 3000;
if (require.main === module) {
  server.listen(PORT, () => console.log('Web Scraper is running at http://localhost:' + PORT));
}
module.exports = server;
