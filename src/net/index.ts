/**
 * Networking for Player vs Player: the Rollback session and the Transport it talks through.
 * Import from `../net`, not from the internal files.
 */
export type { Transport } from './transport';
export { splitTransport, type Channels } from './channels';
export { createMemoryTransportPair, type MemoryTransportOptions, type MemoryTransportPair } from './memoryTransport';
export {
  BATTLE_INPUT_DELAY,
  BATTLE_MAX_INPUT_DELAY,
  DUEL_MAX_INPUT_DELAY,
  targetInputDelay,
  CHECKSUM_INTERVAL,
  createRollbackSession,
  DEFAULT_TIMEOUT_TICKS,
  ROLLBACK_WINDOW,
  type Ping,
  type RollbackSession,
  type RollbackSessionOptions,
  type SessionEvent,
  type SessionRole,
  type SessionStats,
  type SessionStatus,
  type TickResult,
} from './session';
export { isFormatOnMap, isLobbyFormatOnMap, isQuirkList, isRandomMapName, isTroopRef, lobbyFormatOnMap, quirkList, readNetMessage, troopRef, PROTOCOL_VERSION, type Activity, type NetMessage, type RefuseReason } from './messages';
export { MainThreadLag, mainThreadLag } from './mainThreadLag';
export { createPeerTransport, type DataConnectionLike } from './peerTransport';
export { hostRoom, joinRoom, RoomError, type HostedRoom, type PendingRoom } from './peerRoom';
export {
  BrokerUrlError,
  parseBrokerUrl,
  parseRoomInput,
  randomRoomCode,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  roomLink,
  roomPeerId,
  type BrokerOptions,
  type RoomAddress,
} from './room';
