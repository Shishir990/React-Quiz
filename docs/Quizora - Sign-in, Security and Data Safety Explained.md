# Quizora: How Sign-in, Security and Data Safety Work (Explained Simply)

Dec 1, 2026 · @Shishir

## Start here: the big picture

Quizora keeps you signed in with three cookies that page scripts cannot read, checks every request on the server, and lets the database itself refuse duplicate or conflicting writes. This document walks through each of those flows with the real code from the project, in plain words.

Quizora has four parts that talk to each other:

| Part | What it is | Where it runs | Folder |
| --- | --- | --- | --- |
| The app | The React website people click on | The browser (served by Vercel) | `QuizApp_Frontend` |
| The API | Express.js server that answers `/api/...` requests | Vercel serverless functions | `QuizApp_Backend` |
| The live server | Socket.IO server for live games and pop-up notifications | A long-running host (e.g. Render) | `QuizApp_Live` |
| The database | MongoDB: users, sessions, questions, results | MongoDB Atlas | — |

The app and the API share one web address (Vercel sends `/api/...` to the backend), so the browser treats them as the same site. That matters for cookies, as you will see.

&#91;embedded content: how Quizora's parts connect · 4 parts\]

The browser reaches the API with cookies and the live server with a one-minute ticket; the API also pushes notifications to the live server over a signed channel, and both servers use the same database.

### Words used in this document

| Word | Simple meaning |
| --- | --- |
| Request / response | The browser asks the server something (request); the server answers (response). |
| Cookie | A small piece of text the server asks the browser to store and send back on later requests. |
| JWT (JSON Web Token) | A signed text token that says "this is user X". Anyone can read it, but only the server can create a valid one, because only it knows the secret key. |
| Token | A secret string that proves who you are, like a ticket. |
| Hash | A one-way fingerprint of a value. You can check a value against its hash, but you cannot turn the hash back into the value. |
| Middleware | A function that runs before the main route code, for example to check sign-in. |
| 401 / 403 / 409 | HTTP status codes: 401 = not signed in, 403 = not allowed, 409 = conflict (already done, or changed by someone else). |
| Atomic | Done in one single step that nothing can interrupt or see half-finished. |
| Race condition | A bug that happens only when two requests run at the same moment and step on each other. |
| Index (unique index) | A database rule that makes lookups fast; a unique index also refuses duplicates. |
| TTL index | A database rule that deletes documents automatically after a time ("time to live"). |

## The three cookies

Signing in gives your browser three cookies: a 15-minute access token, a 30-day refresh token, and a harmless "you may be signed in" hint. The first two are httpOnly, so JavaScript on the page can never read them.

| Cookie | What it holds | Sent to | Lifetime | Page scripts can read it? |
| --- | --- | --- | --- | --- |
| `qa_access` | A signed JWT: your user id, your token version (`tv`) and your device's session id (`sid`) | Every `/api/...` request | 15 minutes | No (httpOnly) |
| `qa_refresh` | A random 64-character secret. The database stores only its hash | Only `/api/auth/...` requests | 30 days, renewed on each use | No (httpOnly) |
| `qa_session` | Just `1`. No secret at all | Every page | 30 days | Yes, on purpose |

### Why each cookie setting matters

- **httpOnly**: the browser stores and sends the cookie, but page JavaScript cannot read it. If an attacker ever slipped a script into the page (XSS), it still could not steal your tokens.
- **Secure** (in production): the cookie is only sent over HTTPS, never over plain HTTP where it could be sniffed.
- **SameSite=Lax**: the browser does not attach the cookie to requests that other websites trigger with forms or scripts. This is the first defence against CSRF (another site acting as you).
- **path**: limits where the cookie is sent. The refresh token goes only to `/api/auth`, so it travels much less often than the access token, which means fewer chances to leak.
- **qa\_session** carries no secret. It only tells the app "there may be a session", so a visitor who never signed in does not send a pointless "who am I?" request on every page load.

### The code that sets them

From `QuizApp_Backend/Utils/session.js`:

```js
const cookieBase = {
  httpOnly: true,                // not readable by JavaScript
  secure: isProduction,          // HTTPS only in production (local dev is plain http)
  sameSite: 'lax',               // not sent on cross-site POSTs (CSRF), still sent on normal links
};

// The access token: a 15-minute JWT { id, tv, sid }
const signAccessToken = (user, sid) =>
  jwt.sign({ id: user._id, tv: user.tokenVersion || 0, sid: String(sid) },
           process.env.JWT_SECRET, { expiresIn: '15m' });

function setAccessCookie(res, user, sid) {
  res.cookie('qa_access', signAccessToken(user, sid),
    { ...cookieBase, path: '/api', maxAge: 15 * 60 * 1000 });
}

function setRefreshCookie(res, token) {
  res.cookie('qa_refresh', token, { ...cookieBase, path: '/api/auth', maxAge: 30 * 24 * 60 * 60 * 1000 });
  // The hint: readable by the page, holds no secret
  res.cookie('qa_session', '1', { ...cookieBase, httpOnly: false, path: '/', maxAge: 30 * 24 * 60 * 60 * 1000 });
}
```

### Why two tokens instead of one?

- The **access token** is checked on every request, so it must be fast to check: the server just verifies the JWT signature. It lives only 15 minutes, so a stolen one is useless soon.
- The **refresh token** is long-lived but used rarely (about every 15 minutes, only on `/api/auth/refresh`). Each use is checked against the database, so the server can cancel it at any time.

Short-lived and fast, plus long-lived and cancellable: you get both speed and control.

## Signing up and logging in, end to end

A successful login creates one row in the `sessions` collection for your device and sets the three cookies in the same response; from then on the browser sends them automatically and your code never touches a token.

### Step by step

1. **You submit the form.** The app sends `POST /api/auth/login` with your email and password. Like every data-changing request, it carries the header `X-QuizApp-CSRF: 1` (explained under "How every API is protected").
2. **The server cleans the input.** The email is trimmed and lower-cased, and the password must be a real string. An object like `{ "$ne": null }` would otherwise reach MongoDB as a query operator and match any account (a NoSQL injection).
3. **It checks the password.** It finds the user by email and compares the password with the stored bcrypt hash. A wrong email and a wrong password give the same answer, "Invalid credentials", so attackers cannot find out which emails exist.
4. **It checks the account.** A deactivated account gets 403 "This account has been disabled".
5. **It creates a session for this device.** A new random refresh token is generated, and only its SHA-256 hash is stored in a new `sessions` row together with the browser name, IP address and an expiry 30 days away.
6. **It sets the cookies.** `qa_refresh` and `qa_session` (step 5), and `qa_access`, a JWT containing this session's id (`sid`).
7. **It answers with your public profile only**: id, name, email, role. Never the password hash or any token.
8. **The app stores you as the signed-in user** and opens the dashboard.

Sign-up is the same, except step 3 creates the user first. The password is hashed by a hook before it is saved, and new accounts are always players: the role is never taken from the request, so nobody can sign themselves up as an admin.

### The login code

From `QuizApp_Backend/Controllers/authController.js`:

```js
exports.login = async (req, res) => {
  const email = normalizeEmail(req.body?.email);         // " Ana@X.com " -> "ana@x.com"
  const { password } = req.body || {};
  if (!email || !isText(password) || !password)          // strings only: blocks NoSQL injection
    return res.status(400).json({ message: 'Email and password are required' });

  const user = await User.findOne({ email });
  if (!user || !(await user.matchPassword(password)))   // bcrypt compare
    return res.status(401).json({ message: 'Invalid credentials' });
  if (user.isActive === false)
    return res.status(403).json({ message: 'This account has been disabled. Contact an admin.' });

  await startSession(req, res, user);                    // session row + all three cookies
  res.json({ user: publicUser(user) });                  // no hash, no tokens
};
```

