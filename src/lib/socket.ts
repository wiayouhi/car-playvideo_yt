import { io, Socket } from 'socket.io-client';
import { nanoid } from 'nanoid';

// รหัสประจำเครื่อง ให้เซิร์ฟเวอร์รู้ว่าเพลงไหนเราเป็นคนขอ (ไม่แสดงให้คนอื่นเห็น)
let memoryKey = '';
export const getClientKey = () => {
  try {
    let key = localStorage.getItem('client-key');
    if (!key) localStorage.setItem('client-key', key = nanoid(32));
    return key;
  } catch {
    return (memoryKey ||= nanoid(32));
  }
};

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
