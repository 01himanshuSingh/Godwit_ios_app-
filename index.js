// The background push handler has to be registered before the app starts.
const { registerChatBackgroundHandler } = require('./src/lib/firebase/chat/chatPush');

registerChatBackgroundHandler();

require('expo-router/entry');
