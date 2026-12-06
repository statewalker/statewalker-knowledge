# Isolated

Each page opens in a browser of its own: no other page's storage is here.

```js cell
if (localStorage.getItem("visited")) throw new Error(`storage left by ${localStorage.getItem("visited")}`);
localStorage.setItem("visited", location.pathname);
display("first visit");
```