And the session it creates (`Utils/session.js`):

```js
async function createSession(req, res, user, previous = null) {
  const token = crypto.randomBytes(32).toString('hex');   // the real refresh token
  const _id = new mongoose.Types.ObjectId();
  const session = await Session.create({
    _id,
    user: user._id,
    tokenHash: hashToken(token),                          // only the SHA-256 hash is stored
    expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    userAgent: req.headers['user-agent'],                 // shown in Settings > Active sessions
    ip: req.ip,
    family: previous ? previous.family : _id,             // the device id, same across refreshes
    startedAt: previous ? previous.startedAt : new Date(),
  });
  setRefreshCookie(res, token);                           // the browser gets the real token
  return session;
}

async function startSession(req, res, user) {
  const session = await createSession(req, res, user);
  setAccessCookie(res, user, sessionIdOf(session));        // the JWT carries this device's id
}
```

### Two sign-ups with the same email at the same moment

The code first checks "does this email exist?", then creates the user. Two requests could both pass that check. The **unique index on `email`** is the real guard: the database refuses the second insert with error code `11000`, and the code turns that into "Email already registered".

```js
} catch (err) {
  // Two sign-ups with the same email at the same moment: the unique index catches the second
  if (err.code === 11000) return res.status(400).json({ message: 'Email already registered' });
}
```

### Google sign-in

Google sign-in (`POST /api/auth/google`) checks Google's signed ID token on the server, finds or creates the matching user, then calls the same `startSession`. From that point everything in this document works the same way.

## How every API is protected

Every request passes through the same checkpoints in a fixed order, and it is stopped at the first one it fails, so a route's own code only ever runs for a request that passed all of them.

### The checkpoints, in order

They are set up in `QuizApp_Backend/server.js`; Express runs them top to bottom:

1. **helmet**: adds security headers to every response (for example, telling browsers not to guess file types or load the page in a frame).
2. **CORS**: only Quizora's own site (and `localhost` in development) may call the API from a browser. Other websites' scripts are refused.
3. **Body size limit**: request bodies over 1 MB are refused, and broken JSON gets a clear 400.
4. **CSRF guard**: every data-changing request (anything except GET) must carry the header `X-QuizApp-CSRF: 1`.
5. **No caching**: API answers are marked `Cache-Control: no-store`, so no browser or proxy keeps a copy of your personal data.
6. **Database gate**: if MongoDB is unreachable, the request gets 503 "Database unavailable, please try again shortly" instead of crashing.
7. **Rate limits** on sensitive routes (login, sign-up, password reset, refresh, search, friend requests, invites).
8. **`protect`**: on every route that needs you signed in. It checks your access token in five ways (below).
9. **`adminOnly`**: on admin routes, after `protect`.
10. **Input checks** inside the route: correct types, lengths, valid ids, and ownership (you can only touch your own data).

### The CSRF guard

CSRF (cross-site request forgery) is when another website makes *your* browser send a request to Quizora. Your cookies would ride along, so it would act as you. The fix: a page on another site cannot add a custom header to a cross-site request without CORS permission, which Quizora never gives. So a request without the header did not come from the real app.

```js
// QuizApp_Backend/Middleware/csrf.js
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

module.exports = function csrfGuard(req, res, next) {
  if (SAFE_METHODS.has(req.method)) return next();       // reading is harmless
  if (req.headers.authorization) return next();          // API tools, not cookies
  if (req.headers['x-quizapp-csrf'] === '1') return next();
  res.status(403).json({ message: 'Request blocked: missing CSRF header.' });
};
```

The app adds the header automatically in `apiFetch` (`QuizApp_Frontend/src/api/client.js`), so you never have to remember it.

### `protect`: the five checks on your access token

From `QuizApp_Backend/Middleware/authMiddleware.js`. Every check that fails gives 401, and the app then tries to refresh the session (next section).

```js
exports.protect = async (req, res, next) => {
  // 1. Is there a token? (the cookie, or an Authorization header from API tools)
  const token = bearer || req.cookies?.qa_access;
  if (!token) return res.status(401).json({ message: 'Not authorized' });

  // 2. Is it genuine and not expired? (signature + the 15-minute lifetime)
  const decoded = jwt.verify(token, process.env.JWT_SECRET);  // throws if forged or expired

  // 3. Does the account still exist and is it active?
  req.user = await User.findById(decoded.id).select('-password');
  if (!req.user || req.user.isActive === false) return res.status(401)...;

  // 4. Is the token version current? (bumped by "Sign out everywhere" / password change)
  if ((decoded.tv || 0) !== (req.user.tokenVersion || 0)) return res.status(401)...;

  // 5. Is this device still signed in? (its session row must still exist)
  if (decoded.sid && !(await isSessionLive(req.user._id, decoded.sid))) return res.status(401)...;

  next();   // all good: the route runs, with req.user set
};
```

Why checks 3 to 5 matter: a JWT is valid until it expires, even if you are signed out. Without them, a deactivated user or a signed-out device would keep access for up to 15 more minutes. With them, access ends on the very next request.

### `adminOnly`

```js
// QuizApp_Backend/Middleware/adminMiddleware.js
exports.adminOnly = (req, res, next) => {
  if (req.user?.role !== 'admin') return res.status(403).json({ message: 'Admin access only' });
  next();
};
```

It reads the role from the database user that `protect` just loaded, never from the token or the request, so a player cannot claim to be an admin.

### How routes use them

```js
// QuizApp_Backend/Routes/questionRoutes.js
router.get('/',      protect, adminOnly, getAll);   // signed in AND admin
router.post('/',     protect, adminOnly, create);
router.put('/:id',   protect, adminOnly, update);

// QuizApp_Backend/Routes/resultRoutes.js
router.post('/submit', protect, submit);             // any signed-in player

// QuizApp_Backend/Routes/authRoutes.js
router.post('/login', loginLimiter, login);           // public, but rate-limited
```

| Kind of route | Examples | Protection |
| --- | --- | --- |
| Public | login, sign-up, forgot password, health check | CSRF header + rate limits |
| Signed-in player | play a quiz, submit, results, friends, notifications | `protect` |
| Your own data | your quizzes, your sessions, your results | `protect` + the query always includes `user: req.user._id` |
| Admin | questions, categories, users, stats | `protect` + `adminOnly` |

### "Only your own data" in practice

Routes never trust an id alone. They always add your user id to the database query, so someone else's id simply finds nothing:

```js
// QuizApp_Backend/Controllers/userQuizController.js
const findMine = (req) => UserQuiz.findOne({ _id: req.params.id, owner: req.user._id });
// Someone else's quiz id -> null -> 404 "Quiz not found" (we don't even admit it exists)
```

### Rate limits

| Route | Limit (per IP address) |
| --- | --- |
| Login, Google sign-in | 10 failed attempts per 15 minutes |
| Sign-up | 10 per hour |
| Forgot password | 5 per hour |
| Session refresh | 60 per 15 minutes |
| Player search | 60 per minute |
| Friend requests | 40 per hour |
| Game invites | 30 per 10 minutes |

These stop scripted guessing and spam. They are counted in memory per server instance, so on Vercel they are approximate rather than exact.

