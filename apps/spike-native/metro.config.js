// Metro config for Spike B.
//
// three/webgpu and three/tsl resolve through three's package.json
// "exports" map, which Metro honours on every React Native version
// react-native-webgpu supports — no alias is needed because this app
// imports no three/addons/* (addons import bare "three", which would
// need a resolveRequest alias to build/three.webgpu.js).
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

module.exports = config;
