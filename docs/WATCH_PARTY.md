# Watch Party

Signed-in members watch one available movie together. The host controls playback; everyone can chat and react.

## Architecture

| Part | Where |
| --- | --- |
| Room rules (status, codes, join and start checks) | `server/src/services/watchPartyRules.js` |
| REST API `/api/watch-party` | `server/src/routes/watchParty.js`, `server/src/controllers/watchPartyController.js` |
| Host presence and automatic handover | `server/src/services/watchPartyHost.js` |
| Playback sync (Socket.IO) | `server/src/realtime/party.js` |
| Chat, reactions, presence, notifications | `server/src/realtime/social.js`, `server/src/services/partyChat.js` |
| Models | `WatchParty`, `PartyMessage` |
| Pages | `src/pages/WatchParty.jsx`, `src/pages/WatchPartyRoom.jsx`, `src/components/party/` |
| Client connection and sync maths | `src/hooks/usePartySocket.js`, `src/lib/partySync.js` |

The room page opens **one** Socket.IO connection (path `/api/socket.io`, same server and cookie as the API). REST changes
rooms; the socket tells members to reload and carries playback, chat and reactions. MongoDB is the authority.

## Room lifecycle

`waiting` → (`ready`, derived when everyone is ready) → `active` → `ended`; `expired` is derived.

- Codes: 8 characters from an unambiguous alphabet, generated with `crypto.randomInt`, unique index.
- A room expires at `expiresAt` (1 to 24 hours), or after 2 hours in which no member had it open.
- Finished rooms are deleted by a TTL index 24 hours after expiry; chat after 48 hours.
- One account can host at most 3 open rooms. A room holds 2 to 20 people.
- **Host leaves:** the longest-standing participant who is present takes over. The last person out ends the room.
- **Host disconnects:** after 2 minutes unseen, the next heartbeat or poll from another member moves the host role to a
  present participant. The state is in MongoDB; no server timer is needed. After a server restart this waits 2 minutes
  so people can reconnect first. The old host returns as a participant.
- **Everyone disconnects:** the room stays until it expires.

## Permissions (all checked on the server)

| Action | Who |
| --- | --- |
| View the room, ready, chat, react, leave | Members |
| Start, end, lock, settings, change movie, remove, transfer host | Host |
| Playback control, announcements | Host |
| Join | Any signed-in member with the code (and password), unless locked, full, ended or removed |

Identity always comes from the session cookie, never from the payload. Membership is re-checked on every socket event.
An open socket is re-checked every minute and closed on sign-out.

## Limits

| What | Limit (per account) |
| --- | --- |
| Room code lookups and joins | 20 per minute, and 15 failed attempts per 15 minutes |
| Playback events | 60 per 10 seconds |
| Chat | 5 per 5 seconds, 30 per minute, 500 characters |
| Reactions | 8 per 10 seconds, 30 per minute |
| Open connections (tabs) | 8 |

Room bodies accept only single values (no arrays or objects). Passwords are bcrypt hashes and are never returned.

## Playback synchronization

- The room stores `position`, `playing`, `at` and a `version`. The position is computed from server time.
- Only the host may send `playback:update`; the server increments `version` and broadcasts `playback:state`.
  Older versions are ignored. Events from one connection are processed in order.
- Guests send `playback:join` every 4 seconds as a heartbeat. Drift under 0.5 s is ignored, up to 2 s is corrected by
  playing 5% faster or slower, beyond that the player seeks. No seeking while buffering.
- A party that has not been controlled yet starts from the host's player.
- A tab that follows another tab of the host does not publish position differences until it is used.
- A change the host made while offline is sent after reconnecting.
- If the browser blocks autoplay, a **Start watching** button appears; a blocked host does not pause the others.

## Chat and reactions

`party:join` returns the last 100 messages and who is connected. `chat:send` carries a client id, so a retry is stored
once; the message is broadcast as `chat:message`. `reaction:send` is validated against a fixed set and broadcast as
`reaction:received`; reactions are not stored and at most a few animate at once (not with reduced motion).

## Connection states

Connected, Connecting, Reconnecting, and Connection lost (after 20 s or when the browser goes offline, with **Retry now**).
After reconnecting the client rejoins, reloads the room and chat, and takes the server's playback state.

## Environment variables

No new variables. Watch Party uses the existing ones: `MONGODB_URI`, `JWT_SECRET`, `CLIENT_ORIGIN` (also checked on
socket connections), `COOKIE_SAMESITE`, `TRUST_PROXY`, and on the frontend `VITE_API_URL` if the API is on another
origin. Values belong in the host's dashboard, not in Git.

## Database changes

- Collections `watchparties` and `partymessages`; indexes are created at server start.
- `WatchParty.participants[].seenAt` is new and optional. No migration is needed, and no existing user, movie or video
  data is changed.

## Deployment and infrastructure

- Deploy the **backend first**, then the frontend.
- Run **exactly one backend instance**. Presence, rate limits and broadcasts live in memory. More instances need the
  Socket.IO Redis adapter, a shared store for limits and presence, and sticky sessions.
- The client starts with HTTP long-polling and upgrades to WebSocket. If a proxy does not pass the upgrade, it stays on
  long-polling.
- A sleeping free-tier backend delays the first connection; the page retries by itself.

## Known limitations

- Single backend instance.
- Chat shows the latest 100 messages; no older pages, muting or moderation.
- In fullscreen the chat and reactions are hidden.
- The movie position keeps advancing while everyone is disconnected.
- The 3-rooms-per-host check is not atomic.
- Room passwords may be as short as 4 characters; the attempt limit is what protects them.

## Tests

`server/test/watchParty*.test.js` and `server/test/party*.test.js` cover the API, sockets, chat and failure cases
(set `TEST_MONGODB_URI`); client rules are tested under `src/lib`.
