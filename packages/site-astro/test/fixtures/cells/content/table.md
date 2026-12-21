# Table

The kit's table, and what it gives the cells.

```js cell
const planets = [
  { name: "Mercury", moons: 0, radius: 2439.7 },
  { name: "Venus", moons: 0, radius: 6051.8 },
  { name: "Earth", moons: 1, radius: 6371 },
  { name: "Mars", moons: 2, radius: 3389.5 },
  { name: "Jupiter", moons: 95, radius: 69911 },
  { name: "Saturn", moons: 146, radius: 58232 },
  { name: "Uranus", moons: 28, radius: 25362 },
  { name: "Neptune", moons: 16, radius: 24622 },
];
const picked = view(Inputs.table(planets, { rows: 5 }));
```

```js cell
const one = view(Inputs.table(planets, { multiple: false, columns: ["name", "moons"], value: planets[2] }));
```

```js cell
const many = view(Inputs.table(Array.from({ length: 200 }, (_, i) => ({ n: i, square: i * i })), { required: false }));
```

```js cell
display(html`<p class="picked">picked ${picked.map((d) => d.name).join(",")} one ${one?.name} many ${many.length}</p>`);
```
