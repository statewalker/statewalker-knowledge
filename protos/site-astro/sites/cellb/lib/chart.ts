import * as d3 from "d3";

export interface Point {
  x: number;
  y: number;
}

/** A small d3 scatter plot, as an SVG element. */
export function scatter(points: Point[], { width = 640, height = 240 } = {}): SVGSVGElement {
  const x = d3
    .scaleLinear()
    .domain(d3.extent(points, (p) => p.x) as [number, number])
    .range([30, width - 10]);
  const y = d3
    .scaleLinear()
    .domain(d3.extent(points, (p) => p.y) as [number, number])
    .nice()
    .range([height - 20, 10]);
  const svg = d3
    .create("svg")
    .attr("width", width)
    .attr("height", height)
    .attr("viewBox", [0, 0, width, height]);
  svg
    .append("g")
    .attr("transform", `translate(0,${height - 20})`)
    .call(d3.axisBottom(x).ticks(8));
  svg.append("g").attr("transform", "translate(30,0)").call(d3.axisLeft(y).ticks(5));
  svg
    .append("g")
    .attr("fill", "currentColor")
    .selectAll("circle")
    .data(points)
    .join("circle")
    .attr("cx", (p) => x(p.x))
    .attr("cy", (p) => y(p.y))
    .attr("r", 3);
  return svg.node()!;
}
