# Checking live updates by hand

1. `cd backend && node scripts/seed-demo.js` (see the README), then sign in as `dean@demo.test` in one browser and `sam@demo.test` in another. The password for both is `Demo1234`.
2. Open **Groceries** in both. Each person's picture shows up next to the list name in the other window.
3. Add, tick, rename and delete items. Each change appears in the other window straight away.
4. Open the same item in both and start a comment. The other window shows who is typing.
5. Turn off the network in one window and keep working. A yellow label counts the changes waiting. Turn it back on and they are sent in order.

If nothing arrives, look for a failed `/socket.io` connection in the browser's network tab. A reverse proxy in front of the app has to pass WebSocket upgrades through.