## When the 15-minute token expires: automatic refresh

When the access token runs out, the next request gets a 401, the app quietly calls `/api/auth/refresh`, receives a fresh pair of cookies and repeats the request, so you never notice. Each refresh also replaces the refresh token with a new one, which is what makes theft detectable.

### What happens, as a timeline

| Time | Browser | Server |
| --- | --- | --- |
| 10:00 | Logs in, gets access token A1 and refresh token R1 | Stores the hash of R1 |
| 10:14 | `GET /api/results/me` with A1 | A1 valid: answers normally |
| 10:16 | `GET /api/results/me` with A1 | A1 expired: **401** |
| 10:16 | App sees the 401 and calls `POST /api/auth/refresh` with R1 | R1 valid and unused: marks R1 **used**, creates R2, sends new cookies A2 + R2 |
| 10:16 | App repeats `GET /api/results/me` with A2 | Answers normally |

The user saw nothing but a slightly slower answer.

### In the browser: `apiFetch`

Every API call in the app goes through one function, `apiFetch` (`QuizApp_Frontend/src/api/client.js`). It adds the CSRF header, and on a 401 it refreshes once and retries:

```js
export async function apiFetch(path, options = {}, { retried = false } = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const headers = {
    ...(SAFE_METHODS.has(method) ? {} : { 'X-QuizApp-CSRF': '1' }),  // CSRF header on writes
    ...options.headers,
  };
  const res = await fetch(`/api${path}`, { ...options, headers, credentials: 'same-origin' });

  // Access token expired? Renew the session once, then repeat the same request
  if (res.status === 401 && !retried && !NO_REFRESH.some((p) => path.startsWith(p))) {
    if (await refreshSession()) return apiFetch(path, options, { retried: true });
    window.dispatchEvent(new Event(SIGNED_OUT_EVENT));   // could not renew: you're signed out
  }
  return res;
}
```

- **`NO_REFRESH`** lists routes where a 401 means "wrong password", not "expired" (login, refresh itself, logout and so on), so they never trigger a refresh loop.
- **`retried`** makes sure it refreshes at most once per request.

### Only one refresh at a time

A page often sends several requests at once. If they all expire together, they must not all call refresh: each refresh token works only once, so the second call would look like theft. Two protections handle this:

```js
let refreshing = null; // one refresh at a time in this tab

function refreshSession() {
  if (!refreshing) {
    refreshing = (async () => {
      try {
        // Tabs share cookies: the Web Locks API makes tabs take turns
        if (navigator.locks?.request) return await navigator.locks.request('quizapp-session-refresh', requestRefresh);
        return await requestRefresh();
      } finally {
        refreshing = null;
      }
    })();
  }
  return refreshing;   // every caller waits for the SAME refresh
}

async function requestRefresh() {
  const res = await fetch('/api/auth/refresh', { method: 'POST', headers: { 'X-QuizApp-CSRF': '1' } });
  // 409 = another tab refreshed a moment ago; the browser already has the new cookies
  return res.ok || res.status === 409;
}
```

1. **Inside one tab**, all expired requests share one `refreshing` promise: one network call, everyone waits for it.
2. **Across tabs**, `navigator.locks` makes tabs refresh one after another instead of at the same instant.
3. **If two tabs still collide**, the server answers the latecomer with **409** (see "Reuse detection"), and that tab simply retries, because its browser already received the new cookies from the other tab.

### On the server: `POST /api/auth/refresh`

From `QuizApp_Backend/Controllers/authController.js` (shortened):

```js
exports.refresh = async (req, res) => {
  const token = req.cookies?.qa_refresh;
  if (!isText(token) || !token) return res.status(401).json({ message: 'Not signed in' });

  const tokenHash = hashSessionToken(token);
  // ONE atomic step: find a valid, unused session AND mark it used
  const session = await Session.findOneAndUpdate(
    { tokenHash, revokedAt: null, expiresAt: { $gt: new Date() } },
    { revokedAt: new Date() },
  );

  if (!session) { /* expired, unknown, or already used -> see "Reuse detection" */ }

  const user = await User.findById(session.user);
  if (!user || user.isActive === false) { /* end all sessions, 401 */ }

  const next = await createSession(req, res, user, session);  // new row + new refresh cookie
  session.replacedBy = next._id;                              // remember the chain
  await session.save();
  setAccessCookie(res, user, sessionIdOf(next));              // new 15-minute access token
  res.json({ user: publicUser(user) });
};
```

Three things to notice:

- **Where expiry is checked:** `expiresAt: { $gt: new Date() }` is part of the lookup. An expired refresh token simply matches nothing, so `session` is `null`.
- **Rotation:** every refresh marks the old token used and issues a new one. Each refresh token works exactly once.
- **Sliding expiry:** the new session row gets a fresh 30-day expiry, so the 30 days count from your last visit, not from your first login.

## Reuse detection: catching a stolen refresh token

Because each refresh token works only once, a token that shows up a second time means a copy exists somewhere; the server then signs that account out of every device, which locks the thief out while you just sign in again.

### The idea in one picture

A normal user uses each token in the chain exactly once, in order:

```text
R1 --used--> R2 --used--> R3   (you now hold R3)
```

If R1 or R2 is ever presented again, either two of your own tabs collided a moment ago, or someone else has a copy.

### What the server does

| Situation | What the server decides | Answer |
| --- | --- | --- |
| Token valid and unused | Normal refresh | New cookies |
| Token used **less than 15 seconds ago** | Probably two of your own tabs racing | **409** "retry" (your browser already has the new cookie) |
| Token used **longer ago** | A copy exists: possible theft | **End every session** of the account, clear cookies, **401** |
| Token expired or unknown | Nothing to renew | Clear cookies, 401 "Your session has expired" |

### The code

This runs when the atomic lookup in `refresh` finds no valid, unused session:

```js
if (!session) {
  const used = await Session.findOne({ tokenHash });        // was this token ever ours?

  if (used?.revokedAt && Date.now() - used.revokedAt.getTime() < REUSE_GRACE_MS) {
    // Used less than 15 s ago: another tab refreshed a moment ago
    return res.status(409).json({ message: 'Session was just refreshed. Retry the request.', code: 'REFRESH_RACE' });
  }
  if (used?.revokedAt) {
    // Used long ago and presented again: a copy exists -> sign out everywhere
    console.warn(`[auth] refresh token reused for user ${used.user}: ending all sessions`);
    const owner = await User.findById(used.user);
    if (owner) await endAllSessions(owner);
  }
  clearSessionCookies(res);
  return res.status(401).json({ message: 'Your session has expired. Please sign in again.' });
}
```

The used rows are not deleted straight away; they stay (marked `revokedAt`) until they expire. That history is exactly what lets the server recognise an old token when it comes back.

### An example attack

1. **Monday:** malware copies your refresh token R1.
2. **Monday, later:** your browser refreshes normally. R1 is marked used and you get R2.
3. **Tuesday:** the attacker tries R1. It was used a day ago, far outside the 15-second window, so this is reuse.
4. **The server ends all sessions** of your account: it bumps your `tokenVersion` (every access token dies) and deletes every session row (every refresh token dies).
5. **You sign in again** with your password or Google. The attacker cannot: they never had your password.

### Why sign out *everyone*?

The server cannot tell which holder is you and which is the attacker; both have a token from the same chain. Ending everything is the only safe answer, and the cost to you is one extra sign-in.

### Its one limit

