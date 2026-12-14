const { PeerServer } = require('peer');
PeerServer({ host: '0.0.0.0', port: 9000, path: '/', allow_discovery: false });
console.log('peer server on 9000');
