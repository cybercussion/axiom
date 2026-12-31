# Real-Time in Axiom (WebSockets)

Most frameworks require "Middlewares", "Thunks", or "Sagas" to handle WebSockets.
Axiom requires... **Basic Javascript.**

Because our `state` is a Proxy, you can write to it from *anywhere*. Even a WebSocket callback.

## The Pattern

We treat the WebSocket as just another source of truth.

```javascript
// src/core/socket.js
import { state } from '@state';

let socket;

export function connect() {
  socket = new WebSocket('wss://api.axiom.com/v1/stream');

  socket.onmessage = (event) => {
    const { type, payload } = JSON.parse(event.data);

    // MIND BENDING PART:
    // We just... write to the state.
    // The UI updates automatically.
    
    if (type === 'STOCK_UPDATE') {
       // Return a NEW list. Writing to state.data.stocks[i] changes the array in
       // place, and state is shallow: no subscriber would hear it.
       state.update('stocks', (stocks) => stocks.map((s) => (s.id === payload.id ? payload : s)));
    }
    
    if (type === 'CHAT_MESSAGE') {
       // Append to array
       state.data.messages = [...state.data.messages, payload];
    }
  };
}
```

## Usage in Components

Your components don't even need to know WebSockets exist. They just subscribe to the data.

```javascript
// src/features/ticker/ticker.js
import { BaseComponent } from '@shared/base-component.js';
import { state } from '@state';

class StockTicker extends BaseComponent {
  setup() {
    // This component updates whenever 'stocks' changes.
    // It doesn't care if it came from REST, GraphQL, or a Socket.
    this.subscribe('stocks', () => this.render());
  }

  render() {
    // subscribe() hears changes only, so read the current value here.
    const list = document.createElement('ul');
    for (const { id, price } of state.get('stocks') ?? []) {
      const item = document.createElement('li');
      item.textContent = `${id}: ${price}`;
      list.append(item);
    }
    this.shadowRoot.replaceChildren(list);
  }
}
```

## Why this is "Mind Bending"

In Redux/Context, you'd need:
1.  Socket Listener
2.  Dispatch Action
3.  Reducer Case
4.  Selector
5.  Component Re-render

In Axiom:
1.  Socket Listener writes to `state.data`.
2.  Component updates.

**Nullius in verba.**