If the attacker uses the stolen token **before** your browser does, they get the fresh token and your browser's copy becomes the "reused" one. The alarm still fires, but only when your browser next refreshes; until then the attacker has access. That is why access tokens last only 15 minutes, and why the cookies are httpOnly, so page scripts cannot read them in the first place.

## Session management: devices, logout and "Sign out everywhere"

Every signed-in device is a chain of rows in the `sessions` collection; deleting a device's rows signs that device out on its very next request, and bumping your `tokenVersion` signs every device out at once.

### What a session row looks like

From `QuizApp_Backend/Models/Session.js`:

```js
const sessionSchema = new mongoose.Schema({
  user:       { type: ObjectId, ref: 'User', required: true, index: true },
  tokenHash:  { type: String, required: true, unique: true }, // SHA-256 of the refresh token
  expiresAt:  { type: Date, required: true },                 // 30 days after it was created
  revokedAt:  { type: Date },                                 // set when this token was used
  replacedBy: { type: ObjectId, ref: 'Session' },             // the row that replaced it
  userAgent:  { type: String },                               // "Chrome on Windows" etc.
  ip:         { type: String },
  family:     { type: ObjectId, index: true },                // the DEVICE id, same across refreshes
  startedAt:  { type: Date },                                 // when this device signed in
}, { timestamps: true });

// MongoDB deletes rows on its own once they expire (a TTL index)
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
```

Every refresh adds a row, so one device is a **chain** of rows. They all share the same `family`, which is the device's id. That `family` id is what goes into your access token as `sid`.

### The four ways a session ends

| Action | Route | What it deletes or changes | Effect |
| --- | --- | --- | --- |
| Sign out (this device) | `POST /api/auth/logout` | All rows of this device's family | This device is signed out |
| Sign out another device | `DELETE /api/auth/sessions/:id` | All rows of that device's family | That device is out on its next request |
| Sign out everywhere | `POST /api/auth/logout-all` | Bumps `tokenVersion` + deletes **all** your rows | Every device is out, including this one |
| Change password | `PUT /api/auth/password` | Same as sign out everywhere, then a fresh session for this device | Other devices are out; you stay in |

A password **reset** (forgot password) also ends every session, because whoever knew the old password, or held a copied token, must be locked out.

### Listing your devices

Settings shows your signed-in devices from `GET /api/auth/sessions`. The refresh cookie is sent to `/api/auth`, so the server can mark which row is **this** device:

```js
exports.listSessions = async (req, res) => {
  const token = req.cookies?.qa_refresh;
  const currentHash = token ? hashSessionToken(token) : null;
  const rows = await Session.find({ user: req.user._id, revokedAt: null, expiresAt: { $gt: new Date() } })
    .sort({ createdAt: -1 }).lean();

  res.json(rows.map((s) => ({
    id: String(s.family || s._id),            // the device id
    userAgent: s.userAgent, ip: s.ip,
    startedAt: s.startedAt, lastActiveAt: s.createdAt,
    current: s.tokenHash === currentHash,     // "This device"
  })));
};
```

Only the **newest** row of each device is unused (`revokedAt: null`), so each device appears once.

### Signing out one other device

```js
exports.revokeSession = async (req, res) => {
  const owned = sessionRowsFilter(req.user._id, req.params.id);   // only YOUR rows with that device id
  // Refuse to "revoke" this very device here: that's what Sign out is for
  const mine = await Session.exists({ ...owned, tokenHash: hashSessionToken(req.cookies?.qa_refresh) });
  if (mine) return res.status(400).json({ message: 'Use "Sign out" to end the session on this device.' });

  const { deletedCount } = await Session.deleteMany(owned);       // the whole chain goes
  if (!deletedCount) return res.status(404).json({ message: 'Session not found' });
  res.json({ success: true, message: 'Device signed out.' });
};
```

Why does that device stop working **at once**, not after up to 15 minutes? Its access token still carries `sid` = that device's id. On its next request, check 5 in `protect` (`isSessionLive`) finds no rows for that id and answers 401. Its refresh token is gone too, so the refresh fails and the app shows it as signed out.

```js
// Utils/session.js: "is this device still signed in?"
const isSessionLive = (userId, sid) =>
  Session.exists({ user: userId, $or: [{ family: sid }, { _id: sid }], expiresAt: { $gt: new Date() } });
```

### Sign out everywhere: `tokenVersion`

```js
// Utils/session.js
async function endAllSessions(user) {
  user.tokenVersion = (user.tokenVersion || 0) + 1;   // every access token issued so far is now stale
  await user.save();
  await Session.deleteMany({ user: user._id });       // every refresh token is gone
}
```

Two things end, for two kinds of token:

- **Access tokens:** each JWT carries the `tv` (token version) it was made with. After the bump, `protect` sees `tv: 3` but the user now has `tokenVersion: 4`, so every existing access token fails check 4 immediately.
- **Refresh tokens:** every session row is deleted, so no device can get a new access token.

### Logging out (this device)

```js
exports.logout = async (req, res) => {
  const token = req.cookies?.qa_refresh;
  if (token) {
    const row = await Session.findOneAndDelete({ tokenHash: hashSessionToken(token) }).lean();
    if (row) await Session.deleteMany(sessionRowsFilter(row.user, row.family || row._id)); // the whole chain
  }
  clearSessionCookies(res);   // tell the browser to delete all three cookies
  res.json({ success: true });
};
```

The app also empties its in-memory data cache on logout, so the next person on the same computer never sees the previous user's results for a split second.

## When a session really ends

You are only signed out when the refresh step itself fails: after 30 days without a visit, or when a session was ended on purpose. Then the app clears its data and sends you to the login page, but an unfinished solo quiz is kept.

### Why it ends

