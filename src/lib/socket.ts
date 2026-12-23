import { io, Socket } from 'socket.io-client';

let socket: Socket | null = null;
let endpointReady = false;

export const ensureSocketEndpoint = async () => {
  if (endpointReady && socket?.connected) return;
  try {
    await fetch('/api/socket', { method: 'GET', cache: 'no-store' });
    endpointReady = true;
  } catch {
    endpointReady = false;
  }
};

export const getSocket = (): Socket => {
  if (!socket) {
    socket = io({
      path: '/api/socket',
      addTrailingSlash: false,
      // Polling first guarantees Next.js API route attaches Socket.io on LAN & mobile before WS upgrade
      transports: ['polling', 'websocket'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 800,
      reconnectionDelayMax: 4000,
      timeout: 20000,
      autoConnect: true,
    });
  } else if (!socket.connected && !socket.active) {
    socket.connect();
  }
  return socket;
};

export const disconnectSocket = () => {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
  endpointReady = false;
};

export default getSocket;
