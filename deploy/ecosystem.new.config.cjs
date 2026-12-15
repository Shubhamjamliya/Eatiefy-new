// PM2 config for the NEW backend when it shares a server with the old Eatiefy.
// Wraps Backend/ecosystem.config.cjs: every process gets the "eatiefy-new-" prefix (so it never
// clashes with the old eatiefy* processes) and the new backend gets its own ports.
// Ports are read from env so they can be changed without editing: NEW_API_PORT / NEW_SOCKET_PORT.
const path = require('path');
const base = require('../Backend/ecosystem.config.cjs');

const API_PORT = String(process.env.NEW_API_PORT || 6000);
const SOCKET_PORT = String(process.env.NEW_SOCKET_PORT || 6001);

module.exports = {
  apps: base.apps.map((app) => ({
    ...app,
    name: app.name.replace(/^eatiefy-?/, 'eatiefy-new-').replace(/^eatiefy-new-$/, 'eatiefy-new'),
    cwd: path.resolve(__dirname, '../Backend'),
    // The API is cluster mode ("max" cores); keep it modest next to the old app.
    ...(app.instances === 'max' ? { instances: 2 } : {}),
    env: { ...(app.env || {}), NODE_ENV: 'production', PORT: API_PORT, SOCKET_PORT },
  })),
};