- No visit for **30 days**: the refresh token expired (and MongoDB's TTL index deletes its row).
- You signed out on that device, or removed it from **Settings > Active sessions** on another device.
- You changed or reset your password, or pressed **Sign out everywhere**.
- An admin **deactivated** your account.
- An already-used refresh token was presented again (**reuse detection** ended everything).

### What the backend does

1. A request arrives with an expired access token: `protect` answers **401**.
2. The app calls `POST /api/auth/refresh`. The atomic lookup finds no valid row, because it is expired, deleted or already used.
3. The server tells the browser to delete the three cookies (`clearSessionCookies`) and answers **401** "Your session has expired. Please sign in again."

### What the app does

```js
// QuizApp_Frontend/src/context/QuizContext.jsx
useEffect(() => {
  const onSignedOut = () => {
    queryClient.clear();   // forget all cached data (results, friends, ...)
    setUser(null);         // no signed-in user any more
  };
  window.addEventListener(SIGNED_OUT_EVENT, onSignedOut);   // fired by apiFetch when refresh fails
  return () => window.removeEventListener(SIGNED_OUT_EVENT, onSignedOut);
}, []);
```

With no user, every protected page's guard sends you to `/login`:

```js
// QuizApp_Frontend/src/components/layout/ProtectedRoute.jsx
if (!user) return <Navigate to="/login" replace />;
if (adminOnly && user.role !== 'admin') return <Navigate to="/dashboard" replace />;
```

The page guard is only for a smooth experience. The **real** protection is on the server: even if someone changed the app's code to skip this redirect, every API call would still answer 401.

### What happens to your work

| What you were doing | What happens |
| --- | --- |
| A solo quiz | Saved in the browser every second and synced to the server regularly. After signing in again you can resume it with the same questions and time left. |
| A live game | Keeps running while the connection stays open. If it drops, reconnecting needs a new ticket, which fails until you sign in again. |
| Live notifications | No new pop-ups after a reconnect until you sign in; the bell catches up afterwards. |

Two gaps worth knowing: you are sent to the login page without a "session expired" message, and after signing in you land on the dashboard rather than the page you were on.

## The live server: one-minute tickets

The live server runs on a different web address, so the browser never sends it Quizora's cookies; instead the app asks the API for a one-minute signed ticket and hands that to the live server when it connects.

### Why cookies don't work here

Cookies belong to the address that set them. The API lives at the Quizora site's address, while the live server (Socket.IO) runs elsewhere, for example on Render. The browser will not send `qa_access` there, and it shouldn't: the live server should never hold your real sign-in tokens.

### The ticket flow

1. The app calls `POST /api/live/ticket`. That is a normal API call, so `protect` checks your cookies.
2. The API signs a ticket that lasts **60 seconds**, using a separate secret, `LIVE_TICKET_SECRET`, that only the API and the live server know.
3. The app connects to the live server and sends the ticket.
4. The live server verifies the ticket, loads your account from MongoDB, and checks that it is active and that the token version still matches (so "Sign out everywhere" works here too).
5. On every reconnect, the app fetches a **fresh** ticket.

```js
// QuizApp_Backend/Controllers/liveController.js: the API makes the ticket
exports.ticket = (req, res) => {
  const ticket = jwt.sign(
    { id: String(req.user._id), tv: req.user.tokenVersion || 0 },
    process.env.LIVE_TICKET_SECRET,
    { expiresIn: '60s', audience: 'quizapp-live' },
  );
  res.json({ ticket, url: process.env.LIVE_SERVER_URL });
};
```

```js
// QuizApp_Live/server.js: the live server checks it on every connection
const requireTicket = async (socket, next) => {
  try {
    const claims = jwt.verify(socket.handshake.auth?.ticket, process.env.LIVE_TICKET_SECRET,
                              { audience: 'quizapp-live' });
    const user = await User.findById(claims.id).select('name isActive tokenVersion').lean();
    if (!user || user.isActive === false || (user.tokenVersion || 0) !== (claims.tv || 0))
      throw new Error('account not allowed');
    socket.data.user = { id: String(user._id), name: user.name };
    next();
  } catch {
    next(new Error('unauthorized'));
  }
};
```

Why a **separate** secret? If the live server were ever compromised, the attacker could only make one-minute tickets for the live server. It never knows `JWT_SECRET`, so it cannot create real Quizora sign-in tokens.

### Pushing notifications: the internal channel

When the API saves a notification (a friend request, a game invite), it asks the live server to deliver it instantly. That request is also signed, with a 30-second token for a **different audience** (`quizapp-live-internal`). A browser's ticket has the wrong audience, so a user cannot pretend to be the API and push fake notifications.

```js
// QuizApp_Live/server.js
app.post('/internal/notify', express.json({ limit: '100kb' }), (req, res) => {
  try {
    jwt.verify(bearerToken, process.env.LIVE_TICKET_SECRET, { audience: 'quizapp-live-internal' });
  } catch {
    return res.status(401).json({ message: 'unauthorized' });
  }
  // ...deliver each notification to that user's private channel `user:<id>`
});
```

If the live server is down or asleep, nothing is lost: the notification is already saved in MongoDB, and the app also checks for new ones every 45 seconds.

### The game itself is server-authoritative

The live server, not the browser, runs the clock, checks answers and adds up scores. The correct answer is never sent to players before the reveal, and a second answer to the same question is refused ("You already answered"), so editing the app's code cannot change a score.

## Why a quiz can't be submitted twice

Every quiz start gets a server-made `attemptId`, and a unique index on `Result.attempt` lets the database store only one result per attempt; a second submit, even at the very same millisecond, gets the first result back instead of a new one.

### Step 1: starting a quiz creates an attempt

When you open a quiz, the server picks the questions and records an **attempt** in the `quizprogresses` collection: which questions you got, in what order, and when. The correct answers are hidden from what it sends you.

```js
// QuizApp_Backend/Controllers/questionController.js (getQuizQuestions, shortened)
const sampled = await Question.aggregate([
  { $match: match },
  { $sample: { size: limit } },                                // random questions, random order
  { $project: { correctAnswer: 0, explanation: 0 } },          // never send the answers
]);

const attemptId = new mongoose.Types.ObjectId();                // a brand-new id for THIS attempt
await QuizProgress.updateOne(
  { user: req.user._id, category: match.category },            // one open attempt per player + category
  { $set: { attemptId, startedAt: new Date(), questions: questions.map((q) => q._id),
            answers: {}, secondsRemaining: totalTime, totalTime } },
  { upsert: true },                                            // create it, or replace the old one
);
res.json({ attemptId, questions });
```

The database model has two unique rules:

```js
// QuizApp_Backend/Models/QuizProgress.js
attemptId: { type: ObjectId, unique: true, sparse: true },
quizProgressSchema.index({ user: 1, category: 1 }, { unique: true });   // one open attempt per category
```

### Step 2: submitting scores that attempt, on the server

The app sends `POST /api/results/submit` with the `attemptId` and your chosen options. The server:

1. Loads **its own** record of the attempt, so you cannot swap in easier questions.
2. Reads the correct answers from the database and scores each question itself. Unknown or repeated question ids in the request are ignored.
3. Keeps your claimed time within what it can vouch for: at most the time since the questions were served, never more than the quiz length.
4. Saves one `Result` with `attempt: attemptId`.
5. Deletes the attempt: it is used up.

### The three layers that stop a double submit

| Situation | Which layer stops it | What you get |
| --- | --- | --- |
| You submit again later (a retry after a lost response, the back button) | The attempt is gone, but a result with that `attemptId` exists | The **same** result again (200) |
| Two submits at the **same moment** (a double-click, two tabs) | The **unique index** on `Result.attempt`: the second insert is refused (`11000`) | The first result (200) |
| A submit for an attempt that never existed or was replaced by a new start | No attempt and no result | 409 "This quiz is no longer in progress" |

```js
// QuizApp_Backend/Controllers/resultController.js (submit, shortened)
const attempt = await QuizProgress.findOne({ attemptId, user: req.user._id }).lean();

if (!attempt) {
  // Already submitted? Then return THAT result unchanged
  const done = await Result.findOne({ attempt: attemptId, user: req.user._id }).lean();
  if (done) return res.status(200).json(submitResponse(done));
  return res.status(409).json({ message: 'This quiz is no longer in progress. Start it again to submit a new attempt.' });
}

// ...score it from the database's correct answers...

try {
  result = await Result.create({ user: req.user._id, attempt: attempt.attemptId, answers: evaluated, score, ... });
} catch (err) {
  // Two submits at the same moment: the unique index lets only one in,
  // and the other request returns that one
  if (err.code === 11000) {
    const done = await Result.findOne({ attempt: attempt.attemptId, user: req.user._id }).lean();
    if (done) return res.status(200).json(submitResponse(done));
  }
  throw err;
}

await QuizProgress.deleteOne({ _id: attempt._id });   // used up, only after the result is safely saved
```

```js
// QuizApp_Backend/Models/Result.js: the real guard
resultSchema.index({ attempt: 1 }, { unique: true, sparse: true });
```

### The double-click, moment by moment

| Time | Request A | Request B |
| --- | --- | --- |
| t1 | finds the attempt |  |
| t2 |  | finds the same attempt (not deleted yet) |
| t3 | scores it, inserts the Result: OK |  |
| t4 |  | scores it, inserts a Result: **refused**, the attempt already has one (`11000`) |
| t5 | deletes the attempt, answers with the result | catches `11000`, reads A's result, answers with it |

Both requests passed the "does the attempt exist?" check, so that check alone could not stop the duplicate. The unique index could, because the database checks it **in the same step** as the insert. That is the core idea of this whole document: a check is only safe when the database does it atomically.

### Why the attempt is deleted *after* saving

If the order were reversed and the save failed (say the database blipped), the attempt would be gone with no result, and you could not retry. Deleting last means a failed save can simply be submitted again.

## Every atomic operation in the database

Quizora relies on two kinds of atomic database step: a unique index, where the database refuses a duplicate as part of the insert, and a conditional update, where the database checks a condition and changes the document in one step.

### What "atomic" means

**Atomic = all or nothing, in one step nothing can get in between.** Think of a bank transfer: "take ₹1,000 from A" and "add ₹1,000 to B" must both happen or neither. Nobody may ever see the money halfway.

In MongoDB:

| Operation | Atomic? |
| --- | --- |
| One write to one document (`updateOne`, `findOneAndUpdate`, `save`, `create`) | Yes, always |
| A unique-index check together with its insert | Yes: the database checks and inserts together |
| Read in JavaScript, decide, then write | **No**: two separate steps with a gap between them |
| Changes to several documents | No by default; a transaction can make them all-or-nothing |

The golden rule: **a check is only safe when the database does it in the same step as the change.**

### The catalogue

| Where | Operation | What it guarantees |
| --- | --- | --- |
| Sign-up | Unique index on `User.email` | Two sign-ups with one email at once: only one account |
| Google sign-in | Unique (sparse) index on `User.googleId` | One account per Google identity |
| Session refresh | `findOneAndUpdate({ tokenHash, revokedAt: null, expiresAt > now }, { revokedAt: now })` | Two tabs refreshing at once: only one claims the token |
| Session rows | Unique index on `Session.tokenHash` | No two rows for the same token |
| Quiz start | `QuizProgress.updateOne(..., { upsert: true })` + unique index on `{ user, category }` | One open attempt per player per category |
| Quiz submit | Unique index on `Result.attempt` | One result per attempt, even on a double-click |
| Friend requests | Unique index on `Friendship.pairKey` | One request or friendship per pair, even if both press "Add" at once |
| Categories | Unique index on `Category.name` | No two categories with the same name |
| Logout | `findOneAndDelete({ tokenHash })` | The session row is found and removed in one step |
| Expiry | TTL indexes on `Session.expiresAt`, `Notification.createdAt`, `QuizProgress.updatedAt` | Old rows are deleted automatically (about once a minute) |

### Pattern 1: the conditional update (session refresh)

```js
const session = await Session.findOneAndUpdate(
  { tokenHash, revokedAt: null, expiresAt: { $gt: new Date() } },   // the CHECK
  { revokedAt: new Date() },                                         // the CHANGE
);
// null = no valid, unused session matched (expired, unknown, or already claimed)
```

If two tabs send this at the same instant, MongoDB applies them one after the other on that document. The first finds the session and marks it used. The second finds nothing, because the condition `revokedAt: null` is no longer true. There is no gap between "is it unused?" and "mark it used".

### Pattern 2: the unique index (friend requests)

One document per pair of players, keyed by both ids in a fixed order:

```js
// QuizApp_Backend/Models/Friendship.js
pairKey: { type: String, required: true, unique: true },
friendshipSchema.statics.pairKeyOf = (a, b) => [String(a), String(b)].sort().join(':');
// Ana -> Ben and Ben -> Ana both produce the SAME key, e.g. "64a1...:64b9..."
```

```js
// QuizApp_Backend/Controllers/friendController.js
try {
  request = await Friendship.create({ requester: me._id, recipient: other._id, pairKey });
} catch (err) {
  // Both pressed "Add friend" at the same moment: the other request won
  if (err?.code === 11000) return res.status(409).json({ message: 'A request between you already exists. Refresh to see it.' });
  throw err;
}
```

Sorting the two ids means the key does not depend on who asked first, so the database sees both requests as the same pair and lets only one in.

### The same mistake to avoid everywhere

```js
// NOT safe on its own: a gap between the check and the insert
const exists = await User.findOne({ email });
if (exists) return res.status(400).json({ message: 'Email already registered' });
await User.create({ email, ... });   // a parallel request may have inserted in between
```

Quizora keeps checks like this because they give a friendly message in the normal case, but it always backs them with a unique index (and handles `11000`) for the rare simultaneous case.

## Race conditions, explained simply

MongoDB never corrupts a single document, but Quizora still has a few races of the "last save wins" and "check, then act" kind; none loses scores or sign-ins, and each has a known fix.

### What a race condition is

A race condition is a bug that only appears when two requests run **at the same moment** and their steps interleave. Vercel runs several copies of the API at once, so this really happens. It is not about speed: a faster server only makes the gap smaller, never zero.

```text
Request 1:  [read]------[decide]------[write]
Request 2:       [read]------[decide]------[write]
                    ^ both read before either wrote
```

### Kind 1: lost update ("last save wins")

Two admins open the same question. Admin A fixes a typo and saves. Admin B, whose form still shows the old text, changes the explanation and saves. B's save sends the **whole** question, so A's fix is silently undone.

```js
// QuizApp_Backend/Controllers/questionController.js today: no check for changes in between
const question = await Question.findByIdAndUpdate(req.params.id, data, { returnDocument: 'after', runValidators: true });
```

The fix is a **version check**, also called optimistic concurrency. The form sends back the `updatedAt` it loaded, and the update only happens if nobody saved in between:

```js
const question = await Question.findOneAndUpdate(
  { _id: req.params.id, updatedAt: req.body.updatedAt },   // only if unchanged since you opened it
  data,
  { returnDocument: 'after', runValidators: true },
);
if (!question) {
  const exists = await Question.exists({ _id: req.params.id });
  return exists
    ? res.status(409).json({ message: 'Someone else changed this question. Reload to see the latest version.' })
    : res.status(404).json({ message: 'Question not found' });
}
```

The same thing affects the quiz builder when one quiz is open in two tabs, which is the most likely case in real use.

### Kind 2: check, then act

The code reads something, decides in JavaScript, then writes. Between the read and the write, another request can change what was read. Example: the rule "never remove the last admin", written the obvious way:

```js
const adminCount = await User.countDocuments({ role: 'admin', isActive: true });   // read
if (adminCount <= 1) return res.status(400).json({ message: "Can't remove the last admin" }); // decide
await User.updateOne({ _id: id }, { $set: { role: 'player' } });                       // write
```

Asha and Ravi, the only two admins, demote each other at the same moment:

| Time | Request 1 (Asha demotes Ravi) | Request 2 (Ravi demotes Asha) | Admins left |
| --- | --- | --- | --- |
| t1 | counts admins: **2** |  | Asha, Ravi |
| t2 |  | counts admins: **2** | Asha, Ravi |
| t3 | 2 > 1, allowed; demotes Ravi |  | Asha |
| t4 |  | 2 > 1, allowed; demotes Asha | **none** |

Each decision was correct for what it saw; by the time it wrote, what it saw was out of date. (Quizora does not have this rule today, so two admins *can* demote each other even one at a time. Recovery is `npm run make-admin`.)

### Kind 3: write skew, and why a transaction alone does not fix it

You might wrap the code above in a MongoDB transaction. It still fails, because of how transactions work:

- A transaction reads from a **snapshot**: the database as it was when the transaction started.
- MongoDB only stops a transaction when two transactions **write the same document**.
- Here, one writes Ravi's document and the other writes Asha's. Different documents, so there is no conflict: both commit, and no admins are left.

This is called **write skew**. MongoDB does not track what a transaction **read**, only what it wrote.

### How snapshots work inside MongoDB (MVCC)

MongoDB's storage engine (WiredTiger) keeps a short history of versions for each document instead of overwriting it in place:

```text
Document { _id: 'admins' }
  version @ t=205: { active: 1 }   <- written by Transaction 1
  version @ t=100: { active: 2 }
```

1. A transaction starts at a moment in time, its snapshot (say t=150), and reads the newest version at or before that moment.
2. Before it **writes** a document, MongoDB checks that document's newest version. If another transaction changed it after t=150, or is changing it right now, it is a **WriteConflict**: the write is refused and the transaction is rolled back.
3. `session.withTransaction()` sees the error is temporary and **re-runs your whole function** with a fresh snapshot.

This is called MVCC (multi-version concurrency control). You never write it yourself; you only start a transaction and pass `{ session }` to each operation inside it.

### The fix: make every competing request write ONE shared document

Keep the admin count in a single document and decrease it with a conditional update:

```js
await session.withTransaction(async () => {
  // Shared document: every demotion writes HERE, so two demotions collide
  const counter = await Meta.findOneAndUpdate(
    { _id: 'admins', active: { $gt: 1 } },     // only while 2+ admins exist
    { $inc: { active: -1 } },
    { session, new: true },
  );
  if (!counter) throw new Error('LAST_ADMIN');
  await User.updateOne({ _id: id, role: 'admin' }, { $set: { role: 'player' } }, { session });
});
```

Now both transactions start with `active: 2`, but only the first can write the counter. The second gets a WriteConflict, is retried, sees `active: 1`, and is refused. The catch: the counter must be updated on **every** promote, demote, deactivate and reactivate, or it drifts. A simpler variant writes a shared "lock" document first and then does the normal count; competing requests then collide on the lock.

**Remember:** reading alone never makes MongoDB notice a conflict. Competing requests must **write the same document**, with the check inside that write.

### Where Quizora stands

| Situation | Status | Risk |
| --- | --- | --- |
| Double quiz submit | Safe (unique index) | — |
| Two tabs refreshing the session | Safe (conditional update) | — |
| Duplicate friend requests, emails, category names | Safe (unique indexes) | — |
| Live game answers | Safe (one live server handles actions one by one) | — |
| Quiz builder open in two tabs | Last save wins | Medium |
| Two admins editing one question or category | Last save wins | Medium |
| Two admins demoting each other | No rule today | Low chance, high impact |
| Quiz progress saved from two devices | Last save wins | Low |
| Friend-request limit, repeat invites | Check then act | Very low |

## Other protections worth knowing

Four smaller safeguards close common holes: secrets are stored only as hashes, inputs must be plain strings, personal API answers are never cached, and rate limits slow down guessing.

### Passwords and tokens are stored only as hashes

| Secret | Stored as | Why |
| --- | --- | --- |
| Password | **bcrypt** hash (10 rounds) | bcrypt is deliberately slow, so guessing billions of passwords from a stolen database takes far too long |
| Refresh token | **SHA-256** hash | The token is already long and random, so a fast hash is enough; a stolen database row cannot be replayed as a cookie |
| Password-reset and email-change links | **SHA-256** hash, one-time use, short expiry | A leaked database cannot be used to reset anyone's password |

```js
// QuizApp_Backend/Models/Users.js: hash the password whenever it changes
userSchema.pre('save', async function () {
  if (!this.isModified('password')) return;
  this.password = await bcrypt.hash(this.password, 10);
});
```

Passwords longer than 128 characters are refused, because bcrypt only reads the first 72 bytes and very long inputs waste server time.

### NoSQL injection: only plain strings reach the database

In MongoDB, an object can be a query operator. If a login accepted `{ "password": { "$ne": null } }`, the query would mean "any password that is not empty" and match the account. So inputs are checked for type first:

```js
// QuizApp_Backend/Utils/validate.js
const isText = (v) => typeof v === 'string';

// QuizApp_Backend/Controllers/resultController.js
const isIdString = (v) => typeof v === 'string' && mongoose.isValidObjectId(v);
if (!isIdString(attemptId)) return res.status(400).json({ message: 'Invalid attempt' });
```

### Personal API answers are never cached

By default Vercel labelled API answers `Cache-Control: public`, which allows the browser, Vercel's edge or a proxy to store them, keyed only by the address. Your results or friends list could then be shown from an old copy. Now every API answer says "never store me":

```js
// QuizApp_Backend/server.js
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  res.vary('Cookie');   // the answer depends on who is signed in
  next();
});
```

### Rate limits and their limits

Rate limits stop scripted password guessing and spam (see "How every API is protected" for the numbers). Two caveats:

- They are counted **per IP address**. A whole classroom on one Wi-Fi shares one public IP, so 60 students searching for players in the same minute share one limit of 60.
- They are counted **per server instance**. Vercel runs several instances, each with its own counters, so the real limit is somewhat looser than the number in the code. A shared store such as Redis would make them exact.

### Error messages never leak internals

Unexpected errors are logged and sent to Sentry for the developer, but the user only sees "Something went wrong on our side. Please try again." Raw error text could reveal database names or query shapes to an attacker.

## How rate limiting is designed

Rate limiting counts requests per IP address in a time window and answers **429** with a clear message once the limit is reached; each sensitive route gets its own counter and limit, and login only counts *failed* attempts, so real users are never locked out for signing in successfully.

### The idea in one sentence

A rate limiter is a counter: "this IP address has called this route N times in the last M minutes". Below the limit the request goes through; at the limit it is refused until the window moves on. It stops scripts that guess passwords, create accounts in bulk or spam other players, while a normal person never notices it.

### One factory, many limiters

All limits are made by one small function in `QuizApp_Backend/Middleware/rateLimit.js`, built on the `express-rate-limit` library. Every limiter is the same machine with different settings:

```js
const { rateLimit } = require('express-rate-limit');

const limiter = ({ minutes, max, message, onlyFailures = false }) =>
  rateLimit({
    windowMs: minutes * 60 * 1000,      // the time window
    limit: max,                         // requests allowed per IP in that window
    standardHeaders: 'draft-8',         // tells the client how long until it can retry
    legacyHeaders: false,               // no old X-RateLimit-* headers
    skipSuccessfulRequests: onlyFailures, // count only failed requests (used for logins)
    handler: (req, res) => {            // what a blocked request gets
      console.warn(`[rate-limit] 429 ${req.method} ${req.originalUrl}`);
      res.status(429).json({ message });
    },
  });

exports.loginLimiter = limiter({
  minutes: 15, max: 10, onlyFailures: true,
  message: 'Too many failed sign-in attempts. Please wait 15 minutes and try again.',
});
```

Why a factory: every limiter behaves the same way (same headers, same 429 shape, same logging), and adding one is a single readable line with its numbers and its message.

### What happens to one request

1. The request reaches a route that has a limiter in front of it, for example `router.post('/login', loginLimiter, login)`.
2. The limiter works out **who** is calling: by default the IP address, `req.ip`.
3. It looks up that IP's counter for **this limiter** and this window.
4. **Under the limit:** it adds 1 to the counter and lets the request through to the route.
5. **At the limit:** it stops the request with **429** and the limiter's message. The route code never runs, so no database work is wasted.
6. The answer carries a `RateLimit` header (the `draft-8` standard) saying how many requests are left and when the window resets, so a well-behaved client knows when to try again.
7. When the window ends, the counter starts again from zero.

### Counting only failures for logins

The login, Google sign-in and change-password limiters use `onlyFailures: true` (`skipSuccessfulRequests`). After the route answers, the library looks at the status code: a successful sign-in (2xx) is **not counted**; a wrong password (401) is.

| Who | What happens |
| --- | --- |
| You, signing in normally many times a day | Never limited: successes don't count |
| You, mistyping your password twice | 2 of your 10 failures used; fine |
| A script guessing passwords | Blocked after 10 wrong guesses for 15 minutes: at most 40 guesses an hour from one IP |

Without this, a family or classroom sharing one Wi-Fi could lock each other out just by logging in.

### Every limiter and why its numbers

| Limiter | Routes | Limit per IP | Counts | Why this number |
| --- | --- | --- | --- | --- |
| `loginLimiter` | login, Google sign-in | 10 / 15 min | failures only | Stops password guessing; real users rarely fail 10 times |
| `changePasswordLimiter` | change password | 10 / 15 min | failures only | Stops guessing the current password from a hijacked session |
| `registerLimiter` | sign-up | 10 / hour | all | Stops creating accounts in bulk |
| `forgotPasswordLimiter` | forgot password | 5 / hour | all | Each request sends an email; stops using Quizora to spam inboxes |
| `emailChangeLimiter` | request email change | 5 / hour | all | Also sends emails (to the new and the old address) |
| `resetPasswordLimiter` | reset password, check reset link, confirm email change | 10 / 15 min | all | Stops guessing reset or confirmation links |
| `refreshLimiter` | session refresh | 60 / 15 min | all | A normal tab refreshes about once per 15 minutes; this only stops runaway loops |
| `userSearchLimiter` | player search | 60 / minute | all | Generous for typing, but stops listing every account |
| `friendRequestLimiter` | send friend request | 40 / hour | all | Each request notifies another player |
| `inviteLimiter` | invite friends to a game | 30 / 10 min | all | Each invite notifies other players |

Separate limiters have **separate counters**. Hitting the search limit does not affect your logins, and the other way round.

### Where the limiter sits in the route

The order of middleware is a design choice:

```js
// Public routes: the limiter comes FIRST, before any work
router.post('/login', loginLimiter, login);
router.post('/forgot-password', forgotPasswordLimiter, forgotPassword);

// Signed-in routes: protect comes first, then the limiter
router.post('/requests', protect, friendRequestLimiter, sendRequest);
router.get('/search', protect, userSearchLimiter, searchUsers);
```

- On **public** routes there is no user yet, so the limiter runs first and blocks floods before they reach the password check or the email sender.
- On **signed-in** routes, `protect` runs first, so requests without a valid sign-in are refused with 401 and never use up anyone's limit.

### Getting the IP address right on Vercel

On Vercel every request arrives through Vercel's proxy. Without extra setup, `req.ip` would be the proxy's address, so **all** users would share one counter and one person's mistakes would block everyone. The server tells Express to trust exactly one proxy hop and read the visitor's real IP from the `X-Forwarded-For` header:

```js
// QuizApp_Backend/server.js
if (isServerless) app.set('trust proxy', 1);   // Vercel is one proxy in front of the app
```

It is `1`, not `true`, on purpose: trusting every hop would let a client fake its own IP by sending its own `X-Forwarded-For` header, and so escape the limits.

### The live server has its own limit

Socket.IO events don't go through Express, so the live server limits each connection separately: at most **10 events per second**. Extra events are answered at once with a message instead of running.

```js
// QuizApp_Live/server.js
const EVENTS_PER_SECOND = 10;
socket.use((packet, next) => {
  const now = Date.now();
  if (now - windowStart > 1000) { windowStart = now; count = 0; }   // a new one-second window
  count += 1;
  if (count <= EVENTS_PER_SECOND) return next();
  const ack = packet[packet.length - 1];
  if (typeof ack === 'function') ack({ ok: false, message: 'Too many actions at once. Please slow down.' });
});
```

A person can't click 10 times a second, so this only stops scripts flooding a game.

### The trade-offs of this design

| Choice | Upside | Downside |
| --- | --- | --- |
| Counted in memory | No extra service, zero cost, very fast | Each Vercel instance keeps its own counters, so under load the real limit is looser than the number in the code |
| Keyed by IP address | Works before sign-in (login, sign-up) | Everyone on one Wi-Fi shares a counter; a large classroom can hit the search or invite limits together |
| Fixed windows | Simple and predictable | Up to twice the limit can slip through around the moment one window ends and the next begins |

When these matter, the usual upgrades are a shared store such as Redis so every instance sees the same counters, and counting signed-in routes **per user** instead of per IP so classmates don't share a limit.

## Quick reference

Every flow in one table, with the file to open and the one rule to remember.

| Flow | Main files | The rule to remember |
| --- | --- | --- |
| Cookies | `Backend/Utils/session.js` | Tokens live in httpOnly cookies; page scripts never see them |
| Sign-up and login | `Backend/Controllers/authController.js` | Inputs must be strings; the same message for a wrong email or password; one session row per device |
| Every request | `Backend/server.js`, `Middleware/csrf.js` | CSRF header on writes; `no-store` on every answer |
| Signed-in routes | `Backend/Middleware/authMiddleware.js` | `protect` checks: token, signature, account, `tokenVersion`, live session |
| Admin routes | `Backend/Middleware/adminMiddleware.js` | Role comes from the database, never from the request |
| Your own data | each controller | Every query includes `user: req.user._id` (or `owner`) |
| Auto-refresh | `Frontend/src/api/client.js` | One refresh at a time per tab, tabs take turns, 409 means retry |
| Refresh on the server | `authController.refresh` | Claim and mark used in one atomic `findOneAndUpdate` |
| Reuse detection | `authController.refresh` | A token used twice outside 15 s ends every session |
| Devices and logout | `authController.logout`, `revokeSession`, `logoutAll` | Delete the device's rows; `tokenVersion + 1` ends all access tokens |
| Session really ends | `Frontend/src/context/QuizContext.jsx` | Clear cached data, redirect to login; solo quiz progress is kept |
| Live server sign-in | `Backend/Controllers/liveController.js`, `Live/server.js` | One-minute tickets with their own secret and audience |
| Quiz submit | `Backend/Controllers/resultController.js`, `Models/Result.js` | One result per `attemptId` (unique index); scored on the server |
| Atomic operations | models + controllers | A check is only safe when the database does it in the same step as the change |
| Race conditions | — | Competing requests must write the same document; reading alone never conflicts |

### The status codes you will see

| Code | Means here | The app's reaction |
| --- | --- | --- |
| 400 | Bad input (wrong type, too long, invalid id) | Shows the message |
| 401 | Not signed in, or the access token expired or was revoked | Refreshes once; if that fails, signs you out |
| 403 | Signed in but not allowed (not admin, disabled account, missing CSRF header) | Shows the message |
| 404 | Not found, or not yours (the server doesn't admit it exists) | Shows "not found" |
| 409 | Conflict: already done (quiz submitted, request exists), or another tab just refreshed | Retries the refresh, or shows the message |
| 429 | Too many attempts (rate limit) | Shows "please wait" |
| 503 | Database unreachable | Shows "try again shortly" |
