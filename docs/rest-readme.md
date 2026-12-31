# REST in Axiom

REST is the bread and butter of the web. Axiom treats it as a first-class citizen via the `gateway` and `state` modules.

## The Axiom Way

We don't use `axios`. We don't use `jquery`. We use a smart wrapper around `fetch`.

### 1. The Gateway (`src/core/gateway.js`)

The gateway handles the repetitive parts of REST: base URLs, headers, and parsing.

```javascript
import { gateway } from '@core/gateway';

// GEM: GET /api/users/1
const user = await gateway.get('/users/1');

// GEM: POST /api/users
const newUser = await gateway.post('/users', { name: 'Ada' });

// GEM: PUT /api/users/1
const updated = await gateway.put('/users/1', { name: 'Ada Lovelace' });

// GEM: DELETE /api/users/1
await gateway.delete('/users/1');
```

**Key Features:**
-   **Content-Type Agnostic:** Automatically detects JSON, Text, XML, or Blob.
-   **Error Handling:** Throws on 4xx/5xx status codes automatically.
-   **Configurable:** Uses `src/core/config.js` for `API_URL`.

### 2. Fetching Data (`state.query`)

Use `state.query` to fetch data. It handles deduplication, loading states, and caching.

```javascript
// src/features/users/user-api.js
import { gateway } from '@core/gateway';

export const fetchUser = (id) => gateway.get(`/users/${id}`);
```

```javascript
// src/features/users/user-profile.js
import { state } from '@state';
import { fetchUser } from './user-api.js';

connectedCallback() {
  // 1. Trigger the fetch
  // This sets state.data.currentUser.status = 'loading'
  state.query('currentUser', () => fetchUser(this.userId));

  // 2. React to changes
  this.subscribe('currentUser', (userState) => {
    if (userState.status === 'loading') {
      this.renderLoading();
    } else if (userState.status === 'success') {
      this.renderUser(userState.data);
    }
  });
}
```

### 3. Mutating Data (`state.mutate`)

Use `state.mutate` for actions that change data. It provides "Optimistic UI" out of the box.

```javascript
import { gateway } from '@core/gateway';
import { state } from '@state';

const updateUserApi = (id, data) => gateway.put(`/users/${id}`, data);

function onNameChange(userId, newName) {
  // 1. Shown at once: the changed fields, merged into the current data. An object, not a function.
  // 2. The request. If it throws, this change (and only this one) is removed. What it returns is
  //    not stored: set the key yourself if the server sends back something different.
  state.mutate('currentUser', { name: newName }, () => updateUserApi(userId, { name: newName }));
}
```

## Summary

1.  **Use `gateway`**: It wraps `fetch` so you don't have to write headers every time.
2.  **Use `state.query`**: For GET requests.
3.  **Use `state.mutate`**: For POST/PUT/DELETE requests requiring optimistic updates.

Simple. Native. Fast.

## Response types and errors

By default the gateway reads a response by its `content-type` — JSON, XML, text, otherwise a `Blob`. That is convenient until a server returns an HTML error or login page with `200 OK`, and code expecting an object receives a string.

When the caller needs a specific type, say so. `expect` is the last argument of every verb:

```js
const user = await gateway.get('/me', {}, { expect: 'json' });
// a text/html 200 now rejects with a GatewayError naming what actually arrived
```

| `expect` | Returns | Rejects when |
|---|---|---|
| `'auto'` (default) | parsed by content type — unchanged behaviour | non-2xx |
| `'json'` | parsed JSON (`application/json` and any `+json` type) | non-2xx, other content type, malformed body |
| `'xml'` | `Document` | non-2xx, non-XML content type |
| `'text'` / `'blob'` | that type, whatever the content type | non-2xx |
| `'response'` | the raw `Response` | non-2xx |

For an explicit `expect`, `204`/`205` resolves `null`. An unknown `expect` is refused rather than silently treated as `'auto'`.

Every failure is a `GatewayError` (`import { GatewayError } from '@core/gateway.js'`) carrying `status`, `statusText`, `contentType`, `url`, `method`, and `body` (the first 2 KB of the response text) — branch on fields, not on message strings. `gateway.graphql()` always expects JSON, and a response with `errors[]` rejects with `err.errors` and any partial `err.data`.
